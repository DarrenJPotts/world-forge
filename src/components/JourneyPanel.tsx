import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DANGERS, daysOf, GOINGS, legsOf, plansFor, sayShifts, shiftsFor, unplayed, type Danger, type Going, type LegPlan } from '../../shared/journey';
import { changeLeg, findLeg, legForFoundry, inWords, putLegs, resetLeg, rollInLeg, sayRolled, setLegField, type LegForPrep } from '../../shared/legs';
import { headTitle } from '../../shared/makers';
import { dayPace, PACES, routeLength, sayNumber, travelDays, type JourneyHost } from '../../shared/travel';
import { api, makeHref } from '../api';
import { editJourney, journeyOn, journeys, type SavedJourney } from '../journeys';
import { useShared } from '../table';
import { Names } from './makers/fields';
import { LegScene } from './makers/LegScene';
import { preps } from './makers/SessionMaker';
import { editNote, type TableProps } from './tableParts';

type Props = TableProps & {
  /** Moves the calendar on, or back, and says what it did. */
  onDays: (days: number, line: string | null) => Promise<string>;
};

/** The journeys open under maps on the page. The maps ask for them (shared/travel.ts). */
export function JourneyPanels(props: Props) {
  const [hosts, setHosts] = useState<{ fig: HTMLElement; host: JourneyHost }[]>([]);
  useEffect(() => {
    const onJourney = (e: Event) => {
      const { fig, host } = (e as CustomEvent<{ fig: HTMLElement; host: JourneyHost | null }>).detail;
      setHosts((l) => [...l.filter((h) => h.fig !== fig && h.fig.isConnected), ...(host ? [{ fig, host }] : [])]);
    };
    window.addEventListener('wf-journey', onJourney);
    return () => window.removeEventListener('wf-journey', onJourney);
  }, []);
  return <>{hosts.map(({ host }) => createPortal(<Names.Provider value={props.notes}><JourneyPanel {...props} host={host} /></Names.Provider>, host.el, `${host.map}|${host.key}`))}</>;
}

/** A note read, changed here at once, and saved shortly after. */
function useNote(path: string | undefined, { notes, onUploaded, onError }: TableProps) {
  const [raw, setRaw] = useState<string | null>(null);
  const waiting = useRef<((raw: string) => string)[]>([]);
  const saving = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const later = useRef({ onUploaded, onError });
  later.current = { onUploaded, onError };
  const save = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const todo = waiting.current.splice(0);
    if (!path || !todo.length) return;
    saving.current++;
    void editNote(path, (r) => todo.reduce((t, change) => change(t), r))
      .catch((e: Error) => later.current.onError(`Could not save the leg: ${e.message}`))
      .finally(() => (saving.current--, void later.current.onUploaded()));
  };
  useEffect(() => {
    let live = true;
    const busy = () => !live || waiting.current.length > 0 || saving.current > 0;
    if (path && !busy()) void api.read(path).then((r) => busy() || setRaw(r), () => busy() || setRaw(null));
    if (!path) setRaw(null);
    return () => void (live = false);
  }, [path, notes]);
  useEffect(() => {
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      save();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  const edit = (change: (raw: string) => string) => {
    if (raw === null) return;
    setRaw(change(raw));
    waiting.current.push(change);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 600);
  };
  return { raw, edit };
}

const nameOf = (path: string) => path.split('/').pop()!.replace(/\.md$/i, '');

