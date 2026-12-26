/**
 * Whiteboards, as Obsidian's .canvas files (jsoncanvas.org): cards of text, notes, pictures
 * and links, frames around them, and lines between them. Whatever this app doesn't know
 * about a board is kept as it was.
 */
import { newLinkTarget, rewriteLinks } from './rename';
import { basename, type Resolver } from './resolver';

export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface CanvasNode {
  id: string;
  type: 'text' | 'file' | 'link' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  /** "1" to "6" (red, orange, yellow, green, cyan, purple), or a #hex colour. */
  color?: string;
  text?: string;
  file?: string;
  url?: string;
  label?: string;
  [other: string]: unknown;
}

export interface CanvasEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: Side;
  toSide?: Side;
  fromEnd?: 'none' | 'arrow';
  toEnd?: 'none' | 'arrow';
  color?: string;
  label?: string;
  [other: string]: unknown;
}

export interface Canvas {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  [other: string]: unknown;
}

export const EMPTY: Canvas = { nodes: [], edges: [] };
export const GRID = 20;
export const snap = (n: number) => Math.round(n / GRID) * GRID;
export const newId = () => Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

const TYPES = new Set(['text', 'file', 'link', 'group']);
const isNode = (n: unknown): n is CanvasNode => {
  const o = n as CanvasNode | null;
  return !!o && typeof o === 'object' && typeof o.id === 'string' && TYPES.has(o.type) && [o.x, o.y, o.width, o.height].every((v) => Number.isFinite(v));
};

/** Reads a .canvas file. Throws when it isn't one. */
export function parseCanvas(text: string): Canvas {
  if (!text.trim()) return { nodes: [], edges: [] };
  const data = JSON.parse(text) as Canvas;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('This file is not a whiteboard.');
  return { ...data, nodes: (Array.isArray(data.nodes) ? data.nodes : []).filter(isNode), edges: (Array.isArray(data.edges) ? data.edges : []).filter((e) => e && typeof e.id === 'string' && typeof e.fromNode === 'string' && typeof e.toNode === 'string') };
}

/** Writes it the way Obsidian does: tabs, and a line for each card and line. */
export function canvasText(c: Canvas): string {
  const rows = (list: unknown[]) => (list.length ? `[\n${list.map((x) => `\t\t${JSON.stringify(x)}`).join(',\n')}\n\t]` : '[]');
  const { nodes, edges, ...rest } = c;
  return `{\n${[`\t"nodes":${rows(nodes)}`, `\t"edges":${rows(edges)}`, ...Object.entries(rest).map(([k, v]) => `\t${JSON.stringify(k)}:${JSON.stringify(v)}`)].join(',\n')}\n}`;
}

type Box = Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>;
export const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;
export const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The box around some cards; null for none. */
export function bounds(nodes: Box[]): Box | null {
  if (!nodes.length) return null;
  const x = Math.min(...nodes.map((n) => n.x));
  const y = Math.min(...nodes.map((n) => n.y));
  return { x, y, width: Math.max(...nodes.map((n) => n.x + n.width)) - x, height: Math.max(...nodes.map((n) => n.y + n.height)) - y };
}

/** What moves together: the chosen cards, and everything inside a chosen frame. */
export function movedWith(c: Canvas, ids: Set<string>): Set<string> {
  const out = new Set(ids);
  for (const g of c.nodes) if (g.type === 'group' && ids.has(g.id)) for (const n of c.nodes) if (n.id !== g.id && inside(n, g)) out.add(n.id);
  return out;
}

export function moveNodes(c: Canvas, ids: Set<string>, dx: number, dy: number): Canvas {
  return dx || dy ? { ...c, nodes: c.nodes.map((n) => (ids.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n)) } : c;
}

/** Takes cards and lines off the board, with the lines that hung on those cards. */
export const removeIds = (c: Canvas, ids: Set<string>): Canvas => ({ ...c, nodes: c.nodes.filter((n) => !ids.has(n.id)), edges: c.edges.filter((e) => !ids.has(e.id) && !ids.has(e.fromNode) && !ids.has(e.toNode)) });

