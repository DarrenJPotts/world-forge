/**
 * Interactive maps. A map is a note with `type: map`, an `image`, and pins in
 * its frontmatter, so it stays plain Markdown that Obsidian can still open:
 *
 *   type: map
 *   image: "[[world-map.webp]]"
 *   pins:
 *     - { x: 41.2, y: 55, link: "[[Marrowgate]]", label: Marrowgate }
 *     - { x: 12, y: 30, label: Smugglers' cove, gm: true }
 *
 * Pins may also have `type` (city, town, castle, temple, ruin, dungeon, forest,
 * mountain, port, tavern, camp, battle, person…) for their icon and legend
 * filter, and `color`. `layers: [{ name, image }]` adds switchable images.
 *
 * Regions are outlined areas: `regions: [{ name, points: [[x, y], …], link, color, gm }]`.
 * Fog of war: `fog: true` covers the map for players except the circles in
 * `revealed: [{ x, y, r }]` (r in percent of the width; `image_aspect` is
 * width ÷ height, written by the editor). Pins and region labels under the fog
 * are left out of the player page. The image file itself is not hidden.
 *
 * x/y are percentages of the image size. `gm: true` pins never reach players,
 * and pins linking to articles the viewer can't see are dropped in player view.
 * A pin linking to another map note becomes a "zoom into" marker (nested maps).
 * shared/interactive.ts adds pan, zoom, popups and search in the browser.
 */
import YAML from 'yaml';
import { escapeHtml, parseLinkInner, type Frontmatter } from './markdown';
import { basename } from './resolver';
import { imageTarget } from './render';
import { categoryOf, type NoteMeta } from './types';

/** What the map renderer needs from the page (see PageContext in layout.ts). */
export interface MapContext {
  /** Every note the viewer may see: finds the maps of pinned places, and the maps above this one. */
  notes?: NoteMeta[];
  lookup(target: string): NoteMeta | null;
  noteHref(path: string): string | null;
  fileUrl(target: string | null): string | null;
  env: { resolveFile(target: string): string | null };
}

export interface MapPin {
  x: number;
  y: number;
  link?: string;
  label?: string;
  gm?: boolean;
  /** Category for the icon and the legend filter. */
  type?: string;
  color?: string;
  /** Index in the frontmatter `pins` list (for moving a pin). */
  src?: number;
}

export interface MapRegion {
  name?: string;
  points: [number, number][];
  link?: string;
  color?: string;
  gm?: boolean;
  src: number;
}

export interface Reveal {
  x: number;
  y: number;
  r: number;
}

const pct = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
};

export function readRegions(data: Frontmatter): MapRegion[] {
  if (!Array.isArray(data.regions)) return [];
  const out: MapRegion[] = [];
  (data.regions as unknown[]).forEach((r, src) => {
    if (!r || typeof r !== 'object') return;
    const o = r as Record<string, unknown>;
    const points = (Array.isArray(o.points) ? o.points : []).flatMap((p) => {
      const x = Array.isArray(p) ? pct(p[0]) : null;
      const y = Array.isArray(p) ? pct(p[1]) : null;
      return x != null && y != null ? [[x, y] as [number, number]] : [];
    });
    if (points.length < 3) return;
    out.push({
      points,
      src,
      gm: o.gm === true || o.secret === true,
      ...(typeof o.name === 'string' && o.name.trim() ? { name: o.name.trim() } : {}),
      ...(typeof o.link === 'string' && o.link.trim() ? { link: o.link.trim() } : {}),
      ...(typeof o.color === 'string' && COLOR_RE.test(o.color.trim()) ? { color: o.color.trim() } : {}),
    });
  });
  return out;
}

export function readFog(data: Frontmatter): { reveals: Reveal[]; aspect: number } | null {
  if (data.fog !== true && String(data.fog ?? '').toLowerCase() !== 'true') return null;
  const reveals = (Array.isArray(data.revealed) ? data.revealed : []).flatMap((r) => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const x = pct(o.x);
    const y = pct(o.y);
    const rr = Number(o.r);
    return x != null && y != null && Number.isFinite(rr) && rr > 0 ? [{ x, y, r: Math.min(200, rr) }] : [];
  });
  const a = Number(data.image_aspect);
  return { reveals, aspect: Number.isFinite(a) && a > 0 ? a : 1 };
}

/** Whether a point (percent) is inside a revealed circle; r is in percent of the width. */
export function isRevealed(x: number, y: number, fog: { reveals: Reveal[]; aspect: number }): boolean {
  return fog.reveals.some((c) => Math.hypot(x - c.x, (y - c.y) / fog.aspect) <= c.r);
}

