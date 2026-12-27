/**
 * What is drawn on a map besides its pins, all from the note's frontmatter, in percent of the image:
 *
 *   regions: [{ name, points: [[x, y], …], link, held_by: "[[House Harrow]]", color, from, to, gm }]
 *   roads:   [{ name, points: [[x, y], …], style: road|trail|river|sea|wall, link, color, from, to, gm }]
 *   labels:  [{ text, x, y, size, turn, color, from, to, gm }]
 *
 * With `from` and `to` a thing is only there in those years, and the map gets a slider. A region that
 * links to a place takes the colours of whoever held (or ruled) the place, year by year.
 */
import * as YAML from 'yaml';
import { editFrontmatter } from './frontmatter';
import { colourOf, spanText, yearIn, type Years } from './history';
import { escapeHtml, parseLinkInner, type Frontmatter } from './markdown';
import { basename } from './resolver';
import { FACTION_TYPE, type NoteMeta } from './types';

export type MapList = 'pins' | 'regions' | 'roads' | 'labels';
export type Point = [number, number];

interface Shape extends Partial<Years> {
  color?: string;
  gm?: boolean;
  /** Its place in the note's list. */
  src: number;
}
export interface MapRegion extends Shape {
  name?: string;
  points: Point[];
  link?: string;
  /** Whose land it is: a link, or a name. */
  held?: string;
}
export const ROAD_STYLES = { road: 'Road', trail: 'Trail', river: 'River', sea: 'Sea route', wall: 'Wall' } as const;
export interface MapRoad extends Shape {
  name?: string;
  points: Point[];
  link?: string;
  style: keyof typeof ROAD_STYLES;
}
export interface MapLabel extends Shape {
  text: string;
  x: number;
  y: number;
  /** Height of the letters, in percent of the map's width. */
  size: number;
  /** Degrees, clockwise. */
  turn: number;
}
export interface Shapes {
  regions: MapRegion[];
  roads: MapRoad[];
  labels: MapLabel[];
}

export const COLOR_RE = /^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i;
const pct = (v: unknown) => {
  const n = v === null || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
};
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);

/** The years something on a map was there. */
export function yearsOf(o: Record<string, unknown>): Partial<Years> {
  const from = yearIn(o.from);
  const to = yearIn(o.to);
  return { ...(from === null ? {} : { from }), ...(to === null ? {} : { to }) };
}

function each<T>(list: unknown, read: (o: Record<string, unknown>, common: Shape) => T | null): T[] {
  if (!Array.isArray(list)) return [];
  return (list as unknown[]).flatMap((v, src) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return [];
    const o = v as Record<string, unknown>;
    const color = text(o.color);
    const out = read(o, { src, gm: o.gm === true || o.secret === true, ...(color && COLOR_RE.test(color) ? { color } : {}), ...yearsOf(o) });
    return out ? [out] : [];
  });
}
const pointsOf = (v: unknown): Point[] =>
  (Array.isArray(v) ? v : []).flatMap((p) => {
    const x = Array.isArray(p) ? pct(p[0]) : null;
    const y = Array.isArray(p) ? pct(p[1]) : null;
    return x !== null && y !== null ? [[x, y] as Point] : [];
  });
const some = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export const readRegions = (data: Frontmatter): MapRegion[] =>
  each(data.regions, (o, c) => {
    const points = pointsOf(o.points);
    return points.length < 3 ? null : { points, ...c, ...some({ name: text(o.name), link: text(o.link), held: text(o.held_by) }) };
  });
export const readRoads = (data: Frontmatter): MapRoad[] =>
  each(data.roads, (o, c) => {
    const points = pointsOf(o.points);
    const style = String(o.style ?? o.type ?? 'road').toLowerCase() as MapRoad['style'];
    return points.length < 2 ? null : { points, ...c, style: Object.hasOwn(ROAD_STYLES, style) ? style : 'road', ...some({ name: text(o.name), link: text(o.link) }) };
  });
export const readLabels = (data: Frontmatter): MapLabel[] =>
  each(data.labels, (o, c) => {
    const t = text(o.text) ?? text(o.name);
    const x = pct(o.x);
    const y = pct(o.y);
    const size = Number(o.size);
    const turn = Number(o.turn ?? 0);
    return !t || x === null || y === null ? null : { text: t, x, y, ...c, size: size > 0 ? Math.min(20, size) : 1.6, turn: Number.isFinite(turn) ? turn : 0 };
  });
