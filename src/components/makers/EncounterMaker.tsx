import { useId, useMemo, type ReactNode } from 'react';
import { makeHref, noteHref } from '../../api';
import { foeLines, foeNote } from '../../../shared/campaign';
import { fresh, gmParts, headTitle, newId, type PartOf } from '../../../shared/makers';
import type { Frontmatter } from '../../../shared/markdown';
import { clockLine, fightersOf, foeLine, readFoe, readPlan, setLines, waveLine, type Clock, type Foe, type Wave } from '../../../shared/monsters';
import { linkFor } from '../../../shared/resolver';
import type { NoteMeta } from '../../../shared/types';
import { shownValue } from '../../../shared/details';
import { foeFinder, StartFight } from '../FightPage';
import type { TableProps } from '../tableParts';
import { SYSTEMS } from '../../../shared/rules';
import { useSystem } from '../../table';
import { BudgetNote, DangerNote } from './Danger';
import { Area, changePart, Detail, Order, TextSection, useKept } from './fields';
import { ToPrep } from './QuestMaker';
import type { Making } from './useMaker';

/** Things to fight over, besides killing each other. */
const OBJECTIVES = ['Hold them off until help comes', 'Get someone out alive', 'Reach the far side', 'Stop the ritual', 'Take it and run', 'Break the gate', 'Bring one back alive', 'Get away'];

export function EncounterForm(props: TableProps & { path: string; title: string; making: Making; data: Frontmatter }) {
  const { making, data, notes } = props;
  const { parts, edit, setField, details } = making;
  const system = useSystem();
  const gm = gmParts(parts);
  const find = useMemo(() => foeFinder(notes), [notes]);
  const isNote = (name: string) => !!find(name);
  const lines = foeLines(data.foes);
  const plan = readPlan(data);
  const meta = notes.find((n) => n.path === props.path);
  const set = (key: string, next: string[], undoable?: string) => details((raw) => setLines(raw, key, next), undoable);
  const creatures = useMemo(() => notes.filter((n) => n.combat && n.path !== props.path).map((n) => n.title).sort(), [notes, props.path]);
  const names = useId();
  const has = (re: RegExp) => parts.some((p) => 'head' in p && p.head !== null && re.test(headTitle(p.head)));
  const scene = () => {
    const part = (re: RegExp) => parts.find((p): p is PartOf<'text'> => p.kind === 'text' && p.head !== null && re.test(headTitle(p.head)))?.text.replace(/%%[\s\S]*?%%/g, '').trim() ?? '';
    const block = (label: string, text: string) => (text ? [`**${label}**`, ...text.split('\n'), ''] : []);
    return [{
      title: linkFor(props.path, notes),
      lines: [...(plan.objective ? [plan.objective, ''] : []), ...block('Notables', lines.map((l) => `- ${l}`).join('\n')), ...block('Events', plan.waves.map((w) => `- ${w.when}: ${w.foes.join(', ')}`).join('\n')), ...block('The ground', part(/^the ground/i)), ...block('If it goes wrong', part(/^if the party loses/i))],
    }];
  };
  return (
    <>
      <datalist id={names}>{creatures.map((c) => <option key={c} value={c} />)}</datalist>
      <div className="mk-adds mk-go">
        {meta && lines.length > 0 && <StartFight note={meta} />}
        <ToPrep {...props} place={shownValue(data.location) || 'Fights'} scenes={scene} what="fight" />
      </div>
      <div className="mk-details">
        <Detail name="location" label="Where" type="encounter" data={data} onSet={setField} />
        <Detail name="objective" label="What the party is trying to do" type="encounter" data={data} onSet={setField} placeholder="Get the ferryman out alive" choices={OBJECTIVES} />
        <Detail name="summary" label="Summary" long type="encounter" data={data} onSet={setField} placeholder="One sentence, shown in lists" />
      </div>
      {system === 'drawsteel' ? <BudgetNote notes={notes} foes={[lines, ...plan.waves.map((w) => w.foes)].flatMap((l) => fightersOf(l, find))} /> : <DangerNote notes={notes} groups={[lines, ...plan.waves.map((w) => w.foes)].map((l) => fightersOf(l, find))} />}
      <section className="mk-section">
        <h2>Who is there</h2>
        {system === 'drawsteel' && <p className="muted small">Each line is a group that takes its turn together. Minions fight in squads of up to eight.</p>}
        <Foes lines={lines} names={names} find={find} onSet={(l, undoable) => set('foes', l, undoable)} isNote={isNote} />
      </section>
      <section className="mk-section">
        <h2>Who comes later</h2>
        <Waves waves={plan.waves} onSet={(l, undoable) => set('waves', l.map(waveLine).filter(Boolean), undoable)} foes={(w, onSet) => <Foes lines={w.foes} names={names} find={find} isNote={isNote} onSet={onSet} />} />
      </section>
      <section className="mk-section">
        <h2>What is running out</h2>
        <Clocks clocks={plan.clocks} onSet={(l, undoable) => set('clocks', l.map(clockLine).filter(Boolean), undoable)} />
      </section>
      {parts.map((p) => {
        if (p.kind !== 'text') return null;
        if (p.head !== null) return <TextSection key={p.id} part={p} edit={edit} gm={gm.has(p.id)} />;
        return p.text.trim() ? <div key={p.id} className="mk-section"><Area label="Before the first heading" value={p.text} onChange={(text) => changePart<PartOf<'text'>>(edit, p.id, (x) => fresh(x, { text }))} /></div> : null;
      })}
      <div className="mk-adds">
        {([['The ground', /^the ground/i], ['What they want', /^what they want/i], ['If the party wins', /^if the party wins/i], ['If the party loses', /^if the party loses/i], ['Loot', /^loot/i]] as const).filter(([, re]) => !has(re)).map(([name]) => (
          <button key={name} type="button" onClick={() => edit((ps) => [...ps, { id: newId(), kind: 'text', head: `## ${name}`, text: '' }])}>+ {name}</button>
        ))}
        <button type="button" onClick={() => edit((ps) => [...ps, { id: newId(), kind: 'text', head: '## Notes', text: '' }])}>+ Section</button>
      </div>
    </>
  );
}

