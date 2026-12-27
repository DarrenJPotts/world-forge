import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { api, boardHref, noteHref } from '../api';
import {
  addNode, bounds, boardName, canvasText, curve, edgeCurve, facingSides, fileOf, freeSpot, movedWith, moveNodes, newId, overlaps, parseCanvas, removeIds, sidePoint, snap,
  type Canvas, type CanvasNode, type Side,
} from '../../shared/canvas';
import { iconFor } from '../../shared/icons';
import { renderArticlePage } from '../../shared/layout';
import { renderMarkdown } from '../../shared/markdown';
import { IMAGE_FILE_RE } from '../../shared/frontmatter';
import { createResolver } from '../../shared/resolver';
import { typeSingular, type NoteMeta } from '../../shared/types';
import { dragsFile, pictureIn } from '../uploadPicture';
import type { TableProps } from './tableParts';

const COLORS: Record<string, [name: string, css: string]> = { '1': ['Red', '#d9534f'], '2': ['Orange', '#d98a3d'], '3': ['Yellow', '#d6b93c'], '4': ['Green', '#5fae6e'], '5': ['Cyan', '#4fa9b8'], '6': ['Purple', '#9a78cf'] };
const colorOf = (c: unknown) => (typeof c !== 'string' ? null : COLORS[c]?.[1] ?? (/^#[0-9a-f]{3,8}$/i.test(c) ? c : null));
const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];
interface ViewAt { x: number; y: number; s: number }
type Drag =
  | { kind: 'pan'; x: number; y: number; from: ViewAt }
  | { kind: 'move'; x: number; y: number; ids: Set<string>; start: Canvas }
  | { kind: 'resize'; x: number; y: number; id: string; start: Canvas }
  | { kind: 'box'; x: number; y: number; keep: Set<string> }
  | { kind: 'join'; from: string; side: Side };

const linkSafe = (url: string | undefined) => (url && /^https?:\/\//i.test(url) ? url : null);

/** A board to lay notes, words and pictures out on, saved as an Obsidian canvas. */
export function Whiteboard(props: TableProps & { path: string; onRename: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const { path, notes, files, ctx } = props;
  const [board, setBoard] = useState<Canvas | null>(null);
  const [failed, setFailed] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [view, setView] = useState<ViewAt>({ x: 0, y: 0, s: 1 });
  const [marquee, setMarquee] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [joining, setJoining] = useState<{ from: string; side: Side; to: [number, number] } | null>(null);
  const [adding, setAdding] = useState('');
  const [state, setState] = useState<'saved' | 'saving' | 'conflict'>('saved');
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const live = useRef({ board, view, picked });
  live.current = { board, view, picked };
  const file = useRef({ mtime: 0, prefix: '', saved: '', dirty: false, busy: false });
  const past = useRef<{ undo: Canvas[]; redo: Canvas[] }>({ undo: [], redo: [] });
  const resolver = useMemo(() => createResolver(notes, files), [notes, files]);
  const byPath = useMemo(() => new Map(notes.map((n) => [n.path, n])), [notes]);
  const { onError } = props;

  // ---- Loading and saving ----
  const fit = useCallback((c: Canvas) => {
    const el = stage.current;
    const b = bounds(c.nodes);
    if (!el || !b) return setView({ x: (el?.clientWidth ?? 800) / 2, y: (el?.clientHeight ?? 600) / 2, s: 1 });
    const s = Math.min(1, Math.max(0.1, Math.min((el.clientWidth - 80) / b.width, (el.clientHeight - 80) / b.height)));
    setView({ s, x: el.clientWidth / 2 - (b.x + b.width / 2) * s, y: el.clientHeight / 2 - (b.y + b.height / 2) * s });
  }, []);
  const load = useCallback(
    async (first: boolean) => {
      try {
        const r = await api.board(path);
        if (!first && r.text === file.current.saved) return void (file.current.mtime = r.mtime);
        const c = parseCanvas(r.text);
        file.current = { ...file.current, mtime: r.mtime, prefix: r.prefix, saved: r.text, dirty: false };
        past.current = { undo: [], redo: [] };
        setBoard(c);
        setState('saved');
        if (first) fit(c);
      } catch (e) {
        setFailed((e as Error).message);
      }
    },
    [path, fit],
  );
  useEffect(() => void load(true), [load]);
  const save = useCallback(
    async (leaving = false) => {
      const f = file.current;
      const c = live.current.board;
      if (!f.dirty || !c || (f.busy && !leaving)) return;
      const text = canvasText(c);
      f.dirty = false;
      if (text === f.saved) return setState('saved');
      f.busy = true;
      try {
        f.mtime = (await api.saveBoard(path, text, f.mtime, leaving)).mtime;
        f.saved = text;
        setState(f.dirty ? 'saving' : 'saved');
      } catch (e) {
        f.dirty = true;
        if (/another program/.test((e as Error).message)) setState('conflict');
        else onError(`Could not save the whiteboard: ${(e as Error).message}`);
      } finally {
        f.busy = false;
      }
    },
    [path, onError],
  );
  useEffect(() => {
    if (state !== 'saving') return;
    const t = setTimeout(() => void save(), 600);
    return () => clearTimeout(t);
  }, [board, state, save]);
  useEffect(() => {
    const leave = () => void save(true);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [save]);
  // Obsidian (or another window) changed the file.
  useEffect(() => {
    const onFiles = (e: Event) => {
      const paths = (e as CustomEvent<string[] | null>).detail;
      if (paths && !paths.some((p) => p.toLowerCase() === path.toLowerCase())) return;
      if (!file.current.dirty && !file.current.busy && !drag.current) void load(false);
    };
    window.addEventListener('wf-files', onFiles);
    return () => window.removeEventListener('wf-files', onFiles);
  }, [load, path]);

  // ---- Changing ----
  const put = useCallback((next: Canvas) => {
    live.current.board = next;
    file.current.dirty = true;
    setBoard(next);
    setState((s) => (s === 'conflict' ? s : 'saving'));
  }, []);
  const remember = useCallback((was: Canvas) => {
    past.current = { undo: [...past.current.undo.slice(-99), was], redo: [] };
  }, []);
  const change = useCallback(
    (f: (c: Canvas) => Canvas) => {
      const was = live.current.board;
      if (!was) return;
      const next = f(was);
      if (next === was) return;
      remember(was);
      put(next);
    },
    [put, remember],
  );
  const step = (back: boolean) => {
    const p = past.current;
    const [from, to] = back ? [p.undo, p.redo] : [p.redo, p.undo];
    const next = from.pop();
    if (!next || !live.current.board) return;
    to.push(live.current.board);
    setPicked(new Set());
    put(next);
  };
  const patch = useCallback((id: string, o: Partial<CanvasNode>) => change((c) => ({ ...c, nodes: c.nodes.map((n) => (n.id === id ? { ...n, ...o } : n)) })), [change]);

  const toBoard = (clientX: number, clientY: number): [number, number] => {
    const r = stage.current!.getBoundingClientRect();
    const v = live.current.view;
    return [(clientX - r.left - v.x) / v.s, (clientY - r.top - v.y) / v.s];
  };
  const middle = (): [number, number] => {
    const r = stage.current!.getBoundingClientRect();
    return toBoard(r.left + r.width / 2, r.top + r.height / 2);
  };
  const add = (n: Partial<CanvasNode> & Pick<CanvasNode, 'type' | 'width' | 'height'>, at?: [number, number], edit = false) => {
    const c = live.current.board;
    if (!c) return;
    const [x, y] = at ?? middle();
    const box = freeSpot(c, { x: x - n.width / 2, y: y - n.height / 2, width: n.width, height: n.height });
    const node = { id: newId(), ...n, x: box.x, y: box.y } as CanvasNode;
    change((b) => addNode(b, node));
    setPicked(new Set([node.id]));
    if (edit) setEditing(node.id);
    return node.id;
  };
  const addNote = (p: string, at?: [number, number]) => add({ type: 'file', file: file.current.prefix + p, width: 260, height: 140 }, at);
  const addPicture = async (f: File, at?: [number, number]) => {
    try {
      const [saved, shape] = await Promise.all([api.upload(f, path), createImageBitmap(f).then((b) => b.height / b.width, () => 0.75)]);
      await props.onUploaded();
      add({ type: 'file', file: file.current.prefix + saved, width: 300, height: Math.min(600, Math.max(60, snap(300 * shape))) }, at);
    } catch (e) {
      onError(`Could not add the picture: ${(e as Error).message}`);
    }
  };
  const byTitle = useMemo(() => new Map(notes.filter((n) => !n.drawing).map((n) => [n.title.toLowerCase(), n])), [notes]);

  const zoom = (by: number, at?: [number, number]) => {
    const r = stage.current!.getBoundingClientRect();
    const [cx, cy] = at ?? [r.width / 2, r.height / 2];
    setView((v) => {
      const s = Math.min(3, Math.max(0.1, v.s * by));
      return { s, x: cx - ((cx - v.x) / v.s) * s, y: cy - ((cy - v.y) / v.s) * s };
    });
  };
  // Wheel: up and down, or with Ctrl (or a pinch) closer and further. Not passive, so the page itself stays put.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const scroller = (e.target as HTMLElement).closest<HTMLElement>('.wb-node.picked .wb-scroll');
      if (!e.ctrlKey && !e.metaKey && scroller && scroller.scrollHeight > scroller.clientHeight) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), [e.clientX - r.left, e.clientY - r.top]);
      else setView((v) => ({ ...v, x: v.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey && !e.deltaX ? 0 : e.deltaY) }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [!board]);

  // ---- Pointer ----
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement;
    const c = live.current.board;
    if (!c || el.closest('input, textarea, .wb-tools')) return;
    if (e.button === 1) e.preventDefault();
    else if (e.button !== 0) return;
    if (el.closest('a[href]')) return;
    const start = { x: e.clientX, y: e.clientY };
    const node = el.closest<HTMLElement>('[data-node]')?.dataset.node;
    const edge = el.closest<SVGElement>('[data-edge]')?.dataset.edge;
    const side = el.closest<HTMLElement>('[data-side]')?.dataset.side as Side | undefined;
    stage.current!.setPointerCapture(e.pointerId);
    if (editing) setEditing(null);
    if (e.button === 1) drag.current = { kind: 'pan', ...start, from: view };
    else if (node && side && !(e.shiftKey || e.ctrlKey || e.metaKey)) {
      drag.current = { kind: 'join', from: node, side };
      setJoining({ from: node, side, to: toBoard(e.clientX, e.clientY) });
    } else if (node && el.closest('.wb-resize')) drag.current = { kind: 'resize', ...start, id: node, start: c };
    else if (node) {
      let ids = picked;
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        ids = new Set(picked);
        if (!ids.delete(node)) ids.add(node);
      } else if (!picked.has(node)) ids = new Set([node]);
      setPicked(ids);
      drag.current = { kind: 'move', ...start, ids: movedWith(c, ids), start: c };
    } else if (edge) setPicked(new Set([edge]));
    else if (e.shiftKey) drag.current = { kind: 'box', ...start, keep: picked };
    else {
      setPicked(new Set());
      drag.current = { kind: 'pan', ...start, from: view };
    }
    stage.current!.focus({ preventScroll: true });
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'join') return setJoining({ from: d.from, side: d.side, to: toBoard(e.clientX, e.clientY) });
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (d.kind === 'pan') setView({ ...d.from, x: d.from.x + dx, y: d.from.y + dy });
    else if (d.kind === 'move') {
      const next = moveNodes(d.start, d.ids, snap(dx / view.s), snap(dy / view.s));
      if (next !== d.start || live.current.board !== d.start) put(next);
    } else if (d.kind === 'resize') {
      const w = snap(dx / view.s);
      const h = snap(dy / view.s);
      if (w || h || live.current.board !== d.start) put({ ...d.start, nodes: d.start.nodes.map((n) => (n.id === d.id ? { ...n, width: Math.max(60, n.width + w), height: Math.max(40, n.height + h) } : n)) });
    } else {
      const [x1, y1] = toBoard(Math.min(d.x, e.clientX), Math.min(d.y, e.clientY));
      const box = { x: x1, y: y1, width: Math.abs(dx) / view.s, height: Math.abs(dy) / view.s };
      setMarquee(box);
      setPicked(new Set([...d.keep, ...live.current.board!.nodes.filter((n) => overlaps(n, box)).map((n) => n.id)]));
    }
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setMarquee(null);
    setJoining(null);
    if (!d) return;
    if ((d.kind === 'move' || d.kind === 'resize') && live.current.board !== d.start) remember(d.start);
    if (d.kind !== 'join') return;
    // The pointer is captured, so ask the page what is under it.
    const to = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-node]')?.dataset.node;
    const c = live.current.board!;
    if (to === d.from) setPicked(new Set([to]));
    else if (to) join(d.from, to, d.side);
    else if (!to && document.elementFromPoint(e.clientX, e.clientY)?.closest('.wb-stage')) {
      const [x, y] = toBoard(e.clientX, e.clientY);
      const from = c.nodes.find((n) => n.id === d.from)!;
      const id = newId();
      const node: CanvasNode = { id, type: 'text', text: '', width: 240, height: 80, x: snap(x - 120), y: snap(y - 40) };
      change((b) => ({ ...addNode(b, node), edges: [...b.edges, { id: newId(), fromNode: d.from, fromSide: d.side, toNode: id, toSide: facingSides(from, node)[1] }] }));
      setPicked(new Set([id]));
      setEditing(id);
    }
  };
  const join = (a: string, b: string, side?: Side) =>
    change((c) => {
      const from = c.nodes.find((n) => n.id === a);
      const to = c.nodes.find((n) => n.id === b);
      if (!from || !to || c.edges.some((e) => e.fromNode === a && e.toNode === b)) return c;
      const [s, t] = facingSides(from, to);
      return { ...c, edges: [...c.edges, { id: newId(), fromNode: a, fromSide: side ?? s, toNode: b, toSide: t }] };
    });

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea, select')) return;
    const c = live.current.board;
    if (!c) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const arrow = { arrowleft: [-20, 0], arrowright: [20, 0], arrowup: [0, -20], arrowdown: [0, 20] }[k];
    if ((k === 'delete' || k === 'backspace') && picked.size) (change((b) => removeIds(b, picked)), setPicked(new Set()));
    else if (ctrl && k === 'z') step(!e.shiftKey);
    else if (ctrl && k === 'y') step(false);
    else if (ctrl && k === 'a') setPicked(new Set(c.nodes.map((n) => n.id)));
    else if (arrow && picked.size) change((b) => moveNodes(b, movedWith(b, picked), arrow[0], arrow[1]));
    else if (arrow) setView((v) => ({ ...v, x: v.x - arrow[0] * 3, y: v.y - arrow[1] * 3 }));
    else if (k === 'enter' && picked.size === 1) edit([...picked][0]);
    else if (k === 'escape') setPicked(new Set());
    else return;
    e.preventDefault();
  };
  const edit = (id: string) => {
    const n = live.current.board?.nodes.find((x) => x.id === id);
    if (n?.type === 'file') {
      const p = fileOf(n.file ?? '', resolver);
      if (p && /\.md$/i.test(p)) window.location.hash = noteHref(p);
      else if (p && /\.canvas$/i.test(p)) window.location.hash = boardHref(p);
    } else setEditing(id);
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    // The board holds the pointer while it is down, so ask the page what was really clicked.
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    if (!el || el.closest('input, textarea, .wb-tools, a')) return;
    const id = el.closest<HTMLElement>('[data-node]')?.dataset.node ?? el.closest<SVGElement>('[data-edge]')?.dataset.edge;
    if (id) return edit(id);
    add({ type: 'text', text: '', width: 240, height: 100 }, toBoard(e.clientX, e.clientY), true);
  };
  const noteIn = (d: DataTransfer) => {
    const m = /#\/note\/([^\s#]+)/.exec(d.getData('text/uri-list') || d.getData('text/plain'));
    return m ? decodeURIComponent(m[1]) : null;
  };
  const takes = (e: DragEvent) => dragsFile(e.dataTransfer) || e.dataTransfer.types.includes('text/uri-list');
  const onDrop = (e: DragEvent) => {
    if (!takes(e)) return;
    e.preventDefault();
    const at = toBoard(e.clientX, e.clientY);
    const p = noteIn(e.dataTransfer);
    const picture = pictureIn(e.dataTransfer);
    if (p && byPath.has(p)) addNote(p, at);
    else if (picture) void addPicture(picture, at);
    else {
      const url = linkSafe(e.dataTransfer.getData('text/uri-list').split('\n')[0].trim());
      if (url) add({ type: 'link', url, width: 300, height: 80 }, at);
    }
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!stage.current?.contains(document.activeElement) || (e.target as HTMLElement).closest?.('input, textarea')) return;
      const picture = pictureIn(e.clipboardData);
      const text = e.clipboardData?.getData('text/plain').trim();
      if (picture) void addPicture(picture);
      else if (text) add(linkSafe(text) && !/\s/.test(text) ? { type: 'link', url: text, width: 300, height: 80 } : { type: 'text', text, width: 260, height: Math.min(400, 60 + 24 * Math.ceil(text.length / 34)) });
      else return;
      e.preventDefault();
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  if (failed) return <div className="empty">{failed}</div>;
  const nodes = new Map(board?.nodes.map((n) => [n.id, n]));
  const chosen = [...picked].map((id) => nodes.get(id)).filter((n): n is CanvasNode => !!n);
  const setColor = (color: string | undefined) =>
    change((c) => {
      const paint = <T extends { id: string; color?: string }>(x: T): T => {
        if (!picked.has(x.id)) return x;
        const { color: _old, ...rest } = x;
        return (color ? { ...rest, color } : rest) as T;
      };
      return { ...c, nodes: c.nodes.map(paint), edges: c.edges.map(paint) };
    });
  const from = joining && nodes.get(joining.from);

  return (
    <div className="wb">
      <header className="tb-head wb-tools">
        <button type="button" className="tb-link wb-name" title="Rename or move this board" onClick={() => void save().then(props.onRename)}>{boardName(path)}</button>
        <button type="button" onClick={() => add({ type: 'text', text: '', width: 240, height: 100 }, undefined, true)}>+ Card</button>
        <form className="tb-add" onSubmit={(e) => { e.preventDefault(); const n = byTitle.get(adding.trim().toLowerCase()); if (n) (addNote(n.path), setAdding('')); }}>
          <input list="wb-notes" value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add a note…" aria-label="Add a note" />
          <datalist id="wb-notes">{[...byTitle.values()].map((n) => <option key={n.path} value={n.title} />)}</datalist>
          <button type="submit" disabled={!byTitle.has(adding.trim().toLowerCase())}>Add</button>
        </form>
        <button
          type="button"
          title={chosen.length ? 'Put a frame around the chosen cards' : 'Add a frame: what is inside moves with it'}
          onClick={() => {
            const b = bounds(chosen);
            if (!b) return void add({ type: 'group', label: 'Frame', width: 460, height: 300 }, undefined, true);
            const node: CanvasNode = { id: newId(), type: 'group', label: 'Frame', x: b.x - 20, y: b.y - 20, width: b.width + 40, height: b.height + 40 };
            change((c) => addNode(c, node));
            setPicked(new Set([node.id]));
            setEditing(node.id);
          }}
        >
          + Frame
        </button>
        {picked.size > 0 && (
          <span className="wb-picked">
            {chosen.length === 2 && <button type="button" onClick={() => join(chosen[0].id, chosen[1].id)}>Join</button>}
            <span className="wb-colors" role="group" aria-label="Colour">
              <button type="button" title="No colour" aria-label="No colour" onClick={() => setColor(undefined)} />
              {Object.entries(COLORS).map(([k, [name, css]]) => <button key={k} type="button" title={name} aria-label={name} style={{ background: css }} onClick={() => setColor(k)} />)}
            </span>
            <button type="button" onClick={() => (change((c) => removeIds(c, picked)), setPicked(new Set()))}>Remove</button>
          </span>
        )}
        <span className="wb-end">
          <span className="muted small" role="status">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : ''}</span>
          <button type="button" className="quiet" onClick={() => void save().then(props.onDuplicate)}>Duplicate</button>
          <button type="button" className="quiet" onClick={() => void save().then(props.onDelete)}>Delete board…</button>
        </span>
      </header>
      {state === 'conflict' && (
        <div className="notice warn wb-conflict" role="alert">
          This board was changed in another program while you were working on it.
          <button type="button" onClick={() => void load(false)}>Use that version</button>
          <button type="button" onClick={() => void api.board(path).then((r) => { file.current.mtime = r.mtime; file.current.dirty = true; setState('saving'); }, (e) => onError((e as Error).message))}>Keep mine</button>
        </div>
      )}
      <div
        className={`wb-stage${joining ? ' joining' : ''}`}
        ref={stage}
        tabIndex={0}
        role="application"
        aria-label={`Whiteboard ${boardName(path)}. Double-click for a new card, drag from a card's edge to join it to another.`}
        style={{ '--s': view.s, backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${40 * view.s}px ${40 * view.s}px` } as CSSProperties}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onDoubleClick={onDoubleClick}
        onDragOver={(e) => takes(e) && (e.preventDefault(), (e.dataTransfer.dropEffect = dragsFile(e.dataTransfer) ? 'copy' : 'link'))}
        onDrop={onDrop}
      >
        <div className="wb-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
          {board?.nodes.filter((n) => n.type === 'group').map((n) => <NodeBox key={n.id} n={n} picked={picked.has(n.id)} editing={editing === n.id} onPatch={patch} onDone={setEditing}>{null}</NodeBox>)}
          <svg className="wb-edges" aria-hidden="true">
            <defs><marker id="wb-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1L9 5L0 9z" fill="context-stroke" /></marker></defs>
            {board?.edges.map((e) => {
              const a = nodes.get(e.fromNode);
              const b = nodes.get(e.toNode);
              if (!a || !b) return null;
              const { d } = edgeCurve(e, a, b);
              return (
                <g key={e.id} data-edge={e.id} className={picked.has(e.id) ? 'picked' : ''} style={{ stroke: colorOf(e.color) ?? undefined }}>
                  <path className="hit" d={d} />
                  <path className="line" d={d} markerEnd={e.toEnd === 'none' ? undefined : 'url(#wb-arrow)'} markerStart={e.fromEnd === 'arrow' ? 'url(#wb-arrow)' : undefined} />
                </g>
              );
            })}
            {joining && from && <path className="line new" d={curve(sidePoint(from, joining.side), joining.side, joining.to, facingSides(from, { x: joining.to[0], y: joining.to[1], width: 1, height: 1 })[1]).d} markerEnd="url(#wb-arrow)" />}
          </svg>
          {board?.edges.map((e) => {
            const a = nodes.get(e.fromNode);
            const b = nodes.get(e.toNode);
            if (!a || !b || (!e.label && editing !== e.id)) return null;
            const [x, y] = edgeCurve(e, a, b).mid;
            return (
              <div key={e.id} className={`wb-label${picked.has(e.id) ? ' picked' : ''}`} data-edge={e.id} style={{ left: x, top: y }}>
                {editing === e.id ? (
                  <Words value={e.label ?? ''} label="Words on this line" onSave={(label) => { if (label !== (e.label ?? '')) change((c) => ({ ...c, edges: c.edges.map((x2) => { if (x2.id !== e.id) return x2; const { label: _l, ...rest } = x2; return label.trim() ? { ...rest, label: label.trim() } : rest; }) })); }} onDone={() => setEditing(null)} />
                ) : (
                  e.label
                )}
              </div>
            );
          })}
          {board?.nodes.filter((n) => n.type !== 'group').map((n) => (
            <NodeBox key={n.id} n={n} picked={picked.has(n.id)} editing={editing === n.id} onPatch={patch} onDone={setEditing}>
              <NodeBody n={n} ctx={ctx} path={n.type === 'file' ? fileOf(n.file ?? '', resolver) : null} meta={n.type === 'file' ? byPath.get(fileOf(n.file ?? '', resolver) ?? '') ?? null : null} />
            </NodeBox>
          ))}
          {marquee && <div className="wb-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.width, height: marquee.height }} />}
        </div>
        {board && !board.nodes.length && <p className="wb-hint">Double-click anywhere to write a card, or drag notes here from the sidebar.</p>}
      </div>
      <div className="wb-zoom" role="group" aria-label="Zoom">
        <button type="button" onClick={() => zoom(1.25)} aria-label="Closer">+</button>
        <button type="button" onClick={() => zoom(0.8)} aria-label="Further">−</button>
        <button type="button" onClick={() => board && fit(board)} title="Show the whole board">Fit</button>
      </div>
    </div>
  );
}

/** A text box that saves when you leave it; Escape and Ctrl+Enter leave it too. */
function Words(props: { value: string; label: string; long?: boolean; onSave: (v: string) => void; onDone: () => void }) {
  const [text, setText] = useState(props.value);
  const latest = useRef({ text, props });
  latest.current = { text, props };
  useEffect(() => () => latest.current.props.onSave(latest.current.text), []);
  const shared = {
    autoFocus: true,
    value: text,
    'aria-label': props.label,
    onBlur: props.onDone,
    onKeyDown: (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && (!props.long || e.ctrlKey || e.metaKey))) (e.preventDefault(), props.onDone());
    },
  };
  return props.long ? <textarea {...shared} onChange={(e) => setText(e.target.value)} /> : <input {...shared} onChange={(e) => setText(e.target.value)} />;
}

function NodeBox({ n, picked, editing, onPatch, onDone, children }: { n: CanvasNode; picked: boolean; editing: boolean; onPatch: (id: string, o: Partial<CanvasNode>) => void; onDone: (id: string | null) => void; children: React.ReactNode }) {
  const color = colorOf(n.color);
  const key = n.type === 'group' ? 'label' : n.type === 'link' ? 'url' : 'text';
  return (
    <div className={`wb-node ${n.type}${picked ? ' picked' : ''}${color ? ' colored' : ''}`} data-node={n.id} style={{ left: n.x, top: n.y, width: n.width, height: n.height, ...(color ? { '--c': color } : {}) } as CSSProperties}>
      {n.type === 'group' && !editing && n.label && <span className="wb-frame-name">{n.label}</span>}
      {editing ? <Words value={String(n[key] ?? '')} long={key === 'text'} label={key === 'label' ? 'Name of this frame' : key === 'url' ? 'Address' : 'Text of this card'} onSave={(v) => v !== String(n[key] ?? '') && onPatch(n.id, { [key]: v })} onDone={() => onDone(null)} /> : children}
      {SIDES.map((s) => <i key={s} className={`wb-side ${s}`} data-side={s} title="Drag to another card to join them" />)}
      <i className="wb-resize" title="Drag to resize" />
    </div>
  );
}

const NodeBody = memo(function NodeBody({ n, ctx, path, meta }: { n: CanvasNode; ctx: TableProps['ctx']; path: string | null; meta: NoteMeta | null }) {
  const [text, setText] = useState<string | null>(null);
  // A small card says what the note is; a taller one has the note itself.
  const whole = !!meta && !meta.drawing && n.height >= 200;
  useEffect(() => {
    if (!whole || !path) return;
    let stale = false;
    api.read(path).then((t) => stale || setText(t), () => undefined);
    return () => void (stale = true);
  }, [whole, path, meta?.mtime]);
  const html = useMemo(() => {
    if (n.type === 'text') return n.text?.trim() ? renderMarkdown(n.text, { ...ctx.env, sourceLines: false, toggleTasks: false }) : '';
    return whole && meta && text !== null ? renderArticlePage(meta, text, ctx, { player: false, mentions: [] }).html : '';
  }, [n.type, n.text, ctx, whole, meta, text]);
  if (n.type === 'text') return html ? <div className="wb-text wb-scroll wa-body" dangerouslySetInnerHTML={{ __html: html }} /> : <p className="wb-empty">Double-click to write</p>;
  if (n.type === 'link') {
    const url = linkSafe(n.url);
    return <div className="wb-text">{url ? <a href={url} target="_blank" rel="noopener noreferrer">{url.replace(/^https?:\/\/(www\.)?/, '')}</a> : <span className="muted">{n.url || 'Double-click to give an address'}</span>}</div>;
  }
  if (!path) return <p className="wb-empty">Missing: {n.file}</p>;
  if (IMAGE_FILE_RE.test(path)) return <img className="wb-image" src={api.fileUrl(path)} alt={boardName(path)} draggable={false} />;
  if (!meta) return <div className="wb-text"><a href={/\.canvas$/i.test(path) ? boardHref(path) : api.fileUrl(path)} target={/\.canvas$/i.test(path) ? undefined : '_blank'} rel="noopener">{boardName(path)}</a></div>;
  const img = ctx.fileUrl(meta.image);
  return (
    <div className={`wb-note${whole ? ' whole' : ''}`}>
      <header>
        {img ? <img src={img} alt="" draggable={false} /> : <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconFor(meta.type ?? 'lore') }} />}
        <div>
          <strong>{meta.title}</strong>
          {meta.type && <small>{typeSingular(meta.type)}</small>}
        </div>
        <a href={noteHref(path)} title="Open this note" aria-label={`Open ${meta.title}`} draggable={false}>↗</a>
      </header>
      {whole ? <div className="wb-scroll tb-note" dangerouslySetInnerHTML={{ __html: html }} /> : <p>{(meta.summary ?? meta.excerpt ?? '').replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')}</p>}
    </div>
  );
});
