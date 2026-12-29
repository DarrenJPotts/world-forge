/**
 * Page layouts shared by the editor's Read view and the published player site,
 * so what the GM previews is exactly what players get.
 */
import { escapeHtml, parseLinkInner, slugify, type RenderEnv, renderMarkdown, splitFrontmatter } from './markdown';
import { renderArticle, renderInfoboxRows, type RenderedArticle } from './render';
import { firstLeaflet, mapPlace, ownMap, renderLeaflet, renderMap } from './maps';
import { hasStats, isStatFence, renderStatBlock, renderStatFence } from './statblock';
import { basename } from './resolver';
import { calendarNote, formatDay, readCalendar } from './calendar';
import { renderCalendar } from './calendarView';
import { crest, EMBLEM, FLOURISH, FOLDER_ICON, iconFor } from './icons';
import { familyTree, RELATION_LABELS, type ShownRelation } from './relations';
import { agendaOf, renderAgenda } from './factions';
import { renderLife } from './lore';
import { families, familyName, layoutFamily, PERSON } from './family';
import { readScale } from './travel';
import { isFaction, renderWeb, webData } from './web';
import type { Session } from './sessions';
import { categoryOf, isArchived, folderLabel, typeLabel, type NoteMeta } from './types';
import { renderRows, renderYear } from './history';
import { handoutSettings, hiddenPart, isHandout, markPages, renderHandoutSheet, secretFields, unmarkPages, withEnvelope } from './handout';