export const readShapes = (data: Frontmatter): Shapes => ({ regions: readRegions(data), roads: readRoads(data), labels: readLabels(data) });

export function centroid(points: Point[]): Point {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    const f = x0 * y1 - x1 * y0;
    a += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  if (Math.abs(a) < 1e-9) return [points.reduce((t, p) => t + p[0], 0) / points.length, points.reduce((t, p) => t + p[1], 0) / points.length];
  return [cx / (3 * a), cy / (3 * a)];
}

/** A line that bends gently through its points. */
export function curve(points: Point[]): string {
  const n = (v: number) => String(Math.round(v * 1000) / 1000);
  let d = `M${n(points[0][0])} ${n(points[0][1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, e] = [points[i - 1] ?? points[i], points[i], points[i + 1], points[i + 2] ?? points[i + 1]];
    d += `C${n(b[0] + (c[0] - a[0]) / 6)} ${n(b[1] + (c[1] - a[1]) / 6)} ${n(c[0] - (e[0] - b[0]) / 6)} ${n(c[1] - (e[1] - b[1]) / 6)} ${n(c[0])} ${n(c[1])}`;
  }
  return d;
}

/** Halfway along a line, and which way it runs there. */
function halfway(points: Point[]): { x: number; y: number; dx: number; dy: number } {
  const lens = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let left = lens.reduce((a, b) => a + b, 0) / 2;
  let i = 0;
  while (i < lens.length - 1 && left > lens[i]) left -= lens[i++];
  const [a, b] = [points[i], points[i + 1]];
  const k = lens[i] ? left / lens[i] : 0;
  return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, dx: b[0] - a[0], dy: b[1] - a[1] };
}

// ---------------------------------------------------------------------------
// Years
// ---------------------------------------------------------------------------

export interface Held extends Years {
  who?: string;
  path?: string;
  ruled?: boolean;
}

/** Cuts a region's years up by who held it. Where two overlap, the later one has it. */
export function heldBy(years: Partial<Years>, spans: (Years & { who?: string; path?: string; ruled?: boolean })[]): Held[] {
  const lo = years.from ?? -Infinity;
  const hi = years.to ?? Infinity;
  const all = spans.map((s) => ({ s, from: s.from ?? -Infinity, to: s.to ?? Infinity }));
  const cuts = [...new Set([lo, ...all.flatMap((a) => [a.from, a.to + 1])])].filter((c) => c >= lo && c <= hi && c !== Infinity).sort((a, b) => (a < b ? -1 : 1));
  const out: (Held & { s?: unknown })[] = [];
  const open = (n: number) => (Number.isFinite(n) ? n : null);
  cuts.forEach((from, i) => {
    const to = i + 1 < cuts.length ? cuts[i + 1] - 1 : hi;
    const holder = all.filter((a) => a.from <= from && a.to >= from).reduce<(typeof all)[number] | null>((best, a) => (!best || a.from >= best.from ? a : best), null)?.s;
    const last = out.at(-1);
    if (last && last.s === holder) last.to = open(to);
    else out.push({ ...(holder ? some({ who: holder.who, path: holder.path, ruled: holder.ruled }) : {}), from: open(from), to: open(to), s: holder });
  });
  return out.map(({ s: _s, ...h }) => h);
}

const inYear = (y: Partial<Years>, now: number | null) => now === null || ((y.from ?? -Infinity) <= now && (y.to ?? Infinity) >= now);
/** Marks something as there for some years only. */
export const yearAttrs = (y: Partial<Years>, now: number | null) => (y.from == null && y.to == null ? '' : ` data-from="${y.from ?? ''}" data-to="${y.to ?? ''}"${inYear(y, now) ? '' : ' hidden'}`);

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

export interface ShapeContext {
  player: boolean;
  /** The note a link leads to, as far as the viewer may know. `secret`: it leads somewhere they may not see. */
  about(link: string | undefined): { note: NoteMeta | null; href: string | null; label: string; secret: boolean; summary: string | null; into: string | null };
  byPath(path: string): NoteMeta | null;
  /** Whether players see this spot. */
  seen(x: number, y: number): boolean;
  kind(note: NoteMeta): string;
}

/** Everything ready to be drawn, and the years in which something changes. */
export function prepareShapes(shapes: Shapes, ctx: ShapeContext) {
  const shown = <T extends { gm?: boolean; link?: string }>(list: T[]) => list.filter((s) => !(ctx.player && (s.gm || ctx.about(s.link).secret)));
  const regions = shown(shapes.regions).flatMap((r) => {
    const about = ctx.about(r.link);
    const [cx, cy] = centroid(r.points);
    const hidden = ctx.player && !ctx.seen(cx, cy);
    // Under the fog entirely: players aren't sent it at all.
    if (hidden && !r.points.some(([x, y]) => ctx.seen(x, y))) return [];
    let pieces: Held[];
    if (r.held) {
      const by = ctx.about(r.held);
      pieces = [{ from: r.from ?? null, to: r.to ?? null, ...(ctx.player && by.secret ? {} : { who: by.label, ...(by.note ? { path: by.note.path } : {}) }) }];
    } else if (about.note && FACTION_TYPE.test(about.note.type ?? '')) pieces = [{ from: r.from ?? null, to: r.to ?? null, who: about.note.title, path: about.note.path }];
    else {
      const known = (about.note?.spans ?? []).filter((s) => !ctx.player || (!s.gm && (!s.path || ctx.byPath(s.path))));
      const held = known.filter((s) => s.kind === 'held');
      pieces = heldBy(r, (held.length ? held : known).map((s) => ({ from: s.from, to: s.to, who: s.who, path: s.path, ruled: s.kind === 'ruled' })));
    }
    return [{ r, about, cx, cy, hidden, pieces: pieces.map((p) => ({ ...p, color: r.color ?? (p.who ? colourOf((p.path && ctx.byPath(p.path)) || p.who) : undefined) })) }];
  });
  const roads = shown(shapes.roads).filter((r) => r.points.some(([x, y]) => ctx.seen(x, y))).map((r) => ({ r, about: ctx.about(r.link) }));
  const labels = shown(shapes.labels).filter((l) => ctx.seen(l.x, l.y));
  const years = [...regions.flatMap((g) => g.pieces), ...roads.map((x) => x.r), ...labels];
  return { regions, roads, labels, years: years as Partial<Years>[] };
}

const holderKey = (p: { who?: string }) => (p.who ? ` data-who="${escapeHtml(p.who)}"` : '');

export function drawShapes({ regions, roads, labels }: ReturnType<typeof prepareShapes>, ctx: ShapeContext, now: number | null): { under: string; key: string; has: MapList[] } {
  const common = (s: Shape, about: ReturnType<ShapeContext['about']>, label: string, kind: string) =>
    [
      ` data-src="${s.src}" data-label="${escapeHtml(label)}" data-kind="${escapeHtml(kind)}"`,
      about.href ? ` data-href="${escapeHtml(about.href)}"` : '',
      about.into ? ` data-map="${escapeHtml(about.into)}"` : '',
      about.summary ? ` data-summary="${escapeHtml(about.summary)}"` : '',
      s.gm ? ' data-gm="1"' : '',
      !ctx.player && about.note ? ` data-note="${escapeHtml(about.note.path)}"${about.note.publish && !about.note.gm ? '' : ' data-private="1"'}` : '',
    ].join('');
  const nothing = ctx.about(undefined);
  const svg = [
    ...regions.flatMap(({ r, about, hidden, pieces }) =>
      pieces.map((p) => {
        const label = r.name || about.label || p.who || 'Region';
        const held = p.who && p.who !== label ? `${p.ruled ? 'Ruled by' : 'Held by'} ${p.who}${p.from !== null || p.to !== null ? `, ${spanText(p)}` : ''}` : '';
        return `<polygon class="wa-region${r.gm ? ' wa-region-gm' : ''}" data-list="regions" points="${r.points.map((q) => q.join(',')).join(' ')}"${p.color ? ` style="--region-color:${escapeHtml(p.color)}"` : ''}${common(r, hidden ? nothing : about, hidden ? 'Region' : label, about.note && !hidden ? `${ctx.kind(about.note)} · region` : 'Region')}${hidden ? '' : holderKey(p)}${held && !hidden ? ` data-held="${escapeHtml(held)}"` : ''}${yearAttrs(p, now)}/>`;
      }),
    ),
    ...roads.map(({ r, about }) => {
      const label = r.name || about.label || ROAD_STYLES[r.style];
      const d = curve(r.points);
      return `<g class="wa-road wa-road-${r.style}${r.gm ? ' gm' : ''}" data-list="roads" data-points="${r.points.map((q) => q.join(',')).join(' ')}"${r.color ? ` style="--road:${escapeHtml(r.color)}"` : ''}${common(r, about, label, ROAD_STYLES[r.style])}${yearAttrs(r, now)}><path class="wa-road-edge" d="${d}"/><path class="wa-road-line" d="${d}"/></g>`;
    }),
  ].join('');
  const names = [
    ...regions.filter((g) => !g.hidden && (g.r.name || g.about.label)).map(({ r, about, cx, cy }) => `<span class="wa-region-label${r.gm ? ' gm' : ''}" data-of="regions:${r.src}" style="left:${cx.toFixed(2)}%;top:${cy.toFixed(2)}%"${yearAttrs(r, now)}>${escapeHtml(r.name || about.label)}</span>`),
    ...roads.filter(({ r, about }) => r.name || about.label).flatMap(({ r, about }) => {
      const at = halfway(r.points);
      return ctx.seen(at.x, at.y) ? [`<span class="wa-road-name wa-road-name-${r.style}${r.gm ? ' gm' : ''}" data-of="roads:${r.src}" style="left:${at.x.toFixed(2)}%;top:${at.y.toFixed(2)}%" data-dx="${at.dx.toFixed(3)}" data-dy="${at.dy.toFixed(3)}"${yearAttrs(r, now)}>${escapeHtml(r.name || about.label)}</span>`] : [];
    }),
    ...labels.map((l) => `<span class="wa-map-text${l.gm ? ' gm' : ''}" data-list="labels" data-src="${l.src}" data-label="${escapeHtml(l.text)}" data-kind="Label"${l.gm ? ' data-gm="1"' : ''} style="left:${l.x}%;top:${l.y}%;--size:${l.size};--turn:${l.turn}deg${l.color ? `;color:${escapeHtml(l.color)}` : ''}"${yearAttrs(l, now)}>${escapeHtml(l.text)}</span>`),
  ].join('');
  // Whose colour is whose.
  const holders = new Map<string, { color?: string; now: boolean }>();
  for (const g of regions) if (!g.hidden) for (const p of g.pieces) if (p.who) holders.set(p.who, { color: holders.get(p.who)?.color ?? p.color, now: !!holders.get(p.who)?.now || inYear(p, now) });
  const key = holders.size
    ? `<ul class="wa-map-key" aria-label="Who holds what">${[...holders].sort((a, b) => a[0].localeCompare(b[0])).map(([who, h]) => `<li data-who="${escapeHtml(who)}"${h.now ? '' : ' hidden'}><i style="background:${escapeHtml(h.color ?? '')}"></i>${escapeHtml(who)}</li>`).join('')}</ul>`
    : '';
  const has = (['regions', 'roads', 'labels'] as const).filter((k) => ({ regions, roads, labels })[k].length > 0);
  return { under: `${svg ? `<svg class="wa-map-regions" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${svg}</svg>` : ''}${names}`, key, has };
}

/** The slider under a map whose things change by the year. */
export function yearBar(years: Partial<Years>[], today: number | null): { now: number | null; html: string } {
  const known = years.flatMap((y) => [y.from, y.to]).filter((y): y is number => y != null);
  const now = known.length ? today ?? Math.max(...known) : null;
  if (now === null) return { now, html: '' };
  // From just before the first change, so that what came before can be seen too.
  const min = Math.min(now, ...known, ...years.flatMap((y) => (y.from == null ? [] : [y.from - 1])));
  const max = Math.max(now, ...known);
  return {
    now,
    html: `<div class="wa-map-years wa-year-pick" data-min="${min}" data-max="${max}" data-now="${now}"><button type="button" data-step="-1" aria-label="The change before" title="The change before">‹</button><label>Year <input type="number" min="${min}" max="${max}" value="${now}"></label><button type="button" data-step="1" aria-label="The next change" title="The next change">›</button><input type="range" min="${min}" max="${max}" value="${now}" aria-label="Year"></div>`,
  };
}

/** What a link says, without its brackets. */
export const linkName = (link: string) => {
  const m = /^!?\[\[([^\]]+)\]\]$/.exec(link.trim());
  if (!m) return link.trim();
  const { target, label } = parseLinkInner(m[1]);
  return label ?? basename(target);
};

// ---------------------------------------------------------------------------
// Editing
// ---------------------------------------------------------------------------

export const round2 = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 100) / 100;
export type Values = Record<string, string | number | boolean | undefined>;

function itemAt(doc: YAML.Document, list: MapList, src: number): YAML.YAMLMap | null {
  const all = doc.get(list);
  const item = YAML.isSeq(all) ? all.items[src] : null;
  return YAML.isMap(item) ? (item as YAML.YAMLMap) : null;
}
const flowPoints = (doc: YAML.Document, points: Point[]) => {
  const seq = doc.createNode(points.map(([x, y]) => [round2(x), round2(y)])) as YAML.YAMLSeq;
  seq.flow = true;
  seq.items.forEach((i) => ((i as YAML.YAMLSeq).flow = true));
  return seq;
};
function append(doc: YAML.Document, list: MapList, item: YAML.Node, at?: number) {
  const seq = doc.get(list);
  if (YAML.isSeq(seq)) at === undefined ? seq.add(item) : seq.items.splice(at, 0, item);
  else {
    const fresh = new YAML.YAMLSeq();
    fresh.items.push(item);
    doc.set(list, fresh);
  }
}

/** Adds a region, road, label or pin. */
export const addToMap = (raw: string, list: MapList, values: Values, points?: Point[]) =>
  editFrontmatter(raw, (doc) => {
    const item = doc.createNode(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined && v !== '' && v !== false))) as YAML.YAMLMap;
    item.flow = true;
    if (points) item.set('points', flowPoints(doc, points));
    append(doc, list, item);
  });

/** Changes some of what is written about one thing on the map; an empty value takes it out. */
export const changeOnMap = (raw: string, list: MapList, src: number, values: Values) =>
  editFrontmatter(raw, (doc) => {
    const item = itemAt(doc, list, src);
    if (item) for (const [k, v] of Object.entries(values)) v === undefined || v === '' || v === false ? item.delete(k) : item.set(k, v);
  });

export const removeFromMap = (raw: string, list: MapList, src: number) =>
  editFrontmatter(raw, (doc) => {
    const seq = doc.get(list);
    if (!YAML.isSeq(seq)) return;
    seq.items.splice(src, 1);
    if (!seq.items.length) doc.delete(list);
  });

/** One corner of a region or road; with `insert`, a new one put in before it. */
export interface Corner {
  list: 'regions' | 'roads';
  src: number;
  point: number;
  insert?: boolean;
}
/** Moves corners (several, where regions meet) to one spot. Without a spot they are taken out. */
export const moveCorners = (raw: string, corners: Corner[], to: { x: number; y: number } | null) =>
  editFrontmatter(raw, (doc) => {
    // From the last to the first, so that putting one in doesn't shift the rest.
    for (const c of [...corners].sort((a, b) => b.point - a.point)) {
      const item = itemAt(doc, c.list, c.src);
      const points = pointsOf((item?.toJSON() as { points?: unknown } | undefined)?.points);
      if (!item || c.point > points.length || (!c.insert && c.point >= points.length)) continue;
      if (to) points.splice(c.point, c.insert ? 0 : 1, [to.x, to.y]);
      else if (points.length > (c.list === 'regions' ? 3 : 2)) points.splice(c.point, 1);
      item.set('points', flowPoints(doc, points));
    }
  });

/** From `year` on, a region has another holder: the old one ends the year before, and a copy goes on. */
export const changeHands = (raw: string, src: number, year: number, held: string | undefined) =>
  editFrontmatter(raw, (doc) => {
    const item = itemAt(doc, 'regions', src);
    if (!item) return;
    const next = item.clone() as YAML.YAMLMap;
    next.set('from', year);
    if (held) {
      next.set('held_by', held);
      next.delete('color');
    }
    item.set('to', year - 1);
    append(doc, 'regions', next, src + 1);
  });
