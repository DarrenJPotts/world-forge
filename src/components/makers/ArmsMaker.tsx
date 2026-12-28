import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent, type ReactNode } from 'react';
import { api, armsApi, armsHref, noteHref } from '../../api';
import { startArms, svgUrl } from '../../arms';
import { unsaved } from '../../unsaved';
import {
  BANDS, blazon, chargeAt, creditsOf, CUTS, FINISHES, hardToSee, isMetal, LINES, lookupIn, markId, newArms, newBand, newCharge, paintName, PALETTES, patterned, patternOf, PATTERNS, pictureBox, PLACES, readArms, renderArms, renderDrawing, SHAPES, startPaints, surprise, TINCTURES, withPattern, WAYS,
  type Arms, type Band, type Charge, type LineId, type Lookup, type Mark, type Paint, type PatternSize,
} from '../../../shared/arms';
import { DRAWN, loadBorrowed, type Drawing } from '../../../shared/armsDrawn';
import { setFrontmatterField } from '../../../shared/frontmatter';
import { isArchived, type NoteMeta } from '../../../shared/types';
import { imageLink } from '../ImagePicker';
import { editNote, type TableProps } from '../tableParts';
import { Order } from './fields';
import { noteGroups } from '../../../shared/groups';
import { Options } from '../Options';

type Props = TableProps & { path?: string; onRename: (path: string) => void; onDuplicate: (path: string) => void; onDelete: (path: string) => void };

const stem = (path: string) => path.split('/').pop()!.replace(/\.svg$/i, '');

export function ArmsPage(props: Props) {
  return props.path ? <Open key={props.path} {...props} path={props.path} /> : <Library {...props} />;
}

/** Notes that bear these arms. */
const bearers = (notes: NoteMeta[], path: string, ctx: Props['ctx']) => {
  const url = api.fileUrl(path);
  return notes.filter((n) => n.arms && ctx.fileUrl(n.arms) === url);
};

// ---------------------------------------------------------------------------
// All of them
// ---------------------------------------------------------------------------