function JourneyPanel(props: Props & { host: JourneyHost }) {
  const { host, notes } = props;
  const { unit } = host.scale;
  const saved = useShared(journeys);
  const j = journeyOn(saved.list, host.map, host.key);
  const change = (f: (j: SavedJourney) => SavedJourney) => editJourney(host.map, host.key, f);
  const plans = plansFor(j);
  const legs = legsOf(j).map((way, i) => {
    const plan = plans[i];
    const pace = PACES.find((p) => p.id === plan.by) ?? PACES[0];
    const perDay = saved.paces[`${pace.id}|${unit}`] ?? dayPace(pace.miles, unit);
    const distance = routeLength(way.points, host.aspect, host.scale.width);
    const usual = shiftsFor(travelDays(distance, perDay, !!plan.slow));
    return { ...way, plan, pace, perDay, distance, usual, shifts: plan.shifts ?? usual, named: way.from && way.to ? { from: way.from, to: way.to } : null };
  });
  type Leg = (typeof legs)[number];
  const setPlan = (i: number, c: Partial<LegPlan> | ((l: LegPlan) => LegPlan)) => change((x) => ({ ...x, legs: plansFor(x).map((l, n) => (n !== i ? l : typeof c === 'function' ? c(l) : { ...l, ...c })) }));

  const all = useMemo(() => preps(notes), [notes]);
  const prep = j.prep && notes.some((n) => n.path === j.prep) ? j.prep : all[0]?.path;
  const { raw, edit } = useNote(prep, props);
  const sceneOf = (l: Leg) => (raw !== null && l.named ? findLeg(raw, l.named.from, l.named.to) : undefined);
  const forPrep = (list: Leg[]): LegForPrep[] => list.flatMap((l) => (l.named ? [{ ...l.named, distance: `${sayNumber(l.distance)} ${unit}`, shifts: l.shifts, by: l.pace.name, going: l.plan.going, danger: l.plan.danger }] : []));
  const missing = raw === null ? [] : legs.filter((l) => l.named && !sceneOf(l));
  const put = (list: Leg[]) => {
    const add = forPrep(list);
    edit((r) => putLegs(r, add).raw);
    change((x) => ({ ...x, prep }));
  };

  const first = legs.findIndex((l) => l.plan.arrived === undefined);
  const [picked, setPicked] = useState<number | null | undefined>(undefined);
  const open = picked === undefined ? (first < 0 ? null : first) : picked;
  /** What was just done, and how to take it back. */
  const [said, setSaid] = useState<{ text: string; leg?: number; undo?: () => void } | null>(null);
  const [resetting, setResetting] = useState<number[] | null>(null);

  const reset = async (which: number[], back: number) => {
    const before = plans;
    const texts = which.flatMap((i) => {
      const scene = sceneOf(legs[i]);
      return scene ? [{ ...legs[i].named!, text: scene.text }] : [];
    });
    texts.forEach((t) => edit((r) => changeLeg(r, t.from, t.to, resetLeg)));
    change((x) => ({ ...x, legs: plansFor(x).map((l, i) => (which.includes(i) ? unplayed(l) : l)) }));
    setResetting(null);
    setPicked(which.length > 1 ? undefined : which[0]);
    const date = back ? await props.onDays(-back, null).catch((e: Error) => (props.onError(`Could not move the calendar back: ${e.message}`), '')) : '';
    setSaid({
      leg: which.length > 1 ? undefined : which[0],
      text: `${which.length > 1 ? 'The journey is' : 'This leg is'} back at the start. ${date}`.trim(),
      undo: () => {
        change((x) => ({ ...x, legs: plansFor(x).map((l, i) => (which.includes(i) ? before[i] ?? l : l)) }));
        // Only what is as the reset left it: anything written since stays.
        texts.forEach((t) => edit((r) => changeLeg(r, t.from, t.to, (now) => (now.trim() === resetLeg(t.text).trim() ? t.text : now))));
        if (back) void props.onDays(back, null);
      },
    });
  };
  const askReset = (which: number[]) => {
    const days = which.reduce((n, i) => n + (plans[i]?.arrived ?? 0), 0);
    return <Reset key={which.join()} days={days} whole={which.length > 1 || legs.length === 1} onReset={(back) => void reset(which, back ? days : 0)} onCancel={() => setResetting(null)} />;
  };
  const clear = () => {
    const was = j;
    change((x) => ({ ...x, points: [], names: [], legs: [] }));
    host.setAdding(true);
    setPicked(undefined);
    setSaid({ text: 'The route is gone from the map. What you wrote is still in the session prep.', undo: () => change((x) => ({ ...x, points: was.points, names: was.names, legs: was.legs })) });
  };
  const note = (at?: number) => said && said.leg === at && (
    <p className="jp-said" role="status">{said.text} {said.undo && <button type="button" className="quiet" onClick={() => (said.undo!(), setSaid(null))}>Undo</button>}</p>
  );

  const total = legs.reduce((n, l) => n + l.distance, 0);
  const shifts = legs.reduce((n, l) => n + l.shifts, 0);
  const travelled = plans.filter((p) => p.arrived !== undefined).length;
  const begun = plans.some((p) => p.arrived !== undefined);
  // Only the ends can be named: a leg runs from one stop to the next.
  const unnamed = [...new Set([0, j.points.length - 1])].filter((i) => i >= 0 && !j.names[i] && (i === 0 || j.points.length > 1));

  return (
    <div className="tb-page jp">
      <header className="jp-head">
        <div>
          <h3>Journey</h3>
          {legs.length > 0 && <p>{sayNumber(total)} {unit}, {sayShifts(shifts)}{legs.length > 1 && `. ${travelled ? `${travelled} of ${legs.length} legs travelled` : `${legs.length} legs`}`}</p>}
        </div>
        <button type="button" className="quiet jp-close" aria-label="Close the journey" title="Close. It is kept" onClick={host.close}>×</button>
      </header>
      <div className="jp-row">
        {j.points.length > 1 && <button type="button" aria-pressed={host.adding} onClick={() => host.setAdding(!host.adding)}>{host.adding ? 'Done adding stops' : 'Add stops'}</button>}
        {j.points.length > 0 && host.adding && <button type="button" onClick={() => change((x) => ({ ...x, points: x.points.slice(0, -1), names: x.names.slice(0, -1) }))}>Undo last click</button>}
        {begun && <button type="button" onClick={() => (setResetting(legs.map((_, i) => i)), legs.length === 1 && setPicked(0))}>Reset journey…</button>}
        {j.points.length > 0 && <button type="button" className="quiet" onClick={clear}>Remove the route</button>}
      </div>
      {host.adding && <p className="muted">{j.points.length ? 'Click along the way. A pin is a stop where a leg ends; anywhere else is a bend in the road.' : 'Click where they set out.'}</p>}
      {unnamed.map((i) => <NameStop key={`${i}-${j.points.length}`} start={i === 0} onName={(name) => change((x) => ({ ...x, names: x.names.map((n, at) => (at === i ? name : n)) }))} />)}
      {resetting && resetting.length === legs.length && legs.length > 1 && askReset(resetting)}
      {note()}
      {legs.length > 0 && (prep ? (
        <div className="jp-row">
          <label>Written in <select value={prep} onChange={(e) => change((x) => ({ ...x, prep: e.target.value }))}>{all.map((n) => <option key={n.path} value={n.path}>{nameOf(n.path)}</option>)}{!all.some((n) => n.path === prep) && <option value={prep}>{nameOf(prep)}</option>}</select></label>
          {missing.length > 1 && <button type="button" className="primary" onClick={() => put(missing)}>Write up {missing.length} legs</button>}
        </div>
      ) : <p className="muted">Legs are written up in a session prep, and there is none yet. <a href={makeHref('session')}>Make one</a></p>)}
      <ol className="jp-legs">
        {legs.map((l, i) => {
          const scene = sceneOf(l);
          const on = open === i;
          const write = (f: (text: string) => string) => l.named && edit((r) => changeLeg(r, l.named!.from, l.named!.to, f));
          /** What is chosen here is also in the leg as it is written. */
          const choose = (c: Partial<LegPlan>, field: string, value: string) => (setPlan(i, c), scene && write((text) => setLegField(text, field, value)));
          const roll = () => {
            const was = scene!.text;
            const r = rollInLeg(was, l.plan.danger);
            write(() => r.text);
            setSaid({ leg: i, text: sayRolled(r.rolled), undo: () => write((now) => (now.trim() === r.text.trim() ? was : now)) });
          };
          const arrive = async (days: number) => {
            const line = `Travelled ${l.from ? `from ${l.from} ` : ''}${l.to ? `to ${l.to} ` : ''}${l.pace.name[0].toLowerCase()}${l.pace.name.slice(1)}: ${sayNumber(l.distance)} ${unit}, ${days} day${days === 1 ? '' : 's'}`;
            setPlan(i, { arrived: days });
            setPicked(undefined);
            const did = await props.onDays(days, line).catch((e: Error) => (props.onError(`Could not move the calendar on: ${e.message}`), ''));
            setSaid({ text: `They have arrived${l.to ? ` at ${l.to}` : ''}. ${did}`.trim() });
          };
          return (
            <li key={i} className={`jp-leg${l.plan.arrived !== undefined ? ' done' : ''}`}>
              <button type="button" className={`jp-leg-head${on ? ' open' : ''}`} aria-expanded={on} onClick={() => setPicked(on ? null : i)}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
                <strong>{l.from ?? 'Here'} → {l.to ?? 'there'}</strong>
                <span>{sayNumber(l.distance)} {unit}, {sayShifts(l.shifts)}, {DANGERS.find((d) => d.id === l.plan.danger)!.name}{l.plan.arrived !== undefined ? '. Travelled' : ''}</span>
              </button>
              {on && (
                <div className="jp-body">
                  <div className="jp-row">
                    <select aria-label="How they travel" value={l.pace.id} onChange={(e) => choose({ by: e.target.value }, 'Travelling', PACES.find((p) => p.id === e.target.value)!.name)}>{PACES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                    <label><Num label={`${unit} a day`} value={l.perDay} min={0.1} onSet={(n) => n && journeys.set((v) => ({ ...v, paces: { ...v.paces, [`${l.pace.id}|${unit}`]: n } }))} /> {unit} a day</label>
                    <label><Num label="Shifts of travel" value={l.shifts} min={1} onSet={(n) => setPlan(i, { shifts: n && Math.round(n) !== l.usual ? Math.round(n) : undefined })} /> shifts</label>
                    <label>Going <select value={l.plan.going} onChange={(e) => choose({ going: e.target.value as Going }, 'Going', inWords(GOINGS.find((g) => g.id === e.target.value)!))}>{GOINGS.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
                    <label>Danger <select value={l.plan.danger} onChange={(e) => choose({ danger: e.target.value as Danger }, 'Danger', inWords(DANGERS.find((d) => d.id === e.target.value)!))}>{DANGERS.map((d) => <option key={d.id} value={d.id}>{d.name}: {d.about}</option>)}</select></label>
                    <label className="mk-check"><input type="checkbox" checked={!!l.plan.slow} onChange={(e) => setPlan(i, { slow: e.target.checked || undefined })} /> Half speed</label>
                  </div>
                  {resetting?.length === 1 && resetting[0] === i && askReset([i])}
                  {!scene && note(i)}
                  {scene ? (
                    <>
                      <div className="jp-row">
                        <button type="button" onClick={roll}>{/^\*\*rolled event\b/im.test(scene.text) ? 'Roll again' : 'Roll for an event'}</button>
                        <button type="button" title="The whole leg, to paste into Foundry" onClick={() => void navigator.clipboard.writeText(legForFoundry(headTitle(scene.head), scene.text)).then(() => setSaid({ leg: i, text: 'Copied. Paste it into the leg in Foundry.' }), () => props.onError('Could not copy the leg.'))}>Copy for Foundry</button>
                        {(l.plan.arrived !== undefined || resetLeg(scene.text).trim() !== scene.text.trim()) && <button type="button" onClick={() => setResetting([i])}>Reset leg…</button>}
                        <a href={makeHref('session', prep)}>Open the session prep</a>
                      </div>
                      {note(i)}
                      <LegScene
                        {...props}
                        label={headTitle(scene.head)}
                        text={scene.text}
                        without={['Travelling', 'Going', 'Danger']}
                        level={Math.min(6, (/^\s*(#+)/.exec(scene.head)?.[1].length ?? 4) + 1)}
                        onChange={write}
                        onQuest={() => props.onError('Add the scenes of a quest in the session prep itself.')}
                      />
                    </>
                  ) : l.named ? (
                    prep && raw !== null && <div className="jp-row"><button type="button" className="primary" onClick={() => put([l])}>Write up this leg</button><span className="muted">Adds it to {nameOf(prep)}</span></div>
                  ) : <p className="muted">Name both ends to write this leg up.</p>}
                  {l.plan.arrived === undefined && <Arrive key={l.shifts} days={daysOf(l.shifts)} onArrive={(n) => void arrive(n)} />}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A number that counts once it is typed. */
function Num(props: { label: string; value: number; min: number; onSet: (n: number | null) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const done = () => {
    if (typed === null) return;
    const n = Number(typed);
    if (!typed.trim() || n >= props.min) props.onSet(typed.trim() ? n : null);
    setTyped(null);
  };
  return <input type="number" aria-label={props.label} min={props.min} step="any" value={typed ?? props.value} onChange={(e) => setTyped(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && done()} />;
}

function NameStop({ start, onName }: { start: boolean; onName: (name: string) => void }) {
  const [name, setName] = useState('');
  return (
    <form className="jp-row" onSubmit={(e) => (e.preventDefault(), name.trim() && onName(name.trim()))}>
      <label>{start ? 'They set out from' : 'This stop is'} <input value={name} onChange={(e) => setName(e.target.value)} placeholder="A name for it" /></label>
      <button type="submit" disabled={!name.trim()}>Name it</button>
    </form>
  );
}

function Arrive({ days, onArrive }: { days: number; onArrive: (days: number) => void }) {
  const [n, setN] = useState(String(days));
  return (
    <form className="jp-row jp-arrive" onSubmit={(e) => (e.preventDefault(), Number(n) >= 0 && n.trim() && onArrive(Number(n)))}>
      <label>They arrive after <input type="number" min="0" value={n} onChange={(e) => setN(e.target.value)} /> days</label>
      <button type="submit" title="Moves the calendar on, and writes it in the session’s quick notes">Arrive</button>
    </form>
  );
}

function Reset({ days, whole, onReset, onCancel }: { days: number; whole: boolean; onReset: (back: boolean) => void; onCancel: () => void }) {
  const [back, setBack] = useState(true);
  return (
    <div className="jp-reset" role="group" aria-label="Reset">
      <p><strong>Start {whole ? 'the journey' : 'this leg'} over?</strong> Rolled events go, and checklists are unticked. The route and everything you wrote stay.</p>
      {days > 0 && <label className="mk-check"><input type="checkbox" checked={back} onChange={(e) => setBack(e.target.checked)} /> Put the calendar back {days} day{days === 1 ? '' : 's'}</label>}
      <div className="jp-row"><button type="button" className="primary" onClick={() => onReset(back)}>Reset</button><button type="button" onClick={onCancel}>Cancel</button></div>
    </div>
  );
}