function centroid(points: [number, number][]): [number, number] {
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

export function readPins(data: Frontmatter): MapPin[] {
  if (!Array.isArray(data.pins)) return [];
  const pins: MapPin[] = [];
  (data.pins as unknown[]).forEach((p, src) => {
    if (!p || typeof p !== 'object') return;
    const r = p as Record<string, unknown>;
    const x = Number(r.x);
    const y = Number(r.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const type = [r.type, r.icon, r.category].find((v) => typeof v === 'string' && v.trim()) as string | undefined;
    pins.push({
      x: Math.min(100, Math.max(0, x)),
      y: Math.min(100, Math.max(0, y)),
      link: typeof r.link === 'string' ? r.link : undefined,
      label: typeof r.label === 'string' ? r.label : undefined,
      gm: r.gm === true || r.secret === true,
      ...(type ? { type: type.trim() } : {}),
      ...(typeof r.color === 'string' && COLOR_RE.test(r.color.trim()) ? { color: r.color.trim() } : {}),
      src,
    });
  });
  return pins;
}

export function linkTarget(link: string): string {
  const m = /^!?\[\[([^\]]+)\]\]$/.exec(link.trim());
  return parseLinkInner(m ? m[1] : link).target;
}

// ---------------------------------------------------------------------------
// Maps within maps: a place's pin leads into the place's own map, and back up.
// ---------------------------------------------------------------------------

const LEAFLET_RE = /^(`{3,}|~{3,})leaflet[^\n]*\n([\s\S]*?)^\1/gm;

/** What a note says as a map, for the index; null for a note that isn't one. `shown` is the body players get. */
export function mapInfo(data: Frontmatter, body: string, shown: string): NoteMeta['map'] | null {
  const isMap = String(data.type ?? '').toLowerCase() === 'map';
  const pins: { to: string; gm?: true }[] = [];
  const add = (link: string | undefined, gm: boolean) => {
    const to = link ? linkTarget(link) : '';
    if (to) pins.push(gm ? { to, gm: true } : { to });
  };
  if (isMap) {
    const fog = readFog(data);
    for (const p of readPins(data)) add(p.link, !!p.gm || (!!fog && !isRevealed(p.x, p.y, fog)));
    for (const r of readRegions(data)) add(r.link, !!r.gm);
  }
  let blocks = 0;
  for (const m of body.matchAll(LEAFLET_RE)) {
    const cfg = parseLeafletBlock(m[2]);
    if (!cfg.image?.length) continue;
    blocks++;
    const hidden = !shown.includes(m[2].trim());
    for (const line of cfg.marker ?? []) {
      const [type = '', , , link = ''] = splitMarker(line);
      if (!/^https?:/i.test(link)) add(link, hidden || GM_MARKER_RE.test(type));
    }
  }
  if (!isMap && !blocks) return null;
  const of = typeof data.map_of === 'string' && data.map_of.trim() ? linkTarget(data.map_of) : '';
  return of ? { of, pins } : { pins };
}

/** "Map of Ashford", "The Ashford Map" → "ashford". */
const placeName = (s: string) => s.toLowerCase().replace(/^(the )?map of /, '').replace(/ map$/, '').replace(/^the /, '').trim();

interface Atlas {
  /** Place → its own map. */
  own: Map<string, NoteMeta>;
  /** Map → the place it shows. */
  place: Map<string, NoteMeta>;
  /** Map → the maps with a pin that leads to it. */
  above: Map<string, NoteMeta[]>;
}
const atlases = new WeakMap<NoteMeta[], { gm?: Atlas; player?: Atlas }>();

function atlasOf(ctx: MapContext, player: boolean): Atlas {
  const notes = ctx.notes ?? [];
  const kept = atlases.get(notes) ?? {};
  atlases.set(notes, kept);
  const key = player ? 'player' : 'gm';
  if (kept[key]) return kept[key];
  const atlas: Atlas = { own: new Map(), place: new Map(), above: new Map() };
  const seen = new Set(notes.map((n) => n.path));
  const find = (target: string) => {
    const n = ctx.lookup(target);
    return n && seen.has(n.path) ? n : null;
  };
  const maps = notes.filter((n) => n.map && !n.drawing);
  const link = (place: NoteMeta | null, map: NoteMeta) => {
    if (!place || place.map || place.path === map.path) return;
    if (!atlas.own.has(place.path)) atlas.own.set(place.path, map);
    if (!atlas.place.has(map.path)) atlas.place.set(map.path, place);
  };
  // What is written wins over what the names say.
  for (const n of notes) if (n.mapLink) {
    const map = find(n.mapLink);
    if (map?.map) link(n, map);
  }
  for (const m of maps) if (m.map!.of) link(find(m.map!.of), m);
  const byName = new Map(notes.filter((n) => !n.map && !n.drawing).map((n) => [placeName(n.title), n]));
  for (const m of maps) if (!m.map!.of && !atlas.place.has(m.path)) link(byName.get(placeName(m.title)) ?? null, m);
  const straight: [up: NoteMeta, down: NoteMeta][] = [];
  const put = (up: NoteMeta, down: NoteMeta) => {
    const list = atlas.above.get(down.path) ?? [];
    if (!list.includes(up)) atlas.above.set(down.path, [...list, up]);
  };
  for (const m of maps) {
    for (const p of m.map!.pins) {
      if (p.gm && player) continue;
      const to = find(p.to);
      const inner = to && (to.map ? to : atlas.own.get(to.path));
      if (!inner || inner.path === m.path) continue;
      if (to.map) straight.push([m, inner]);
      else put(m, inner);
    }
  }
  // A pin straight to a map may be a way back someone made by hand: not a way in when that map
  // already lies above this one. Maps with the most pins are taken as the wider ones.
  const isAbove = (map: NoteMeta, below: NoteMeta) => {
    const seenUp = new Set<string>();
    const queue = [below];
    for (let n = queue.pop(); n; n = queue.pop()) {
      if (n.path === map.path) return true;
      if (seenUp.has(n.path)) continue;
      seenUp.add(n.path);
      queue.push(...(atlas.above.get(n.path) ?? []));
    }
    return false;
  };
  straight.sort((a, b) => b[0].map!.pins.length - a[0].map!.pins.length);
  for (const [up, down] of straight) if (!isAbove(down, up)) put(up, down);
  return (kept[key] = atlas);
}

/** The map of a place, if it has one the viewer may see. */
export const ownMap = (note: NoteMeta, ctx: MapContext, player: boolean): NoteMeta | null => atlasOf(ctx, player).own.get(note.path) ?? null;
/** The place a map shows. */
export const mapPlace = (map: NoteMeta, ctx: MapContext, player: boolean): NoteMeta | null => atlasOf(ctx, player).place.get(map.path) ?? null;

/** The maps above this one, widest first. With several, the way through the most maps. */
export function mapTrail(map: NoteMeta, ctx: MapContext, player: boolean): NoteMeta[] {
  const { above } = atlasOf(ctx, player);
  const done = new Map<string, NoteMeta[]>();
  const walk = (m: NoteMeta): NoteMeta[] => {
    const known = done.get(m.path);
    if (known) return known;
    done.set(m.path, []); // places that pin each other end here
    let best: NoteMeta[] = [];
    for (const up of above.get(m.path) ?? []) {
      const way = [...walk(up), up];
      if (way.length > best.length && !way.includes(m) && !way.includes(map)) best = way;
    }
    done.set(m.path, best);
    return best;
  };
  return walk(map);
}

function trailHtml(self: NoteMeta | undefined, ctx: MapContext, player: boolean): string {
  if (!self) return '';
  const ups = mapTrail(self, ctx, player).flatMap((m) => {
    const href = ctx.noteHref(m.path);
    return href ? [`<a href="${escapeHtml(href)}">${escapeHtml(m.title)}</a>`] : [];
  });
  return ups.length ? `<nav class="wa-map-trail" aria-label="Maps around this one">${ups.join('<i aria-hidden="true">›</i>')}<i aria-hidden="true">›</i><span aria-current="page">${escapeHtml(self.title)}</span></nav>` : '';
}

export const plain = (s: string) =>
  s.replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/!?\[\[([^\]]+)\]\]/g, (_m, t: string) => basename(t)).replace(/[*_`~]/g, '');