type Find = (name: string) => NoteMeta | null;

function Foes({ lines, names, find, isNote, onSet }: { lines: string[]; names: string; find: Find; isNote: (name: string) => boolean; onSet: (lines: string[], undoable?: string) => void }) {
  const { health } = SYSTEMS[useSystem()];
  const write = (l: Foe[]) => l.map((f) => foeLine(f, isNote, health)).filter(Boolean);
  const [list, setList] = useKept(useMemo(() => lines.map(readFoe), [lines.join('\n')]), (a, b) => write(a).join('\n') === write(b).join('\n'));
  const set = (next: Foe[], undoable?: string) => (setList(next), onSet(write(next), undoable));
  const change = (i: number, c: Partial<Foe>) => set(list.map((f, k) => (k === i ? { ...f, ...c, src: undefined } : f)));
  return (
    <div className="mk-foes">
      {list.map((f, i) => {
        const note = f.name ? foeNote(f, find) : null;
        return (
          <div key={i} className="mk-foe">
            <input type="number" min={1} max={30} value={f.count} aria-label={`How many of ${f.name || 'them'}`} onChange={(e) => e.target.value !== '' && change(i, { count: Math.max(1, Math.min(30, Math.round(Number(e.target.value)))) })} />
            <input className="mk-name" value={f.name} list={names} placeholder="A creature, or any name" aria-label="Who" autoFocus={!f.name} onChange={(e) => change(i, { name: e.target.value })} />
            <label title={note?.combat ? 'Leave empty to use the number in its note' : `${health} of each`}><input type="number" min={1} value={f.hp ?? ''} placeholder={note?.combat ? String(note.combat.hp) : '–'} aria-label={`${health} of ${f.name || 'each'}`} onChange={(e) => change(i, { hp: Math.round(Number(e.target.value)) || null })} /> {health}</label>
            {note ? <a href={note.type === 'creature' ? makeHref('creature', note.path) : noteHref(note.path)} title={note.title}>Open</a> : <span />}
            <button type="button" className="quiet" aria-label={`Remove ${f.name || 'this'}`} title="Remove" onClick={() => set(list.filter((_, k) => k !== i), `Removed ${f.name || 'it'}.`)}>×</button>
          </div>
        );
      })}
      <button type="button" className="mk-add" onClick={() => setList([...list, { name: '', count: 1, hp: null }])}>+ Foe</button>
    </div>
  );
}

