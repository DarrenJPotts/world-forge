/**
 * The relationship graph page: people, factions and places joined by the
 * relations in their frontmatter (see shared/relations.ts). The layout is
 * computed here, deterministically, so the player site needs no heavy script;
 * shared/interactive.ts adds pan, zoom, highlighting and filters.
 */
import { escapeHtml } from './markdown';
import { RELATION_GROUP, type RelationKind, type ShownRelation } from './relations';
import { categoryOf, type NoteMeta } from './types';

export interface GraphNode {
  path: string;
  x: number;
  y: number;
  degree: number;
}

export interface GraphEdge {
  a: string;
  b: string;
  kind: RelationKind;
  label?: string;
  gm: boolean;
}

/** "B — A’s <noun>": what B is to A. */
const NOUN: Record<RelationKind, string> = { parent: 'parent', child: 'child', spouse: 'spouse', sibling: 'sibling', ally: 'ally', enemy: 'enemy', mentor: 'mentor', student: 'student', memberOf: 'faction', member: 'member', leader: 'leader', leads: 'follower', other: 'relation' };

export const W = 1200;
export const H = 800;

/** Unique undirected edges (one per pair and kind) from the relation index. */
export function graphEdges(index: Map<string, ShownRelation[]>): GraphEdge[] {
  const out = new Map<string, GraphEdge>();
  for (const [from, rels] of index) {
    for (const r of rels) {
      if (r.inferred) continue;
      const [a, b] = from < r.path ? [from, r.path] : [r.path, from];
      const key = `${a}|${b}|${RELATION_GROUP[r.kind]}`;
      if (!out.has(key)) out.set(key, { a: from, b: r.path, kind: r.kind, gm: r.gm, ...(r.label ? { label: r.label } : {}) });
    }
  }
  return [...out.values()];
}

/** Seeded pseudo-random numbers so the layout is the same on every build. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** A force-directed layout (Fruchterman–Reingold), scaled to fill the W×H box. */
export function layoutGraph(paths: string[], edges: GraphEdge[]): GraphNode[] {
  const n = paths.length;
  if (!n) return [];
  const idx = new Map(paths.map((p, i) => [p, i]));
  const rand = rng(n * 7919 + edges.length);
  const pos = paths.map((_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { x: Math.cos(a) * 300 + rand() * 40, y: Math.sin(a) * 300 + rand() * 40 };
  });
  const links = edges.map((e) => [idx.get(e.a)!, idx.get(e.b)!] as const).filter(([a, b]) => a != null && b != null);
  const degree = new Array(n).fill(0);
  for (const [a, b] of links) {
    degree[a]++;
    degree[b]++;
  }
  const k = Math.sqrt((W * H) / n) * 0.55;
  let t = W / 8;
  const iterations = Math.min(400, 120 + n * 2);
  for (let it = 0; it < iterations; it++) {
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i].x - pos[j].x;
        let dy = pos[i].y - pos[j].y;
        let d = Math.hypot(dx, dy);
        if (d < 0.01) {
          dx = rand() - 0.5;
          dy = rand() - 0.5;
          d = 0.01;
        }
        const f = (k * k) / d;
        disp[i].x += (dx / d) * f;
        disp[i].y += (dy / d) * f;
        disp[j].x -= (dx / d) * f;
        disp[j].y -= (dy / d) * f;
      }
    }
    for (const [a, b] of links) {
      const dx = pos[a].x - pos[b].x;
      const dy = pos[a].y - pos[b].y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = (d * d) / k;
      disp[a].x -= (dx / d) * f;
      disp[a].y -= (dy / d) * f;
      disp[b].x += (dx / d) * f;
      disp[b].y += (dy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      // Gentle pull to the centre keeps separate clusters on screen.
      disp[i].x -= pos[i].x * 0.02 * k * 0.05;
      disp[i].y -= pos[i].y * 0.02 * k * 0.05;
      const d = Math.max(0.01, Math.hypot(disp[i].x, disp[i].y));
      pos[i].x += (disp[i].x / d) * Math.min(d, t);
      pos[i].y += (disp[i].y / d) * Math.min(d, t);
    }
    t = Math.max(1, t * 0.97);
  }
  const xs = pos.map((p) => p.x);
  const ys = pos.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = 80;
  const sx = (W - pad * 2) / Math.max(1, x1 - x0);
  const sy = (H - pad * 2) / Math.max(1, y1 - y0);
  const s = Math.min(sx, sy);
  const ox = (W - (x1 - x0) * s) / 2;
  const oy = (H - (y1 - y0) * s) / 2;
  return paths.map((path, i) => ({ path, x: Math.round(ox + (pos[i].x - x0) * s), y: Math.round(oy + (pos[i].y - y0) * s), degree: degree[i] }));
}