const COLOR_RE = /^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i;

// Small glyphs drawn inside the marker (24×32 viewBox, centred on 12,12).
const GLYPHS: Record<string, string> = {
  city: 'M7 17v-5l2-1.5V8h2v2.5l1-.8 1 .8V7h2v3l2 1.5V17z',
  town: 'M7.5 17v-5L12 8l4.5 4v5h-3v-3h-3v3z',
  castle: 'M7 17v-7h1.5v1.5H10V10h1.3v1.5h1.4V10H14v1.5h1.5V10H17v7h-3.5v-2.5a1.5 1.5 0 0 0-3 0V17z',
  temple: 'M12 7l5 3H7zM8 11h1.5v5H8zm3.25 0h1.5v5h-1.5zm3.25 0H16v5h-1.5zM7 16.3h10v1.4H7z',
  ruin: 'M7.5 17v-6h2v6zm3.5 0v-4l2-1v5zm3.5 0V9.5h2V17z',
  dungeon: 'M7 17v-4a5 5 0 0 1 10 0v4h-3v-3.5a2 2 0 0 0-4 0V17z',
  forest: 'M12 7l4 5h-2l3 3.5h-4V17h-2v-1.5H7l3-3.5H8z',
  mountain: 'M6.5 17l4-7 2 3 1.5-2 3.5 6z',
  port: 'M11.2 9.6a1.6 1.6 0 1 1 1.6 0V15a3 3 0 0 0 2.4-2l-1.1-.2 2.2-1.6.5 2.7-.9-.4A4.7 4.7 0 0 1 12 16.8a4.7 4.7 0 0 1-3.9-3.3l-.9.4.5-2.7 2.2 1.6-1.1.2a3 3 0 0 0 2.4 2z',
  tavern: 'M8 9h6v8H8zm6 1.5h1.5a1.6 1.6 0 0 1 0 3.2H14v-1.1h1.4a.5.5 0 0 0 0-1H14z',
  camp: 'M12 7.5l5.5 9.5h-11zm0 4.5L10 17h4z',
  battle: 'M7.2 8.3l1.1-1.1 8.5 8.5-1.1 1.1zm9.6 0l-1.1-1.1-8.5 8.5 1.1 1.1z',
  person: 'M12 7.3a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6zM7.8 17a4.2 4.2 0 0 1 8.4 0z',
  map: 'M7 9l3-1.3 4 1.3 3-1.3V15l-3 1.3-4-1.3L7 16.3z',
};
const GLYPH_WORDS: [string, RegExp][] = [
  ['city', /\b(city|cities|capital|metropolis)\b/i],
  ['castle', /\b(castle|fort|fortress|keep|citadel|stronghold|tower|wall)s?\b|wall\b/i],
  ['temple', /\b(temple|shrine|church|chapel|monastery|abbey|cathedral|sanctum)s?\b|^temple/i],
  ['ruin', /\bruin/i],
  ['dungeon', /\b(dungeon|cave|cavern|mine|crypt|tomb|lair|catacomb|underlane)s?\b/i],
  ['forest', /\b(forest|wood|woods|grove|jungle|thicket)\b|wood$/i],
  ['mountain', /\b(mountain|peak|hill|volcano|crag|mount)s?\b|\bmt\.?\s/i],
  ['port', /\b(port|harbou?r|dock|docks|coast|bay|haven)\b|haven$/i],
  ['tavern', /\b(tavern|inn|pub|alehouse|winehouse)s?\b/i],
  ['camp', /\b(camp|encampment|outpost)s?\b/i],
  ['battle', /\b(battle|danger|war|monster|ambush|threat)s?\b/i],
  ['person', /\b(character|npc|person|people|creature|monster|faction)s?\b/i],
  ['town', /\b(town|village|hamlet|settlement|location|place|house|estate|manor|farm)s?\b/i],
];

