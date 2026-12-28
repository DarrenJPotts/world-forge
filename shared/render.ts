import { IMAGE_FILE_RE } from './frontmatter';
import { dropEmptySections, escapeHtml, renderInline, renderMarkdown, splitFrontmatter, stripHidden, type Frontmatter, type RenderEnv } from './markdown';

/** Frontmatter keys that drive the app rather than appear in the infobox. */
const RESERVED = new Set([
  'type', 'tags', 'aliases', 'publish', 'gm', 'summary', 'title', 'home', 'image', 'banner', 'cover',
  'cssclasses', 'cssclass', 'order', 'position', 'quote', 'quote_author', 'quote-author', 'pins',
  'year', 'excalidraw-plugin', 'recap', 'reveal_to', 'timeline', 'stats', 'place', 'image_aspect', 'fog', 'revealed', 'regions', 'roads', 'labels', 'layers', 'map_of', 'gm_progress', 'gm_moves', 'map_width', 'foundry_sheet',
]);

/** A calendar note's own keys are drawn as a calendar (calendarView.ts). */
const CALENDAR_KEYS = new Set(['months', 'weekdays', 'starts_on', 'era', 'leap', 'moons', 'holidays', 'events', 'today']);

/** Keys like `gm_notes`, `secret-motive` or `secret` never reach players. */
export function isSecretKey(key: string): boolean {
  return /^(gm|secret)([_\- ]|$)/i.test(key);
}

export function labelFor(key: string): string {
  // The GM tag already marks gm_/secret_ keys, so the label drops the prefix.
  const spaced = key.replace(/^(gm|secret)[_\- ](?=.)/i, '').replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function valueHtml(value: unknown, env: RenderEnv): string | null {
  if (value == null || value === '') return null;
  if (Array.isArray(value)) {
    const parts = value.map((v) => valueHtml(v, env)).filter((v): v is string => !!v);
    return parts.length ? parts.join(', ') : null;
  }
  if (typeof value === 'object') return null;
  return renderInline(String(value), env);
}

export function imageTarget(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const m = /^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(value.trim());
  return (m ? m[1] : value).trim();
}

/** The coat of arms, when it is a picture. */
export function armsTarget(value: unknown): string | null {
  const t = imageTarget(value);
  return t && IMAGE_FILE_RE.test(t) ? t : null;
}

/** Infobox rows as `<div class="wa-row"><dt/><dd/></div>` HTML. */
export function renderInfoboxRows(data: Frontmatter, env: RenderEnv, opts: { player: boolean }): string {
  const rows: string[] = [];
  const calendar = String(data.type ?? '').toLowerCase() === 'calendar';
  // Who is waiting for the party is not for the party.
  const encounter = String(data.type ?? '').toLowerCase() === 'encounter';
  for (const [key, value] of Object.entries(data)) {
    if (RESERVED.has(key.toLowerCase()) || (calendar && CALENDAR_KEYS.has(key.toLowerCase()))) continue;
    // A picture of the arms goes above the rows; arms in words are a row.
    if (key.toLowerCase() === 'arms' && armsTarget(value)) continue;
    const secret = isSecretKey(key) || (encounter && /^(foes|waves|clocks)$/i.test(key));
    if (secret && opts.player) continue;
    // "Round 3 | 2 Guards" reads better with a colon, and each on its own line.
    const lines = encounter && /^(waves|clocks)$/i.test(key) && Array.isArray(value) ? value.map((v) => valueHtml(typeof v === 'string' ? v.replace(/^((?:\[\[[^\]]*\]\]|[^|[])*?)\s*\|\s*/, '$1: ').replace(/:\s*$/, '') : v, env)) : null;
    const html = lines ? lines.filter(Boolean).join('<br>') : valueHtml(value, env);
    if (!html) continue;
    rows.push(
      `<div class="wa-row${secret ? ' wa-secret-row' : ''}"><dt>${escapeHtml(labelFor(key))}${secret ? ' <span class="wa-gm-tag">GM</span>' : ''}</dt><dd>${html}</dd></div>`,
    );
  }
  return rows.join('');
}

export interface TocEntry {
  id: string;
  level: number;
  text: string;
}

export interface RenderedArticle {
  data: Frontmatter;
  /** Body HTML, without a leading `# Heading` (that becomes the title, unless the note has several). */
  html: string;
  /** Text of the note's own leading `# Heading`, if it has one. */
  ownTitle: string | null;
  rows: string;
  imageUrl: string | null;
  armsUrl: string | null;
  bannerUrl: string | null;
  summary: string | null;
  quote: { text: string; author: string | null } | null;
  toc: TocEntry[];
  error?: string;
}

const stripTags = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim();

/** Renders a note. `player: true` removes everything players must not see. */
export function renderArticle(raw: string, env: RenderEnv, opts: { player: boolean; name?: string; /** Keep headings with nothing under them. */ keepEmpty?: boolean }): RenderedArticle {
  const { data, body, error } = splitFrontmatter(raw);
  // For the editor preview: the note line of each line that is rendered.
  const kept: number[] | undefined = env.sourceLines ? [] : undefined;
  // Sections with nothing written yet (a fresh template's headings) are left out of the article.
  const open = stripHidden(body, { secrets: opts.player, player: opts.player ? env.viewer : null }, kept);
  const visible = opts.keepEmpty ? open : dropEmptySections(open, kept);
  const fmLines = raw.slice(0, raw.length - body.length).split('\n').length - 1;
  let html = renderMarkdown(visible, kept ? { ...env, lineMap: kept.map((n) => n + fmLines) } : env);

  let ownTitle: string | null = null;
  const h1 = /^\s*<h1[^>]*>([\s\S]*?)<\/h1>\s*/.exec(html);
  // Several `#` headings are the note's sections, not its title, unless the first repeats the note's name.
  const sections = (html.match(/<h1\b/g) ?? []).length > 1;
  const same = (s: string) => s.trim().localeCompare(opts.name?.trim() ?? '', undefined, { sensitivity: 'base' }) === 0;
  if (h1 && (!sections || same(stripTags(h1[1])))) {
    ownTitle = stripTags(h1[1]);
    html = html.slice(h1[0].length);
  }

  const toc: TocEntry[] = [];
  // Two levels in Contents: ## and ###, or # and ## when the note's sections are # headings.
  const shift = /<h1\b/.test(html) ? 1 : 0;
  for (const m of html.matchAll(/<h([1-3])\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g)) {
    const level = Number(m[1]) + shift;
    if (level === 2 || level === 3) toc.push({ level, id: m[2], text: stripTags(m[3]) });
  }

  const quoteText = typeof data.quote === 'string' && data.quote.trim() ? data.quote.trim() : null;
  const author = data.quote_author ?? data['quote-author'];
  const imgTarget = imageTarget(data.image);
  const arms = armsTarget(data.arms);
  const bannerTarget = imageTarget(data.banner ?? data.cover);

  return {
    data,
    html,
    ownTitle,
    rows: renderInfoboxRows(data, env, opts),
    imageUrl: imgTarget ? env.resolveFile(imgTarget) : null,
    armsUrl: arms ? env.resolveFile(arms) : null,
    bannerUrl: bannerTarget ? env.resolveFile(bannerTarget) : null,
    summary: typeof data.summary === 'string' && data.summary.trim() ? renderInline(data.summary, env) : null,
    quote: quoteText ? { text: renderInline(quoteText, env), author: typeof author === 'string' && author.trim() ? renderInline(author, env) : null } : null,
    toc,
    error,
  };
}
