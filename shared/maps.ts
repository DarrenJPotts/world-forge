/**
 * Interactive maps. A map is a note with `type: map`, an `image`, and pins in
 * its frontmatter, so it stays plain Markdown that Obsidian can still open:
 *
 *   type: map
 *   image: "[[Marrow.webp]]"
 *   pins:
 *     - { x: 41.2, y: 55, link: "[[Marrowgate]]", label: Marrowgate }
 *     - { x: 12, y: 30, label: Smugglers' cove, gm: true }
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
}

export function readPins(data: Frontmatter): MapPin[] {
  if (!Array.isArray(data.pins)) return [];
  const pins: MapPin[] = [];
  for (const p of data.pins as unknown[]) {
    if (!p || typeof p !== 'object') continue;
    const r = p as Record<string, unknown>;
    const x = Number(r.x);
    const y = Number(r.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    pins.push({
      x: Math.min(100, Math.max(0, x)),
      y: Math.min(100, Math.max(0, y)),
      link: typeof r.link === 'string' ? r.link : undefined,
      label: typeof r.label === 'string' ? r.label : undefined,
      gm: r.gm === true || r.secret === true,
    });
  }
  return pins;
}

function linkTarget(link: string): string {
  const m = /^!?\[\[([^\]]+)\]\]$/.exec(link.trim());
  return parseLinkInner(m ? m[1] : link).target;
}

export const plain = (s: string) =>
  s.replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/!?\[\[([^\]]+)\]\]/g, (_m, t: string) => basename(t)).replace(/[*_`~]/g, '');

const MARKER = '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 .5C5.6.5.5 5.6.5 12c0 8.3 11.5 19.3 11.5 19.3S23.5 20.3 23.5 12C23.5 5.6 18.4.5 12 .5z"/><circle cx="12" cy="12" r="4.6"/></svg>';

export function renderMap(data: Frontmatter, ctx: MapContext, opts: { player: boolean }): string {
  if (String(data.type ?? '').toLowerCase() !== 'map') return '';
  const target = imageTarget(data.image);
  const url = target ? ctx.env.resolveFile(target) : null;
  if (!url) {
    return opts.player ? '' : `<div class="wa-map-missing">Add an <code>image:</code> to this map’s frontmatter to show it.</div>`;
  }
  return renderMapFigure(url, readPins(data), ctx, opts);
}

/** A pin to draw: x/y in percent of the image, or raw Leaflet coordinates placed in the browser. */
interface DrawPin extends Partial<MapPin> {
  lat?: number;
  lng?: number;
}

function renderMapFigure(url: string, input: DrawPin[], ctx: MapContext, opts: { player: boolean; bounds?: 'auto' | null; height?: string | null }): string {
  const pins = input.flatMap((p, i) => {
    if (p.gm && opts.player) return [];
    const t = p.link ? linkTarget(p.link) : '';
    const note = t ? ctx.lookup(t) : null;
    const href = note ? ctx.noteHref(note.path) : null;
    // Players never learn that a hidden article exists, not even from a pin.
    if (t && !href && opts.player) return [];
    const label = p.label || note?.title || (t ? basename(t) : `Pin ${i + 1}`);
    return [{ p, i, label, note, href, missing: !!t && !href }];
  });

  const pinHtml = pins
    .map(({ p, i, label, note, href, missing }) => {
      const cls = ['wa-pin', p.gm && 'wa-pin-gm', missing && 'wa-pin-missing', note?.type === 'map' && 'wa-pin-submap'].filter(Boolean).join(' ');
      const img = note ? ctx.fileUrl(note.image ?? note.banner) : null;
      const summary = note ? (note.summary ? plain(note.summary) : note.excerpt) : null;
      const pos = p.x != null && p.y != null ? `left:${p.x}%;top:${p.y}%` : 'left:-999px;top:-999px';
      const attrs = [
        `class="${cls}"`,
        `style="${pos}"`,
        p.x == null && p.lat != null ? `data-lat="${p.lat}" data-lng="${p.lng}"` : '',
        `data-i="${i}"`,
        `data-label="${escapeHtml(label)}"`,
        note ? `data-kind="${escapeHtml(note.type === 'map' ? 'Map · click to explore' : categoryOf(note).kind)}"` : '',
        summary ? `data-summary="${escapeHtml(summary)}"` : '',
        img ? `data-img="${escapeHtml(img)}"` : '',
        p.gm ? 'data-gm="1"' : '',
      ].filter(Boolean).join(' ');
      const inner = `<span class="wa-pin-marker">${MARKER}</span><span class="wa-pin-label">${escapeHtml(label)}</span>`;
      return href ? `<a ${attrs} href="${escapeHtml(href)}">${inner}</a>` : `<span ${attrs} tabindex="0">${inner}</span>`;
    })
    .join('');

  const sorted = [...pins].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const legend = pins.length
    ? `<details class="wa-map-legend"><summary>Places on this map <span>${pins.length}</span></summary><input class="wa-map-search" type="search" placeholder="Find a place…" aria-label="Find a place on this map"><ul>${sorted
        .map(({ i, label, p }) => `<li><button type="button" data-goto="${i}"${p.gm ? ' class="gm"' : ''}>${escapeHtml(label)}</button></li>`)
        .join('')}</ul></details>`
    : '';

  const height = opts.height && /^\d+(\.\d+)?(px|vh|em|rem)$/.test(opts.height) ? ` style="--map-h:${opts.height}"` : '';
  return `<figure class="wa-map"${opts.bounds === 'auto' ? ' data-bounds="auto"' : ''} data-key="${escapeHtml(url)}"${height}>
<div class="wa-map-viewport"><div class="wa-map-canvas"><img src="${escapeHtml(url)}" alt="" draggable="false">${pinHtml}</div></div>
<div class="wa-map-tools" role="toolbar" aria-label="Map controls"><button type="button" data-act="in" aria-label="Zoom in" title="Zoom in">+</button><button type="button" data-act="out" aria-label="Zoom out" title="Zoom out">−</button><button type="button" data-act="reset" aria-label="Reset view" title="Reset view">⟲</button><button type="button" data-act="full" aria-label="Full screen" title="Full screen">⛶</button></div>
<div class="wa-map-popup" hidden></div>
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
export function renderLeaflet(source: string, ctx: MapContext, opts: { player: boolean }): string {
  const cfg = parseLeafletBlock(source);
  const imageRaw = (cfg.image ?? [])[0] ?? '';
  // `image: [[A.png]], [[B.png]]` (layers) or a plain path: use the first.
  const first = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/.exec(imageRaw)?.[1] ?? imageRaw.split(',')[0];
  const url = first ? ctx.env.resolveFile(first.trim()) : null;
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
  return renderMapFigure(url, pins, ctx, { player: opts.player, bounds: bounds ? null : 'auto', height: (cfg.height ?? [])[0] ?? null });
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
