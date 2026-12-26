import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { api, noteHref } from '../api';
import { renderArticlePage } from '../../shared/layout';
import { initInteractive, openDiceTray } from '../../shared/interactive';
import { toggleTask } from '../../shared/markdown';
import { sessionList } from '../../shared/sessions';
import { isArchived, type NoteMeta } from '../../shared/types';
import { planner, useShared, type Board, type BoardPanel, type PanelKind } from '../table';
import { FightPage } from './FightPage';
import { QuestsPage } from './QuestsPage';
import { PartyList, editNote, type TableProps } from './tableParts';

const id = () => Math.random().toString(36).slice(2, 10);
const KINDS: Record<Exclude<PanelKind, 'note'>, { name: string; w: number; h: number }> = {
  party: { name: 'Party', w: 4, h: 9 },
  fight: { name: 'Fight', w: 7, h: 12 },
  quests: { name: 'Quests', w: 4, h: 9 },
  jot: { name: 'Jottings', w: 4, h: 6 },
};
const COLS = 12;
const ROW = 36;

/** A board for a session: its prep, the party, a fight, open quests, somewhere to jot, and the newest map. */
export function boardForSession(notes: NoteMeta[], sessionKey?: string): Board {
  const sessions = sessionList(notes.filter((n) => !isArchived(n.path)));
  const s = sessions.find((x) => x.key === sessionKey) ?? sessions[0];
  const map = notes.filter((n) => n.type === 'map' && !isArchived(n.path)).sort((a, b) => b.mtime - a.mtime)[0];
  const panels: BoardPanel[] = [
    ...(s?.notes[0] ? [{ id: id(), kind: 'note' as const, path: s.notes[0], w: 6, h: 20 }] : []),
    { id: id(), kind: 'party', w: 3, h: 9 },
    { id: id(), kind: 'quests', w: 3, h: 9 },
    { id: id(), kind: 'fight', w: 6, h: 11 },
    ...(map ? [{ id: id(), kind: 'note' as const, path: map.path, w: 8, h: 13 }] : []),
    { id: id(), kind: 'jot', w: 4, h: map ? 13 : 6 },
  ];
  return { id: id(), name: s ? `Session ${s.number}${s.endNumber ? `–${s.endNumber}` : ''}` : 'My board', panels };
}

export function openBoard(board: Board) {
  planner.set((p) => ({ boards: [...p.boards, board], open: board.id }));
}