function Waves({ waves, onSet, foes }: { waves: Wave[]; onSet: (l: Wave[], undoable?: string) => void; foes: (w: Wave, onSet: (lines: string[], undoable?: string) => void) => ReactNode }) {
  const text = (l: Wave[]) => l.map(waveLine).filter(Boolean).join('\n');
  const [list, setList] = useKept(waves, (a, b) => text(a) === text(b));
  const set = (next: Wave[], undoable?: string) => (setList(next), onSet(next, undoable));
  const change = (i: number, c: Partial<Wave>, undoable?: string) => set(list.map((w, k) => (k === i ? { ...w, ...c } : w)), undoable);
  return (
    <>
      {list.map((w, i) => (
        <div key={i} className="mk-ability">
          <div className="mk-ability-head">
            <input className="mk-name" value={w.when} placeholder="Round 3, or when the gate falls" aria-label="When they come" autoFocus={!w.when && !w.foes.length} onChange={(e) => change(i, { when: e.target.value })} />
            <Order what={w.when || 'this'} first={i === 0} last={i === list.length - 1} onMove={(by) => { const next = [...list]; [next[i], next[i + by]] = [next[i + by], next[i]]; set(next); }} onRemove={() => set(list.filter((_, k) => k !== i), 'Removed it.')} />
          </div>
          {foes(w, (lines, undoable) => change(i, { foes: lines }, undoable))}
        </div>
      ))}
      <button type="button" className="mk-add" onClick={() => setList([...list, { when: '', foes: [] }])}>+ Group</button>
    </>
  );
}

function Clocks({ clocks, onSet }: { clocks: Clock[]; onSet: (l: Clock[], undoable?: string) => void }) {
  const text = (l: Clock[]) => l.map(clockLine).filter(Boolean).join('\n');
  const [list, setList] = useKept(clocks, (a, b) => text(a) === text(b));
  const set = (next: Clock[], undoable?: string) => (setList(next), onSet(next, undoable));
  const change = (i: number, c: Partial<Clock>) => set(list.map((x, k) => (k === i ? { ...x, ...c } : x)));
  return (
    <div className="mk-foes">
      {list.map((c, i) => (
        <div key={i} className="mk-foe clock">
          <input className="mk-name" value={c.name} placeholder="The gate holds, the fire spreads" aria-label="What is running out" autoFocus={!c.name} onChange={(e) => change(i, { name: e.target.value })} />
          <label>Steps <input type="number" min={1} max={12} value={c.max} onChange={(e) => e.target.value !== '' && change(i, { max: Math.max(1, Math.min(12, Math.round(Number(e.target.value)))), done: 0 })} /></label>
          <button type="button" className="quiet" aria-label={`Remove ${c.name || 'this'}`} title="Remove" onClick={() => set(list.filter((_, k) => k !== i), `Removed ${c.name || 'it'}.`)}>×</button>
        </div>
      ))}
      <button type="button" className="mk-add" onClick={() => setList([...list, { name: '', done: 0, max: 4 }])}>+ Clock</button>
    </div>
  );
}
