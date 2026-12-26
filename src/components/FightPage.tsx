import { useEffect, useMemo, useState } from 'react';
import { api, noteHref } from '../api';
import {
  CONDITIONS, addCombatant, currentTurn, drawRound, foeFrom, isDown, loadFoes, newEncounter, parseFoe, setPlayed, swapTurns, turnOrder, updateCombatant,
  type Combatant, type Encounter, type Turn,
} from '../../shared/campaign';
import { isArchived, type NoteMeta } from '../../shared/types';
import { editFight, fights, foundry, startFight, toFoundry, useShared } from '../table';
import { Bar, useParty, type TableProps } from './tableParts';

/** Finds a creature's note by name or alias. */
export const foeFinder = (notes: NoteMeta[]) => (name: string) => {
  const n = name.toLowerCase();
  const hits = notes.filter((x) => x.title.toLowerCase() === n || x.aliases.some((a) => a.toLowerCase() === n));
  return hits.find((x) => x.combat) ?? hits[0] ?? null;
};

/** Puts a prepared encounter note on the table. */
export function fightFromNote(note: NoteMeta, notes: NoteMeta[]) {
  startFight(loadFoes(newEncounter(note.title), note.foes ?? [], foeFinder(notes)));
}

/** Runs a fight: Dragonbane's initiative cards, hit points and conditions. */
export function FightPage(props: TableProps & { compact?: boolean }) {
  const state = useShared(fights);
  const live = useShared(foundry);
  const party = useParty(props.notes, props.ctx);
  const [line, setLine] = useState('');
  const [swapping, setSwapping] = useState<Turn | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const saved = state.list.find((e) => e.id === state.open) ?? state.list[0] ?? null;

  // Those who are also in Foundry show the numbers it has.
  const actors = useMemo(() => new Map([...(live.game?.party ?? []), ...(live.game?.combat?.combatants ?? [])].map((a) => [a.uuid, a])), [live.game]);
  const fight = useMemo<Encounter | null>(
    () =>
      saved && {
        ...saved,
        combatants: saved.combatants.map((c) => {
          const a = c.actor ? actors.get(c.actor) : undefined;
          return a ? { ...c, hp: a.hp, max: a.max, wp: a.wp ?? c.wp, conditions: [...new Set([...a.conditions, ...c.conditions])] } : c;
        }),
      },
    [saved, actors],
  );
  useEffect(() => setSwapping(null), [fight?.id, fight?.round]);

  const prepared = props.notes.filter((n) => n.type === 'encounter' && !isArchived(n.path)).sort((a, b) => b.mtime - a.mtime);
  const creatures = useMemo(() => props.notes.filter((n) => n.combat && !isArchived(n.path)).map((n) => n.title).sort(), [props.notes]);
  const find = foeFinder(props.notes);

  const add = () => {
    if (!line.trim()) return;
    editFight((e) => loadFoes(e, [line], find));
    setLine('');
  };
  const missing = party.filter((m) => !fight?.combatants.some((c) => c.side === 'party' && c.name === m.name));
  const addParty = () =>
    editFight((e) =>
      missing.reduce((enc, m) => {
        const s = m.note?.combat;
        return addCombatant(enc, {
          ...foeFrom(m.name, m.note),
          side: 'party',
          turns: 1,
          ...(m.live ? { actor: m.live.uuid, hp: m.live.hp, max: m.live.max, wp: m.live.wp ?? null } : { hp: s?.hp ?? null, max: s?.hp ?? null }),
        });
      }, e),
    );

  const hit = (c: Combatant, by: number) => {
    if (!by || c.hp === null) return;
    const hp = Math.max(0, Math.min(c.max ?? Infinity, c.hp + by));
    if (c.actor && actors.has(c.actor)) {
      foundry.set((s) => {
        const change = <A extends { uuid: string; hp: number | null }>(a: A): A => (a.uuid === c.actor ? { ...a, hp } : a);
        return s.game ? { ...s, game: { ...s.game, party: s.game.party.map(change), combat: s.game.combat && { ...s.game.combat, combatants: s.game.combat.combatants.map(change) } } } : s;
      });
      toFoundry({ do: 'set', uuid: c.actor, hp }).catch((e) => props.onError(`${c.name}’s hit points didn’t change in Foundry: ${(e as Error).message}`));
    }
    editFight((e) => updateCombatant(e, c.id, { hp }));
  };

  const sendToFoundry = async () => {
    if (!fight) return;
    setBusy('foundry');
    setStatus(null);
    try {
      const foes = fight.combatants.filter((c) => c.side === 'foe' && !(c.actor && actors.has(c.actor)));
      const notes = new Map(props.notes.map((n) => [n.path, n]));
      const r = await toFoundry({
        do: 'encounter',
        name: fight.name,
        foes: foes.map((c) => {
          const s = c.path ? notes.get(c.path)?.combat : undefined;
          return { id: c.id, name: c.name, kind: c.name.replace(/ \d+$/, ''), hp: c.max, wp: c.wp, armour: c.armour, ferocity: c.turns, movement: s?.movement };
        }),
      });
      editFight((e) => (r.made ?? []).reduce((enc, m) => updateCombatant(enc, m.id, { actor: m.uuid }), e));
      setStatus(r.note ?? 'Sent to Foundry.');
    } catch (e) {
      props.onError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const turns = fight ? turnOrder(fight) : [];
  const now = fight ? currentTurn(fight) : null;
  const byId = new Map(fight?.combatants.map((c) => [c.id, c]));
  const waiting = fight?.combatants.filter((c) => !c.cards.length) ?? [];

  const row = (c: Combatant, turn: Turn | null) => {
    const isNow = !!turn && !!now && turn.id === now.id && turn.nth === now.nth;
    const first = !turn || turn.nth === 0;
    return (
      <li key={`${c.id}-${turn?.nth ?? 'x'}`} className={`tb-turn ${c.side}${turn?.done ? ' done' : ''}${isNow ? ' now' : ''}${isDown(c) ? ' down' : ''}`}>
        {turn ? (
          <button
            type="button"
            className={`tb-card${swapping && swapping.id === turn.id && swapping.nth === turn.nth ? ' picked' : ''}`}
            title={swapping ? 'Swap with this card' : 'Swap this card with someone else’s'}
            aria-label={`Card ${turn.card}, ${c.name}. ${swapping ? 'Swap with this card' : 'Swap'}`}
            onClick={() => {
              if (!swapping) return setSwapping(turn);
              if (swapping.id !== turn.id) editFight((e) => swapTurns(e, swapping, turn));
              setSwapping(null);
            }}
          >
            {turn.card}
          </button>
        ) : (
          <span className="tb-card none">–</span>
        )}
        <div className="tb-who">
          {c.path ? <a href={noteHref(c.path)}>{c.name}</a> : <span>{c.name}</span>}
          {c.armour ? <small title="Armour rating">Armour {c.armour}</small> : null}
          {!first && <small>again</small>}
          {isDown(c) && <small>Down</small>}
          {first && (
            <span className="tb-conds">
              {c.conditions.map((k) => (
                <button type="button" key={k} title={`Remove ${k}`} onClick={() => editFight((e) => updateCombatant(e, c.id, { conditions: (e.combatants.find((x) => x.id === c.id)?.conditions ?? []).filter((x) => x !== k) }))}>{k}</button>
              ))}
              <select value="" aria-label={`Add a condition to ${c.name}`} onChange={(ev) => { const k = ev.target.value; if (k) editFight((e) => updateCombatant(e, c.id, { conditions: [...new Set([...(e.combatants.find((x) => x.id === c.id)?.conditions ?? []), k])] })); }}>
                <option value="">+</option>
                {CONDITIONS.filter((k) => !c.conditions.includes(k)).map((k) => <option key={k}>{k}</option>)}
              </select>
            </span>
          )}
        </div>
        {first && <HitPoints c={c} linked={!!c.actor && actors.has(c.actor)} onHit={(by) => hit(c, by)} onMax={(max) => editFight((e) => updateCombatant(e, c.id, { hp: max, max }))} />}
        {turn && (
          <button type="button" className={isNow ? 'primary' : 'quiet'} onClick={() => editFight((e) => setPlayed(e, turn, !turn.done))}>
            {turn.done ? 'Undo' : 'Done'}
          </button>
        )}
        {first && <button type="button" className="quiet" aria-label={`Remove ${c.name}`} title="Remove from the fight" onClick={() => editFight((e) => ({ ...e, combatants: e.combatants.filter((x) => x.id !== c.id) }))}>×</button>}
      </li>
    );
  };

  return (
    <div className={props.compact ? 'tb-fight compact' : 'tb-page tb-fight'}>
      <header className="tb-head">
        {!props.compact && <h1>Fights</h1>}
        {state.list.length > 1 && (
          <select value={fight?.id ?? ''} aria-label="Which fight" onChange={(e) => { const id = e.target.value; fights.set((f) => ({ ...f, open: id })); }}>
            {state.list.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        )}
        <select value="" aria-label="Start a prepared encounter" onChange={(e) => { const n = prepared.find((x) => x.path === e.target.value); if (n) fightFromNote(n, props.notes); }}>
          <option value="">{prepared.length ? 'Start a prepared fight…' : 'No prepared fights'}</option>
          {prepared.map((n) => <option key={n.path} value={n.path}>{n.title}</option>)}
        </select>
        {!props.compact && <button type="button" onClick={() => props.onNew({ type: 'encounter' })}>+ Prepare one</button>}
        <button type="button" onClick={() => startFight(newEncounter(state.list.length ? `Fight ${state.list.length + 1}` : 'Fight'))}>+ Empty fight</button>
      </header>

      {!fight ? (
        <p className="muted">Start a prepared fight, or an empty one, and add who is in it. Creatures whose notes have a stat block bring their own numbers.</p>
      ) : (
        <>
          <div className="tb-fight-bar">
            <input className="tb-name" value={fight.name} aria-label="Name of this fight" onChange={(ev) => { const name = ev.target.value; editFight((e) => ({ ...e, name })); }} />
            <span className="tb-round">{fight.round ? `Round ${fight.round}` : 'Not started'}</span>
            <button type="button" className={now ? '' : 'primary'} disabled={!fight.combatants.length} onClick={() => editFight((e) => drawRound({ ...e, combatants: e.combatants.map((c) => ({ ...c, hp: byId.get(c.id)?.hp ?? c.hp })) }))} title="Everyone draws a new initiative card">
              {fight.round ? 'Next round' : 'Draw initiative'}
            </button>
            {live.connected && fight.combatants.some((c) => c.side === 'foe' && !(c.actor && actors.has(c.actor))) && (
              <button type="button" disabled={!!busy} onClick={() => void sendToFoundry()} title="Puts these foes on the open scene, hidden, and in the combat tracker">{busy ? 'Sending…' : 'Send to Foundry'}</button>
            )}
            <button type="button" className="quiet" onClick={() => fights.set((f) => { const list = f.list.filter((e) => e.id !== fight.id); return { list, open: list[0]?.id ?? null }; })}>End fight</button>
          </div>
          {status && <p className="muted small" role="status">{status}</p>}
          {swapping && <p className="tb-hint" role="status">Click the card to swap with. <button type="button" onClick={() => setSwapping(null)}>Cancel</button></p>}
          <ol className="tb-turns">
            {turns.map((t) => row(byId.get(t.id)!, t))}
            {waiting.map((c) => row(c, null))}
          </ol>
          <form className="tb-add" onSubmit={(e) => (e.preventDefault(), add())}>
            <input value={line} onChange={(e) => setLine(e.target.value)} list="tb-creatures" placeholder="Add foes: Wolf x3, or 2 Guards (12 HP)" aria-label="Add foes" />
            <datalist id="tb-creatures">{creatures.map((c) => <option key={c} value={c} />)}</datalist>
            <button type="submit" disabled={!parseFoe(line).name}>Add</button>
            {missing.length > 0 && <button type="button" onClick={addParty}>Add the party</button>}
          </form>
        </>
      )}
    </div>
  );
}

function HitPoints({ c, linked, onHit, onMax }: { c: Combatant; linked: boolean; onHit: (by: number) => void; onMax: (n: number) => void }) {
  const [n, setN] = useState('');
  const amount = Math.abs(Math.round(Number(n))) || 0;
  const go = (by: number) => {
    onHit(by);
    setN('');
  };
  if (c.hp === null)
    return (
      <form className="tb-hp" onSubmit={(e) => { e.preventDefault(); if (amount) onMax(amount); setN(''); }}>
        <input inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} placeholder="HP" aria-label={`Hit points of ${c.name}`} />
        <button type="submit">Set</button>
      </form>
    );
  return (
    <form className="tb-hp" onSubmit={(e) => (e.preventDefault(), go(-(amount || 1)))}>
      <Bar label="HP" value={c.hp} max={c.max} kind="hp" />
      <button type="submit" title={`Damage: takes ${amount || 1} away`} aria-label={`${c.name} loses ${amount || 1}`}>−</button>
      <input inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} placeholder="1" aria-label={`How much for ${c.name}`} />
      <button type="button" title={`Heal ${amount || 1}`} aria-label={`${c.name} heals ${amount || 1}`} onClick={() => go(amount || 1)}>+</button>
      {linked && <span className="tb-linked" title="Follows Foundry">F</span>}
    </form>
  );
}

/** On an encounter's own page. */
export function StartFight({ note }: { note: NoteMeta }) {
  return (
    <button
      type="button"
      className="primary"
      onClick={async (e) => {
        e.stopPropagation();
        // The newest version of the note: its foes may just have been typed.
        const { notes } = await api.index();
        fightFromNote(notes.find((n) => n.path === note.path) ?? note, notes);
        window.location.hash = '#/fight';
      }}
    >
      Start this fight
    </button>
  );
}
