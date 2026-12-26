/**
 * The web of the world: every note as a point, joined by its links, with relationships and factions
 * drawn over them. This works out who is joined to whom and writes the page; shared/webview.ts
 * draws it in the browser and lets you drill into it.
 */
import { escapeHtml } from './markdown';
import { RELATION_GROUP, type ShownRelation } from './relations';
import { categoryOf, folderLabel, type NoteMeta } from './types';

export type WebGroup = 'family' | 'ally' | 'enemy' | 'mentor' | 'faction' | 'other' | 'tie' | 'link';

export interface WebNode {
  /** The note, by path in the editor; players' pages carry no paths. */
  p?: string;
  /** Its page. */
  u: string;
  t: string;
  /** "Character" */
  k: string;
  /** Which category, by place in the list. */
  c: number;
  /** A faction, or anything with members. */
  f?: 1;
  /** An index or home page, which links to everything. */
  h?: 1;
  /** Only the GM sees this note. */
  g?: 1;
  i?: string;
  s?: string;
}

/** a, b, how they are joined, in words ("b is a's …"), and whether only the GM knows. */
export type WebEdge = [a: number, b: number, group: WebGroup, word: string, gm?: 1];

export interface WebData {
  cats: { label: string; off?: 1 }[];
  nodes: WebNode[];
  edges: WebEdge[];
  /** The note to open on. */
  focus?: number;
  /** Relations can be added (the editor). */
  edit?: 1;
}

const FACTION = /^(faction|organi[sz]ation|guild|house|noble house|clan|order|company|cult|gang|tribe)$/i;
const HUB = /\b(home|index|hub|overview|journal)\b/i;
const NOUN: Record<ShownRelation['kind'], string> = { parent: 'parent', child: 'child', spouse: 'spouse', sibling: 'sibling', ally: 'ally', enemy: 'enemy', mentor: 'mentor', student: 'student', memberOf: 'faction', member: 'member', leader: 'leader', leads: 'follower', other: 'relation' };
/** The same edge read from the other end. */
export const REVERSE: Record<string, string> = { parent: 'child', child: 'parent', mentor: 'student', student: 'mentor', faction: 'member', member: 'faction', leader: 'follower', follower: 'leader' };

export function isFaction(n: NoteMeta, relations?: Map<string, ShownRelation[]>): boolean {
  return FACTION.test(n.type ?? '') || !!relations?.get(n.path)?.some((r) => r.kind === 'member' || r.kind === 'leader');
}

/** The faction whose own folder a note is kept in: "Guilds/The Lamplighters/Orla.md" beside "The Lamplighters.md". */
export function factionFolders(factions: NoteMeta[]): (path: string) => string | null {
  const plain = (s: string) => folderLabel(s).toLowerCase().replace(/^the\s+/, '');
  const byFolder = new Map<string, string>();
  for (const f of factions) {
    const parts = f.path.split('/');
    if (parts.length > 1 && plain(parts[parts.length - 2]) === plain(parts[parts.length - 1].replace(/\.md$/i, ''))) byFolder.set(parts.slice(0, -1).join('/').toLowerCase(), f.path);
  }
  return (path) => {
    const parts = path.toLowerCase().split('/').slice(0, -1);
    for (; parts.length; parts.pop()) {
      const hit = byFolder.get(parts.join('/'));
      if (hit) return hit.toLowerCase() === path.toLowerCase() ? null : hit;
    }
    return null;
  };
}

export interface WebContext {
  notes: NoteMeta[];
  relations: Map<string, ShownRelation[]>;
  noteHref(path: string): string | null;
  fileUrl(target: string | null): string | null;
  player: boolean;
}