export interface PageContext {
  env: RenderEnv;
  worldTitle: string;
  homeHref: string;
  timelineHref: string | null;
  /** Href for a category or subcategory page, by slug path ("sessions/session-6"). */
  categoryHref(slugPath: string): string;
  /** Href for a note, or null if it isn't visible in this context. */
  noteHref(path: string): string | null;
  /** URL for an attachment target, or null. */
  fileUrl(target: string | null): string | null;
  /** Resolves a link target to a note visible in this context. */
  lookup(target: string): NoteMeta | null;
  /**
   * Show vault subfolders as subcategories and in breadcrumbs. Off for players:
   * folder names ("BBEG", "Spoilers") can give away what the articles don't.
   */
  subfolders: boolean;
  /** Relationships of every visible note, both directions (see relationIndex). */
  relations?: Map<string, import('./relations').ShownRelation[]>;
  /** In one player's edition (site build or "view as"), that player's name. */
  viewer?: string | null;
  /** Visible notes, for the days of a calendar. */
  notes?: NoteMeta[];
  /** The calendar, if there is one. */
  calendarHref?: string | null;
  /** The session log page, if there is one. */
  sessionsHref?: string | null;
  /** The relationship graph page, if there is one. */
  graphHref?: string | null;
  /** The same page, opened on one note. */
  webHref?(path: string): string | null;
  /** The family trees, opened on one person when there is a path. */
  familyHref?(path?: string): string | null;
  /** URL of a category's or subfolder's cover image, if it has one. */
  categoryImage?(slugPath: string, folder: string | null): string | null;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const cssUrl = (u: string) => `url("${u.replace(/["\\\n]/g, encodeURIComponent)}")`;
const plain = (s: string) =>
  s
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/!?\[\[([^\]]+)\]\]/g, (_m, t: string) => basename(t.split('#')[0]))
    .replace(/[*_`~]/g, '');
const blurb = (n: NoteMeta) => (n.summary ? plain(n.summary) : n.excerpt);
const linkTarget = (v: unknown) => {
  if (typeof v !== 'string' || !v.trim()) return null;
  const m = /^!?\[\[([^\]]+)\]\]$/.exec(v.trim());
  return parseLinkInner(m ? m[1] : v).target || null;
};

/** Subfolders below the category's top folder, each with its slug path. */
function folderTrail(n: NoteMeta, catSlug = categoryOf(n).slug): { label: string; slugPath: string; folder: string }[] {
  let slugPath = catSlug;
  const parts = n.path.split('/');
  return parts.slice(1, -1).map((seg, i) => {
    slugPath += '/' + (slugify(seg) || 'folder');
    return { label: seg, slugPath, folder: parts.slice(0, i + 2).join('/') };
  });
}

/**
 * A category's or folder's cover image (a vault path): one chosen in the editor,
 * else a cover.* / folder.* image in the folder, else the image of the folder's
 * own note ("Marrowgate/Marrowgate.md"), if that note is visible.
 */
export function findCategoryCover(
  slugPath: string,
  folder: string | null,
  opts: { chosen: Record<string, string>; files: string[]; notes: NoteMeta[]; visible: (n: NoteMeta) => boolean },
): string | null {
  if (opts.chosen[slugPath]) return opts.chosen[slugPath];
  if (!folder) return null;
  const prefix = folder.toLowerCase() + '/';
  const name = folder.slice(folder.lastIndexOf('/') + 1).toLowerCase();
  const direct = opts.files.filter((f) => f.toLowerCase().startsWith(prefix) && !f.slice(prefix.length).includes('/'));
  const cover = direct.find((f) => /^(_?cover|folder)\.(png|jpe?g|webp|gif|svg|avif)$/i.test(f.slice(prefix.length)));
  if (cover) return cover;
  const folderNote = opts.notes.find((n) => n.path.toLowerCase() === `${prefix}${name}.md`);
  return folderNote && opts.visible(folderNote) ? folderNote.image ?? folderNote.banner : null;
}

type Crumb = { label: string; href: string };

/** The page's render env, plus native drawing of Obsidian Leaflet maps. */
function articleEnv(ctx: PageContext, player: boolean, title = 'Stat block', self?: NoteMeta, raw?: string): RenderEnv {
  // On a note with a Leaflet map, the borders, roads and pins added in Worldforge go on that map.
  const own = raw !== undefined && self?.map && self.type !== 'map' ? splitFrontmatter(raw) : null;
  const first = own && firstLeaflet(own.body);
  const env: RenderEnv = {
    ...ctx.env,
    dice: true,
    viewer: player ? ctx.viewer ?? null : null,
    renderBlock: (lang, source) => (lang === 'leaflet' ? renderLeaflet(source, ctx, { player, self, ...(first && first === source.trim() ? { data: own!.data } : {}) }) : isStatFence(lang) ? renderStatFence(source, title, env, player) : null),
  };
  return env;
}

function crumbsHtml(crumbs: Crumb[]): string {
  return crumbs.length
    ? `<nav class="wa-crumbs" aria-label="Breadcrumb">${crumbs.map((c) => `<a href="${escapeHtml(c.href)}">${escapeHtml(c.label)}</a>`).join('<span aria-hidden="true">✦</span>')}</nav>`
    : '';
}

function hero(opts: { title: string; subtitle?: string | null; bannerUrl?: string | null; crumbs?: Crumb[]; icon?: string }): string {
  const style = opts.bannerUrl ? ` style="${escapeHtml(`--wa-banner:${cssUrl(opts.bannerUrl)}`)}"` : '';
  return `<header class="wa-hero${opts.bannerUrl ? ' has-banner' : ''}"${style}><div class="wa-hero-inner">${crumbsHtml(opts.crumbs ?? [])}${
    opts.icon ? `<div class="wa-hero-icon">${opts.icon}</div>` : ''
  }<h1 class="wa-title">${escapeHtml(opts.title)}</h1><div class="wa-rule" aria-hidden="true"><span></span></div>${
    opts.subtitle ? `<div class="wa-subtitle">${escapeHtml(opts.subtitle)}</div>` : ''
  }</div></header>`;
}

/**
 * Marks top-level paragraphs made only of links ("[[Home]] · [[Map]]") as nav
 * lines, and the first real paragraph as the one that gets the drop cap.
 */
export function markDropcap(html: string): string {
  let depth = 0;
  let marked = false;
  return html.replace(/<(\/?)(p|blockquote|aside|div|ul|ol|table|details|figure|section)\b([^>]*)>/g, (tag, close: string, name: string, attrs: string, offset: number) => {
    if (name !== 'p') {
      depth += close ? -1 : 1;
      return tag;
    }
    if (close || depth > 0 || marked) return tag;
    const end = html.indexOf('</p>', offset);
    const inner = html.slice(offset + tag.length, end < 0 ? undefined : end);
    const rest = inner.replace(/<a\b[^>]*>[\s\S]*?<\/a>/g, '').replace(/<[^>]+>/g, '').replace(/&[a-z]+;|[·•|,\-–—>\s]/g, '');
    if (!rest && /<a\b/.test(inner)) return `<p${attrs} class="wa-navline">`;
    marked = true;
    // No drop cap on a paragraph that opens with a symbol ("/Ilsa…", "— 1. …"): it would enlarge the symbol.
    const text = inner.replace(/<[^>]+>/g, '').replace(/&[a-z0-9#]+;/gi, ' ').trimStart();
    if (!/^[\p{L}\p{N}"'“‘«]/u.test(text)) return tag;
    return `<p${attrs} class="wa-first">`;
  });
}

export function renderCard(n: NoteMeta, ctx: PageContext): string {
  const href = ctx.noteHref(n.path);
  if (!href) return '';
  const img = ctx.fileUrl(n.image ?? n.banner);
  const text = blurb(n);
  const cat = categoryOf(n);
  const media = img
    ? `<div class="wa-card-img" style="${escapeHtml(`background-image:${cssUrl(img)}`)}"></div>`
    : `<div class="wa-card-img wa-card-img-empty" aria-hidden="true">${iconFor(n.type ?? cat.label)}</div>`;
  return `<a class="wa-card" href="${escapeHtml(href)}">${media}<div class="wa-card-body"><div class="wa-kicker">${escapeHtml(cat.kind)}</div><h3>${escapeHtml(n.title)}</h3>${
    text ? `<p>${escapeHtml(text)}</p>` : ''
  }</div></a>`;
}

const cards = (notes: NoteMeta[], ctx: PageContext) => {
  const html = notes.map((n) => renderCard(n, ctx)).join('');
  return html ? `<div class="wa-cards">${html}</div>` : '';
};

function tile(href: string, label: string, count: number | string, icon: string, extra = '', image: string | null = null): string {
  const style = image ? ` style="${escapeHtml(`--tile-img:${cssUrl(image)}`)}"` : '';
  return `<a class="wa-tile${extra}${image ? ' has-img' : ''}" href="${escapeHtml(href)}"${style}><span class="wa-tile-icon">${icon}</span><span class="wa-tile-name">${escapeHtml(label)}</span><span class="wa-tile-count">${escapeHtml(String(count))}</span></a>`;
}

// ---------------------------------------------------------------------------
// Articles
// ---------------------------------------------------------------------------

export interface ArticlePageOptions {
  player: boolean;
  /** Visible notes that link to this one. */
  mentions: NoteMeta[];
}

/**
 * A handout's page: the sheet as players get it, and under it, for the GM only, the note's
 * hidden parts and what a sheet in an unknown script says.
 */
function renderHandoutPage(meta: NoteMeta, raw: string, ctx: PageContext, opts: ArticlePageOptions): { html: string; article: RenderedArticle } {
  const article = renderHandoutArticle(raw, ctx, opts.player);
  const cat = categoryOf(meta);
  const env = articleEnv(ctx, false);
  const block = (title: string, html: string) => (html ? `<h2>${title}</h2>${html}` : '');
  const { heading, signature, script } = handoutSettings(article.data);
  const plainText = script && !opts.player ? [heading, signature].map((t) => (t ? `<p>${escapeHtml(t)}</p>` : '')) : null;
  const gm = opts.player
    ? ''
    : block('What it says', plainText ? `${plainText[0]}${unmarkPages(article.html)}${plainText[1]}` : '') + renderArticle(hiddenPart(raw), { ...env, sourceLines: false }, { player: false, keepEmpty: false }).html;
  const rows = opts.player ? '' : renderInfoboxRows(secretFields(article.data), env, { player: false });
  const mentions = opts.mentions.length
    ? `<section class="wa-mentions"><h2 class="wa-section-title">Mentioned in</h2>${cards(opts.mentions, ctx)}</section>`
    : '';
  const crumbs = crumbsHtml([{ label: ctx.worldTitle, href: ctx.homeHref }, { label: cat.label, href: ctx.categoryHref(cat.slug) }]);
  const below = gm || rows || mentions;
  const html = `<div class="wa-article wa-type-handout"><header class="wa-handout-head">${crumbs}</header>
<div class="ho-page">${withEnvelope(renderHandoutSheet(meta.title, article, articleEnv(ctx, true)), article.data)}</div>
${below ? `<div class="wa-layout no-sidebar"><div class="wa-main">${gm || rows ? `<section class="wa-handout-gm"><div class="wa-panel-title">Only you see this</div>${rows ? `<dl>${rows}</dl>` : ''}<div class="wa-body">${gm}</div></section>` : ''}${mentions}</div></div>` : ''}
</div>`;
  return { html, article: { ...article, html: unmarkPages(article.html) } };
}

/** A handout's text as players see it, for the sheet. */
function renderHandoutArticle(raw: string, ctx: PageContext, player: boolean): RenderedArticle {
  // Dice on a letter are ink, not buttons.
  return renderArticle(markPages(raw), { ...articleEnv(ctx, player), dice: false }, { player: true, keepEmpty: true });
}

/** Just the sheet, for showing to players and for pictures. */
export function renderHandout(meta: NoteMeta, raw: string, ctx: PageContext): string {
  const article = renderHandoutArticle(raw, ctx, true);
  return withEnvelope(renderHandoutSheet(meta.title, article, articleEnv(ctx, true)), article.data);
}

export function renderArticlePage(meta: NoteMeta, raw: string, ctx: PageContext, opts: ArticlePageOptions): { html: string; article: RenderedArticle } {
  if (isHandout(meta.type)) return renderHandoutPage(meta, raw, ctx, opts);
  const env = articleEnv(ctx, opts.player, meta.title, meta, raw);
  const a = renderArticle(raw, env, { player: opts.player, name: meta.title });
  // Players only get a stat block that says `public: true`.
  const stats = hasStats(a.data.stats) && (!opts.player || a.data.stats.public === true) ? renderStatBlock(meta.title, a.data.stats, env) : '';
  const isMap = meta.type === 'map';
  const fmTitle = typeof a.data.title === 'string' && a.data.title.trim() ? a.data.title.trim() : null;
  const title = fmTitle ?? a.ownTitle ?? meta.title;
  const cat = categoryOf(meta);

  const crumbs: Crumb[] = [
    { label: ctx.worldTitle, href: ctx.homeHref },
    { label: cat.label, href: ctx.categoryHref(cat.slug) },
    ...(ctx.subfolders ? folderTrail(meta) : []).map((f) => ({ label: f.label, href: ctx.categoryHref(f.slugPath) })),
  ];

  const quote = a.quote
    ? `<blockquote class="wa-epigraph"><p>${a.quote.text}</p>${a.quote.author ? `<cite>${a.quote.author}</cite>` : ''}</blockquote>`
    : '';
  const lead = a.summary ? `<p class="wa-lead">${a.summary}</p>` : '';
  const cal = meta.type === 'calendar' ? readCalendar(a.data) : null;
  const map = isMap ? renderMap(a.data, ctx, { player: opts.player, self: meta }) : cal ? renderCalendar(cal, { ...ctx, notes: ctx.notes ?? [] }, { player: opts.player }) : '';

  // Between a place and its map.
  const other = meta.map ? mapPlace(meta, ctx, opts.player) : ownMap(meta, ctx, opts.player);
  const otherHref = other && ctx.noteHref(other.path);
  const mapLink = otherHref ? `<p class="wa-map-link"><a href="${escapeHtml(otherHref)}">${meta.map ? `Read about ${escapeHtml(other!.title)}` : 'See its map'}</a></p>` : '';

  const portrait = !isMap && a.imageUrl ? `<img class="wa-portrait" src="${escapeHtml(a.imageUrl)}" alt="">` : '';
  const arms = !isMap && a.armsUrl ? `<img class="wa-arms" src="${escapeHtml(a.armsUrl)}" alt="Coat of arms">` : '';
  // Relations written on other notes ("Alder lists me as his child") join the infobox.
  const rels = ctx.relations?.get(meta.path) ?? [];
  const relRows = relationRows(rels.filter((r) => r.inferred), ctx);
  const rows = a.rows + relRows;
  const infobox =
    portrait || arms || rows
      ? `<section class="wa-panel wa-infobox">${portrait + arms || (isMap ? '' : crest(meta.type ?? cat.label))}<div class="wa-panel-title">${escapeHtml(title)}</div>${rows ? `<dl>${rows}</dl>` : ''}</section>`
      : '';
  const family = ctx.relations ? renderFamilyTree(meta, ctx) : '';
  const toc =
    a.toc.length >= 2
      ? `<nav class="wa-panel wa-toc" aria-label="Contents"><div class="wa-panel-title">Contents</div><ol>${a.toc
          .map((t) => `<li class="lvl-${t.level}"><a href="#${escapeHtml(t.id)}" data-toc="${escapeHtml(t.id)}">${escapeHtml(t.text)}</a></li>`)
          .join('')}</ol></nav>`
      : '';
  const tags = meta.tags.length
    ? `<section class="wa-panel wa-tags-panel"><div class="wa-panel-title">Tags</div><div class="wa-tags">${meta.tags.map((t) => `<span class="wa-tag">${escapeHtml(t)}</span>`).join('')}</div></section>`
    : '';
  const sidebar = infobox + toc + tags;

  const joined = new Set([...rels.map((r) => r.path), ...(opts.player ? meta.publicLinks : meta.links).filter((p) => ctx.noteHref(p)), ...opts.mentions.map((n) => n.path)]);
  const webHref = joined.size > 1 && !meta.home ? ctx.webHref?.(meta.path) : null;
  const web = webHref ? `<p class="wa-map-link"><a href="${escapeHtml(webHref)}">See its ${joined.size} connections in the web</a></p>` : '';
  // Every map in the note goes by the same scale.
  const scale = readScale(a.data.map_width);
  const onMaps = `${scale ? ` data-scale="${scale.width} ${escapeHtml(scale.unit)}"` : ''}${opts.player ? '' : ` data-self="${escapeHtml(meta.path)}"`}`;
  const scaled = (part: string) => part.replaceAll('<figure class="wa-map"', `<figure class="wa-map"${onMaps}`);
  const agenda = opts.player ? undefined : agendaOf(a.data);
  const mentions = opts.mentions.length
    ? `<section class="wa-mentions"><h2 class="wa-section-title">Mentioned in</h2>${cards(opts.mentions, ctx)}</section>`
    : '';

  const html = `<div class="wa-article wa-type-${escapeHtml(meta.type ?? 'article')}">
${hero({ title, subtitle: cat.kind, bannerUrl: a.bannerUrl, crumbs })}
<div class="wa-layout${sidebar ? '' : ' no-sidebar'}${isMap ? ' is-map' : ''}">
<div class="wa-main">${quote}${lead}${mapLink}${scaled(map)}${stats}${agenda ? renderAgenda(agenda, env) : ''}<div class="wa-body wa-dropcap">${scaled(markDropcap(a.html))}</div>${renderLife(meta, ctx.notes ?? [], ctx.noteHref, opts.player)}${family}${web}${mentions}</div>
${sidebar ? `<aside class="wa-sidebar">${sidebar}</aside>` : ''}
</div>
</div>`;
  return { html, article: a };
}

// ---------------------------------------------------------------------------
// Categories and subcategories (subfolders)
// ---------------------------------------------------------------------------

export interface Category {
  slug: string;
  label: string;
  sort: string;
  /** The top-level folder, for folder-based categories. */
  folder: string | null;
  /** The `type` value, for categories of loose notes only (no folder). */
  type: string | null;
  notes: NoteMeta[];
}

export interface CategoryNode {
  slugPath: string;
  label: string;
  /** Notes directly in this (sub)category. */
  notes: NoteMeta[];
  children: CategoryNode[];
  /** All notes in this node and below. */
  total: number;
  /** Labels and slug paths from the top category down to this node. */
  trail: { label: string; slugPath: string }[];
  /** The vault folder this node stands for, if any. */
  folder: string | null;
  /** The `type` value, on the top node of a category of loose notes. */
  type: string | null;
}

/**
 * Where these notes live: the deepest folder that holds more than half of them ("" for the
 * vault root, or when there are none). Characters spread over NPCs/Harrow, NPCs/Marrowgate… give
 * the NPCs folder, not whichever subfolder happens to be biggest.
 */
export function usualFolder(notes: { path: string }[]): string {
  let folder = '';
  for (;;) {
    const prefix = folder ? folder + '/' : '';
    const counts = new Map<string, number>();
    for (const n of notes) {
      if (!n.path.startsWith(prefix)) continue;
      const rest = n.path.slice(prefix.length);
      if (rest.includes('/')) counts.set(rest.slice(0, rest.indexOf('/')), (counts.get(rest.slice(0, rest.indexOf('/'))) ?? 0) + 1);
    }
    const next = [...counts].find(([, c]) => c * 2 > notes.length);
    if (!next) return folder;
    folder = prefix + next[0];
  }
}

/**
 * The folder a new article of this type starts in. Where that type is usually kept, once there
 * are a few of them (archived ones don't count); before that, the vault's own folder of the
 * default name ("Sessions" is "02 - Sessions" here), or else the default itself.
 */
export function defaultFolder(type: string, name: string, notes: NoteMeta[]): string {
  const live = notes.filter((n) => !isArchived(n.path));
  const same = type ? live.filter((n) => n.type === type) : [];
  const usual = usualFolder(same);
  if (same.length >= 3 && usual) return usual;
  const tops = [...new Set(live.filter((n) => n.path.includes('/')).map((n) => n.path.slice(0, n.path.indexOf('/'))))];
  const own = name && tops.find((t) => folderLabel(t).toLowerCase() === name.toLowerCase());
  return own || (usual && usual.split('/')[0]) || name;
}

/** Groups visible notes into categories: their top-level folders, and types for loose notes. */
export function categorize(notes: NoteMeta[]): Category[] {
  const bySlug = new Map<string, Category>();
  for (const n of notes) {
    const info = categoryOf(n);
    const folder = info.fromFolder ? n.path.slice(0, n.path.indexOf('/')) : null;
    const cat = bySlug.get(info.slug) ?? { slug: info.slug, label: info.label, sort: info.sort, folder, type: folder ? null : n.type, notes: [] };
    // Loose sessions share the Sessions folder's category, whichever comes first.
    if (folder && !cat.folder) Object.assign(cat, { label: info.label, sort: info.sort, folder, type: null });
    cat.notes.push(n);
    bySlug.set(info.slug, cat);
  }
  return [...bySlug.values()].sort((a, b) => collator.compare(a.sort, b.sort));
}

/** A category's subfolders as a tree, in natural order ("Session 9" before "Session 10"). */
export function categoryTree(cat: Category, subfolders = true): CategoryNode {
  const root: CategoryNode = { slugPath: cat.slug, label: cat.label, notes: [], children: [], total: 0, trail: [{ label: cat.label, slugPath: cat.slug }], folder: cat.folder, type: cat.type };
  for (const n of cat.notes) {
    let node = root;
    for (const f of subfolders ? folderTrail(n, cat.slug) : []) {
      let child = node.children.find((c) => c.slugPath === f.slugPath);
      if (!child) {
        child = { slugPath: f.slugPath, label: f.label, notes: [], children: [], total: 0, trail: [...node.trail, { label: f.label, slugPath: f.slugPath }], folder: f.folder, type: null };
        node.children.push(child);
      }
      node = child;
    }
    node.notes.push(n);
  }
  finishTree(root);
  return root;
}

/** Sorts a finished tree and adds up its totals. */
function finishTree(node: CategoryNode): number {
  node.children.sort((a, b) => collator.compare(a.label, b.label));
  node.notes.sort((a, b) => collator.compare(a.title, b.title));
  node.total = node.notes.length + node.children.reduce((sum, c) => sum + finishTree(c), 0);
  return node.total;
}

/**
 * The vault's folders in the same shape as a category tree, so both are drawn and opened alike.
 * A node's slug path is its folder path; the root ("") holds the notes outside any folder.
 */
export function folderTree(notes: NoteMeta[]): CategoryNode {
  const root: CategoryNode = { slugPath: '', label: '', notes: [], children: [], total: 0, trail: [], folder: null, type: null };
  const byPath = new Map([['', root]]);
  for (const n of notes) {
    let node = root;
    for (const label of n.path.split('/').slice(0, -1)) {
      const path = node.slugPath ? `${node.slugPath}/${label}` : label;
      let child = byPath.get(path);
      if (!child) {
        child = { slugPath: path, label, notes: [], children: [], total: 0, trail: [...node.trail, { label, slugPath: path }], folder: path, type: null };
        byPath.set(path, child);
        node.children.push(child);
      }
      node = child;
    }
    node.notes.push(n);
  }
  finishTree(root);
  return root;
}

/** The node for a folder (any case) in a folder tree or a list of category trees: the fullest, if several stand for it. */
export function nodeOfFolder(trees: CategoryNode[], folder: string): CategoryNode | null {
  const want = folder.toLowerCase();
  let best: CategoryNode | null = null;
  const walk = (node: CategoryNode) => {
    if (node.folder?.toLowerCase() === want && node.total > (best?.total ?? -1)) best = node;
    node.children.forEach(walk);
  };
  trees.forEach(walk);
  return best;
}

/** Finds the (sub)category node for a slug path. */
export function findCategoryNode(categories: Category[], slugPath: string, subfolders = true): CategoryNode | null {
  const top = categories.find((c) => slugPath === c.slug || slugPath.startsWith(c.slug + '/'));
  if (!top) return null;
  const walk = (node: CategoryNode): CategoryNode | null =>
    node.slugPath === slugPath ? node : node.children.reduce<CategoryNode | null>((hit, c) => hit ?? walk(c), null);
  return walk(categoryTree(top, subfolders));
}

/** Where a note sits in the category trees: the (sub)category that lists it. */
export function nodeOfNote(trees: CategoryNode[], path: string): CategoryNode | null {
  for (const node of trees) {
    const hit = node.notes.some((n) => n.path === path) ? node : nodeOfNote(node.children, path);
    if (hit) return hit;
  }
  return null;
}

/** Every node of every category tree, for generating one page per subfolder. */
export function allCategoryNodes(categories: Category[], subfolders = true): CategoryNode[] {
  const out: CategoryNode[] = [];
  const walk = (n: CategoryNode) => {
    out.push(n);
    n.children.forEach(walk);
  };
  categories.forEach((c) => walk(categoryTree(c, subfolders)));
  return out;
}

/** A folder's articles as cards. A long mixed list is split by kind (Settlements, Buildings…). */
function cardsByKind(notes: NoteMeta[], ctx: PageContext): string {
  const kinds = new Map<string, NoteMeta[]>();
  for (const n of notes) kinds.set(n.type ? typeLabel(n.type) : '', [...(kinds.get(n.type ? typeLabel(n.type) : '') ?? []), n]);
  if (notes.length < 12 || kinds.size < 2) return cards(notes, ctx);
  return [...kinds]
    .sort(([a], [b]) => Number(!a) - Number(!b) || collator.compare(a, b))
    .map(([label, list]) => `<h2 class="wa-section-title">${escapeHtml(label || 'Other articles')}</h2>${cards(list, ctx)}`)
    .join('');
}

export function renderCategoryPage(node: CategoryNode, ctx: PageContext): string {
  const crumbs: Crumb[] = [{ label: ctx.worldTitle, href: ctx.homeHref }, ...node.trail.slice(0, -1).map((t) => ({ label: t.label, href: ctx.categoryHref(t.slugPath) }))];
  const icon = iconFor(node.trail[0].label);
  const parts = [`${node.total} article${node.total === 1 ? '' : 's'}`];
  if (node.children.length) parts.push(`${node.children.length} section${node.children.length === 1 ? '' : 's'}`);
  const subTiles = node.children.length
    ? `<div class="wa-tiles wa-subtiles">${node.children.map((c) => tile(ctx.categoryHref(c.slugPath), c.label, c.total, FOLDER_ICON, ' wa-tile-sub', ctx.categoryImage?.(c.slugPath, c.folder) ?? null)).join('')}</div>`
    : '';
  const direct = cardsByKind(node.notes, ctx);
  return `<div class="wa-article">
${hero({ title: node.label, subtitle: parts.join(' · '), crumbs, icon, bannerUrl: ctx.categoryImage?.(node.slugPath, node.folder) ?? null })}
<div class="wa-layout no-sidebar"><div class="wa-main">${subTiles}${subTiles && direct && !direct.startsWith('<h2') ? '<h2 class="wa-section-title">Articles</h2>' : ''}${direct}${
    !subTiles && !direct ? '<p class="wa-empty">Nothing here yet.</p>' : ''
  }</div></div>
</div>`;
}

// ---------------------------------------------------------------------------
// Relationships
// ---------------------------------------------------------------------------

function relationRows(rels: ShownRelation[], ctx: PageContext): string {
  const groups = new Map<string, ShownRelation[]>();
  for (const r of rels) {
    const label = r.label ?? RELATION_LABELS[r.kind];
    groups.set(label, [...(groups.get(label) ?? []), r]);
  }
  return [...groups]
    .map(([label, list]) => {
      const links = list
        .map((r) => {
          const href = ctx.noteHref(r.path);
          const t = ctx.lookup(r.path)?.title ?? basename(r.path).replace(/\.md$/i, '');
          return href ? `<a href="${escapeHtml(href)}">${escapeHtml(t)}</a>` : escapeHtml(t);
        })
        .join(', ');
      const gm = list.every((r) => r.gm);
      return `<div class="wa-row wa-rel-row${gm ? ' wa-secret-row' : ''}"><dt>${escapeHtml(label)}${gm ? ' <span class="wa-gm-tag">GM</span>' : ''}</dt><dd>${links}</dd></div>`;
    })
    .join('');
}

function renderFamilyTree(meta: NoteMeta, ctx: PageContext): string {
  const tree = familyTree(meta.path, ctx.relations!);
  if (!tree) return '';
  const person = (path: string, role: string, self = false) => {
    const n = self ? meta : ctx.lookup(path);
    const href = self ? null : ctx.noteHref(path);
    if (!n && !self) return '';
    const img = n ? ctx.fileUrl(n.image ?? n.banner) : null;
    const inner = `<span class="wa-fimg"${img ? ` style="${escapeHtml(`background-image:${cssUrl(img)}`)}"` : ''}>${img ? '' : escapeHtml((n?.title ?? '?').charAt(0))}</span><span class="wa-fname">${escapeHtml(n?.title ?? path)}</span>${role ? `<small>${escapeHtml(role)}</small>` : ''}`;
    return href ? `<a class="wa-fperson" href="${escapeHtml(href)}">${inner}</a>` : `<span class="wa-fperson${self ? ' self' : ''}">${inner}</span>`;
  };
  const row = (paths: string[], role: string, cls = '') => {
    const html = paths.map((p) => person(p, role)).join('');
    return html ? `<div class="wa-fgen${cls}">${html}</div>` : '';
  };
  const half = Math.ceil(tree.siblings.length / 2);
  const selfRow = `<div class="wa-fgen wa-fself">${tree.siblings.slice(0, half).map((p) => person(p, 'Sibling')).join('')}<span class="wa-fcouple">${person(meta.path, '', true)}${tree.spouses
    .map((p) => person(p, 'Spouse'))
    .join('')}</span>${tree.siblings.slice(half).map((p) => person(p, 'Sibling')).join('')}</div>`;
  return `<section class="wa-family"><h2 class="wa-section-title">Family</h2>${ctx.familyHref?.(meta.path) && families(ctx.relations!).some((f) => f.includes(meta.path) && f.length > 2) ? `<p class="wa-map-link"><a href="${escapeHtml(ctx.familyHref(meta.path)!)}">See the whole family</a></p>` : ''}<div class="wa-ftree">${row(tree.grandparents, 'Grandparent')}${row(tree.parents, 'Parent')}${selfRow}${row(tree.children, 'Child')}${row(tree.grandchildren, 'Grandchild')}</div></section>`;
}

export function renderSessionsPage(sessions: Session[], ctx: PageContext, opts: { player: boolean }): string {
  const heroHtml = hero({ title: 'Session log', subtitle: opts.player ? 'The story so far' : 'Sessions and player recaps', crumbs: [{ label: ctx.worldTitle, href: ctx.homeHref }], icon: iconFor('sessions') });
  const env = articleEnv(ctx, opts.player);
  const shown = opts.player ? sessions.filter((s) => s.recap?.player) : sessions;
  const items = shown
    .map((s) => {
      const n = s.endNumber ? `${s.number}–${s.endNumber}` : String(s.number);
      const text = opts.player ? s.recap!.player : s.recap?.gm;
      const notes = s.notes
        .map((p) => {
          const href = ctx.noteHref(p);
          return href ? `<a class="wa-tag" href="${escapeHtml(href)}">${escapeHtml(ctx.lookup(p)?.title ?? basename(p).replace(/\.md$/i, ''))}</a>` : '';
        })
        .join('');
      const empty = opts.player
        ? ''
        : `<p class="wa-session-empty">No recap yet. Add a <code>## Player recap</code> section (or a <code>recap:</code> field) to ${
            s.notes[0] && ctx.noteHref(s.notes[0]) ? `<a href="${escapeHtml(ctx.noteHref(s.notes[0])!)}">${escapeHtml(ctx.lookup(s.notes[0])?.title ?? 'its prep note')}</a>` : 'one of its notes'
          }; players see it here.</p>`;
      return `<li class="wa-session" id="session-${escapeHtml(n)}"><div class="wa-session-num"><small>Session</small>${escapeHtml(n)}</div><div class="wa-session-body"><h2>${escapeHtml(s.title)}</h2>${
        s.date ? `<div class="wa-session-date">${escapeHtml(s.date)}</div>` : ''
      }${text ? `<div class="wa-body wa-session-recap">${renderMarkdown(text, env)}</div>` : empty}${
        !opts.player && s.recap && s.recap.gm !== s.recap.player ? '<p class="wa-session-note">Parts of this recap are hidden from players.</p>' : ''
      }${notes ? `<div class="wa-tags wa-session-notes">${notes}</div>` : ''}</div></li>`;
    })
    .join('');
  return `<div class="wa-article">${heroHtml}<div class="wa-layout no-sidebar"><div class="wa-main">${
    items
      ? `<ol class="wa-sessions">${items}</ol>`
      : `<p class="wa-empty">${opts.player ? 'No session recaps yet.' : 'No sessions found. Name folders or notes like <code>Session 12 - The Joust</code>, or give a note <code>type: session</code>.'}</p>`
  }</div></div></div>`;
}

export function renderRelationsPage(ctx: PageContext, opts: { player: boolean; focus?: string; edit?: boolean }): string {
  const heroHtml = hero({ title: 'Relationships', subtitle: `Who’s who in ${ctx.worldTitle}`, crumbs: [{ label: ctx.worldTitle, href: ctx.homeHref }], icon: iconFor('characters') });
  const data = webData({ notes: ctx.notes ?? [], relations: ctx.relations ?? new Map(), noteHref: ctx.noteHref, fileUrl: ctx.fileUrl, player: opts.player }, opts);
  const trees = ctx.familyHref?.();
  return `<div class="wa-article">${heroHtml}<div class="wa-layout no-sidebar wa-wide"><div class="wa-main">${
    data.edges.length
      ? `${trees ? `<p class="wa-map-link"><a href="${escapeHtml(trees)}">Family trees</a></p>` : ''}${renderWeb(data)}`
      : '<p class="wa-empty">Nothing is joined up yet. Link notes to each other with <code>[[Name]]</code>, or add <code>faction</code>, <code>allies</code>, <code>enemies</code> or <code>parents</code> to a character’s details.</p>'
  }</div></div></div>`;
}

export function renderFamiliesPage(ctx: PageContext, opts: { focus?: string } = {}): string {
  const heroHtml = hero({ title: 'Family trees', subtitle: `The bloodlines of ${ctx.worldTitle}`, crumbs: [{ label: ctx.worldTitle, href: ctx.homeHref }, ...(ctx.graphHref ? [{ label: 'Relationships', href: ctx.graphHref }] : [])], icon: iconFor('characters') });
  const index = ctx.relations ?? new Map();
  const titleOf = (p: string) => ctx.lookup(p)?.title ?? basename(p).replace(/\.md$/i, '');
  const all = families(index).map((people) => {
    const tree = layoutFamily(people, index);
    return { people, tree, name: familyName(people, tree, titleOf, index, (p) => { const n = ctx.lookup(p); return !!n && isFaction(n, index); }) };
  });
  // The one asked for comes first.
  if (opts.focus) all.sort((a, b) => Number(b.people.includes(opts.focus!)) - Number(a.people.includes(opts.focus!)));
  const H = 158;
  const one = ({ people, tree, name }: (typeof all)[number], n: number) => {
    const at = new Map(tree.people.map((p) => [p.path, p]));
    const y = (p: { row: number }) => p.row * H + 34;
    const bar = new Map<number, number>();
    const line = tree.lines.map((l) => {
      const gm = l.gm ? ' class="gm"' : '';
      if (l.kind !== 'child') {
        const [p, q] = [at.get(l.from[0])!, at.get(l.to[0])!];
        const lift = l.kind === 'sibling' ? 46 : 0;
        return p.row === q.row && lift
          ? `<path${gm} stroke-dasharray="3 4" d="M${p.x} ${y(p)}V${y(p) - lift}H${q.x}V${y(q)}"/>`
          : `<path${gm} ${l.kind === 'couple' ? 'stroke-width="3" ' : ''}d="M${p.x} ${y(p)}L${q.x} ${y(q)}"/>`;
      }
      const from = l.from.map((p) => at.get(p)!);
      const to = l.to.map((p) => at.get(p)!);
      const low = Math.max(...from.map((p) => p.row));
      const side = from.length > 1 && from.every((p) => p.row === low) && Math.abs(from[0].x - from[1].x) <= PERSON * 2;
      const x = side ? (from[0].x + from[1].x) / 2 : from[0].x;
      // Lines of different parents in one row run at different heights, so they can be told apart.
      const k = bar.get(low) ?? 0;
      bar.set(low, k + 1);
      const mid = low * H + 118 + (k % 4) * 6;
      const start = side ? `M${x} ${y({ row: low })}V${mid}` : from.map((p) => `M${p.x} ${y(p) + 58}V${mid}H${x}`).join('');
      return `<path${gm} d="${start}${to.map((c) => `M${x} ${mid}H${c.x}V${y(c)}`).join('')}"/>`;
    }).join('');
    const faces = tree.people.map((p) => {
      const note = ctx.lookup(p.path);
      const img = note ? ctx.fileUrl(note.image ?? note.banner) : null;
      return `<a class="wa-fperson${p.path === opts.focus ? ' self' : ''}" href="${escapeHtml(ctx.noteHref(p.path) ?? '#')}"${/\.html$/.test(ctx.noteHref(p.path) ?? '') ? ` id="person-${escapeHtml(ctx.noteHref(p.path)!.replace(/\.html$/, ''))}"` : ''} style="left:${p.x - PERSON / 2}px;top:${p.row * H + 4}px"><span class="wa-fimg"${img ? ` style="${escapeHtml(`background-image:${cssUrl(img)}`)}"` : ''}>${img ? '' : escapeHtml(titleOf(p.path).charAt(0))}</span><span class="wa-fname">${escapeHtml(titleOf(p.path))}</span></a>`;
    }).join('');
    const height = tree.rows * H - 20;
    return `<section class="wa-lineage" id="family-${n + 1}"><h2 class="wa-section-title">${escapeHtml(name)}</h2><div class="wa-lineage-scroll" tabindex="0" role="group" aria-label="${escapeHtml(name)}"><div class="wa-lineage-tree" style="width:${tree.width}px;height:${height}px"><svg width="${tree.width}" height="${height}" aria-hidden="true" fill="none">${line}</svg>${faces}</div></div></section>`;
  };
  const jump = all.length > 2 ? `<nav class="wa-lineage-jump" aria-label="Families">${all.map((f, n) => `<a class="wa-tag" href="#family-${n + 1}" data-toc="family-${n + 1}">${escapeHtml(f.name)}</a>`).join('')}</nav>` : '';
  return `<div class="wa-article">${heroHtml}<div class="wa-layout no-sidebar wa-wide"><div class="wa-main">${
    all.length ? jump + all.map(one).join('') : '<p class="wa-empty">No families yet. Add <code>parents</code>, <code>children</code>, <code>spouse</code> or <code>siblings</code> to a character’s details, and they appear here as trees.</p>'
  }</div></div></div>`;
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

export interface TimelineEvent {
  title: string;
  year: number;
  endYear: number | null;
  date: string | null;
  /** Month and day, to sort by within the year. */
  order?: number;
  text: string | null;
  /** The note it comes from, and a heading in it (chronology notes). */
  path: string;
  anchor?: string;
  image: string | null;
  cat: { slug: string; label: string; kind: string };
  /** For an event written in a chronology note: what it links to, as written. */
  links?: string[];
}

export interface TimelineEra {
  title: string;
  start: number;
  /** null: lasts until the next era starts. */
  end: number | null;
  date: string | null;
  text: string | null;
  path: string;
  anchor?: string;
}

export interface TimelineData {
  eras: TimelineEra[];
  events: TimelineEvent[];
}

const HISTORY_CAT = { slug: 'history', label: 'History', kind: 'Event' };

/**
 * Dated notes and chronology notes for the timeline. Eras (`type: era`, or the
 * ages in a chronology note) become bands; session reports use real dates, so
 * they're left out. `player` uses chronologies with secrets removed.
 */
export function timelineData(notes: NoteMeta[], opts: { player?: boolean } = {}): TimelineData {
  const eras: TimelineEra[] = [];
  const events: TimelineEvent[] = [];
  const own = calendarNote(notes);
  const orderOf = (d: { m: number | null; d: number | null } | null | undefined) => (d?.m ?? 0) * 1000 + (d?.d ?? 0);
  // What the calendar itself remembers. Reminders for the GM aren't history.
  for (const e of own?.calendar.entries ?? [])
    if (e.y !== null && !e.gm) events.push({ title: e.name, year: e.y, endYear: null, date: formatDay(own!.calendar, { y: e.y, m: e.m, d: e.d }), order: orderOf(e), text: null, path: own!.path, image: null, cat: HISTORY_CAT });
  for (const n of notes) {
    const chron = opts.player ? n.publicChronology : n.chronology;
    if (chron) {
      for (const e of chron.eras) eras.push({ title: e.title, start: e.start, end: e.end, date: null, text: e.text, path: n.path, anchor: e.anchor });
      for (const e of chron.events) events.push({ title: e.title, year: e.year, endYear: e.endYear, date: e.date, text: e.text, path: n.path, anchor: e.anchor, image: null, cat: HISTORY_CAT, links: e.links ?? [] });
    }
    if (n.year === null || n.type === 'session') continue;
    if (n.type === 'era') eras.push({ title: n.title, start: n.year, end: n.endYear, date: n.date, text: blurb(n), path: n.path });
    else {
      const c = categoryOf(n);
      events.push({ title: n.title, year: n.year, endYear: n.endYear, date: n.date, order: orderOf(n.day), text: blurb(n), path: n.path, image: n.image ?? n.banner, cat: { slug: c.slug, label: c.label, kind: c.kind } });
    }
  }
  eras.sort((a, b) => a.start - b.start || collator.compare(a.title, b.title));
  events.sort((a, b) => a.year - b.year || (a.order ?? 0) - (b.order ?? 0) || (a.path === b.path ? 0 : collator.compare(a.title, b.title)));
  return { eras, events };
}

const fmtYear = (y: number) => (y < 0 ? `−${Math.abs(y)}` : String(y));

export function renderTimelinePage(data: TimelineData, ctx: PageContext, opts: { player?: boolean } = {}): string {
  // A link to the note, and on the site to the heading inside it.
  const hrefOf = (e: { path: string; anchor?: string }) => {
    const h = ctx.noteHref(e.path);
    return h && e.anchor && !h.startsWith('#') ? `${h}#${e.anchor}` : h;
  };
  const events = data.events.filter((e) => ctx.noteHref(e.path));
  const eras = data.eras.filter((e) => ctx.noteHref(e.path));
  const heroHtml = hero({ title: 'Timeline', subtitle: `The history of ${ctx.worldTitle}`, crumbs: [{ label: ctx.worldTitle, href: ctx.homeHref }], icon: iconFor('history') });
  if (!events.length && !eras.length) {
    return `<div class="wa-article">${heroHtml}<div class="wa-layout no-sidebar"><div class="wa-main"><p class="wa-empty">No dated articles yet. Give an article a <code>date:</code> or <code>year:</code> to place it here (or use <b>+ Add to timeline</b> on it), create <code>type: era</code> articles with <code>year:</code> and <code>end:</code> to divide history into ages, or write a chronology note with <code>## Year 120</code> headings.</p></div></div></div>`;
  }

  // Era spans: an era without `end` lasts until the next era starts.
  const spans = eras.map((e, i) => ({ era: e, start: e.start, end: e.end ?? (eras[i + 1]?.start ?? Math.max(e.start, ...events.map((v) => v.year))) }));
  const eraOf = (y: number) => [...spans].reverse().find((s) => y >= s.start && y <= s.end) ?? null;

  const years = [...events.map((e) => e.year), ...spans.flatMap((s) => [s.start, s.end])];
  const min = Math.min(...years);
  const max = Math.max(...years);
  const span = max - min || 1;
  const pos = (y: number) => (((y - min) / span) * 100).toFixed(2);

  const ribbon = `<div class="wa-tl-ribbon" aria-hidden="true"><div class="wa-tl-track">${spans
    .map((s, i) => `<span class="wa-tl-band band-${i % 4}" style="left:${pos(s.start)}%;width:${Math.max(0.6, ((s.end - s.start) / span) * 100).toFixed(2)}%" title="${escapeHtml(s.era.title)}"><b>${escapeHtml(s.era.title)}</b></span>`)
    .join('')}${events
    .map((e, i) => `<button type="button" class="wa-tl-tick" style="left:${pos(e.year)}%" data-target="ev-${i}" title="${escapeHtml(`${e.date ?? fmtYear(e.year)} · ${e.title}`)}"></button>`)
    .join('')}</div><div class="wa-tl-axis"><span>${escapeHtml(fmtYear(min))}</span><span>${escapeHtml(fmtYear(Math.round((min + max) / 2)))}</span><span>${escapeHtml(fmtYear(max))}</span></div></div>`;

  const cats = new Map<string, string>();
  for (const e of events) cats.set(e.cat.slug, e.cat.label);
  const controls = `<div class="wa-tl-controls"><input class="wa-tl-search" type="search" placeholder="Search history…" aria-label="Search the timeline"><div class="wa-tl-filters" role="group" aria-label="Filter by category"><button type="button" class="wa-chip active" data-filter="all">All</button>${[
    ...cats,
  ]
    .map(([slug, label]) => `<button type="button" class="wa-chip" data-filter="${escapeHtml(slug)}">${escapeHtml(label)}</button>`)
    .join('')}</div>${
    spans.length ? `<div class="wa-tl-eras">${spans.map((s, i) => `<a href="#era-${i}" data-era="era-${i}">${escapeHtml(s.era.title)}</a>`).join('')}</div>` : ''
  }</div>`;

  const items: string[] = [];
  let currentEra: (typeof spans)[number] | null = null;
  const eraHeader = (s: (typeof spans)[number]) => {
    const i = spans.indexOf(s);
    const href = hrefOf(s.era)!;
    return `<li class="wa-tl-era band-${i % 4}" id="era-${i}"><div class="wa-tl-era-years">${escapeHtml(s.era.date ?? `${fmtYear(s.start)} – ${fmtYear(s.end)}`)}</div><h2><a href="${escapeHtml(href)}">${escapeHtml(s.era.title)}</a></h2>${
      s.era.text ? `<p>${escapeHtml(s.era.text)}</p>` : ''
    }</li>`;
  };
  // Eras with no events still get a header, in order.
  const pending = [...spans];
  events.forEach((e, i) => {
    while (pending.length && pending[0].start <= e.year) {
      const s = pending.shift()!;
      if (s !== currentEra) items.push(eraHeader(s));
    }
    currentEra = eraOf(e.year);
    const href = hrefOf(e)!;
    const img = ctx.fileUrl(e.image);
    items.push(
      `<li class="wa-tl-item" id="ev-${i}" data-cat="${escapeHtml(e.cat.slug)}" data-text="${escapeHtml(`${e.title} ${e.text ?? ''} ${e.date ?? ''}`.toLowerCase())}"><div class="wa-tl-date">${escapeHtml(e.date ?? fmtYear(e.year))}</div><a class="wa-tl-card" href="${escapeHtml(href)}">${
        img ? `<span class="wa-tl-thumb" style="${escapeHtml(`background-image:${cssUrl(img)}`)}"></span>` : ''
      }<span class="wa-tl-text"><span class="wa-kicker">${escapeHtml(e.cat.kind)}</span><h3>${escapeHtml(e.title)}</h3>${e.text ? `<p>${escapeHtml(e.text)}</p>` : ''}</span></a></li>`,
    );
  });
  pending.forEach((s) => items.push(eraHeader(s)));

  const seen: TimelineData = { events, eras };
  const rows = renderRows(seen, ctx, opts.player !== false);
  const year = renderYear(seen, ctx, opts.player !== false);
  const views = [['story', 'Story', `${ribbon}${controls}<ol class="wa-timeline">${items.join('')}</ol><p class="wa-tl-none" hidden>No events match.</p>`], ['rows', 'Side by side', rows], ['year', 'One year', year]].filter(([, , html]) => html);
  const tabs = views.length > 1 ? `<div class="wa-tl-tabs" role="group" aria-label="Show history as">${views.map(([id, name], i) => `<button type="button" class="wa-chip${i ? '' : ' active'}" data-view="${id}" aria-pressed="${!i}">${name}</button>`).join('')}</div>` : '';
  return `<div class="wa-article">
${heroHtml}
<div class="wa-layout no-sidebar"><div class="wa-main"><div class="wa-tl" data-timeline>${tabs}${views.map(([id, , html], i) => `<div data-pane="${id}"${i ? ' hidden' : ''}>${html}</div>`).join('')}</div></div></div>
</div>`;
}