/** One screen to run a session from: notes, maps, the party, quests and the fight side by side. */
export function PlannerPage(props: TableProps) {
  const state = useShared(planner);
  const board = state.boards.find((b) => b.id === state.open) ?? state.boards[0] ?? null;
  const [adding, setAdding] = useState('');
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const edit = (change: (b: Board) => Board) => planner.set((p) => ({ ...p, boards: p.boards.map((b) => (b.id === board?.id ? change(b) : b)) }));
  const editPanel = (pid: string, change: Partial<BoardPanel>) => edit((b) => ({ ...b, panels: b.panels.map((p) => (p.id === pid ? { ...p, ...change } : p)) }));
  const titles = useMemo(() => new Map(props.notes.filter((n) => !n.drawing).map((n) => [n.title.toLowerCase(), n])), [props.notes]);

  const addNote = () => {
    const n = titles.get(adding.trim().toLowerCase());
    if (!n) return;
    edit((b) => ({ ...b, panels: [...b.panels, { id: id(), kind: 'note', path: n.path, w: n.type === 'map' ? 8 : 4, h: 12 }] }));
    setAdding('');
  };
  const drop = (before: string) => {
    if (drag && drag !== before)
      edit((b) => {
        const moving = b.panels.find((p) => p.id === drag)!;
        const from = b.panels.indexOf(moving);
        const to = b.panels.findIndex((p) => p.id === before);
        const rest = b.panels.filter((p) => p.id !== drag);
        rest.splice(from < to ? to : rest.findIndex((p) => p.id === before), 0, moving);
        return { ...b, panels: rest };
      });
    setDrag(null);
    setOver(null);
  };
  const resize = (p: BoardPanel) => (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY };
    const col = (grid.current!.clientWidth + 10) / COLS;
    const move = (ev: globalThis.PointerEvent) =>
      editPanel(p.id, {
        w: Math.max(2, Math.min(COLS, Math.round(p.w + (ev.clientX - start.x) / col))),
        h: Math.max(4, Math.min(40, Math.round(p.h + (ev.clientY - start.y) / (ROW + 10)))),
      });
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };

  if (!board)
    return (
      <div className="tb-page">
        <header className="tb-head"><h1>Planner</h1></header>
        <p className="muted">A board holds everything for a session on one screen: your prep, the party, quests, a fight, maps and any other notes.</p>
        <button type="button" className="primary" onClick={() => openBoard(boardForSession(props.notes))}>Make a board for the latest session</button>
      </div>
    );

  return (
    <div className="tb-page tb-planner">
      <header className="tb-head">
        <h1>Planner</h1>
        <select value={board.id} aria-label="Board" onChange={(e) => { const open = e.target.value; planner.set((p) => ({ ...p, open })); }}>
          {state.boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <input className="tb-name" value={board.name} aria-label="Name of this board" onChange={(e) => { const name = e.target.value; edit((b) => ({ ...b, name })); }} />
        <form className="tb-add" onSubmit={(e) => (e.preventDefault(), addNote())}>
          <input list="tb-notes" value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add a note or map…" aria-label="Add a note or map" />
          <datalist id="tb-notes">{[...titles.values()].map((n) => <option key={n.path} value={n.title} />)}</datalist>
          <button type="submit" disabled={!titles.has(adding.trim().toLowerCase())}>Add</button>
        </form>
        {(Object.keys(KINDS) as (keyof typeof KINDS)[]).filter((k) => k === 'jot' || !board.panels.some((p) => p.kind === k)).map((k) => (
          <button key={k} type="button" onClick={() => edit((b) => ({ ...b, panels: [...b.panels, { id: id(), kind: k, w: KINDS[k].w, h: KINDS[k].h }] }))}>+ {KINDS[k].name}</button>
        ))}
        <button type="button" onClick={() => void (openDiceTray().hidden = false)}>Dice</button>
        <button type="button" onClick={() => openBoard(boardForSession(props.notes))}>+ New board</button>
        <button type="button" className="quiet" onClick={() => window.confirm(`Remove the board “${board.name}”? Your notes stay as they are.`) && planner.set((p) => { const boards = p.boards.filter((b) => b.id !== board.id); return { boards, open: boards[0]?.id ?? null }; })}>Remove board</button>
      </header>
      <div className="tb-board" ref={grid} style={{ gridAutoRows: ROW }}>
        {board.panels.map((p) => {
          const note = p.path ? props.notes.find((n) => n.path === p.path) : null;
          const name = p.kind === 'note' ? note?.title ?? 'Missing note' : KINDS[p.kind].name;
          return (
            <section
              key={p.id}
              className={`tb-panel${drag === p.id ? ' dragging' : ''}${over === p.id ? ' over' : ''}`}
              style={{ gridColumn: `span ${p.w}`, gridRow: `span ${p.h}` }}
              aria-label={name}
              onDragOver={(e) => drag && (e.preventDefault(), setOver(p.id))}
              onDrop={(e) => drag && (e.preventDefault(), drop(p.id))}
            >
              {p.kind === 'note' ? (
                <NotePanel {...props} path={p.path!} onDrag={setDrag} pid={p.id} onClose={() => edit((b) => ({ ...b, panels: b.panels.filter((x) => x.id !== p.id) }))} />
              ) : (
                <>
                  <PanelHead name={name} pid={p.id} onDrag={setDrag} onClose={() => edit((b) => ({ ...b, panels: b.panels.filter((x) => x.id !== p.id) }))} />
                  <div className="tb-panel-body">
                    {p.kind === 'party' && <PartyList notes={props.notes} ctx={props.ctx} />}
                    {p.kind === 'fight' && <FightPage {...props} compact />}
                    {p.kind === 'quests' && <QuestsPage {...props} compact />}
                    {p.kind === 'jot' && <textarea className="tb-jot" value={p.text ?? ''} placeholder="Names you made up, things to remember…" aria-label="Jottings" onChange={(e) => editPanel(p.id, { text: e.target.value })} />}
                  </div>
                </>
              )}
              <button type="button" className="tb-resize" aria-label={`Resize ${name}`} title="Drag to resize" onPointerDown={resize(p)} onKeyDown={(e) => {
                const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
                if (d) (e.preventDefault(), editPanel(p.id, { w: Math.max(2, Math.min(COLS, p.w + d[0])), h: Math.max(4, Math.min(40, p.h + d[1])) }));
              }} />
            </section>
          );
        })}
      </div>
    </div>
  );
}