function Library(props: Props) {
  const { notes, ctx, files, onError, onUploaded } = props;
  const [list, setList] = useState<{ path: string; mtime: number }[] | null>(null);
  const [whose, setWhose] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();
  useEffect(() => {
    let on = true;
    armsApi.list().then((l) => on && setList(l), (e: Error) => on && (setList([]), onError(`Could not list the coats of arms: ${e.message}`)));
    return () => void (on = false);
    // The list of files changes when one is added, renamed or deleted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);
  const without = useMemo(() => notes.filter((n) => !n.arms && !n.drawing && !isArchived(n.path)).sort((a, b) => a.title.localeCompare(b.title)), [notes]);
  const start = async (e: FormEvent) => {
    e.preventDefault();
    const name = whose.trim();
    if (!name) return;
    const same = notes.filter((n) => n.title.toLowerCase() === name.toLowerCase());
    const has = same.find((n) => n.arms && list?.some((a) => api.fileUrl(a.path) === ctx.fileUrl(n.arms!)));
    setBusy(true);
    try {
      // Someone who already has arms: open those.
      const href = has ? armsHref(list!.find((a) => api.fileUrl(a.path) === ctx.fileUrl(has.arms!))!.path) : await startArms(same.find((n) => !n.arms) ?? `Arms of ${name}`, files);
      await onUploaded();
      window.location.hash = href;
    } catch (err) {
      onError(`Could not start it: ${(err as Error).message}`);
      setBusy(false);
    }
  };
  return (
    <div className="tb-page mk-library">
      <header className="tb-head"><h1>Coats of arms</h1></header>
      <p className="muted">Shields for houses, orders, towns and people. Each is a picture in your vault that you can open here and change.</p>
      <form className="mk-start" onSubmit={start}>
        <label className="mk-line wide">
          <span>Whose arms?</span>
          <input value={whose} list={id} placeholder="A note, or any other name" onChange={(e) => setWhose(e.target.value)} />
          <datalist id={id}>{without.map((n) => <option key={n.path} value={n.title}>{n.type}</option>)}</datalist>
        </label>
        <button type="submit" className="primary" disabled={busy || !whose.trim()}>Make them</button>
      </form>
      {list === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <ul className="ar-shelf">
          {list.map((a) => {
            const of = bearers(notes, a.path, ctx);
            return (
              <li key={a.path}>
                <a href={armsHref(a.path)}>
                  <img src={api.fileUrl(a.path)} alt="" loading="lazy" />
                  <span>{stem(a.path)}</span>
                </a>
                {of.length > 0 && !of.some((n) => stem(a.path).toLowerCase().includes(n.title.toLowerCase())) && <small>{of.map((n) => n.title).join(', ')}</small>}
                <button type="button" className="quiet" onClick={() => props.onDuplicate(a.path)} aria-label={`Duplicate ${stem(a.path)}`}>Duplicate</button>
              </li>
            );
          })}
        </ul>
      )}
      {list?.length === 0 && <p>None yet. Type a house’s name above to make its arms.</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// One, open to change
// ---------------------------------------------------------------------------

interface History {
  past: Arms[];
  now: Arms;
  next: Arms[];
}

function useDesign(path: string, onError: (m: string) => void) {
  const [state, setState] = useState<History | null>(null);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState<Arms | null>(null);
  const base = useRef(0);
  const last = useRef({ at: 0, key: '' });
  const live = useRef({ now: null as Arms | null, saved: null as Arms | null, stuck: false });
  live.current.now = state?.now ?? null;

  useEffect(() => {
    let on = true;
    (async () => {
      const [svg, list] = await Promise.all([armsApi.read(path), armsApi.list()]);
      if (!on) return;
      const arms = readArms(svg);
      if (!arms) return setProblem('This picture wasn’t made with the coat of arms maker, so it can’t be changed here.');
      base.current = list.find((a) => a.path === path)?.mtime ?? 0;
      live.current.saved = arms;
      setSaved(arms);
      setState({ past: [], now: arms, next: [] });
    })().catch((e: Error) => on && setProblem(`Could not open it: ${e.message}`));
    return () => void (on = false);
  }, [path]);

  const write = useCallback(async () => {
    const { now, saved: old, stuck } = live.current;
    if (!now || now === old || stuck) return;
    try {
      base.current = (await armsApi.save(path, now, base.current)).mtime;
      live.current.saved = now;
      setSaved(now);
    } catch (e) {
      // Another window has it: stop here, so neither undoes the other.
      if (/another window/.test((e as Error).message)) live.current.stuck = true;
      onError(`Could not save the arms: ${(e as Error).message}${live.current.stuck ? '. Open them again to go on from there.' : ''}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  const queue = useRef(Promise.resolve());
  const save = useCallback(() => (queue.current = queue.current.then(write)), [write]);
  const dirty = !!state && state.now !== saved;
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(save, 700);
    return () => clearTimeout(t);
  }, [state, dirty, save]);
  useEffect(() => {
    unsaved.flush = save;
    unsaved.dirty = () => !!live.current.now && live.current.now !== live.current.saved && !live.current.stuck;
    return () => {
      void save();
      unsaved.flush = null;
      unsaved.dirty = () => false;
    };
  }, [save]);

  /** `key`: one slider or drag is one step to undo, however many small changes it makes. */
  const change = useCallback((f: (a: Arms) => Arms, key = '') => {
    const t = Date.now();
    const same = key !== '' && last.current.key === key && t - last.current.at < 1200;
    last.current = { at: t, key };
    setState((s) => (s ? { past: same ? s.past : [...s.past.slice(-80), s.now], now: f(s.now), next: [] } : s));
  }, []);
  const undo = useCallback(() => (last.current.key = '', setState((s) => (s?.past.length ? { past: s.past.slice(0, -1), now: s.past[s.past.length - 1], next: [s.now, ...s.next] } : s))), []);
  const redo = useCallback(() => (last.current.key = '', setState((s) => (s?.next.length ? { past: [...s.past, s.now], now: s.next[0], next: s.next.slice(1) } : s))), []);
  return { state, problem, dirty, change, undo, redo };
}

type Change = (f: (a: Arms) => Arms, key?: string) => void;

function Open(props: Props & { path: string }) {
  const { path, notes, ctx, files, onError, onUploaded } = props;
  const { state, problem, dirty, change, undo, redo } = useDesign(path, onError);
  const [borrowed, setBorrowed] = useState<Drawing[] | null>(null);
  const [show, setShow] = useState<'form' | 'page'>('form');
  const [picked, setPicked] = useState<string | null>(null);
  const [done, setDone] = useState('');
  useEffect(() => void loadBorrowed().then(setBorrowed, (e: Error) => (setBorrowed([]), onError(`Could not load the drawings: ${e.message}`))), []); // eslint-disable-line react-hooks/exhaustive-deps
  const lookup = useMemo(() => lookupIn(borrowed ?? []), [borrowed]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!(e.ctrlKey || e.metaKey) || el.closest('input:not([type=range], [type=color], [type=checkbox]), textarea, dialog')) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) undo();
      else if (k === 'y' || (k === 'z' && e.shiftKey)) redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(''), 4000);
    return () => clearTimeout(t);
  }, [done]);

  const arms = state?.now;
  const svg = useMemo(() => (arms && borrowed ? renderArms(arms, lookup, { design: false }) : ''), [arms, borrowed, lookup]);
  if (problem) return <div className="empty">{problem} <a href={armsHref()}>All coats of arms</a></div>;
  if (!arms || !borrowed) return <div className="empty">Loading…</div>;

  const of = bearers(notes, path, ctx);
  const mark = (id: string, f: (m: any) => Mark, key?: string) => change((a) => ({ ...a, marks: a.marks.map((m) => (m.id === id ? f(m) : m)) }), key && `${id}:${key}`);
  const pick = (id: string) => {
    setPicked(id);
    setShow('form');
    requestAnimationFrame(() => document.getElementById(`mark-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const add = (m: Mark) => (change((a) => ({ ...a, marks: [...a.marks, m] })), pick(m.id));
  const picture = async (how: 'save' | 'copy') => {
    try {
      const png = toPng(renderArms(arms, lookup, { design: false }), pictureBox(arms));
      if (how === 'copy') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        return setDone('Picture copied');
      }
      const url = URL.createObjectURL(await png);
      const a = Object.assign(document.createElement('a'), { href: url, download: `${stem(path)}.png` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      onError(`Could not ${how} the picture: ${(e as Error).message}`);
    }
  };
  const give = async (title: string) => {
    const n = notes.find((x) => x.path === title);
    if (!n) return;
    try {
      await editNote(n.path, (raw) => setFrontmatterField(raw, 'arms', imageLink(path, files)));
      await onUploaded();
    } catch (e) {
      onError(`Could not change ${n.title}: ${(e as Error).message}`);
    }
  };
  const words = blazon(arms, lookup);
  const hint = hardToSee(arms, lookup);
  const credits = creditsOf(arms, lookup);

  return (
    <div className={`tb-page mk-open ar-open show-${show}`}>
      <header className="tb-head">
        <h1>{stem(path)}</h1>
        <button type="button" onClick={() => props.onRename(path)}>Rename</button>
        <button type="button" onClick={() => props.onDuplicate(path)} title="Make another shield, starting from this one">Duplicate</button>
        <button type="button" disabled={!state.past.length} onClick={undo} title="Undo (Ctrl+Z)">Undo</button>
        <button type="button" disabled={!state.next.length} onClick={redo} title="Redo (Ctrl+Y)">Redo</button>
        <span className="muted small" role="status">{done || (dirty ? 'Saving…' : 'Saved')}</span>
        <button type="button" className="mk-switch" onClick={() => setShow(show === 'form' ? 'page' : 'form')}>{show === 'form' ? 'See the shield' : 'Back to the form'}</button>
      </header>
      <div className="mk-split">
        <div className="mk-form">
          <Ground arms={arms} change={change} drawings={borrowed} lookup={lookup} />
          <section className="mk-section">
            <div className="mk-section-head"><h2>On the shield</h2></div>
            {!arms.marks.length && <p className="muted">Nothing yet. Charges are the figures on a shield: a lion, a tower, three stars. Bands are the broad stripes and borders.</p>}
            <ol className="ar-marks">
              {arms.marks.map((m, i) => (
                <li key={m.id} id={`mark-${m.id}`} className={picked === m.id ? 'open' : ''}>
                  <div className="ar-mark-head">
                    <button type="button" className="ar-mark-name" aria-expanded={picked === m.id} onClick={() => setPicked(picked === m.id ? null : m.id)}>
                      <MarkIcon mark={m} arms={arms} lookup={lookup} />
                      <span>{markName(m, lookup)} <small>{markDetail(m)}</small></span>
                    </button>
                    <button type="button" className="quiet" title="Make another like this" onClick={() => add({ ...m, id: markId() })}>Copy</button>
                    <Order
                      what={markName(m, lookup)}
                      first={i === 0}
                      last={i === arms.marks.length - 1}
                      onMove={(by) => change((a) => { const l = [...a.marks]; const [x] = l.splice(i, 1); l.splice(i + by, 0, x); return { ...a, marks: l }; })}
                      onRemove={() => change((a) => ({ ...a, marks: a.marks.filter((x) => x.id !== m.id) }))}
                    />
                  </div>
                  {picked === m.id && (m.kind === 'band' ? <BandForm m={m} arms={arms} set={(f, k) => mark(m.id, f, k)} drawings={borrowed} lookup={lookup} /> : <ChargeForm m={m} arms={arms} set={(f, k) => mark(m.id, f, k)} drawings={borrowed} lookup={lookup} />)}
                </li>
              ))}
            </ol>
            {arms.marks.length > 1 && <p className="muted small">Later ones are drawn over earlier ones.</p>}
            <div className="mk-adds">
              <DrawingPick label="+ Add a charge" drawings={borrowed} palette={arms.palette} onPick={(d) => add(newCharge(d.id, startPaints(d, clear(arms, half(arms))), half(arms)))} />
              <BandPick arms={arms} onPick={(b) => add(newBand(b, clear(arms)))} />
              <OwnPicture onPick={(art) => add({ ...newCharge('own'), art })} onError={onError} />
            </div>
          </section>
          <Extras arms={arms} change={change} drawings={borrowed} lookup={lookup} />
          <section className="mk-section">
            <div className="mk-section-head"><h2>Who bears them</h2></div>
            <p>{of.length ? of.map((n, i) => <span key={n.path}>{i > 0 && ', '}<a href={noteHref(n.path)}>{n.title}</a></span>) : <span className="muted">Nobody yet.</span>}</p>
            <label className="mk-line ar-give">
              <span>Give them to</span>
              <select value="" onChange={(e) => void give(e.target.value)}>
                <option value="">Choose a note…</option>
                <Options groups={noteGroups(notes.filter((n) => !n.drawing && !of.includes(n) && !isArchived(n.path)))} of={(n) => ({ value: n.path, name: `${n.title}${n.arms ? ' (replaces theirs)' : ''}` })} />
              </select>
            </label>
          </section>
        </div>
        <div className="mk-view ar-view">
          <Shield arms={arms} svg={svg} picked={picked} onPick={pick} change={change} />
          <p className="ar-words">{words}</p>
          {hint && <p className="ar-hint">{hint}</p>}
          <div className="ar-buttons">
            <button type="button" onClick={() => change((a) => surprise(a, [...DRAWN.filter((d) => d.group === 'Detailed'), ...borrowed]))}>Surprise me</button>
            <button type="button" onClick={() => void picture('save')}>Save as PNG</button>
            <button type="button" onClick={() => void picture('copy')}>Copy picture</button>
            <button type="button" className="quiet" onClick={() => props.onDelete(path)}>Delete</button>
          </div>
          {credits && <p className="muted small ar-credits">{capital(credits)}</p>}
        </div>
      </div>
    </div>
  );
}

/** Gold on a colour, a colour on gold or silver. */
const clear = (arms: Arms, place = 'field'): Paint => {
  const { cut } = arms.field;
  const paints = place === 'right' ? [arms.field.paints[1]] : place === 'left' ? [arms.field.paints[0]] : arms.field.paints;
  return isMetal(paints[0]) && (cut === 'plain' || isMetal(paints[1] ?? paints[0])) ? 'gules' : [paints[0], patternOf(paints[0])?.base].includes('or') ? 'argent' : 'or';
};

/** On a shield split down the middle, the half that is still empty. */
const half = (arms: Arms): string => {
  if (arms.field.cut !== 'pale') return 'field';
  const used = (place: string) => arms.marks.some((m) => m.kind === 'charge' && m.place === place);
  return !used('left') ? 'left' : !used('right') ? 'right' : 'field';
};

/** The big shield. Charges can be dragged about on it. */
function Shield({ arms, svg, picked, onPick, change }: { arms: Arms; svg: string; picked: string | null; onPick: (id: string) => void; change: Change }) {
  const img = useRef<HTMLImageElement>(null);
  const drag = useRef<{ id: string; x: number; y: number; from: Charge; moved: boolean; frame: number } | null>(null);
  const [over, setOver] = useState(false);
  const at = (e: PointerEvent): [number, number] => {
    const r = img.current!.getBoundingClientRect(), b = pictureBox(arms);
    return [b.x + ((e.clientX - r.left) / r.width) * b.w, b.y + ((e.clientY - r.top) / r.height) * b.h];
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const [x, y] = at(e);
    const c = chargeAt(arms, x, y);
    if (!c) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: c.id, x, y, from: c, moved: false, frame: 0 };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    const [x, y] = at(e);
    if (!d) return setOver(!!chargeAt(arms, x, y));
    if (!d.moved && Math.hypot(x - d.x, y - d.y) < 5) return;
    d.moved = true;
    cancelAnimationFrame(d.frame);
    const step = (v: number, max: number) => Math.max(-max, Math.min(max, Math.round(v)));
    d.frame = requestAnimationFrame(() => change((a) => ({ ...a, marks: a.marks.map((m) => (m.id === d.id && m.kind === 'charge' ? { ...m, x: step(d.from.x + (x - d.x) / 6, 60), y: step(d.from.y + (y - d.y) / 6, 70) } : m)) }), `${d.id}:drag:${d.x}`));
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d && (!d.moved || picked !== d.id)) onPick(d.id);
  };
  return (
    <div className="ar-shield">
      <img ref={img} src={svgUrl(svg)} alt="The coat of arms" draggable={false} style={{ cursor: over ? 'grab' : undefined }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => (drag.current = null)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// The shield itself
// ---------------------------------------------------------------------------

/** A small shield in the design's own colours. */
const Mini = memo(function Mini({ arms, lookup }: { arms: Arms; lookup?: Lookup }) {
  return <img src={svgUrl(renderArms(arms, lookup ?? lookupIn(), { design: false }))} alt="" draggable={false} />;
});
const bare = (a: Arms): Arms => ({ v: 1, shape: a.shape, palette: a.palette, finish: 'smooth', field: { ...a.field, strewn: undefined }, marks: [] });

function Tiles<T extends string>({ label, items, value, onPick }: { label: string; items: { id: T; name: string; arms: Arms }[]; value: T; onPick: (id: T) => void }) {
  return (
    <div className="ar-tiles" role="group" aria-label={label}>
      {items.map((i) => (
        <button key={i.id} type="button" className={i.id === value ? 'active' : ''} aria-pressed={i.id === value} title={i.name} aria-label={i.name} onClick={() => onPick(i.id)}><Mini arms={i.arms} /></button>
      ))}
    </div>
  );
}

function Ground({ arms, change, drawings, lookup }: { arms: Arms; change: Change; drawings: Drawing[]; lookup: Lookup }) {
  const { field } = arms;
  const cut = CUTS.find((c) => c.id === field.cut)!;
  const set = (f: Partial<Arms['field']>, key?: string) => change((a) => ({ ...a, field: { ...a.field, ...f } }), key);
  const paint = (i: number, p: Paint) => change((a) => ({ ...a, field: { ...a.field, paints: Array.from({ length: Math.max(cut.paints, a.field.paints.length) }, (_, k) => (k === i ? p : a.field.paints[k] ?? 'argent')) } }), `field:${i}`);
  // Enough colours for the way it is cut, all different: silver beside a colour, blue beside gold or silver.
  const filled = (count: number, from = field.paints): Paint[] => {
    const out = from.slice(0, count);
    for (const p of isMetal(out[0]) ? ['azure', 'gules', 'argent', 'or', 'sable'] : ['argent', 'gules', 'azure', 'or', 'sable']) if (out.length < count && !out.includes(p)) out.push(p);
    return out;
  };
  const plain = bare(arms);
  const cuts = useMemo(() => CUTS.map((c) => ({ id: c.id, name: c.name, arms: { ...plain, field: { cut: c.id, paints: filled(4, [...new Set(field.paints)]), line: 'straight' as LineId, count: c.count?.[0] ?? 6 } } })), [arms.shape, arms.palette, field.paints.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const shapes = useMemo(() => SHAPES.map((s) => ({ id: s.id, name: s.name, arms: { ...plain, shape: s.id } })), [arms.palette, field]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = cut.paints === 1 ? ['Colour'] : cut.paints === 4 ? ['Top left', 'Top right', 'Bottom left', 'Bottom right'] : cut.id === 'pale' ? ['Left', 'Right'] : cut.id === 'fess' ? ['Top', 'Bottom'] : cut.id === 'tierced' ? ['Left', 'Middle', 'Right'] : cut.id === 'tierced-fess' ? ['Top', 'Middle', 'Bottom'] : ['First colour', 'Second colour'];
  return (
    <>
      <section>
        <div className="mk-section-head"><h2>The field</h2></div>
        <Tiles label="How it is divided" items={cuts} value={field.cut} onPick={(id) => { const c = CUTS.find((x) => x.id === id)!; set({ cut: id, paints: filled(Math.max(c.paints, field.paints.length)), count: c.count ? (c.count.includes(field.count) ? field.count : c.count[0]) : 6 }); }} />
        <div className="ar-row">
          {names.map((n, i) => <PaintPick key={i} label={n} value={field.paints[i] ?? 'argent'} palette={arms.palette} onPick={(p) => paint(i, p)} />)}
          {cut.paints === 2 && <button type="button" onClick={() => set({ paints: [field.paints[1], field.paints[0], ...field.paints.slice(2)] })}>Swap</button>}
          {cut.lines && <LinePick value={field.line} onPick={(line) => set({ line })} />}
          {cut.count && <Choose label="Pieces" value={String(field.count)} items={[...cut.count].sort((a, b) => a - b).map((c) => ({ id: String(c), name: String(c) }))} onPick={(c) => set({ count: Number(c) })} />}
        </div>
        <div className="ar-row">
          {field.strewn ? (
            <>
              <DrawingPick label={`Strewn with ${lookup(field.strewn.charge)?.many ?? 'small charges'}`} drawings={drawings} palette={arms.palette} onPick={(d) => set({ strewn: { charge: d.id, paints: startPaints(d, field.strewn!.paints[0]) } })} />
              <PaintPick label="Their colour" value={field.strewn.paints[0]} palette={arms.palette} onPick={(p) => set({ strewn: { ...field.strewn!, paints: [p, ...field.strewn!.paints.slice(1)] } }, 'strewn')} />
              <button type="button" className="quiet" onClick={() => set({ strewn: undefined })}>Take them off</button>
            </>
          ) : (
            <DrawingPick label="Strew it with small charges" drawings={drawings} palette={arms.palette} onPick={(d) => set({ strewn: { charge: d.id, paints: startPaints(d, clear(arms)) } })} />
          )}
        </div>
      </section>
      <section className="mk-section">
        <div className="mk-section-head"><h2>Shape and finish</h2></div>
        <Tiles label="Shape" items={shapes} value={arms.shape} onPick={(shape) => change((a) => ({ ...a, shape }))} />
        <div className="ar-row">
          <Segments label="Finish" items={FINISHES} value={arms.finish} onPick={(finish) => change((a) => ({ ...a, finish }))} />
          <Segments label="Colours" items={PALETTES} value={arms.palette} onPick={(palette) => change((a) => ({ ...a, palette }))} />
        </div>
      </section>
    </>
  );
}

function Extras({ arms, change, drawings, lookup }: { arms: Arms; change: Change; drawings: Drawing[]; lookup: Lookup }) {
  const { above } = arms;
  return (
    <section className="mk-section">
      <div className="mk-section-head"><h2>Around the shield</h2></div>
      <div className="ar-row">
        <DrawingPick label={above ? `Above it: ${lookup(above.charge)?.name ?? 'a crest'}` : 'Put something above it'} drawings={drawings} palette={arms.palette} onPick={(d) => change((a) => ({ ...a, above: { charge: d.id, paints: startPaints(d, a.above?.paints[0] ?? 'or') } }))} />
        {above && <Paints parts={lookup(above.charge)?.parts ?? ['Colour']} paints={above.paints} palette={arms.palette} onChange={(paints, i) => change((a) => ({ ...a, above: { ...a.above!, paints } }), `above:${i}`)} />}
        {above && <button type="button" className="quiet" onClick={() => change((a) => ({ ...a, above: undefined }))}>Take it off</button>}
      </div>
      <label className="mk-line"><span>Motto, on a scroll below</span><input value={arms.motto ?? ''} maxLength={120} placeholder="None" onChange={(e) => change((a) => ({ ...a, motto: e.target.value }), 'motto')} /></label>
    </section>
  );
}

// ---------------------------------------------------------------------------
// What is on it
// ---------------------------------------------------------------------------

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const bandOf = (m: Band) => BANDS.find((b) => b.id === m.band)!;
const markName = (m: Mark, lookup: Lookup) => (m.kind === 'band' ? bandOf(m).name : m.charge === 'own' ? 'Your own picture' : capital((m.count > 1 ? lookup(m.charge)?.many : lookup(m.charge)?.name) ?? 'A drawing that’s missing'));
const markDetail = (m: Mark) => (m.kind === 'band' ? [m.count > 1 ? `${m.count} of them` : '', paintName(m.paint, true)] : [m.count > 1 ? String(m.count) : '', m.place === 'field' ? '' : PLACES.find((p) => p.id === m.place)!.name]).filter(Boolean).join(', ');

function MarkIcon({ mark, arms, lookup }: { mark: Mark; arms: Arms; lookup: Lookup }) {
  const src = useMemo(() => {
    if (mark.kind === 'band') return svgUrl(renderArms({ ...bare(arms), marks: [mark] }, lookup, { design: false }));
    if (mark.art) return mark.art;
    const d = lookup(mark.charge);
    return d ? svgUrl(renderDrawing(d, mark.paints.map((p) => (p === 'counter' ? 'argent' : p)), arms.palette)) : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mark, arms.shape, arms.palette, arms.field, lookup]);
  return src ? <img src={src} alt="" draggable={false} /> : null;
}

function BandForm({ m, arms, set, drawings, lookup }: { m: Band; arms: Arms; set: (f: (m: Band) => Mark, key?: string) => void; drawings: Drawing[]; lookup: Lookup }) {
  const b = bandOf(m);
  const on = m.on;
  return (
    <div className="ar-mark-form">
      <div className="ar-row">
        <PaintPick label="Colour" value={m.paint} palette={arms.palette} onPick={(paint) => set((x) => ({ ...x, paint }), 'paint')} />
        {b.lines && <LinePick value={m.line} onPick={(line) => set((x) => ({ ...x, line }))} />}
        {b.many && <Choose label="How many" value={String(m.count)} items={['1', '2', '3', '4', '5'].map((c) => ({ id: c, name: c }))} onPick={(c) => set((x) => ({ ...x, count: Number(c) }))} />}
        <Slide label="Thickness" value={m.size} min={0.4} max={1.8} step={0.05} onChange={(size) => set((x) => ({ ...x, size }), 'size')} />
      </div>
      {!!b.holds && m.count === 1 && (
        <div className="ar-row">
          <DrawingPick label={on ? `On it: ${lookup(on.charge)?.[on.count > 1 ? 'many' : 'name'] ?? 'a charge'}` : 'Put charges on it'} drawings={drawings} palette={arms.palette} onPick={(d) => set((x) => ({ ...x, on: { charge: d.id, paints: startPaints(d, x.on?.paints[0] ?? (['or', 'argent'].includes(x.paint) ? arms.field.paints[0] : 'or')), count: x.on?.count ?? Math.min(3, b.holds!) } }))} />
          {on && <Paints parts={lookup(on.charge)?.parts ?? ['Colour']} paints={on.paints} palette={arms.palette} onChange={(paints, i) => set((x) => ({ ...x, on: { ...x.on!, paints } }), `on:${i}`)} />}
          {on && b.holds > 1 && <Choose label="How many" value={String(on.count)} items={Array.from({ length: b.holds }, (_, i) => ({ id: String(i + 1), name: String(i + 1) }))} onPick={(c) => set((x) => ({ ...x, on: { ...x.on!, count: Number(c) } }))} />}
          {on && <button type="button" className="quiet" onClick={() => set(({ on: _, ...x }) => x)}>Take them off</button>}
        </div>
      )}
    </div>
  );
}

function ChargeForm({ m, arms, set, drawings, lookup }: { m: Charge; arms: Arms; set: (f: (m: Charge) => Mark, key?: string) => void; drawings: Drawing[]; lookup: Lookup }) {
  const d = lookup(m.charge);
  const moved = m.x !== 0 || m.y !== 0 || m.turn !== 0 || m.size !== 1;
  return (
    <div className="ar-mark-form">
      <div className="ar-row">
        <DrawingPick label="Change it" drawings={drawings} palette={arms.palette} onPick={(x) => set((c) => ({ ...c, charge: x.id, paints: startPaints(x, c.paints[0]), art: undefined }))} />
        {!m.art && <Paints parts={d?.parts ?? ['Colour']} paints={m.paints} palette={arms.palette} counter={arms.field.cut !== 'plain'} onChange={(paints, i) => set((c) => ({ ...c, paints }), `paint:${i}`)} />}
      </div>
      <div className="ar-row">
        <Choose label="Where" value={m.place} items={PLACES} onPick={(place) => set((c) => ({ ...c, place, x: 0, y: 0 }))} />
        <Choose label="How many" value={String(m.count)} items={Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1), name: String(i + 1) }))} onPick={(c) => set((x) => ({ ...x, count: Number(c) }))} />
        {m.count > 1 && <Choose label="Set out" value={m.way} items={WAYS} onPick={(way) => set((c) => ({ ...c, way }))} />}
        <label className="mk-check"><input type="checkbox" checked={m.flip} onChange={(e) => set((c) => ({ ...c, flip: e.target.checked }))} /> Facing the other way</label>
      </div>
      <div className="ar-row">
        <Slide label="Size" value={m.size} min={0.1} max={2} step={0.05} onChange={(size) => set((c) => ({ ...c, size }), 'size')} />
        <Slide label="Turned" value={m.turn} min={-180} max={180} step={5} onChange={(turn) => set((c) => ({ ...c, turn }), 'turn')} />
        <Slide label="Left or right" value={m.x} min={-60} max={60} step={1} onChange={(x) => set((c) => ({ ...c, x }), 'x')} />
        <Slide label="Up or down" value={m.y} min={-70} max={70} step={1} onChange={(y) => set((c) => ({ ...c, y }), 'y')} />
        {moved && <button type="button" className="quiet" onClick={() => set((c) => ({ ...c, x: 0, y: 0, turn: 0, size: 1 }))}>Put it back</button>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small parts
// ---------------------------------------------------------------------------

function Choose({ label, value, items, onPick }: { label: string; value: string; items: readonly { id: string; name: string }[]; onPick: (id: string) => void }) {
  return <label className="mk-line ar-choose"><span>{label}</span><select value={value} onChange={(e) => onPick(e.target.value)}>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>;
}
const LinePick = ({ value, onPick }: { value: LineId; onPick: (l: LineId) => void }) => <Choose label="Its edge" value={value} items={LINES} onPick={(l) => onPick(l as LineId)} />;

function Segments({ label, items, value, onPick }: { label: string; items: readonly { id: string; name: string }[]; value: string; onPick: (id: string) => void }) {
  return (
    <div className="mk-line">
      <span>{label}</span>
      <div className="segmented" role="group" aria-label={label}>{items.map((i) => <button key={i.id} type="button" className={i.id === value ? 'active' : ''} aria-pressed={i.id === value} onClick={() => onPick(i.id)}>{i.name}</button>)}</div>
    </div>
  );
}

function Slide({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return <label className="mk-line ar-slide"><span>{label}</span><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} /></label>;
}

/** Opens a panel under its button; closes on Escape, or a press anywhere else. */
function Pop({ button, className, children }: { button: (open: boolean, toggle: () => void) => ReactNode; className: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), setOpen(false), ref.current?.querySelector('button')?.focus());
    // Kept inside the form's width.
    const panel = ref.current?.querySelector<HTMLElement>('.ar-pop');
    const form = ref.current?.closest('.mk-form');
    if (panel && form) {
      const box = form.getBoundingClientRect();
      const past = panel.getBoundingClientRect().right - box.right + 24;
      if (past > 0) panel.style.left = `${-Math.min(past, ref.current!.getBoundingClientRect().left - box.left - 8)}px`;
    }
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key, true);
    return () => (document.removeEventListener('pointerdown', away), document.removeEventListener('keydown', key, true));
  }, [open]);
  return (
    <div className="ar-pop-box" ref={ref}>
      {button(open, () => setOpen(!open))}
      {open && <div className={`ar-pop ${className}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

const SWATCHES = new Map<string, string>();
/** How a paint looks: its colour, or a scrap of its pattern. */
function swatch(paint: Paint, palette: string, zoom = 170): CSSProperties {
  if (paint === 'counter') return { background: 'linear-gradient(135deg, #ddd 50%, #333 50%)' };
  const p = PALETTES.find((x) => x.id === palette)!;
  const flat = paint.startsWith('#') ? paint : palette === 'ink' ? undefined : p.colours[paint];
  if (flat) return { background: flat };
  const key = `${palette}:${paint}`;
  // Dragging about in the colour chooser passes through hundreds.
  if (SWATCHES.size > 600) SWATCHES.clear();
  if (!SWATCHES.has(key)) SWATCHES.set(key, svgUrl(renderArms({ ...newArms(), shape: 'banner', palette, finish: 'smooth', field: { cut: 'plain', paints: [paint], line: 'straight', count: 6 } }, lookupIn(), { design: false })));
  return { background: `url("${SWATCHES.get(key)}") center / ${zoom}%` };
}

function PaintPick({ label, value, palette, onPick, counter }: { label: string; value: Paint; palette: string; onPick: (p: Paint) => void; counter?: boolean }) {
  return (
    <Pop
      className="ar-paints"
      button={(open, toggle) => (
        <button type="button" className="ar-paint" aria-expanded={open} aria-label={`${label}: ${paintName(value, true)}`} onClick={toggle}>
          <i style={swatch(value, palette)} /><span><small>{label}</small>{paintName(value, true)}</span>
        </button>
      )}
    >
      {(close) => <PaintPanel value={value} palette={palette} counter={counter} onPick={onPick} close={close} />}
    </Pop>
  );
}

const COLOURS = TINCTURES.filter((t) => t.kind !== 'fur').map((t) => t.id);
const SIZES: { id: PatternSize; name: string }[] = [{ id: 's', name: 'Small' }, { id: 'm', name: 'Medium' }, { id: 'l', name: 'Large' }];

/** A colour, with or without a pattern on it. With one, the colours below are for whichever of its two is chosen. */
function PaintPanel({ value, palette, counter, onPick, close }: { value: Paint; palette: string; counter?: boolean; onPick: (p: Paint) => void; close: () => void }) {
  const [part, setPart] = useState<'base' | 'mark'>('mark');
  const had = patternOf(value);
  const now = had ? had[part] : value;
  const pick = (c: Paint) => onPick(had ? patterned({ ...had, [part]: c }) : c);
  return (
    <>
      <div className="ar-patterns" role="group" aria-label="Pattern">
        <button type="button" className={had ? '' : 'active'} aria-pressed={!had} title="No pattern" aria-label="No pattern" onClick={() => had && onPick(had.base)}><i style={swatch(had?.base ?? value, palette)} /></button>
        {PATTERNS.map((p) => {
          const on = had?.pattern === p.id;
          return <button key={p.id} type="button" className={on ? 'active' : ''} aria-pressed={on} title={p.name} aria-label={p.name} onClick={() => (onPick(withPattern(value, p.id)), !had && setPart('mark'))}><i style={swatch(withPattern(value, p.id), palette, 260)} /></button>;
        })}
      </div>
      {had && (
        <div className="ar-two">
          {(['base', 'mark'] as const).map((k) => (
            <button key={k} type="button" className={k === part ? 'active' : ''} aria-pressed={k === part} onClick={() => setPart(k)}><i style={swatch(had[k], palette)} /><span><small>{k === 'base' ? 'Behind' : 'Pattern'}</small>{paintName(had[k], true)}</span></button>
          ))}
          <button type="button" onClick={() => onPick(patterned({ ...had, base: had.mark, mark: had.base }))}>Swap</button>
          <div className="segmented" role="group" aria-label="Size of the pattern">{SIZES.map((s) => <button key={s.id} type="button" className={s.id === had.size ? 'active' : ''} aria-pressed={s.id === had.size} onClick={() => onPick(patterned({ ...had, size: s.id }))}>{s.name}</button>)}</div>
        </div>
      )}
      {COLOURS.map((c) => <button key={c} type="button" className={c === now ? 'active' : ''} aria-pressed={c === now} onClick={() => (pick(c), !had && close())}><i style={swatch(c, palette)} />{paintName(c, true)}</button>)}
      {counter && <button type="button" className={value === 'counter' ? 'wide active' : 'wide'} onClick={() => (onPick('counter'), close())}><i style={swatch('counter', palette)} />{paintName('counter', true)}</button>}
      <label><input type="color" value={PALETTES.find((x) => x.id === palette)!.colours[now] ?? (now.startsWith('#') ? now : '#888888')} onChange={(e) => pick(e.target.value)} /> Your own colour</label>
    </>
  );
}

/** A charge's colours. Parts in the same colour as the first change with it. */
function Paints({ parts, paints, palette, counter, onChange }: { parts: string[]; paints: Paint[]; palette: string; counter?: boolean; onChange: (paints: Paint[], i: number) => void }) {
  return <>{parts.map((p, i) => <PaintPick key={i} label={parts.length === 1 ? 'Colour' : p} value={paints[i] ?? paints[0]} palette={palette} counter={counter && i === 0} onPick={(v) => onChange(parts.map((_, k) => (k === i || (i === 0 && (paints[k] ?? paints[0]) === paints[0]) ? v : paints[k] ?? paints[0])), i)} />)}</>;
}

function BandPick({ arms, onPick }: { arms: Arms; onPick: (id: string) => void }) {
  return (
    <Pop className="ar-bands" button={(open, toggle) => <button type="button" aria-expanded={open} onClick={toggle}>+ Add a band</button>}>
      {(close) => BANDS.map((b) => <button key={b.id} type="button" onClick={() => (onPick(b.id), close())}><Mini arms={{ ...bare(arms), marks: [{ ...newBand(b.id, clear(arms)), id: b.id }] }} />{b.name}</button>)}
    </Pop>
  );
}

const DrawingTile = memo(function DrawingTile({ d, palette, onPick }: { d: Drawing; palette: string; onPick: (d: Drawing) => void }) {
  const src = useMemo(() => svgUrl(renderDrawing(d, startPaints(d, palette === 'ink' ? 'argent' : d.layers.length > 1 && /tower|castle|church|bridge/.test(`${d.id} ${d.name}`) ? 'stone' : d.credit && /^(Leaves|Leaf|Needles)$/.test(d.parts[0]) ? 'vert' : 'argent'), palette)), [d, palette]);
  return <button type="button" title={capital(d.name)} aria-label={capital(d.name)} onClick={() => onPick(d)}><img src={src} alt="" loading="lazy" draggable={false} /></button>;
});

/** Every drawing, by kind, with a search. */
function DrawingPick({ label, drawings, palette, onPick }: { label: string; drawings: Drawing[]; palette: string; onPick: (d: Drawing) => void }) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    ref.current?.showModal();
    ref.current?.querySelector('input')?.focus();
  }, [open]);
  const groups = useMemo(() => {
    const q = find.trim().toLowerCase();
    const out = new Map<string, Drawing[]>();
    if (open) for (const d of [...DRAWN, ...drawings]) if (!q || `${d.name} ${d.many} ${d.group}`.toLowerCase().includes(q)) out.set(d.group, [...(out.get(d.group) ?? []), d]);
    return [...out];
  }, [open, find, drawings]);
  const close = () => (setOpen(false), setFind(''));
  const pick = useRef(onPick);
  pick.current = onPick;
  const choose = useCallback((d: Drawing) => (pick.current(d), setOpen(false), setFind('')), []);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <dialog ref={ref} className="dialog image-picker ar-drawings" aria-label="Choose a drawing" onClose={close} onClick={(e) => e.target === e.currentTarget && close()}>
          <div className="picker-body">
            <div className="picker-head"><h2>Choose a drawing</h2><button type="button" className="link-button" onClick={close}>Close</button></div>
            <input className="search" type="search" placeholder="Find: lion, tower, star…" aria-label="Find a drawing" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && find.trim() && groups.length > 0 && (e.preventDefault(), choose(groups[0][1][0]))} />
            <div className="ar-groups">
              {groups.map(([g, list]) => <section key={g}><h3>{g}</h3><div>{list.map((d) => <DrawingTile key={d.id} d={d} palette={palette} onPick={choose} />)}</div></section>)}
              {!groups.length && <p className="muted">No drawing is called that. You can add a picture of your own instead.</p>}
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}

const picture = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That picture could not be read')); i.src = src; });

/** A picture of your own to put on the shield, kept inside the design at a sensible size. */
function OwnPicture({ onPick, onError }: { onPick: (art: string) => void; onError: (m: string) => void }) {
  const take = async (file: File) => {
    const url = URL.createObjectURL(file);
    try {
      const img = await picture(url);
      const w = img.naturalWidth || 512, h = img.naturalHeight || 512, k = 512 / Math.max(w, h);
      const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
      canvas.getContext('2d')!.drawImage(img, (512 - w * k) / 2, (512 - h * k) / 2, w * k, h * k);
      onPick(canvas.toDataURL('image/png'));
    } catch (e) {
      onError((e as Error).message);
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  return (
    <label className="ar-own" title="One with a see-through background looks best">
      + Add your own picture
      <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void take(f); }} />
    </label>
  );
}

async function toPng(svg: string, box: { w: number; h: number }): Promise<Blob> {
  const img = await picture(svgUrl(svg));
  const canvas = Object.assign(document.createElement('canvas'), { width: box.w * 2, height: box.h * 2 });
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('The picture came out empty'))), 'image/png'));
}