// ---------------------------------------------------------------------------
// Home page
// ---------------------------------------------------------------------------

export function renderTiles(categories: Category[], ctx: PageContext): string {
  const tiles = categories.map((c) => tile(ctx.categoryHref(c.slug), c.label, c.notes.length, iconFor(c.label), '', ctx.categoryImage?.(c.slug, c.folder) ?? null));
  if (ctx.timelineHref) tiles.push(tile(ctx.timelineHref, 'Timeline', 'History', iconFor('timeline'), ' wa-tile-timeline'));
  if (ctx.calendarHref) tiles.push(tile(ctx.calendarHref, 'Calendar', 'Days and festivals', iconFor('deity'), ' wa-tile-timeline'));
  if (ctx.sessionsHref) tiles.push(tile(ctx.sessionsHref, 'Session log', 'Recaps', iconFor('sessions'), ' wa-tile-timeline'));
  if (ctx.graphHref) tiles.push(tile(ctx.graphHref, 'Relationships', 'Who’s who', iconFor('characters'), ' wa-tile-timeline'));
  return `<div class="wa-tiles">${tiles.join('')}</div>`;
}

export interface HomeOptions {
  player: boolean;
  categories: Category[];
  recent: NoteMeta[];
}

/** The world's front page: emblem, title, intro, featured article and category tiles. */
export function renderHomePage(home: { meta: NoteMeta; raw: string } | null, ctx: PageContext, opts: HomeOptions): { html: string; article: RenderedArticle | null } {
  const a = home ? renderArticle(home.raw, articleEnv(ctx, opts.player), { player: opts.player }) : null;
  const data = a?.data ?? {};
  const subtitle = typeof data.subtitle === 'string' && data.subtitle.trim() ? data.subtitle.trim() : home?.meta.summary ? plain(home.meta.summary) : null;
  const emblemTarget = typeof data.emblem === 'string' ? linkTarget(data.emblem) : null;
  const emblemUrl = emblemTarget ? ctx.env.resolveFile(emblemTarget) : null;
  const emblem = emblemUrl ? `<img class="wa-emblem" src="${escapeHtml(emblemUrl)}" alt="">` : EMBLEM;
  const bannerStyle = a?.bannerUrl ? ` style="${escapeHtml(`--wa-banner:${cssUrl(a.bannerUrl)}`)}"` : '';

  const featuredTarget = linkTarget(data.featured);
  const featured = featuredTarget ? ctx.lookup(featuredTarget) : null;
  const featuredHref = featured ? ctx.noteHref(featured.path) : null;
  const featuredImg = featured ? ctx.fileUrl(featured.image ?? featured.banner) : null;
  const featuredHtml =
    featured && featuredHref
      ? `<div class="wa-featured">${FLOURISH}<a class="wa-featured-card" href="${escapeHtml(featuredHref)}"><span class="wa-featured-media"${
          featuredImg ? ` style="${escapeHtml(`background-image:${cssUrl(featuredImg)}`)}"` : ''
        }>${featuredImg ? '' : EMBLEM}</span><span class="wa-featured-title">${escapeHtml(featured.title)}</span><span class="wa-featured-meta">${escapeHtml(categoryOf(featured).kind)}</span>${
          blurb(featured) ? `<span class="wa-featured-text">${escapeHtml(blurb(featured)!)}</span>` : ''
        }</a>${FLOURISH.replace('class="wa-flourish"', 'class="wa-flourish wa-flourish-r"')}</div>`
      : '';

  const html = `<div class="wa-article wa-home">
<header class="wa-home-hero${a?.bannerUrl ? ' has-banner' : ''}"${bannerStyle}><div class="wa-home-emblem">${emblem}</div></header>
<div class="wa-home-head"><h1 class="wa-home-title">${escapeHtml(ctx.worldTitle)}</h1><div class="wa-home-rule" aria-hidden="true"></div>${
    subtitle ? `<div class="wa-home-subtitle">${escapeHtml(subtitle)}</div>` : ''
  }</div>
${a?.quote ? `<blockquote class="wa-epigraph"><p>${a.quote.text}</p>${a.quote.author ? `<cite>${a.quote.author}</cite>` : ''}</blockquote>` : ''}
${a && a.html.trim() ? `<section class="wa-home-intro wa-body wa-dropcap">${markDropcap(a.html)}</section>` : ''}
<div class="wa-banner-heading"><span>Welcome to ${escapeHtml(ctx.worldTitle)}</span></div>
${featuredHtml}
<section class="wa-home-tiles">${renderTiles(opts.categories, ctx)}</section>
${opts.recent.length ? `<section class="wa-home-recent"><h2 class="wa-section-title">Recently updated</h2>${cards(opts.recent, ctx)}</section>` : ''}
</div>`;
  return { html, article: a };
}