/** Adds a card; frames go underneath the rest. */
export const addNode = (c: Canvas, n: CanvasNode): Canvas => ({ ...c, nodes: n.type === 'group' ? [n, ...c.nodes] : [...c.nodes, n] });

/** Somewhere free for a new card, at or near a point. */
export function freeSpot(c: Canvas, box: Box): Box {
  const taken = c.nodes.filter((n) => n.type !== 'group');
  let at = { ...box, x: snap(box.x), y: snap(box.y) };
  for (let i = 0; i < 40 && taken.some((n) => overlaps(at, n)); i++) at = { ...at, x: at.x + GRID * 2, y: at.y + GRID * 2 };
  return at;
}

export const sidePoint = (n: Box, side: Side): [number, number] =>
  side === 'top' ? [n.x + n.width / 2, n.y] : side === 'bottom' ? [n.x + n.width / 2, n.y + n.height] : side === 'left' ? [n.x, n.y + n.height / 2] : [n.x + n.width, n.y + n.height / 2];

/** The sides that face each other. */
export function facingSides(a: Box, b: Box): [Side, Side] {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2);
  const dy = b.y + b.height / 2 - (a.y + a.height / 2);
  // Compared with the size of the cards, so wide ones still join top to bottom.
  if (Math.abs(dx) / (a.width + b.width) > Math.abs(dy) / (a.height + b.height)) return dx > 0 ? ['right', 'left'] : ['left', 'right'];
  return dy > 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

const OUT: Record<Side, [number, number]> = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };

/** The curve between two points, leaving each card straight out. */
export function curve([x1, y1]: [number, number], from: Side, [x2, y2]: [number, number], to: Side): { d: string; mid: [number, number] } {
  const reach = Math.min(160, Math.max(30, Math.hypot(x2 - x1, y2 - y1) / 2.2));
  const [ax, ay] = [x1 + OUT[from][0] * reach, y1 + OUT[from][1] * reach];
  const [bx, by] = [x2 + OUT[to][0] * reach, y2 + OUT[to][1] * reach];
  return { d: `M${x1} ${y1}C${ax} ${ay} ${bx} ${by} ${x2} ${y2}`, mid: [(x1 + 3 * ax + 3 * bx + x2) / 8, (y1 + 3 * ay + 3 * by + y2) / 8] };
}

export function edgeCurve(e: CanvasEdge, from: Box, to: Box) {
  const [a, b] = facingSides(from, to);
  const [s, t] = [e.fromSide ?? a, e.toSide ?? b];
  return curve(sidePoint(from, s), s, sidePoint(to, t), t);
}

/** Keeps a board's notes, pictures and links right when files are renamed or moved. Null when nothing changed. */
export function renameInCanvas(text: string, resolver: Resolver, renames: Map<string, string>, nameCount: (name: string) => number): string | null {
  let c: Canvas;
  try {
    c = parseCanvas(text);
  } catch {
    return null;
  }
  let changed = false;
  const nodes = c.nodes.map((n) => {
    if (n.type === 'file' && n.file) {
      const old = fileOf(n.file, resolver);
      const to = old ? renames.get(old) : undefined;
      if (!to) return n;
      changed = true;
      return { ...n, file: newLinkTarget(n.file.includes('/') ? n.file : `./${n.file}`, old!, to, nameCount).replace(/^\.\//, '') };
    }
    if (n.type === 'text' && n.text) {
      const r = rewriteLinks(n.text, resolver, renames, nameCount);
      if (r.changed) {
        changed = true;
        return { ...n, text: r.text };
      }
    }
    return n;
  });
  return changed ? canvasText({ ...c, nodes }) : null;
}

/** The vault file a card shows. A board written in a vault one folder up has that folder in front of its paths. */
export function fileOf(file: string, resolver: Resolver): string | null {
  return /\.md$/i.test(file) ? resolver.note(file.replace(/\.md$/i, '')) : resolver.file(file);
}

export const boardName = (path: string) => basename(path).replace(/\.canvas$/i, '');