/** The glyph for a pin's category, or for the place's name. */
export function glyphFor(...hints: (string | null | undefined)[]): string | null {
  for (const h of hints) {
    if (!h) continue;
    const key = h.toLowerCase().trim();
    if (GLYPHS[key]) return key;
    const hit = GLYPH_WORDS.find(([, re]) => re.test(h));
    if (hit) return hit[0];
  }
  return null;
}

const marker = (glyph: string | null) =>
  `<svg viewBox="0 0 24 32" aria-hidden="true"><path class="wa-pin-shape" d="M12 .5C5.6.5.5 5.6.5 12c0 8.3 11.5 19.3 11.5 19.3S23.5 20.3 23.5 12C23.5 5.6 18.4.5 12 .5z"/>${
    glyph ? `<path class="wa-pin-glyph" fill-rule="evenodd" d="${GLYPHS[glyph]}"/>` : '<circle cx="12" cy="12" r="4.6"/>'
  }</svg>`;

const titleCase = (s: string) => s.trim().replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const NOT_A_CATEGORY = new Set(['article', 'map', 'default', 'note', 'page', 'stub']);

export function renderMap(data: Frontmatter, ctx: MapContext, opts: { player: boolean; self?: NoteMeta }): string {
  if (String(data.type ?? '').toLowerCase() !== 'map') return '';
  const target = imageTarget(data.image);
  const url = target ? ctx.env.resolveFile(target) : null;
  if (!url) {
    return opts.player ? '' : `<div class="wa-map-missing">Add an <code>image:</code> to this map’s frontmatter to show it.</div>`;
  }
  const layers = [{ name: typeof data.image_name === 'string' ? data.image_name : 'Map', url }];
  if (Array.isArray(data.layers)) {
    for (const l of data.layers as unknown[]) {
      const r = (l && typeof l === 'object' ? l : { image: l }) as Record<string, unknown>;
      const t = imageTarget(r.image);
      const u = t ? ctx.env.resolveFile(t) : null;
      if (u) layers.push({ name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : layerName(t!), url: u });
    }
  }
  return renderMapFigure(url, readPins(data), ctx, { ...opts, layers, movable: true, regions: readRegions(data), fog: readFog(data) });
}

const layerName = (target: string) => titleCase(basename(target).replace(/\.[a-z0-9]+$/i, ''));

/** A pin to draw: x/y in percent of the image, or raw Leaflet coordinates placed in the browser. */
interface DrawPin extends Partial<MapPin> {
  lat?: number;
  lng?: number;
}

interface FigureOpts {
  player: boolean;
  /** The note the map is on, to know the maps around it. */
  self?: NoteMeta;
  bounds?: 'auto' | null;
  height?: string | null;
  layers?: { name: string; url: string }[];
  /** Frontmatter pins can be dragged in the editor (they carry data-src). */
  movable?: boolean;
  regions?: MapRegion[];
  fog?: { reveals: Reveal[]; aspect: number } | null;
}

let fogIds = 0;

