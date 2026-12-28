import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, noteHref } from '../api';
import {
  actsWith, addCombatant, canAct, changeHp, currentTurn, drawRound, foeFrom, isDown, loadFoes, newEncounter, nextSides, parseFoe, partyOf, setPlayed, standing, stateOf, swapTurns, takeTurn, turnOrder, updateCombatant,
  type Combatant, type Encounter, type Side, type Turn,
} from '../../shared/campaign';
import { SYSTEMS } from '../../shared/rules';
import { isArchived, type NoteMeta } from '../../shared/types';
import { unsaved } from '../unsaved';
import { waveRound } from '../../shared/monsters';
import { editFight, fights, startFight, systemNow, useShared, useSystem } from '../table';
import { Bar, type TableProps } from './tableParts';
import { noteGroups } from '../../shared/groups';
import { Options } from './Options';

/** Finds a creature's note by name or alias. */
export const foeFinder = (notes: NoteMeta[]) => (name: string) => {
  const n = name.toLowerCase();
  const hits = notes.filter((x) => x.title.toLowerCase() === n || x.aliases.some((a) => a.toLowerCase() === n));
  return hits.find((x) => x.combat) ?? hits[0] ?? null;
};

/** Puts a prepared encounter note on the table. */
export function fightFromNote(note: NoteMeta, notes: NoteMeta[]) {
  const plan = note.plan;
  startFight({
    ...loadFoes(newEncounter(note.title, systemNow()), note.foes ?? [], foeFinder(notes)),
    ...(plan?.objective ? { objective: plan.objective } : {}),
    ...(plan?.waves.length ? { waves: plan.waves.map((w) => ({ ...w, in: false })) } : {}),
    ...(plan?.clocks.length ? { clocks: plan.clocks } : {}),
  });
}