const GROUP_LABELS: Record<string, string> = { family: 'Family', ally: 'Allies', enemy: 'Enemies', mentor: 'Mentors', faction: 'Factions', other: 'Other' };

/** Renders the graph's SVG and controls. `noteOf` gives a visible note by path. */
export function renderGraph(
  index: Map<string, ShownRelation[]>,
  ctx: { noteHref(path: string): string | null; fileUrl(t: string | null): string | null; lookup(t: string): NoteMeta | null },
): string | null {
  const edges = graphEdges(index).filter((e) => ctx.noteHref(e.a) && ctx.noteHref(e.b));
  const paths = [...new Set(edges.flatMap((e) => [e.a, e.b]))].sort();
  if (!paths.length) return null;
  const nodes = layoutGraph(paths, edges);
  const at = new Map(nodes.map((n) => [n.path, n]));
  const groups = [...new Set(edges.map((e) => RELATION_GROUP[e.kind]))];
  const cats = new Map<string, number>();

  const edgeSvg = edges
    .map((e) => {
      const a = at.get(e.a)!;
      const b = at.get(e.b)!;
      const g = RELATION_GROUP[e.kind];
      const title = `${ctx.lookup(e.b)?.title ?? ''} — ${ctx.lookup(e.a)?.title ?? ''}’s ${e.label?.toLowerCase() ?? NOUN[e.kind]}${e.gm ? ' (GM only)' : ''}`;
      return `<line class="wa-g-edge g-${g}${e.gm ? ' gm' : ''}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" data-a="${escapeHtml(e.a)}" data-b="${escapeHtml(e.b)}" data-group="${g}"><title>${escapeHtml(title)}</title></line>`;
    })
    .join('');

  const nodeSvg = nodes
    .map((n) => {
      const note = ctx.lookup(n.path);
      const href = ctx.noteHref(n.path)!;
      const cat = note ? categoryOf(note) : null;
      if (cat && !cats.has(cat.slug)) cats.set(cat.slug, cats.size);
      const ci = cat ? cats.get(cat.slug)! % 6 : 0;
      const r = Math.min(30, 13 + n.degree * 2);
      const img = note ? ctx.fileUrl(note.image ?? note.banner) : null;
      const clip = `wfg-${nodes.indexOf(n)}`;
      return `<a class="wa-g-node c-${ci}" href="${escapeHtml(href)}" data-path="${escapeHtml(n.path)}" data-name="${escapeHtml((note?.title ?? n.path).toLowerCase())}" transform="translate(${n.x} ${n.y})"><title>${escapeHtml(`${note?.title ?? n.path}${cat ? ` · ${cat.kind}` : ''}`)}</title>${
        img
          ? `<clipPath id="${clip}"><circle r="${r}"/></clipPath><circle class="wa-g-dot" r="${r}"/><image href="${escapeHtml(img)}" x="${-r}" y="${-r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clip})"/><circle class="wa-g-ring" r="${r}"/>`
          : `<circle class="wa-g-dot" r="${r}"/><circle class="wa-g-ring" r="${r}"/>`
      }<text y="${r + 15}">${escapeHtml(note?.title ?? n.path)}</text></a>`;
    })
    .join('');

  const chips = groups.length > 1
    ? `<div class="wa-g-filters" role="group" aria-label="Show relations">${groups
        .map((g) => `<button type="button" class="wa-chip active g-${g}" data-group="${g}" aria-pressed="true"><i></i>${GROUP_LABELS[g]}</button>`)
        .join('')}</div>`
    : '';

  return `<div class="wa-graph" data-graph><div class="wa-g-controls"><input class="wa-g-search" type="search" placeholder="Find someone…" aria-label="Find a person or faction">${chips}</div>
<div class="wa-g-view"><svg class="wa-g-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Relationship graph"><g class="wa-g-world">${edgeSvg}${nodeSvg}</g></svg>
<div class="wa-map-tools" role="toolbar" aria-label="Graph controls"><button type="button" data-act="in" aria-label="Zoom in">+</button><button type="button" data-act="out" aria-label="Zoom out">−</button><button type="button" data-act="reset" aria-label="Reset view">⟲</button></div></div>
<p class="wa-g-hint">${nodes.length} people and groups · ${edges.length} relations. Hover to highlight connections; click to open.</p></div>`;
}