function renderMapFigure(url: string, input: DrawPin[], ctx: MapContext, opts: FigureOpts): string {
  const fog = opts.fog ?? null;
  const pins = input.flatMap((p, i) => {
    if (p.gm && opts.player) return [];
    // Players don't get pins under the fog (not even in the page source).
    if (fog && opts.player && (p.x == null || p.y == null || !isRevealed(p.x, p.y, fog))) return [];
    const t = p.link ? linkTarget(p.link) : '';
    const note = t ? ctx.lookup(t) : null;
    const href = note ? ctx.noteHref(note.path) : null;
    // Players never learn that a hidden article exists, not even from a pin.
    if (t && !href && opts.player) return [];
    const label = p.label || note?.title || (t ? basename(t) : `Pin ${i + 1}`);
    // Category: the pin's own type, the linked note's type or a telling tag, then its kind.
    const noteType = note?.type && !NOT_A_CATEGORY.has(note.type.toLowerCase()) ? note.type : null;
    const tag = note?.tags.find((g) => glyphFor(g)) ?? null;
    const cat = note?.type === 'map' ? 'Map' : titleCase(p.type || noteType || tag || (note ? categoryOf(note).kind : 'Place'));
    const glyph = note?.type === 'map' ? 'map' : glyphFor(p.type, noteType, tag, label);
    const own = note ? ownMap(note, ctx, opts.player) : null;
    const into = own && own.path !== opts.self?.path ? ctx.noteHref(own.path) : null;
    return [{ p, i, label, note, href, missing: !!t && !href, cat, glyph, into }];
  });
  const catSlug = (c: string) => c.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  const pinHtml = pins
    .map(({ p, i, label, note, href, missing, cat, glyph, into }) => {
      const cls = ['wa-pin', p.gm && 'wa-pin-gm', missing && 'wa-pin-missing', (into || note?.map || note?.type === 'map') && 'wa-pin-submap'].filter(Boolean).join(' ');
      const img = note ? ctx.fileUrl(note.image ?? note.banner) : null;
      const summary = note ? (note.summary ? plain(note.summary) : note.excerpt) : null;
      const pos = p.x != null && p.y != null ? `left:${p.x}%;top:${p.y}%` : 'left:-999px;top:-999px';
      const attrs = [
        `class="${cls}"`,
        `style="${pos}${p.color ? `;--pin-color:${p.color}` : ''}"`,
        `data-cat="${escapeHtml(catSlug(cat))}"`,
        opts.movable && p.src != null ? `data-src="${p.src}"` : '',
        p.x == null && p.lat != null ? `data-lat="${p.lat}" data-lng="${p.lng}"` : '',
        `data-i="${i}"`,
        `data-label="${escapeHtml(label)}"`,
        note ? `data-kind="${escapeHtml(note.type === 'map' ? 'Map · click to explore' : categoryOf(note).kind)}"` : '',
        into ? `data-map="${escapeHtml(into)}"` : '',
        summary ? `data-summary="${escapeHtml(summary)}"` : '',
        img ? `data-img="${escapeHtml(img)}"` : '',
        p.gm ? 'data-gm="1"' : '',
        !opts.player && note ? `data-note="${escapeHtml(note.path)}"${note.publish && !note.gm ? '' : ' data-private="1"'}` : '',
        !opts.player && fog && p.x != null && p.y != null && !isRevealed(p.x, p.y, fog) ? 'data-fogged="1"' : '',
      ].filter(Boolean).join(' ');
      const inner = `<span class="wa-pin-marker">${marker(glyph)}</span><span class="wa-pin-label">${escapeHtml(label)}</span>`;
      return href ? `<a ${attrs} href="${escapeHtml(href)}">${inner}</a>` : `<span ${attrs} tabindex="0">${inner}</span>`;
    })
    .join('');

  const sorted = [...pins].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const cats = new Map<string, { label: string; glyph: string | null; n: number }>();
  for (const p of pins) {
    const c = cats.get(catSlug(p.cat)) ?? { label: p.cat, glyph: p.glyph, n: 0 };
    c.n++;
    cats.set(catSlug(p.cat), c);
  }
  const filters =
    cats.size > 1
      ? `<div class="wa-map-filters" role="group" aria-label="Show categories">${[...cats]
          .sort((a, b) => a[1].label.localeCompare(b[1].label))
          .map(([slug, c]) => `<button type="button" class="wa-chip active" data-cat="${escapeHtml(slug)}" aria-pressed="true">${escapeHtml(c.label)} <span>${c.n}</span></button>`)
          .join('')}</div>`
      : '';
  const legend = pins.length
    ? `<details class="wa-map-legend"><summary>Places on this map <span>${pins.length}</span></summary>${filters}<input class="wa-map-search" type="search" placeholder="Find a place…" aria-label="Find a place on this map"><ul>${sorted
        .map(({ i, label, p, cat }) => `<li data-cat="${escapeHtml(catSlug(cat))}"><button type="button" data-goto="${i}"${p.gm ? ' class="gm"' : ''}>${escapeHtml(label)}</button></li>`)
        .join('')}</ul></details>`
    : '';
  // Regions: outlined areas with an optional link, drawn under the pins.
  const regions = (opts.regions ?? []).flatMap((r) => {
    if (r.gm && opts.player) return [];
    const t = r.link ? linkTarget(r.link) : '';
    const note = t ? ctx.lookup(t) : null;
    const href = note ? ctx.noteHref(note.path) : null;
    if (t && !href && opts.player) return [];
    const label = r.name || note?.title || (t ? basename(t) : '');
    const [cx, cy] = centroid(r.points);
    const hidden = !!fog && opts.player && !isRevealed(cx, cy, fog);
    const summary = note ? (note.summary ? plain(note.summary) : note.excerpt) : null;
    const own = note ? ownMap(note, ctx, opts.player) : null;
    const into = own && own.path !== opts.self?.path ? ctx.noteHref(own.path) : note?.map ? href : null;
    return [{ r, label, note, href, cx, cy, hidden, summary, into }];
  });
  const regionSvg = regions.length
    ? `<svg class="wa-map-regions" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${regions
        .map(({ r, label, note, href, summary, into }) =>
          [
            `<polygon class="wa-region${r.gm ? ' wa-region-gm' : ''}" points="${r.points.map((p) => p.join(',')).join(' ')}"`,
            r.color ? ` style="--region-color:${r.color}"` : '',
            ` data-src="${r.src}" data-label="${escapeHtml(label || 'Region')}"`,
            note ? ` data-kind="${escapeHtml(categoryOf(note).kind)} · region"` : ' data-kind="Region"',
            href ? ` data-href="${escapeHtml(href)}"` : '',
            into ? ` data-map="${escapeHtml(into)}"` : '',
            summary ? ` data-summary="${escapeHtml(summary)}"` : '',
            r.gm ? ' data-gm="1"' : '',
            !opts.player && note ? ` data-note="${escapeHtml(note.path)}"${note.publish && !note.gm ? '' : ' data-private="1"'}` : '',
            '/>',
          ].join(''),
        )
        .join('')}</svg>${regions
        .filter((g) => g.label && !g.hidden)
        .map((g) => `<span class="wa-region-label${g.r.gm ? ' gm' : ''}" style="left:${g.cx.toFixed(2)}%;top:${g.cy.toFixed(2)}%">${escapeHtml(g.label)}</span>`)
        .join('')}`
    : '';

  // Fog of war: opaque for players, see-through for the GM.
  const fogId = `wf-fog-${++fogIds}`;
  const fogSvg = fog
    ? `<svg class="wa-map-fog${opts.player ? '' : ' gm'}" viewBox="0 0 100 100" preserveAspectRatio="none" data-aspect="${fog.aspect}" aria-hidden="true"><defs><filter id="${fogId}-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0.8"/></filter><mask id="${fogId}"><rect width="100" height="100" fill="white"/><g filter="url(#${fogId}-blur)">${fog.reveals
        .map((c) => `<ellipse cx="${c.x}" cy="${c.y}" rx="${c.r}" ry="${+(c.r * fog.aspect).toFixed(3)}" data-r="${c.r}" fill="black"/>`)
        .join('')}</g></mask></defs><rect class="wa-fog-fill" width="100" height="100" mask="url(#${fogId})"/></svg>`
    : '';

  const layers = opts.layers && opts.layers.length > 1
    ? `<div class="wa-map-layers" role="group" aria-label="Map layers">${opts.layers
        .map((l, i) => `<button type="button" data-layer="${escapeHtml(l.url)}"${i === 0 ? ' class="active" aria-pressed="true"' : ' aria-pressed="false"'}>${escapeHtml(l.name)}</button>`)
        .join('')}</div>`
    : '';

  const height = opts.height && /^\d+(\.\d+)?(px|vh|em|rem)$/.test(opts.height) ? ` style="--map-h:${opts.height}"` : '';
  return `${trailHtml(opts.self, ctx, opts.player)}<figure class="wa-map"${opts.movable ? ' data-own="1"' : ''}${opts.movable && !opts.player && opts.self ? ` data-path="${escapeHtml(opts.self.path)}"` : ''}${opts.bounds === 'auto' ? ' data-bounds="auto"' : ''} data-key="${escapeHtml(url)}"${height}>
<div class="wa-map-viewport"><div class="wa-map-canvas"><img src="${escapeHtml(url)}" alt="" draggable="false">${regionSvg}${fogSvg}${pinHtml}</div></div>
<div class="wa-map-tools" role="toolbar" aria-label="Map controls"><button type="button" data-act="in" aria-label="Zoom in" title="Zoom in">+</button><button type="button" data-act="out" aria-label="Zoom out" title="Zoom out">−</button><button type="button" data-act="reset" aria-label="Reset view" title="Reset view">⟲</button><button type="button" data-act="full" aria-label="Full screen" title="Full screen">⛶</button></div>
${layers}<div class="wa-map-popup" hidden></div>
${legend}
</figure>`;
}