/** Runs a fight by the vault's rules: Dragonbane's initiative cards, or Draw Steel's sides and Malice. */
export function FightPage(props: TableProps & { compact?: boolean }) {
  const state = useShared(fights);
  const vaultSystem = useSystem();
  const party = useMemo(() => partyOf(props.notes), [props.notes]);
  const [line, setLine] = useState('');
  const [swapping, setSwapping] = useState<Turn | null>(null);
  const fight = state.list.find((e) => e.id === state.open) ?? state.list[0] ?? null;

  useEffect(() => setSwapping(null), [fight?.id, fight?.round]);

  const prepared = props.notes.filter((n) => n.type === 'encounter' && !isArchived(n.path)).sort((a, b) => b.mtime - a.mtime);
  const creatures = useMemo(() => props.notes.filter((n) => n.combat && !isArchived(n.path)).map((n) => n.title).sort(), [props.notes]);
  const find = foeFinder(props.notes);

  const add = () => {
    if (!line.trim()) return;
    editFight((e) => loadFoes(e, [line], find));
    setLine('');
  };
  const missing = party.filter((m) => !fight?.combatants.some((c) => c.side === 'party' && c.name === m.title));
  const addParty = () =>
    editFight((e) =>
      missing.reduce((enc, m) => {
        const hp = m.combat?.hp ?? null;
        return addCombatant(enc, { ...foeFrom(m.title, m), side: 'party', turns: 1, hp, max: hp });
      }, e),
    );

  const system = fight?.system ?? 'dragonbane';
  const rules = SYSTEMS[system];
  const marks: [string, string[]][] = [['Conditions', rules.conditions.map((k) => k.title)], ['Other states', rules.states]];
  const meaning = (k: string) => rules.conditions.find((x) => x.title === k)?.text ?? '';
  const sides = system === 'drawsteel';

  const turns = fight ? turnOrder(fight) : [];
  const now = fight ? currentTurn(fight) : null;
  const byId = new Map(fight?.combatants.map((c) => [c.id, c]));
  const waiting = fight?.combatants.filter((c) => !c.cards.length) ?? [];

  const conditions = (c: Combatant) => (
    <span className="tb-conds">
      {c.conditions.map((k) => (
        <button type="button" key={k} title={[meaning(k), 'Click to remove.'].filter(Boolean).join(' ')} aria-label={`Remove ${k} from ${c.name}`} onClick={() => editFight((e) => updateCombatant(e, c.id, { conditions: (e.combatants.find((x) => x.id === c.id)?.conditions ?? []).filter((x) => x !== k) }))}>{k}</button>
      ))}
      <select value="" aria-label={`Add a condition to ${c.name}`} onChange={(ev) => { const k = ev.target.value; if (k) editFight((e) => updateCombatant(e, c.id, { conditions: [...new Set([...(e.combatants.find((x) => x.id === c.id)?.conditions ?? []), k])] })); }}>
        <option value="">+</option>
        <Options groups={marks.map(([name, list]): [string, string[]] => [name, list.filter((k) => !c.conditions.includes(k))]).filter(([, list]) => list.length)} of={(k) => ({ value: k, name: k, title: meaning(k) })} />
      </select>
    </span>
  );
  const health = (c: Combatant) => <HitPoints c={c} label={rules.health} onHit={(by) => editFight((e) => changeHp(e, c.id, by))} onMax={(max) => editFight((e) => updateCombatant(e, c.id, { hp: max, max }))} />;
  const remove = (c: Combatant) => <button type="button" className="quiet" aria-label={`Remove ${c.name}`} title="Remove from the fight" onClick={() => editFight((e) => ({ ...e, combatants: e.combatants.filter((x) => x.id !== c.id) }))}>×</button>;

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
          {stateOf(c) && <small>{stateOf(c)}</small>}
          {first && conditions(c)}
          {first && c.side === 'party' && c.hp === 0 && <DeathRolls c={c} />}
        </div>
        {first && health(c)}
        {turn && (
          <button type="button" className={isNow ? 'primary' : 'quiet'} onClick={() => editFight((e) => setPlayed(e, turn, !turn.done))}>
            {turn.done ? 'Undo' : 'Done'}
          </button>
        )}
        {first && remove(c)}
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
          <Options groups={noteGroups(prepared)} of={(n) => ({ value: n.path, name: n.title })} />
        </select>
        {!props.compact && <a className="button" href="#/make/encounter">Prepare one</a>}
        <button type="button" onClick={() => startFight(newEncounter(state.list.length ? `Fight ${state.list.length + 1}` : 'Fight', vaultSystem))}>+ Empty fight</button>
      </header>

      {!fight ? (
        <p className="muted">Start a prepared fight, or an empty one, and add who is in it. Creatures whose notes have a stat block bring their own numbers.</p>
      ) : (
        <>
          <div className="tb-fight-bar">
            <input className="tb-name" value={fight.name} aria-label="Name of this fight" onChange={(ev) => { const name = ev.target.value; editFight((e) => ({ ...e, name })); }} />
            <span className="tb-round">{fight.round ? `Round ${fight.round}` : 'Not started'}</span>
            {sides ? (
              <SideButtons fight={fight} />
            ) : (
              <button type="button" className={now ? '' : 'primary'} disabled={!fight.combatants.length} onClick={() => editFight((e) => drawRound(e))} title="Everyone draws a new initiative card">
                {fight.round ? 'Next round' : 'Draw initiative'}
              </button>
            )}
            <button type="button" className="quiet" onClick={() => fights.set((f) => { const list = f.list.filter((e) => e.id !== fight.id); return { list, open: list[0]?.id ?? null }; })}>End fight</button>
          </div>
          {sides && <Pools fight={fight} />}
          {swapping && <p className="tb-hint" role="status">Click the card to swap with. <button type="button" onClick={() => setSwapping(null)}>Cancel</button></p>}
          {fight.objective && <p className="tb-goal">{fight.objective}</p>}
          {!!fight.clocks?.length && (
            <ul className="tb-clocks">
              {fight.clocks.map((c, i) => {
                const set = (done: number) => editFight((e) => ({ ...e, clocks: e.clocks?.map((x, k) => (k === i ? { ...x, done } : x)) }));
                return (
                  <li key={i} className={c.done >= c.max ? 'full' : ''}>
                    <span>{c.name}</span>
                    <span className="mk-boxes" role="group" aria-label={`${c.name}: ${c.done} of ${c.max}`}>
                      {Array.from({ length: c.max }, (_, n) => <button key={n} type="button" className={n < c.done ? 'on' : ''} aria-pressed={n < c.done} aria-label={`Step ${n + 1}`} onClick={() => set(n + 1 === c.done ? n : n + 1)} />)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {fight.waves?.some((w) => !w.in) && (
            <ul className="tb-waves">
              {fight.waves.map((w, i) => {
                const round = waveRound(w);
                return w.in ? null : (
                  <li key={i} className={round && fight.round >= round ? 'due' : ''}>
                    <span><b>{w.when}</b> {w.foes.map((f) => { const x = parseFoe(f); return x.count > 1 ? `${x.count} × ${x.name}` : x.name; }).join(', ')}</span>
                    <button type="button" onClick={() => editFight((e) => { const next = loadFoes(e, w.foes, find); return { ...next, waves: e.waves?.map((x, k) => (k === i ? { ...x, in: true } : x)) }; })}>They arrive</button>
                  </li>
                );
              })}
            </ul>
          )}
          {sides ? (
            (['party', 'foe'] as const).map((side) => <SideList key={side} fight={fight} side={side} conditions={conditions} health={health} remove={remove} />)
          ) : (
            <ol className="tb-turns">
              {turns.map((t) => row(byId.get(t.id)!, t))}
              {waiting.map((c) => row(c, null))}
            </ol>
          )}
          <form className="tb-add" onSubmit={(e) => (e.preventDefault(), add())}>
            <input value={line} onChange={(e) => setLine(e.target.value)} list="tb-creatures" placeholder={`Add foes: Wolf x3, or 2 Guards (12 ${rules.health})`} aria-label="Add foes" />
            <datalist id="tb-creatures">{creatures.map((c) => <option key={c} value={c} />)}</datalist>
            <button type="submit" disabled={!parseFoe(line).name}>Add</button>
            {missing.length > 0 && <button type="button" onClick={addParty}>Add the party</button>}
          </form>
        </>
      )}
    </div>
  );
}

/** Dragonbane: at 0 HP, three of either decide it. */
function DeathRolls({ c }: { c: Combatant }) {
  const d = c.death ?? { good: 0, bad: 0 };
  const boxes = (k: 'good' | 'bad', label: string) => (
    <span className={`tb-death ${k}`}>
      {label}
      <span className="mk-boxes" role="group" aria-label={`${c.name}, ${label.toLowerCase()}: ${d[k]} of 3`}>
        {[0, 1, 2].map((n) => <button key={n} type="button" className={n < d[k] ? 'on' : ''} aria-pressed={n < d[k]} aria-label={`${label} ${n + 1}`} onClick={() => editFight((e) => updateCombatant(e, c.id, { death: { ...d, [k]: n + 1 === d[k] ? n : n + 1 } }))} />)}
      </span>
    </span>
  );
  return <span className="tb-deaths-row" title="CON each round. A dragon counts as two successes, a demon as two failures.">{boxes('good', 'Successes')}{boxes('bad', 'Failures')}</span>;
}

/** Draw Steel: who begins, then the next round once everyone has acted. */
function SideButtons({ fight }: { fight: Encounter }) {
  const [die, setDie] = useState<number | null>(null);
  const begin = (first: Side) => (setDie(null), editFight((e) => nextSides(e, first)));
  if (fight.round) return <button type="button" className={fight.up ? '' : 'primary'} title="The same side begins, and Malice goes up" onClick={() => editFight((e) => nextSides(e))}>Next round</button>;
  const none = !fight.combatants.length;
  return (
    <>
      <button type="button" disabled={none} title="d10: on 6 or higher the players choose who begins" onClick={() => setDie(1 + Math.floor(Math.random() * 10))}>Roll for it</button>
      <button type="button" className="primary" disabled={none} onClick={() => begin('party')}>Heroes begin</button>
      <button type="button" className="primary" disabled={none} onClick={() => begin('foe')}>Foes begin</button>
      {die !== null && <span role="status">{die}: {die >= 6 ? 'the players choose' : 'you choose'} who begins.</span>}
    </>
  );
}

/** Draw Steel: Malice and hero tokens, and before the fight the Victories that Malice starts from. */
function Pools({ fight }: { fight: Encounter }) {
  const heroes = fight.combatants.filter((c) => c.side === 'party').length;
  const pool = (key: 'malice' | 'tokens' | 'victories', label: string, title: string, start = 0) => {
    const n = fight[key] ?? start;
    const set = (by: number) => editFight((e) => ({ ...e, [key]: Math.max(0, (e[key] ?? start) + by) }));
    return (
      <span className="tb-pool" title={title}>
        {label}
        <button type="button" aria-label={`Less ${label}`} disabled={!n} onClick={() => set(-1)}>−</button>
        <b aria-live="polite">{n}</b>
        <button type="button" aria-label={`More ${label}`} onClick={() => set(1)}>+</button>
      </span>
    );
  };
  return (
    <p className="tb-pools">
      {pool('malice', 'Malice', 'Each round adds the number of heroes and the number of the round')}
      {pool('tokens', 'Hero tokens', 'One for each hero at the start of a session', heroes)}
      {!fight.round && pool('victories', 'Victories each', 'What the heroes have on average: the fight begins with that much more Malice')}
    </p>
  );
}

/** Draw Steel: one side of the fight. Foes with the same number take their turn together. */
function SideList({ fight, side, conditions, health, remove }: { fight: Encounter; side: Side; conditions: (c: Combatant) => ReactNode; health: (c: Combatant) => ReactNode; remove: (c: Combatant) => ReactNode }) {
  const list = fight.combatants.filter((c) => c.side === side).sort((a, b) => (a.group ?? 0) - (b.group ?? 0));
  if (!list.length) return null;
  const up = fight.up === side;
  const groups = [...new Set(list.flatMap((c) => c.group ?? []))];
  return (
    <section className={`tb-side${up ? ' up' : ''}`}>
      <h2>{side === 'party' ? 'Heroes' : 'Foes'}{up && <small> take a turn</small>}</h2>
      <ol className="tb-turns">
        {list.map((c) => {
          const together = actsWith(fight, c);
          // One button for a group, on the first of them still standing.
          const lead = (together.find((x) => !isDown(x)) ?? together[0]).id === c.id;
          const able = together.some(canAct);
          const acted = together.some((x) => x.played.length > 0);
          const turns = Math.max(...together.map((x) => (canAct(x) ? Math.max(1, x.turns) - x.played.length : 0)));
          const state = stateOf(c, 'drawsteel');
          return (
            <li key={c.id} className={`tb-turn sides ${side}${!able && fight.round ? ' done' : ''}${isDown(c) ? ' down' : ''}`}>
              {side === 'foe' ? (
                <select className="tb-group" value={c.group ?? ''} aria-label={`Group of ${c.name}`} title="Foes with the same number act together" onChange={(ev) => { const group = Number(ev.target.value); editFight((e) => updateCombatant(e, c.id, { group })); }}>
                  {c.group === undefined && <option value="">–</option>}
                  {[...new Set([...groups, Math.max(0, ...groups) + 1])].sort((a, b) => a - b).map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              ) : <span />}
              <div className="tb-who">
                {c.path ? <a href={noteHref(c.path)}>{c.name}</a> : <span>{c.name}</span>}
                {c.squad && <small>{standing(c)} of {c.squad.count} left, {c.squad.each} Stamina each</small>}
                {state && <small className={/Dead|Dying/.test(state) ? 'bad' : ''}>{state}</small>}
                {conditions(c)}
              </div>
              {health(c)}
              {fight.round > 0 && lead ? (
                <span className="tb-act">
                  {able && <button type="button" className={up ? 'primary' : ''} onClick={() => editFight((e) => takeTurn(e, c.id))}>{turns > 1 ? `Turn done (${turns} left)` : 'Turn done'}</button>}
                  {acted && <button type="button" className="quiet" aria-label={`${c.name} hasn’t acted after all`} onClick={() => editFight((e) => takeTurn(e, c.id, true))}>Undo</button>}
                </span>
              ) : <span />}
              {remove(c)}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function HitPoints({ c, label, onHit, onMax }: { c: Combatant; label: string; onHit: (by: number) => void; onMax: (n: number) => void }) {
  const [n, setN] = useState('');
  const amount = Math.abs(Math.round(Number(n))) || 0;
  const go = (by: number) => {
    onHit(by);
    setN('');
  };
  if (c.hp === null)
    return (
      <form className="tb-hp" onSubmit={(e) => { e.preventDefault(); if (amount) onMax(amount); setN(''); }}>
        <input inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} placeholder={label} aria-label={`${label} of ${c.name}`} />
        <button type="submit">Set</button>
      </form>
    );
  return (
    <form className="tb-hp" onSubmit={(e) => (e.preventDefault(), go(-(amount || 1)))}>
      <Bar label={label} value={c.hp} max={c.max} kind="hp" />
      <button type="submit" title={`Damage: takes ${amount || 1} away`} aria-label={`${c.name} loses ${amount || 1}`}>−</button>
      <input inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} placeholder="1" aria-label={`How much for ${c.name}`} />
      <button type="button" title={`Heal ${amount || 1}`} aria-label={`${c.name} heals ${amount || 1}`} onClick={() => go(amount || 1)}>+</button>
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
        await unsaved.flush?.();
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
