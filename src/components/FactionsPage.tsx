import { useState } from 'react';
import { noteHref } from '../api';
import { factionsAtWork, setAgenda, TRACKS } from '../../shared/factions';
import type { NoteMeta } from '../../shared/types';
import { editNote, Face, type TableProps } from './tableParts';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** What every faction is after, moved on between sessions. New session preps list what changed. */
export function FactionsPage(props: TableProps) {
  const { active, idle } = factionsAtWork(props.notes);
  return (
    <div className="tb-page">
      <header className="tb-head">
        <h1>What’s going on</h1>
        <button type="button" onClick={() => props.onNew({ type: 'organization' })}>+ New faction</button>
        <a className="button" href="#/graph">Who’s tied to whom</a>
      </header>
      <p className="muted">Between sessions, say what each faction did and move it along. What changed is written into your next session prep. Players never see any of this.</p>
      {active.length > 0 && <ul className="fc-list">{active.map((n) => <Card key={n.path} n={n} {...props} />)}</ul>}
      {!active.length && <p>No faction has a goal yet.{idle.length ? ' Give one to any of these to start.' : ''}</p>}
      {!active.length && !idle.length && <p className="muted">A faction is a note with <code>type: organization</code>, <code>faction</code>, <code>guild</code> or <code>house</code>.</p>}
      {idle.length > 0 && (
        <section className="fc-idle">
          <h2>No goal yet</h2>
          <ul>{idle.map((n) => <Idle key={n.path} n={n} onError={props.onError} />)}</ul>
        </section>
      )}
    </div>
  );
}

const save = (n: NoteMeta, change: Parameters<typeof setAgenda>[1], onError: (m: string) => void) =>
  editNote(n.path, (raw) => setAgenda(raw, change)).then(() => true, (e: Error) => (onError(`Could not change ${n.title}: ${e.message}`), false));

function Card({ n, ctx, onError }: { n: NoteMeta } & TableProps) {
  const a = n.agenda!;
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const change = async (c: Parameters<typeof setAgenda>[1]) => {
    setBusy(true);
    const ok = await save(n, c, onError);
    setBusy(false);
    return ok;
  };
  const move = async (by: number) => {
    const what = text.trim() || (by > 0 ? 'Got closer to their goal' : 'Were set back');
    if (await change({ done: a.done + by, move: what, day: today() })) setText('');
  };
  const reached = a.done >= a.size;
  const ties = (ctx.relations?.get(n.path) ?? []).filter((r) => (r.kind === 'ally' || r.kind === 'enemy') && ctx.lookup(r.path));
  const shown = [...a.moves].reverse().slice(0, all ? undefined : 3);
  return (
    <li className={`fc-card${reached ? ' reached' : ''}`}>
      <header>
        <Face name={n.title} img={ctx.fileUrl(n.arms ?? n.image)} />
        <div>
          <a href={noteHref(n.path)}>{n.title}</a>
          {editing === null ? (
            <button type="button" className="fc-goal" title="Change the goal" onClick={() => setEditing(a.goal)}>{a.goal}</button>
          ) : (
            <form onSubmit={(e) => (e.preventDefault(), void change({ goal: editing }).then((ok) => ok && setEditing(null)))}>
              <input autoFocus aria-label="Goal" value={editing} onChange={(e) => setEditing(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} />
              <button type="submit">Save</button>
            </form>
          )}
        </div>
      </header>
      <div className="fc-track">
        <span role="group" aria-label={`Progress: ${a.done} of ${a.size}`}>
          {Array.from({ length: a.size }, (_, i) => (
            <button key={i} type="button" disabled={busy} className={i < a.done ? 'on' : ''} aria-label={`${i + 1} of ${a.size}`} title={`Set to ${i + 1 === a.done ? i : i + 1} of ${a.size}`} onClick={() => void change({ done: i + 1 === a.done ? i : i + 1 })} />
          ))}
        </span>
        <select aria-label="Steps to the goal" value={a.size} onChange={(e) => void change({ size: Number(e.target.value) })}>
          {[...new Set([...TRACKS, a.size])].sort((x, y) => x - y).map((s) => <option key={s} value={s}>{s} steps</option>)}
        </select>
      </div>
      {reached ? (
        <p className="fc-done">
          They have what they wanted.{' '}
          <button type="button" disabled={busy} onClick={() => void change({ goal: '', done: 0, move: `Reached their goal: ${a.goal}`, day: today() })}>Choose what’s next</button>
        </p>
      ) : (
        <form className="fc-move" onSubmit={(e) => (e.preventDefault(), void move(1))}>
          <input value={text} aria-label={`What did ${n.title} do?`} placeholder="What did they do?" onChange={(e) => setText(e.target.value)} />
          <button type="submit" disabled={busy} title="One step closer">+1</button>
          <button type="button" disabled={busy} title="Two steps closer" onClick={() => void move(2)}>+2</button>
          <button type="button" disabled={busy || !a.done} title="One step back" onClick={() => void move(-1)}>−1</button>
          <button type="button" className="quiet" disabled={busy || !text.trim()} title="Write it down without moving the track" onClick={() => void change({ move: text, day: today() }).then((ok) => ok && setText(''))}>Note</button>
        </form>
      )}
      {shown.length > 0 && <ul className="fc-moves">{shown.map((m, i) => <li key={i}>{m}</li>)}</ul>}
      {a.moves.length > 3 && <button type="button" className="quiet" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `${a.moves.length - 3} earlier`}</button>}
      <footer>
        {ties.map((r) => <a key={r.kind + r.path} className={r.kind} href={noteHref(r.path)}>{r.kind === 'ally' ? 'Ally' : 'Enemy'}: {ctx.lookup(r.path)!.title}</a>)}
        <a href={`#/graph/${encodeURIComponent(n.path)}`}>In the web</a>
      </footer>
    </li>
  );
}

function Idle({ n, onError }: { n: NoteMeta; onError: (m: string) => void }) {
  const [goal, setGoal] = useState('');
  return (
    <li>
      <a href={noteHref(n.path)}>{n.title}</a>
      <form onSubmit={(e) => (e.preventDefault(), goal.trim() && void save(n, { goal }, onError))}>
        <input value={goal} aria-label={`Goal for ${n.title}`} placeholder="What do they want?" onChange={(e) => setGoal(e.target.value)} />
        <button type="submit" disabled={!goal.trim()}>Set goal</button>
      </form>
    </li>
  );
}