// ---------------------------------------------------------------------------
// Obsidian Leaflet blocks
// ---------------------------------------------------------------------------

/**
 * Parses an Obsidian Leaflet block. Not plain YAML: keys like `marker:` may
 * repeat, and values like `[[Map.png]]` must stay text.
 */
export function parseLeafletBlock(source: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let current: string | null = null;
  const unquote = (v: string) => v.trim().replace(/^(['"])([\s\S]*)\1$/, '$2').trim();
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const item = /^\s+-\s+(.*)$/.exec(line) ?? (current ? /^-\s+(.*)$/.exec(line) : null);
    if (item && current) {
      out[current].push(unquote(item[1]));
      continue;
    }
    const kv = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    current = kv[1].toLowerCase();
    out[current] ??= [];
    if (kv[2].trim()) out[current].push(unquote(kv[2]));
  }
  return out;
}

/** Splits "type, lat, long, [[Link, with comma]], description" on commas outside [[ ]] and quotes. */
function splitMarker(s: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  let quote = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = '';
      else buf += c;
      continue;
    }
    if (c === '"' && !buf.trim()) {
      quote = c;
      continue;
    }
    if (s.startsWith('[[', i)) depth++;
    if (s.startsWith(']]', i) && depth) depth--;
    if (c === ',' && !depth) {
      parts.push(buf.trim());
      buf = '';
    } else buf += c;
  }
  parts.push(buf.trim());
  return parts;
}