function PanelHead(props: { name: string; pid: string; onDrag: (id: string | null) => void; onClose: () => void; onBack?: () => void; href?: string }) {
  return (
    <header draggable onDragStart={(e) => (e.dataTransfer.setData('text/plain', props.name), props.onDrag(props.pid))} onDragEnd={() => props.onDrag(null)}>
      {props.onBack && <button type="button" className="quiet" onClick={props.onBack} aria-label="Back">‹</button>}
      <strong>{props.name}</strong>
      {props.href && <a href={props.href} title="Open its page" aria-label={`Open the page of ${props.name}`} draggable={false}>↗</a>}
      <button type="button" className="quiet" onClick={props.onClose} aria-label={`Take ${props.name} off the board`} title="Take off the board">×</button>
    </header>
  );
}

/** A note on the board. Links to other notes open in the same panel, with a way back. */
function NotePanel(props: TableProps & { path: string; pid: string; onDrag: (id: string | null) => void; onClose: () => void }) {
  const [trail, setTrail] = useState<string[]>([]);
  const path = trail[trail.length - 1] ?? props.path;
  const meta = props.notes.find((n) => n.path === path) ?? null;
  const [doc, setDoc] = useState<{ path: string; text: string } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stale = false;
    if (meta) api.read(path).then((text) => stale || setDoc({ path, text }), () => undefined);
    return () => void (stale = true);
    // Read again whenever the file changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, meta?.mtime]);
  const html = useMemo(() => (meta && doc?.path === path ? renderArticlePage(meta, doc.text, props.ctx, { player: false, mentions: [] }).html : ''), [meta, doc, path, props.ctx]);
  useEffect(() => {
    if (body.current && html) initInteractive(body.current);
  }, [html]);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [path]);

  const onClick = (e: MouseEvent) => {
    const el = e.target as HTMLElement;
    const box = el.closest<HTMLInputElement>('input.task-check');
    if (box) {
      e.preventDefault();
      const n = Number(box.dataset.task);
      void editNote(path, (raw) => toggleTask(raw, n)).catch((err) => props.onError(`Could not save: ${(err as Error).message}`));
      return;
    }
    const a = el.closest<HTMLAnchorElement>('a[href]');
    const href = a?.getAttribute('href') ?? '';
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (href.startsWith('#/note/')) {
      e.preventDefault();
      setTrail((t) => [...t, decodeURIComponent(href.slice(7).split('#')[0])]);
    } else if (a.dataset.toc) {
      e.preventDefault();
      body.current?.querySelector(`#${CSS.escape(a.dataset.toc)}`)?.scrollIntoView({ block: 'start' });
    }
  };

  return (
    <>
      <PanelHead name={meta?.title ?? 'Missing note'} href={meta ? noteHref(path) : undefined} pid={props.pid} onDrag={props.onDrag} onClose={props.onClose} onBack={trail.length ? () => setTrail((t) => t.slice(0, -1)) : undefined} />
      {meta ? (
        <div className="tb-panel-body tb-note mode-split" ref={body} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <div className="tb-panel-body"><p className="muted">This note was moved or deleted.</p></div>
      )}
    </>
  );
}
