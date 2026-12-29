import MarkdownIt from 'markdown-it';
import container from 'markdown-it-container';
import YAML from 'yaml';
import { basename } from './resolver';
import { DICE_HEAD_RE, DICE_TEXT_RE, parseDice, rowRange } from './dice';
import { checkButton, isStatTable, SKILL_TEXT_RE } from './statblock';

export type Frontmatter = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Frontmatter
// ---------------------------------------------------------------------------

const FM_RE = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

export function splitFrontmatter(raw: string): { data: Frontmatter; body: string; error?: string } {
  const m = FM_RE.exec(raw);
  if (!m) return { data: {}, body: raw };
  const body = raw.slice(m[0].length);
  try {
    const parsed = YAML.parse(m[1] ?? '');
    const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Frontmatter) : {};
    return { data, body };
  } catch (e) {
    return { data: {}, body, error: (e as Error).message };
  }
}

export function toStringList(value: unknown): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.filter((v) => v != null).map((v) => String(v).trim()).filter(Boolean);
  return String(value).split(',').map((s) => s.trim()).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Hidden content: %% comments %%, :::secret blocks, <!-- html comments -->
// ---------------------------------------------------------------------------

const FENCE_RE = /^\s*(```|~~~)/;
const SECRET_OPEN_RE = /^\s*:::\s*secret\b/i;
const CONTAINER_CLOSE_RE = /^\s*:::\s*$/;
const HEADING_RE = /^(#{1,6})\s+(.*)$/;

/** Headings like "GM Notes", "GM Guidance: …", "DM only", "Secrets" or "Session Notes" start a GM-only section. */
const SECRET_HEADING_RE = /^(gm|dm|game ?master)\b|^secrets?$|^session notes?(?::|$)|\b(gm|dm)[ -]only\b/i;

/**
 * Players named on a secret block: `:::secret for=Ilsa`, `:::secret for="Ilsa, Bran" Title`.
 * Null when the block is for the GM alone.
 */
export function secretFor(info: string): string[] | null {
  const m = /\bfor\s*[=:]\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/i.exec(info);
  if (!m) return null;
  const names = (m[1] ?? m[2] ?? m[3]).split(',').map((s) => s.trim()).filter(Boolean);
  return names.length ? names : null;
}

/** The title of a secret block, without "secret" and the for= part. */
export function secretTitle(info: string): string {
  return info.trim().replace(/^secret\b\s*/i, '').replace(/\bfor\s*[=:]\s*(?:"[^"]*"|'[^']*'|[^\s"']+)\s*/i, '').trim();
}

export const samePlayer = (a: string, b: string) => a.trim().localeCompare(b.trim(), undefined, { sensitivity: 'base' }) === 0;

export function isSecretHeading(text: string): boolean {
  const clean = text.replace(/[*_`~]/g, '').replace(/[^\p{L}\p{N}\s:'-]/gu, '').trim();
  return SECRET_HEADING_RE.test(clean);
}

/**
 * Drops headings (level 2 and below) with nothing under them before the next heading of the
 * same or higher level, such as a template's sections not written yet. Works from the end, so a
 * section holding only empty subsections goes too. Keeps `lineMap` (from stripHidden) in step.
 */
export function dropEmptySections(text: string, lineMap?: number[]): string {
  const lines = text.split('\n');
  const level: (number | null)[] = [];
  let fence: string | null = null;
  for (const line of lines) {
    const f = FENCE_RE.exec(line);
    if (fence) {
      if (f && f[1] === fence) fence = null;
      level.push(null);
      continue;
    }
    if (f) {
      fence = f[1];
      level.push(null);
      continue;
    }
    const h = /^ {0,3}(#{2,6})\s+\S/.exec(line);
    level.push(h ? h[1].length : /^ {0,3}#\s/.test(line) ? 1 : null);
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    const lv = level[i];
    if (lv === null || lv < 2) continue;
    let end = i + 1;
    while (end < lines.length && !(level[end] !== null && level[end]! <= lv)) end++;
    if (lines.slice(i + 1, end).some((l) => l.trim())) continue;
    lines.splice(i, end - i);
    level.splice(i, end - i);
    lineMap?.splice(i, end - i);
  }
  return lines.join('\n');
}

/**
 * Removes Obsidian `%% comments %%` (always) and, when `secrets` is true,
 * `:::secret ... :::` blocks, GM-only heading sections (down to the next
 * heading of the same or higher level) and HTML comments. An unterminated
 * secret block hides everything after it: failing closed is safer than leaking.
 */
export function stripHidden(body: string, opts: { secrets: boolean; player?: string | null }, lineMap?: number[]): string {
  const lines = body.split(/\r?\n/);
  const out: string[] = [];
  let lineNo = -1;
  // Keep a line, noting its number in the body for lineMap.
  const keep = (line: string) => {
    out.push(line);
    lineMap?.push(lineNo);
  };
  let fence: string | null = null;
  let inSecret = false;
  let secretLevel = 0;
  let inComment = false;
  const hidden = () => inSecret || secretLevel > 0;

  for (const line of lines) {
    lineNo++;
    if (!inComment) {
      const f = FENCE_RE.exec(line);
      if (fence) {
        if (f && f[1] === fence) fence = null;
        if (!hidden()) keep(line);
        continue;
      }
      if (f) {
        fence = f[1];
        if (!hidden()) keep(line);
        continue;
      }
    }

    if (opts.secrets && !inComment) {
      if (inSecret) {
        if (CONTAINER_CLOSE_RE.test(line)) inSecret = false;
        continue;
      }
      const h = HEADING_RE.exec(line);
      if (secretLevel) {
        if (h && h[1].length <= secretLevel) secretLevel = 0;
        else continue;
      }
      if (h && isSecretHeading(h[2])) {
        secretLevel = h[1].length;
        continue;
      }
      if (SECRET_OPEN_RE.test(line)) {
        // A block shared with this player stays in their edition of the site.
        const names = opts.player ? secretFor(line.replace(/^\s*:::\s*/, '')) : null;
        if (names?.some((n) => samePlayer(n, opts.player!))) {
          keep(line);
          continue;
        }
        inSecret = true;
        continue;
      }
    }

    let rest = line;
    let kept = '';
    for (;;) {
      const idx = rest.indexOf('%%');
      if (inComment) {
        if (idx < 0) break;
        inComment = false;
        rest = rest.slice(idx + 2);
      } else {
        if (idx < 0) {
          kept += rest;
          break;
        }
        kept += rest.slice(0, idx);
        inComment = true;
        rest = rest.slice(idx + 2);
      }
    }
    if (kept.length || !inComment) keep(kept);
  }

  let result = out.join('\n');
  if (opts.secrets) result = result.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
  return result;
}

// ---------------------------------------------------------------------------
// Wikilinks
// ---------------------------------------------------------------------------

export interface ParsedLink {
  target: string;
  heading?: string;
  label?: string;
}

export function parseLinkInner(inner: string): ParsedLink {
  const clean = inner.replace(/\\\|/g, '|');
  const pipe = clean.indexOf('|');
  const targetPart = pipe >= 0 ? clean.slice(0, pipe) : clean;
  const label = pipe >= 0 ? clean.slice(pipe + 1).trim() : undefined;
  const hash = targetPart.indexOf('#');
  const target = (hash >= 0 ? targetPart.slice(0, hash) : targetPart).trim();
  const heading = hash >= 0 ? targetPart.slice(hash + 1).trim() : undefined;
  return { target, heading: heading || undefined, label: label || undefined };
}

function removeCode(body: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const f = FENCE_RE.exec(line);
    if (fence) {
      if (f && f[1] === fence) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    out.push(line.replace(/`[^`\n]*`/g, ''));
  }
  return out.join('\n');
}

const WIKILINK_RE = /(!?)\[\[([^[\]\n]+?)\]\]/g;

export function extractWikilinks(body: string): (ParsedLink & { embed: boolean })[] {
  const cleaned = removeCode(body);
  return [...cleaned.matchAll(WIKILINK_RE)].map((m) => ({ embed: m[1] === '!', ...parseLinkInner(m[2]) }));
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

export interface RenderEnv {
  /** Set in one player's edition of the site: their `:::secret for=…` blocks show as theirs. */
  viewer?: string | null;
  /** Returns the link for a note target, or null if it doesn't exist (or isn't visible). */
  resolveNote(target: string): { href: string; title: string } | null;
  /** Returns a URL for an attachment target (image etc.), or null. */
  resolveFile(target: string): string | null;
  /** Href for a missing note (editor: "create it"). Omit to render missing links as plain text. */
  missingHref?(target: string): string;
  /** Task checkboxes can be clicked (the editor preview); otherwise they are read-only. */
  toggleTasks?: boolean;
  /** Dice in the text ("2d6+3") can be clicked to roll them, and tables headed by a die roll a row. */
  dice?: boolean;
  /** Draws a plugin code block (e.g. `leaflet`) natively; null falls back to the notice. */
  renderBlock?(lang: string, source: string): string | null;
  /**
   * The editor preview: mark each block with the line of the note it came from
   * (data-line), so the editor and preview can scroll together. Off for the site.
   */
  sourceLines?: boolean;
  /** Set by renderArticle: the note line of each body line, after hidden lines are taken out. */
  lineMap?: number[];
}

export const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const md = new MarkdownIt({ html: true, linkify: true, breaks: true });

// [[Target#Heading|Label]] and ![[embed.png]]
md.inline.ruler.before('link', 'wikilink', (state, silent) => {
  const src = state.src;
  let p = state.pos;
  const embed = src.charCodeAt(p) === 0x21; /* ! */
  if (embed) p++;
  if (src.charCodeAt(p) !== 0x5b || src.charCodeAt(p + 1) !== 0x5b) return false;
  const end = src.indexOf(']]', p + 2);
  if (end < 0) return false;
  const inner = src.slice(p + 2, end);
  if (!inner.trim() || /[\n[\]]/.test(inner)) return false;
  if (!silent) {
    const token = state.push('wikilink', '', 0);
    token.meta = { inner, embed };
  }
  state.pos = end + 2;
  return true;
});

md.renderer.rules.wikilink = (tokens, idx, _options, rawEnv) => {
  const env = rawEnv as unknown as RenderEnv;
  const { inner, embed } = tokens[idx].meta as { inner: string; embed: boolean };
  const link = parseLinkInner(inner);

  if (embed && IMAGE_EXT_RE.test(link.target)) {
    const url = env.resolveFile(link.target);
    if (!url) return `<span class="wikilink missing">${escapeHtml(link.target)}</span>`;
    const size = link.label && /^\d+(x\d+)?$/.test(link.label) ? link.label.split('x') : null;
    const dims = size ? ` width="${size[0]}"${size[1] ? ` height="${size[1]}"` : ''}` : '';
    return `<img class="embed" src="${escapeHtml(url)}" alt="${escapeHtml(link.target)}"${dims}>`;
  }

  // Show "Marrowgate" for [[05 - Locations/Marrowgate]], like a wiki would.
  const name = link.target ? basename(link.target).replace(/\.md$/i, '') : '';
  const text = link.label ?? (name ? (link.heading ? `${name} › ${link.heading}` : name) : link.heading ?? '');
  // [[#Heading]]: a place on this page.
  if (!link.target) {
    const id = link.heading ? slugify(link.heading) : '';
    return id ? `<a class="wikilink" href="#${id}" data-toc="${id}">${escapeHtml(text)}</a>` : `<span class="wikilink">${escapeHtml(text)}</span>`;
  }

  const note = env.resolveNote(link.target);
  if (note) {
    const cls = embed ? 'wikilink embed-note' : 'wikilink';
    return `<a class="${cls}" href="${escapeHtml(note.href)}" title="${escapeHtml(note.title)}">${escapeHtml(text)}</a>`;
  }
  // Links to attachments: PDFs, HTML handouts, canvases…
  if (/\.[a-z0-9]{2,8}$/i.test(link.target) && !/\.md$/i.test(link.target)) {
    const url = env.resolveFile(link.target);
    if (url) return `<a class="wikilink file" href="${escapeHtml(url)}"${url.startsWith('#') ? '' : ' target="_blank" rel="noopener"'}>${escapeHtml(text)}</a>`;
  }
  if (env.missingHref) {
    return `<a class="wikilink missing" href="${escapeHtml(env.missingHref(link.target))}" title="Create “${escapeHtml(link.target)}”">${escapeHtml(text)}</a>`;
  }
  return `<span class="wikilink-text">${escapeHtml(text)}</span>`;
};

// :::secret [optional title] ... ::: (only reaches the renderer in GM view; player view strips it first)
md.use(container, 'secret', {
  render(tokens: { nesting: number; info: string }[], idx: number, _opts: unknown, env: RenderEnv) {
    if (tokens[idx].nesting !== 1) return '</aside>\n';
    const info = tokens[idx].info;
    const title = secretTitle(info);
    const names = secretFor(info);
    const t = title ? ` · <span class="secret-title">${escapeHtml(title)}</span>` : '';
    if (!names) return `<aside class="secret"><div class="secret-label">GM only${t}</div>\n`;
    // In a player's edition this block is theirs; the GM sees who it is shared with.
    const label = env?.viewer ? 'Only you can see this' : `GM only · shared with ${escapeHtml(names.join(', '))}`;
    return `<aside class="secret secret-for"><div class="secret-label">${label}${t}</div>\n`;
  },
});

// Code blocks that only an Obsidian plugin can draw (maps, queries, drawings).
// Their contents are never output, so plugin config can't leak onto the player site.
const PLUGIN_BLOCKS = new Set([
  'leaflet', 'dataview', 'dataviewjs', 'tasks', 'compressed-json', 'json-excalidraw', 'excalidraw',
  'chart', 'meta-bind', 'statblock', 'ds-statblock', 'ds-sb', 'encounter', 'dice', 'timeline', 'calendarium',
]);
const defaultFence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const lang = tokens[idx].info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (PLUGIN_BLOCKS.has(lang)) {
    const custom = (env as unknown as RenderEnv | undefined)?.renderBlock?.(lang, tokens[idx].content);
    if (custom != null) return custom + '\n';
    return `<div class="plugin-block">This <code>${escapeHtml(lang)}</code> block needs an Obsidian plugin, so it isn’t shown here.</div>\n`;
  }
  return defaultFence(tokens, idx, options, env, self);
};

// The editor preview: each block remembers its line in the note (see RenderEnv.sourceLines).
md.core.ruler.push('source_lines', (state) => {
  const env = state.env as unknown as RenderEnv | undefined;
  if (!env?.sourceLines) return;
  for (const t of state.tokens) {
    if (!t.map || t.nesting < 0 || t.type === 'inline') continue;
    const line = env.lineMap ? env.lineMap[t.map[0]] : t.map[0];
    if (line !== undefined) t.attrSet('data-line', String(line));
  }
});

// Mark GM-only headings so the GM can see which sections players won't get.
md.core.ruler.push('gm_heading', (state) => {
  const t = state.tokens;
  for (let i = 0; i < t.length - 1; i++) {
    if (t[i].type === 'heading_open' && t[i + 1].type === 'inline' && isSecretHeading(t[i + 1].content)) {
      t[i].attrJoin('class', 'gm-heading');
    }
  }
});

// Tables pasted from a spreadsheet, as lines split by tabs under a die ("d6<tab>Result").
md.core.ruler.before('inline', 'tab_tables', (state) => {
  if (!(state.env as unknown as RenderEnv | undefined)?.dice) return;
  const t = state.tokens;
  for (let i = 0; i < t.length - 2; i++) {
    if (t[i].type !== 'paragraph_open' || t[i + 1].type !== 'inline') continue;
    const all = t[i + 1].content.split('\n');
    // A bold name may sit on the line above.
    const start = all.length > 2 && !all[0].includes('\t') && /\t/.test(all[1]) ? 1 : 0;
    const lines = all.slice(start);
    if (lines.length < 2 || !DICE_HEAD_RE.test(lines[0].split('\t')[0] ?? '') || !lines[0].includes('\t')) continue;
    const cells = lines.map((l) => (l.includes('\t') ? l.split('\t') : [/^\s*\d+(?:\s*[-–]\s*\d+)?/.exec(l)?.[0] ?? '', l.replace(/^\s*\d+(?:\s*[-–]\s*\d+)?\s*/, '')]).map((c) => c.trim()));
    if (!cells.slice(1).every((c) => rowRange(c[0]))) continue;
    const width = cells[0].length;
    const out: typeof t = [];
    const push = (type: string, tag: string, nesting: 1 | 0 | -1) => {
      const token = new state.Token(type, tag, nesting);
      token.block = true;
      out.push(token);
      return token;
    };
    const inline = (content: string) => Object.assign(push('inline', '', 0), { content, children: [] });
    if (start) {
      out.push(t[i]);
      inline(all[0]);
      push('paragraph_close', 'p', -1);
    }
    push('table_open', 'table', 1).map = t[i].map;
    cells.forEach((row, r) => {
      if (r < 2) push(r ? 'tbody_open' : 'thead_open', r ? 'tbody' : 'thead', 1);
      push('tr_open', 'tr', 1);
      for (let c = 0; c < width; c++) {
        push(r ? 'td_open' : 'th_open', r ? 'td' : 'th', 1);
        inline(c === width - 1 ? row.slice(c).join(' ') : row[c] ?? '');
        push(r ? 'td_close' : 'th_close', r ? 'td' : 'th', -1);
      }
      push('tr_close', 'tr', -1);
      if (r === 0) push('thead_close', 'thead', -1);
    });
    push('tbody_close', 'tbody', -1);
    push('table_close', 'table', -1);
    t.splice(i, 3, ...out);
    i += out.length - 1;
  }
});

const diceButton = (expr: string, table = false) =>
  `<button type="button" class="wa-dice" data-roll="${escapeHtml(expr.toLowerCase().replace(/[−–]/g, '-').replace(/\s+/g, ''))}"${table ? ' data-table="1"' : ''} title="${table ? 'Roll on this table' : `Roll ${escapeHtml(expr)}`}">${escapeHtml(expr)}</button>`;

// Dice in the text and at the head of tables, and stat blocks written as tables.
md.core.ruler.push('dice', (state) => {
  const env = state.env as unknown as RenderEnv | undefined;
  if (!env?.dice) return;
  const t = state.tokens;
  let stats = false;
  for (let i = 0; i < t.length; i++) {
    if (t[i].type === 'table_open') {
      let end = i;
      while (t[end].type !== 'table_close') end++;
      const first: string[] = [];
      for (let j = i; j < end; j++) if (t[j].type === 'tr_open') first.push(t[j + 2]?.type === 'inline' ? t[j + 2].content : '');
      stats = isStatTable(first);
      if (stats) t[i].attrJoin('class', 'wa-stat-table');
      const head = DICE_HEAD_RE.exec(first[0] ?? '');
      if (head && first.slice(1).some((c) => rowRange(c))) {
        t[i].attrJoin('class', 'wa-roll-table');
        const cell = t.slice(i, end).find((x) => x.type === 'inline')!;
        const btn = new state.Token('html_inline', '', 0);
        btn.content = diceButton(head[1], true);
        cell.children = [btn];
      }
    } else if (t[i].type === 'table_close') stats = false;
    if (t[i].type !== 'inline' || !t[i].children) continue;
    let links = 0;
    t[i].children = t[i].children!.flatMap((c) => {
      if (c.type === 'link_open') links++;
      if (c.type === 'link_close') links--;
      if (c.type !== 'text' || links) return [c];
      // Where each button goes in this run of text.
      const spots: { at: number; len: number; html: string }[] = [];
      for (const m of c.content.matchAll(DICE_TEXT_RE)) if (parseDice(m[0])) spots.push({ at: m.index, len: m[0].length, html: diceButton(m[0]) });
      if (stats) for (const m of c.content.matchAll(SKILL_TEXT_RE)) spots.push({ at: m.index, len: m[0].length, html: checkButton(m[1], Number(m[2])) });
      if (!spots.length) return [c];
      const out: typeof t = [];
      let pos = 0;
      const piece = (type: string, content: string) => {
        const token = new state.Token(type, '', 0);
        token.content = content;
        out.push(token);
      };
      for (const s of spots.sort((a, b) => a.at - b.at)) {
        if (s.at < pos) continue;
        if (s.at > pos) piece('text', c.content.slice(pos, s.at));
        piece('html_inline', s.html);
        pos = s.at + s.len;
      }
      if (pos < c.content.length) piece('text', c.content.slice(pos));
      return out;
    });
  }
});

// Task lists: "- [ ] Buy rope" and "- [x] Done" become checkboxes. Each box carries its
// number among the note's tasks (data-task), so the editor can tick the right line.
md.core.ruler.push('task_lists', (state) => {
  const t = state.tokens;
  const env = state.env as unknown as RenderEnv | undefined;
  let n = 0;
  for (let i = 2; i < t.length; i++) {
    if (t[i].type !== 'inline' || t[i - 1].type !== 'paragraph_open' || t[i - 2].type !== 'list_item_open') continue;
    const first = t[i].children?.[0];
    const m = first?.type === 'text' ? TASK_RE.exec(first.content) : null;
    if (!first || !m) continue;
    first.content = first.content.slice(m[0].length);
    const box = new state.Token('html_inline', '', 0);
    box.content = `<input type="checkbox" class="task-check" data-task="${n++}"${m[1] === ' ' ? '' : ' checked'}${env?.toggleTasks ? '' : ' disabled'}> `;
    t[i].children!.unshift(box);
    t[i - 2].attrJoin('class', 'task-item');
    // The list that holds it.
    for (let j = i - 3; j >= 0; j--) {
      if ((t[j].type === 'bullet_list_open' || t[j].type === 'ordered_list_open') && t[j].level === t[i - 2].level - 1) {
        if (!String(t[j].attrGet('class') ?? '').includes('task-list')) t[j].attrJoin('class', 'task-list');
        break;
      }
    }
  }
});

const TASK_RE = /^\[([ xX])\](?:[ \u00a0]+|$)/;

/**
 * Ticks or unticks the note's task number `index` (counting as the renderer does), and
 * returns the new note text. Tasks in code blocks and %% comments are skipped, as they
 * don't render.
 */
export function toggleTask(raw: string, index: number): string {
  const lines = raw.split('\n');
  let n = 0;
  let fence: string | null = null;
  let comment = false;
  let start = 0;
  if (/^---\r?$/.test(lines[0] ?? '')) {
    const end = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\r?$/.test(l));
    if (end > 0) start = end + 1;
  }
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    const wasComment = comment;
    if ((line.match(/%%/g)?.length ?? 0) % 2 === 1) comment = !comment;
    if (wasComment) continue;
    const m = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\](?:\s|$))/.exec(line);
    if (!m) continue;
    if (n++ === index) {
      lines[i] = m[1] + (m[2] === ' ' ? 'x' : ' ') + m[3] + line.slice(m[0].length);
      return lines.join('\n');
    }
  }
  return raw;
}

// Heading anchors, for the table of contents.
md.core.ruler.push('heading_ids', (state) => {
  const used = new Map<string, number>();
  const t = state.tokens;
  for (let i = 0; i < t.length - 1; i++) {
    if (t[i].type !== 'heading_open') continue;
    const text = t[i + 1].content
      .replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_m, a: string, b: string) => b || basename(a))
      .replace(/[*_`~]/g, '');
    let slug = slugify(text) || 'section';
    const n = used.get(slug) ?? 0;
    used.set(slug, n + 1);
    if (n) slug += `-${n}`;
    t[i].attrSet('id', slug);
  }
});

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Obsidian callouts: > [!note] Title
md.core.ruler.before('inline', 'callout', (state) => {
  const t = state.tokens;
  for (let i = 0; i < t.length - 2; i++) {
    if (t[i].type !== 'blockquote_open' || t[i + 1].type !== 'paragraph_open' || t[i + 2].type !== 'inline') continue;
    const inline = t[i + 2];
    const nl = inline.content.indexOf('\n');
    const first = nl >= 0 ? inline.content.slice(0, nl) : inline.content;
    const m = /^\[!([\w-]+)\][+-]?\s*(.*)$/.exec(first);
    if (!m) continue;
    const kind = m[1].toLowerCase().replace(/^dialogue$/, 'dialog');
    const title = m[2] || kind.charAt(0).toUpperCase() + kind.slice(1);
    t[i].attrSet('class', `callout callout-${kind}`);
    inline.content = nl >= 0 ? inline.content.slice(nl + 1) : '';
    // The title is read like any other line, so it can hold a link: "> [!dialog] [[Ilsa]]".
    const html = (content: string) => Object.assign(new state.Token('html_block', '', 0), { content });
    const words = Object.assign(new state.Token('inline', '', 0), { content: title, children: [] });
    t.splice(i + 1, 0, html('<div class="callout-title">'), words, html('</div>\n'));
  }
});

// markdown-it threads `env` through to our wikilink renderer untouched.
type MdEnv = Parameters<typeof md.render>[1];

export function renderMarkdown(body: string, env: RenderEnv): string {
  return md.render(body, env as unknown as MdEnv);
}

export function renderInline(text: string, env: RenderEnv): string {
  return md.renderInline(text, env as unknown as MdEnv);
}