const GM_MARKER_RE = /^(gm|dm|secret|hidden|private)\b/i;

/**
 * Renders a ```leaflet block as an interactive image map. Markers come from
 * `marker:` lines ("type, lat, long, [[link]], description"). Marker types
 * named gm/dm/secret/hidden/private are GM-only. Real-world tile maps (no
 * `image:`) need the plugin and are left out.
 */
export function renderLeaflet(source: string, ctx: MapContext, opts: { player: boolean; self?: NoteMeta }): string {
  const cfg = parseLeafletBlock(source);
  // `image: [[A.png]], [[B.png]]` or a list of images: the first is shown, the rest are layers.
  const images = (cfg.image ?? []).flatMap((v) => {
    const links = [...v.matchAll(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g)].map((m) => ({ target: m[1].trim(), name: m[2]?.trim() }));
    return links.length ? links : v.split(',').map((t) => ({ target: t.trim(), name: undefined as string | undefined })).filter((l) => l.target);
  });
  const first = images[0]?.target ?? '';
  const url = first ? ctx.env.resolveFile(first) : null;
  const layers = images.flatMap((l) => {
    const u = ctx.env.resolveFile(l.target);
    return u ? [{ name: l.name || layerName(l.target), url: u }] : [];
  });
  if (!url) {
    return opts.player
      ? ''
      : `<div class="plugin-block">This Leaflet map has no image Worldforge can find${first ? ` (<code>${escapeHtml(first)}</code>)` : ''}. Real-world tile maps still need the Obsidian plugin.</div>`;
  }

  type Bounds = [[number, number], [number, number]];
  let bounds: Bounds | null = null;
  try {
    const b = JSON.parse((cfg.bounds ?? [])[0] ?? 'null') as unknown;
    if (Array.isArray(b) && b.length === 2 && b.flat().length === 4 && b.flat().every((n) => typeof n === 'number')) bounds = b as unknown as Bounds;
  } catch {
    // no usable bounds: placed in the browser from the image size
  }

  const pins: DrawPin[] = [];
  for (const m of cfg.marker ?? []) {
    const [type = '', latS, lngS, link = '', description = ''] = splitMarker(m);
    const lat = Number(latS);
    const lng = Number(lngS);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const pin: DrawPin = {
      link: link && !/^https?:/i.test(link) ? link : undefined,
      label: description.replace(/^\[\[|\]\]$/g, '') || undefined,
      gm: GM_MARKER_RE.test(type),
      ...(type && !/^default$/i.test(type) && !GM_MARKER_RE.test(type) ? { type } : {}),
    };
    if (bounds) {
      const [[lat0, lng0], [lat1, lng1]] = bounds;
      const x = ((lng - lng0) / (lng1 - lng0)) * 100;
      const y = ((lat1 - lat) / (lat1 - lat0)) * 100;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      pin.x = Math.round(x * 100) / 100;
      pin.y = Math.round(y * 100) / 100;
    } else {
      pin.lat = lat;
      pin.lng = lng;
    }
    pins.push(pin);
  }
  return renderMapFigure(url, pins, ctx, { ...opts, bounds: bounds ? null : 'auto', height: (cfg.height ?? [])[0] ?? null, layers });
}

const FM_RE = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** Adds a pin to a note's frontmatter, keeping the rest of the YAML as written. */
export function addPin(raw: string, pin: MapPin): string {
  const fm = FM_RE.exec(raw);
  const doc = YAML.parseDocument(fm?.[1] ?? '') as unknown as YAML.Document;
  if (!YAML.isMap(doc.contents)) doc.contents = doc.createNode({});

  const clean: Record<string, unknown> = { x: Math.round(pin.x * 10) / 10, y: Math.round(pin.y * 10) / 10 };
  if (pin.link) clean.link = pin.link;
  if (pin.label) clean.label = pin.label;
  if (pin.gm) clean.gm = true;
  if (pin.type) clean.type = pin.type;
  const node = doc.createNode(clean);
  node.flow = true;

  const existing = doc.get('pins');
  if (YAML.isSeq(existing)) existing.add(node);
  else {
    const seq = new YAML.YAMLSeq();
    seq.items.push(node);
    doc.set('pins', seq);
  }

  const yamlText = doc.toString({ lineWidth: 0 }).trimEnd();
  const rest = fm ? raw.slice(fm[0].length) : raw;
  return `---\n${yamlText}\n---\n${rest}`;
}

/** Moves frontmatter pin number `src` to x/y (percent), keeping everything else as written. */
export function movePin(raw: string, src: number, x: number, y: number): string {
  const fm = FM_RE.exec(raw);
  if (!fm) return raw;
  const doc = YAML.parseDocument(fm[1] ?? '') as unknown as YAML.Document;
  const pins = doc.get('pins');
  if (!YAML.isSeq(pins)) return raw;
  const pin = pins.items[src];
  if (!YAML.isMap(pin)) return raw;
  pin.set('x', Math.round(Math.min(100, Math.max(0, x)) * 10) / 10);
  pin.set('y', Math.round(Math.min(100, Math.max(0, y)) * 10) / 10);
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const yamlText = doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd().replace(/\r?\n/g, eol);
  return `---${eol}${yamlText}${eol}---${eol}${raw.slice(fm[0].length)}`;
}