export function webData(ctx: WebContext, opts: { focus?: string; edit?: boolean } = {}): WebData {
  const notes = ctx.notes.filter((n) => !n.drawing && ctx.noteHref(n.path)).sort((a, b) => a.path.localeCompare(b.path));
  const at = new Map(notes.map((n, i) => [n.path, i]));
  const cats: (WebData['cats'][number] & { slug: string })[] = [];
  const nodes = notes.map((n): WebNode => {
    const cat = categoryOf(n);
    let c = cats.findIndex((x) => x.slug === cat.slug);
    // Session notes and handouts name everyone, which would draw everyone together.
    if (c < 0) c = cats.push({ slug: cat.slug, label: cat.label, ...(/^(sessions?|session reports?|handouts?|templates?|archived?)$/i.test(cat.label) ? { off: 1 as const } : {}) }) - 1;
    const img = ctx.fileUrl(n.image ?? n.banner);
    const s = n.summary ?? n.excerpt;
    return {
      ...(ctx.player ? {} : { p: n.path }),
      u: ctx.noteHref(n.path)!,
      t: n.title,
      k: cat.kind,
      c,
      ...(isFaction(n, ctx.relations) ? { f: 1 as const } : {}),
      ...(n.home || HUB.test(n.title) ? { h: 1 as const } : {}),
      ...(!ctx.player && !n.publish ? { g: 1 as const } : {}),
      ...(img ? { i: img } : {}),
      ...(s ? { s: s.replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]|[*_`]/g, '$1').slice(0, 160) } : {}),
    };
  });

  const edges: WebEdge[] = [];
  const typed = new Set<string>();
  const pair = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const seen = new Set<string>();
  for (const [from, rels] of ctx.relations)
    for (const r of rels) {
      const a = at.get(from);
      const b = at.get(r.path);
      if (r.inferred || a === undefined || b === undefined || a === b) continue;
      const group = RELATION_GROUP[r.kind];
      // Written on both notes: one line.
      const key = `${pair(a, b)}|${group}`;
      if (seen.has(key)) continue;
      seen.add(key);
      typed.add(pair(a, b));
      edges.push([a, b, group, r.label?.toLowerCase() ?? NOUN[r.kind], ...(r.gm ? [1 as const] : [])] as WebEdge);
    }

  // Ties to factions that nobody wrote down as membership: kept in its folder, or linked with it.
  const folderOf = ctx.player ? () => null : factionFolders(notes.filter((n) => isFaction(n, ctx.relations)));
  notes.forEach((n, a) => {
    const f = folderOf(n.path);
    const b = f ? at.get(f) : undefined;
    if (b === undefined || typed.has(pair(a, b))) return;
    typed.add(pair(a, b));
    edges.push([a, b, 'tie', 'kept in its folder']);
  });
  notes.forEach((n, a) => {
    for (const to of ctx.player ? n.publicLinks : n.links) {
      const b = at.get(to);
      if (b === undefined || b === a || typed.has(pair(a, b))) continue;
      typed.add(pair(a, b));
      const tie = !!nodes[a].f !== !!nodes[b].f || (!!nodes[a].f && !!nodes[b].f);
      edges.push([a, b, tie ? 'tie' : 'link', 'linked']);
    }
  });
  const focus = opts.focus ? at.get(opts.focus) : undefined;
  return { cats: cats.map(({ slug: _, ...c }) => c), nodes, edges, ...(focus !== undefined ? { focus } : {}), ...(opts.edit ? { edit: 1 as const } : {}) };
}

/** How factions are joined through their people: each pair, with who joins them and how. */
export interface FactionTie {
  a: number;
  b: number;
  group: WebGroup;
  through: WebEdge[];
}

/** The factions each note belongs to: as a member or leader first, then by its folder. */
export function memberships(d: Pick<WebData, 'nodes' | 'edges'>): number[][] {
  const out = d.nodes.map(() => [] as number[]);
  const put = (n: number, f: number) => {
    if (!d.nodes[n].f && !out[n].includes(f)) out[n].push(f);
  };
  for (const want of ['faction', 'tie'] as const)
    for (const [a, b, group, word] of d.edges) {
      if (group !== want || (want === 'tie' && word === 'linked')) continue;
      if (d.nodes[b].f) put(a, b);
      if (d.nodes[a].f) put(b, a);
    }
  return out;
}

const WEIGHT: Record<WebGroup, number> = { enemy: 7, ally: 6, family: 5, faction: 4, mentor: 3, other: 2, tie: 1, link: 0 };

export function factionTies(d: Pick<WebData, 'nodes' | 'edges'>): FactionTie[] {
  const of = memberships(d);
  const ties = new Map<string, FactionTie>();
  const add = (a: number, b: number, e: WebEdge) => {
    if (a === b) return;
    const [x, y] = a < b ? [a, b] : [b, a];
    const t = ties.get(`${x}|${y}`) ?? { a: x, b: y, group: 'link' as WebGroup, through: [] };
    if (!t.through.includes(e)) t.through.push(e);
    if (WEIGHT[e[2]] > WEIGHT[t.group]) t.group = e[2];
    ties.set(`${x}|${y}`, t);
  };
  for (const e of d.edges) {
    // Belonging to a faction isn't a tie to another; someone in two is counted below.
    if (of[e[0]].includes(e[1]) || of[e[1]].includes(e[0])) continue;
    const sides = [e[0], e[1]].map((n) => (d.nodes[n].f ? [n] : of[n]));
    for (const a of sides[0]) for (const b of sides[1]) add(a, b, e);
  }
  // Someone in two factions joins them.
  of.forEach((fs, n) => fs.forEach((a, i) => fs.slice(i + 1).forEach((b) => add(a, b, [n, b, 'faction', 'in both']))));
  return [...ties.values()].sort((a, b) => b.through.length - a.through.length);
}

const GROUPS: [WebGroup, string][] = [['family', 'Family'], ['ally', 'Allies'], ['enemy', 'Enemies'], ['mentor', 'Mentors'], ['faction', 'Members'], ['other', 'Other'], ['tie', 'Faction ties'], ['link', 'Links']];

/** The web's place on a page. Without script it is a list of factions and who is in them. */
export function renderWeb(d: WebData): string {
  const groups = GROUPS.filter(([g]) => d.edges.some((e) => e[2] === g));
  const of = memberships(d);
  const list = d.nodes
    .map((n, i) => ({ n, members: d.nodes.filter((_, j) => of[j].includes(i)) }))
    .filter((x) => x.n.f)
    .map(({ n, members }) => `<li><a href="${escapeHtml(n.u)}">${escapeHtml(n.t)}</a>${members.length ? `: ${members.map((m) => `<a href="${escapeHtml(m.u)}">${escapeHtml(m.t)}</a>`).join(', ')}` : ''}</li>`)
    .join('');
  return `<div class="wa-web" data-web><script type="application/json">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>
<div class="wa-web-bar"><div class="wa-web-views" role="group" aria-label="What to show"><button type="button" class="wa-chip" data-view="all">Everything</button><button type="button" class="wa-chip" data-view="factions">Factions</button><button type="button" class="wa-chip" data-view="people">Relationships</button></div>
<input class="wa-g-search" type="search" placeholder="Find…" aria-label="Find in the web" list="wa-web-names"><datalist id="wa-web-names"></datalist>
<details class="wa-web-options"><summary class="wa-chip">Show…</summary><div>
<fieldset><legend>Lines</legend>${groups.map(([g, label]) => `<label class="g-${g}"><input type="checkbox" data-group="${g}" checked><i></i>${label}</label>`).join('')}</fieldset>
<fieldset><legend>Notes</legend>${d.cats.map((c, i) => `<label><input type="checkbox" data-cat="${i}"${c.off ? '' : ' checked'}><b data-dot="${i}"></b>${escapeHtml(c.label)}</label>`).join('')}<label><input type="checkbox" data-hubs>Index pages</label><label><input type="checkbox" data-loose>Notes with no links</label></fieldset>
<fieldset><legend>Colour by</legend><label><input type="radio" name="wa-web-colour" value="cat" checked>Kind</label><label><input type="radio" name="wa-web-colour" value="faction">Faction</label></fieldset></div></details></div>
<div class="wa-web-trail" hidden></div>
<div class="wa-web-view"><canvas tabindex="0" aria-label="The web of notes. Use Find to choose one; its connections are then listed beside it."></canvas>
<aside class="wa-web-panel" hidden></aside>
<div class="wa-map-tools" role="toolbar" aria-label="View"><button type="button" data-act="in" aria-label="Zoom in">+</button><button type="button" data-act="out" aria-label="Zoom out">−</button><button type="button" data-act="fit" aria-label="Fit everything in" title="Fit everything in">⟲</button><button type="button" data-act="full" aria-label="Fill the screen" title="Fill the screen">⛶</button></div></div>
<p class="wa-g-hint"></p>
${list ? `<noscript><ul>${list}</ul></noscript>` : ''}</div>`;
}