function editFrontmatter(raw: string, edit: (doc: YAML.Document) => void): string {
  const fm = FM_RE.exec(raw);
  const doc = YAML.parseDocument(fm?.[1] ?? '') as unknown as YAML.Document;
  if (!YAML.isMap(doc.contents)) doc.contents = doc.createNode({});
  edit(doc);
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const yamlText = doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd().replace(/\r?\n/g, eol);
  return `---${eol}${yamlText}${eol}---${eol}${fm ? raw.slice(fm[0].length) : raw}`;
}

const round1 = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;

function appendFlow(doc: YAML.Document, key: string, value: Record<string, unknown>) {
  const node = doc.createNode(value) as YAML.YAMLMap;
  node.flow = true;
  const seq = doc.get(key);
  if (YAML.isSeq(seq)) seq.add(node);
  else {
    const fresh = new YAML.YAMLSeq();
    fresh.items.push(node);
    doc.set(key, fresh);
  }
}

/** Adds a region (points in percent) to a map note. */
export function addRegion(raw: string, region: Omit<MapRegion, 'src'>): string {
  return editFrontmatter(raw, (doc) => {
    const v: Record<string, unknown> = {};
    if (region.name) v.name = region.name;
    if (region.link) v.link = region.link;
    if (region.color) v.color = region.color;
    if (region.gm) v.gm = true;
    const pts = doc.createNode(region.points.map(([x, y]) => [round1(x), round1(y)])) as YAML.YAMLSeq;
    pts.flow = true;
    pts.items.forEach((i) => ((i as YAML.YAMLSeq).flow = true));
    const node = doc.createNode(v) as YAML.YAMLMap;
    node.flow = true;
    node.set('points', pts);
    const seq = doc.get('regions');
    if (YAML.isSeq(seq)) seq.add(node);
    else {
      const fresh = new YAML.YAMLSeq();
      fresh.items.push(node);
      doc.set('regions', fresh);
    }
  });
}

export function removeRegion(raw: string, src: number): string {
  return editFrontmatter(raw, (doc) => {
    const seq = doc.get('regions');
    if (YAML.isSeq(seq)) seq.items.splice(src, 1);
    if (YAML.isSeq(seq) && !seq.items.length) doc.delete('regions');
  });
}

/** Fog of war edits: turn it on or off, reveal a circle, hide the circle under a point, or reset. */
export function editFog(
  raw: string,
  op: { on: boolean; aspect?: number } | { reveal: Reveal; aspect?: number } | { hideAt: { x: number; y: number }; aspect: number } | { all: boolean },
): string {
  return editFrontmatter(raw, (doc) => {
    const setAspect = (a?: number) => {
      if (a && Number.isFinite(a) && !doc.has('image_aspect')) doc.set('image_aspect', Math.round(a * 1000) / 1000);
    };
    if ('on' in op) {
      if (op.on) {
        doc.set('fog', true);
        setAspect(op.aspect);
      } else doc.delete('fog');
    } else if ('reveal' in op) {
      doc.set('fog', true);
      setAspect(op.aspect);
      appendFlow(doc, 'revealed', { x: round1(op.reveal.x), y: round1(op.reveal.y), r: Math.round(op.reveal.r * 10) / 10 });
    } else if ('hideAt' in op) {
      const seq = doc.get('revealed');
      if (!YAML.isSeq(seq)) return;
      const a = Number(doc.get('image_aspect')) || op.aspect || 1;
      // Remove the newest circle that contains the point.
      for (let i = seq.items.length - 1; i >= 0; i--) {
        const c = (seq.items[i] as YAML.YAMLMap).toJSON?.() as { x?: number; y?: number; r?: number } | undefined;
        if (c && c.x != null && c.y != null && c.r != null && Math.hypot(op.hideAt.x - c.x, (op.hideAt.y - c.y) / a) <= c.r) {
          seq.items.splice(i, 1);
          break;
        }
      }
    } else {
      doc.delete('revealed');
      if (op.all) appendFlow(doc, 'revealed', { x: 50, y: 50, r: 200 });
    }
  });
}

/** Shows players a pin or region, or hides it from them. A pin under the fog gets a clearing around it. */
export function showOnMap(raw: string, list: 'pins' | 'regions', src: number, show: boolean): string {
  return editFrontmatter(raw, (doc) => {
    const all = doc.get(list);
    const item = YAML.isSeq(all) ? all.items[src] : null;
    if (!YAML.isMap(item)) return;
    item.delete('secret');
    if (show) item.delete('gm');
    else item.set('gm', true);
    const data = doc.toJSON() as Frontmatter;
    const fog = readFog(data);
    const pin = list === 'pins' ? readPins(data).find((p) => p.src === src) : null;
    if (show && fog && pin && !isRevealed(pin.x, pin.y, fog)) appendFlow(doc, 'revealed', { x: round1(pin.x), y: round1(pin.y), r: 6 });
  });
}
