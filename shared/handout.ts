/**
 * Handouts: a note with `type: handout` drawn as the thing itself (a letter, a page from a
 * book, a wanted poster) instead of an article. Everything on the sheet is what players see;
 * GM notes never reach it, not even in the GM's own view.
 */
import { escapeHtml, renderInline, splitFrontmatter, stripHidden, type Frontmatter, type RenderEnv } from './markdown';
import { isSecretKey, type RenderedArticle } from './render';
import { setFrontmatterField } from './frontmatter';

type FontId = 'print' | 'flowing' | 'hand' | 'quill' | 'scrawl' | 'typed' | 'blackletter';
type Edges = 'clean' | 'torn' | 'burnt';

export interface HandoutStyle {
  id: string;
  name: string;
  font: FontId;
  edges: Edges;
  /** Shown when the note gives no heading. */
  heading?: string;
  /** What `dateline` is on this kind of sheet, for the options panel. */
  dateline: string;
  /** What a new one starts with. */
  starter: { fields?: Record<string, string | boolean>; body: string };
}

export const HANDOUT_STYLES: HandoutStyle[] = [
  {
    id: 'letter', name: 'Letter', font: 'flowing', edges: 'clean', dateline: 'Place and date',
    starter: { fields: { signature: 'Your name', seal: 'red', folds: true, envelope: true }, body: 'My dear friend,\n\nWrite the letter here.\n\nYours, as ever,' },
  },
  {
    id: 'book', name: 'Book page', font: 'print', edges: 'clean', dateline: 'Chapter',
    starter: { fields: { heading: 'Chapter title' }, body: 'Write the passage here. The first letter is drawn large, as in an old book.' },
  },
  {
    id: 'journal', name: 'Journal page', font: 'quill', edges: 'torn', dateline: 'Day',
    starter: { fields: { dateline: 'Third day out' }, body: 'Write the entry here.' },
  },
  {
    id: 'wanted', name: 'Wanted poster', font: 'print', edges: 'torn', heading: 'Wanted', dateline: 'Under the heading',
    starter: { fields: { dateline: 'Dead or alive', reward: '500 gold' }, body: '## Name of the outlaw\n\nFor crimes against the crown.' },
  },
  {
    id: 'newspaper', name: 'Newspaper', font: 'print', edges: 'clean', heading: 'The Daily Herald', dateline: 'Date and price',
    starter: { fields: { heading: 'The Daily Herald', dateline: 'Morning edition · Two coppers' }, body: '## The headline\n\nThe first story.\n\n## Another story\n\nThe second story.' },
  },
  {
    id: 'decree', name: 'Royal decree', font: 'print', edges: 'clean', heading: 'By Royal Decree', dateline: 'Place and date',
    starter: { fields: { signature: 'By the hand of the Crown', seal: 'gold' }, body: 'Let it be known to all who dwell within these borders:\n\nWrite the decree here.' },
  },
  {
    id: 'telegram', name: 'Telegram', font: 'typed', edges: 'clean', heading: 'Telegram', dateline: 'From and to',
    starter: { fields: { dateline: 'From: the capital · To: the bearer' }, body: 'ARRIVED SAFELY STOP TRUST NO ONE STOP' },
  },
  {
    id: 'note', name: 'Scribbled note', font: 'scrawl', edges: 'torn', dateline: 'First line',
    starter: { body: 'Meet me at the old mill. Come alone.' },
  },
];

export const HANDOUT_FONTS: { id: FontId; name: string }[] = [
  { id: 'flowing', name: 'Flowing hand' },
  { id: 'hand', name: 'Plain hand' },
  { id: 'quill', name: 'Old quill' },
  { id: 'scrawl', name: 'Scrawl' },
  { id: 'print', name: 'Old print' },
  { id: 'blackletter', name: 'Blackletter' },
  { id: 'typed', name: 'Typed' },
];

export const HANDOUT_SCRIPTS = [
  { id: 'runes', name: 'Runes' },
  { id: 'ogham', name: 'Ogham' },
];

export const SEAL_COLOURS = ['red', 'gold', 'green', 'blue', 'purple', 'black'];
export const HANDOUT_EDGES: { id: Edges; name: string }[] = [
  { id: 'clean', name: 'Clean edges' },
  { id: 'torn', name: 'Torn edges' },
  { id: 'burnt', name: 'Burnt edges' },
];

export const isHandout = (type: unknown): boolean => typeof type === 'string' && type.trim().toLowerCase() === 'handout';

export interface HandoutSettings {
  style: HandoutStyle;
  font: FontId;
  edges: Edges;
  script: string | null;
  seal: string | null;
  sealText: string;
  stains: boolean;
  /** Creases, as if it had been folded into an envelope. */
  folds: boolean;
  /** A thin ornamental border. */
  border: boolean;
  /** Players get it sealed in an envelope, and open it. */
  envelope: boolean;
  /** The name on the envelope. */
  to: string | null;
  heading: string | null;
  dateline: string | null;
  signature: string | null;
  reward: string | null;
}

/** The note's settings, with anything missing or misspelt falling back to its style's own. */
export function handoutSettings(data: Frontmatter): HandoutSettings {
  const text = (k: string) => (typeof data[k] === 'string' || typeof data[k] === 'number' ? String(data[k]).trim() || null : null);
  const pick = <T extends string>(k: string, ids: readonly T[]) => ids.find((id) => id === text(k)?.toLowerCase()) ?? null;
  const style = HANDOUT_STYLES.find((s) => s.id === text('style')?.toLowerCase()) ?? HANDOUT_STYLES[0];
  const signature = text('signature');
  const yes = (k: string) => data[k] === true || /^(true|yes)$/i.test(text(k) ?? '');
  return {
    style,
    font: pick('font', HANDOUT_FONTS.map((f) => f.id)) ?? style.font,
    edges: pick('edges', HANDOUT_EDGES.map((e) => e.id)) ?? style.edges,
    script: pick('script', HANDOUT_SCRIPTS.map((s) => s.id)),
    seal: pick('seal', SEAL_COLOURS),
    sealText: (text('seal_text') ?? signature?.charAt(0) ?? '').slice(0, 3),
    stains: yes('stains'),
    folds: yes('folds'),
    border: yes('border'),
    envelope: yes('envelope'),
    to: text('to'),
    heading: text('heading'),
    dateline: text('dateline'),
    signature,
    reward: text('reward'),
  };
}

// ---------------------------------------------------------------------------
// Unknown scripts: the real letters, so players can work them out
// ---------------------------------------------------------------------------

const RUNES: Record<string, string> = {
  th: 'ᚦ', ng: 'ᛜ', a: 'ᚨ', b: 'ᛒ', c: 'ᚲ', d: 'ᛞ', e: 'ᛖ', f: 'ᚠ', g: 'ᚷ', h: 'ᚺ', i: 'ᛁ', j: 'ᛃ', k: 'ᚲ', l: 'ᛚ', m: 'ᛗ', n: 'ᚾ', o: 'ᛟ',
  p: 'ᛈ', q: 'ᚲ', r: 'ᚱ', s: 'ᛊ', t: 'ᛏ', u: 'ᚢ', v: 'ᚹ', w: 'ᚹ', x: 'ᚲᛊ', y: 'ᛇ', z: 'ᛉ',
};
const OGHAM: Record<string, string> = {
  ng: 'ᚍ', a: 'ᚐ', b: 'ᚁ', c: 'ᚉ', d: 'ᚇ', e: 'ᚓ', f: 'ᚃ', g: 'ᚌ', h: 'ᚆ', i: 'ᚔ', j: 'ᚔ', k: 'ᚉ', l: 'ᚂ', m: 'ᚋ', n: 'ᚅ', o: 'ᚑ',
  p: 'ᚚ', q: 'ᚊ', r: 'ᚏ', s: 'ᚄ', t: 'ᚈ', u: 'ᚒ', v: 'ᚃ', w: 'ᚒ', x: 'ᚉᚄ', y: 'ᚔ', z: 'ᚎ',
};

export function transliterate(text: string, script: string): string {
  const map = script === 'ogham' ? OGHAM : RUNES;
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/th|ng|[a-z]/g, (m) => map[m] ?? [...m].map((c) => map[c] ?? '').join(''))
    .replace(/[.!?;:]+/g, script === 'ogham' ? '' : '᛬')
    .replace(/[,'"’‘“”()—–-]+/g, '')
    // Digits and anything else would give the plain text away.
    .replace(/[^\s\u1680-\u16ff]/g, '');
}

/**
 * Rewrites a sheet's HTML in another script. Nothing of the original may stay behind, since
 * players can read the page's source: links, ids, titles and alt texts go too.
 */
export function scriptHtml(html: string, script: string): string {
  return html
    .replace(/<\/?a\b[^>]*>/g, '')
    .replace(/<(\w+)([^>]*)>/g, (_m, tag: string, attrs: string) => {
      const keep = [...attrs.matchAll(/\s(class|src|data-line|start)="[^"]*"/g)].map((m) => m[0]).join('');
      return `<${tag}${keep}>`;
    })
    .replace(/(<[^>]*>)|([^<]+)/g, (_m, tag: string | undefined, text: string | undefined) => tag ?? transliterate((text ?? '').replace(/&[^;\s]+;/g, ' '), script));
}

// ---------------------------------------------------------------------------
// Paper
// ---------------------------------------------------------------------------

/** Repeatable random numbers, so a sheet's tears and stains stay put between redraws. */
function seeded(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A clip-path running round the sheet with an uneven edge, `inset` pixels further out than the paper's own. */
function edgePath(edges: Edges, seed: string, inset: number): string {
  const rnd = seeded(seed + edges);
  const amp = edges === 'burnt' ? 13 : 5;
  // Slow waves with a little tooth on top; burnt edges are also bitten into here and there.
  const side = (steps: number) => {
    let wave = rnd();
    let bite = 0;
    return Array.from({ length: steps }, () => {
      wave = Math.min(1, Math.max(0, wave + (rnd() - 0.5) * 0.7));
      bite = edges === 'burnt' && rnd() < 0.06 ? 14 + rnd() * 16 : bite * 0.55;
      return Math.max(0, Math.round((wave * amp + rnd() * 2.5 + bite - inset) * 10) / 10);
    });
  };
  // Each side starts and ends a little way from its corners, so the corners wear round instead of crossing.
  const corner = edges === 'burnt' ? 14 : 3;
  const at = (i: number, n: number) => `calc(${Math.round((i / n) * 10000) / 100}% + ${Math.round(corner * (1 - (2 * i) / n) * 10) / 10}px)`;
  const [w, h] = [56, 72];
  const top = side(w).map((d, i) => `${at(i, w)} ${d}px`);
  const right = side(h).map((d, i) => `calc(100% - ${d}px) ${at(i, h)}`);
  const bottom = side(w).map((d, i) => `${at(w - i, w)} calc(100% - ${d}px)`);
  const left = side(h).map((d, i) => `${d}px ${at(h - i, h)}`);
  return `polygon(${[...top, ...right, ...bottom, ...left].join(',')})`;
}

function stainsHtml(seed: string): string {
  const rnd = seeded(seed + 'stains');
  const n = (min: number, max: number) => Math.round(min + rnd() * (max - min));
  const ring = `<i class="ho-ring" style="left:${n(48, 78)}%;top:${n(8, 70)}%;width:${n(110, 150)}px;transform:rotate(${n(0, 360)}deg)"></i>`;
  const spots = Array.from({ length: 5 }, () => `<i class="ho-spot" style="left:${n(2, 92)}%;top:${n(2, 94)}%;width:${n(14, 90)}px;transform:rotate(${n(0, 180)}deg) scaleY(${n(6, 10) / 10})"></i>`);
  return ring + spots.join('');
}

/** The sheet itself. `article` is the note as players see it. */
export function renderHandoutSheet(name: string, article: RenderedArticle, env: RenderEnv): string {
  const s = handoutSettings(article.data);
  const inline = (v: string) => renderInline(v, env);
  const heading = s.heading ? inline(s.heading) : article.ownTitle ? escapeHtml(article.ownTitle) : s.style.heading ? escapeHtml(s.style.heading) : '';
  const head =
    heading || s.dateline
      ? `<header class="ho-head">${heading ? `<div class="ho-heading">${heading}</div>` : ''}${s.dateline ? `<div class="ho-dateline">${inline(s.dateline)}</div>` : ''}</header>`
      : '';
  const picture = article.imageUrl ? `<div class="ho-picture"><img src="${escapeHtml(article.imageUrl)}" alt=""></div>` : '';
  const reward = s.reward ? `<div class="ho-reward"><span>Reward</span> ${inline(s.reward)}</div>` : '';
  const seal = s.seal ? `<div class="ho-seal ho-seal-${s.seal}"><span>${escapeHtml(s.sealText)}</span></div>` : '';
  const foot = s.signature || seal ? `<footer class="ho-foot">${s.signature ? `<div class="ho-signature">${inline(s.signature)}</div>` : ''}${seal}</footer>` : '';
  let ink = `${head}${picture}<div class="ho-body">${article.html}</div>${reward}${foot}`;
  if (s.script) ink = scriptHtml(ink, s.script);
  const rough = s.edges !== 'clean';
  return `<div class="ho ho-${s.style.id} ho-font-${s.font} ho-${s.edges}${s.script ? ` ho-script ho-script-${s.script}` : ''}"${s.script ? ' role="img" aria-label="Text in an unknown script"' : ''}>${
    s.edges === 'burnt' ? `<div class="ho-char" style="clip-path:${edgePath('burnt', name, 5)}"></div>` : ''
  }<div class="ho-paper"${rough ? ` style="clip-path:${edgePath(s.edges, name, 0)}"` : ''}>${s.stains ? stainsHtml(name) : ''}${s.folds ? '<i class="ho-folds"></i>' : ''}</div>${s.border ? '<i class="ho-border"></i>' : ''}<div class="ho-ink">${ink}</div></div>`;
}

/**
 * A sheet with the envelope it came in. It is drawn opened, with the envelope behind it;
 * initMail (shared/interactive.ts) seals it where players are to open it themselves.
 */
export function withEnvelope(sheet: string, data: Frontmatter): string {
  const s = handoutSettings(data);
  if (!s.envelope) return sheet;
  const to = s.to ? `<span class="ho-env-to">${escapeHtml(s.to)}</span>` : '';
  return `<div class="ho-mail"><button type="button" class="ho-env" tabindex="-1" aria-label="Open the letter${s.to ? ` to ${escapeHtml(s.to)}` : ''}"><span class="ho-env-in"></span><span class="ho-env-front">${to}</span><span class="ho-env-flap"></span><span class="ho-seal ho-seal-${s.seal ?? 'red'}"><span>${escapeHtml(s.sealText)}</span></span></button><div class="ho-mail-sheet">${sheet}</div></div>`;
}

/** Where the text players read ends and the GM's part begins, when the note is laid out that simply. */
function textSpan(raw: string): { start: number; end: number } | null {
  const { body } = splitFrontmatter(raw);
  const start = raw.length - body.length;
  if (!raw.endsWith(body)) return null;
  const gm = /^#{1,6}\s+(?:GM|DM|Secret)s?\b.*$/im.exec(body);
  const end = gm ? start + gm.index : raw.length;
  // Something hidden in the middle of the text can only be edited in the editor.
  return hiddenPart(`---\n---\n${raw.slice(start, end)}`) || /%%|:::/.test(raw.slice(start, end)) ? null : { start, end };
}

/** The words on the sheet, for the form beside it. Null when hidden parts are mixed into them. */
export function sheetText(raw: string): string | null {
  const at = textSpan(raw);
  return at && raw.slice(at.start, at.end).replace(/^\s*\n/, '').trimEnd();
}

export function setSheetText(raw: string, text: string): string {
  const at = textSpan(raw);
  if (!at) return raw;
  const rest = raw.slice(at.end);
  return `${raw.slice(0, at.start).trimEnd()}\n\n${text}${rest ? `\n\n${rest}` : '\n'}`;
}

const GM_HINT = '%% Who wrote it, what it hides, where the party finds it. Never on the handout. %%';
const GM_HEAD_RE = /^(#{1,6})[^\n]*/;

/** The GM's own notes under the text, for the form. Null when something players see comes after them. */
export function gmText(raw: string): string | null {
  const at = textSpan(raw);
  const rest = at && raw.slice(at.end);
  if (rest === null || stripHidden(rest, { secrets: true }).trim()) return null;
  const text = rest.replace(GM_HEAD_RE, '').trim();
  return text === GM_HINT ? '' : text;
}

export function setGmText(raw: string, text: string): string {
  const at = textSpan(raw);
  if (!at || gmText(raw) === null) return raw;
  const head = GM_HEAD_RE.exec(raw.slice(at.end));
  if (!head && !text.trim()) return raw;
  const level = head ? head[1].length : 2;
  // A heading as large as this one would end the hidden part, and put the rest on the sheet.
  const kept = text.replace(/^(#{1,6})(?=\s)/gm, (h) => (h.length > level ? h : level < 6 ? '#'.repeat(level + 1) : `\\${h}`));
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const next = `${raw.slice(0, at.end).trimEnd()}\n\n${head ? head[0].trimEnd() : '## GM Notes'}\n${kept.trim() ? `\n${kept.trim()}\n` : ''}`;
  return next.replace(/\r?\n/g, eol);
}

/** The parts of a note that players never get, as Markdown: secret blocks, GM sections and so on. */
export function hiddenPart(raw: string): string {
  const { body } = splitFrontmatter(raw);
  const shown: number[] = [];
  const all: number[] = [];
  stripHidden(body, { secrets: true }, shown);
  const lines = stripHidden(body, { secrets: false }, all).split('\n');
  const players = new Set(shown);
  return lines.filter((_, i) => !players.has(all[i])).join('\n').trim();
}

export const secretFields = (data: Frontmatter): Frontmatter => Object.fromEntries(Object.entries(data).filter(([k]) => isSecretKey(k)));

// ---------------------------------------------------------------------------
// New handouts
// ---------------------------------------------------------------------------

/** A new handout in a style, with its starter text or the text it is made from. */
export function newHandout(styleId: string, text?: string): string {
  const style = HANDOUT_STYLES.find((s) => s.id === styleId) ?? HANDOUT_STYLES[0];
  let raw = `---\ntype: handout\nstyle: ${style.id}\npublish: false\n---\n`;
  // Sample names and dates would be wrong on real text, so then only the seal comes along.
  for (const [k, v] of Object.entries(style.starter.fields ?? {})) if (!text || typeof v !== 'string' || k === 'seal') raw = setFrontmatterField(raw, k, v);
  return `${raw}\n${text?.trim() || style.starter.body}\n\n## GM Notes\n\n${GM_HINT}\n`;
}

// ---------------------------------------------------------------------------
// Pictures of handouts
// ---------------------------------------------------------------------------

/** Does a font file's `unicode-range` cover any of these characters? No range covers everything. */
export function rangeCovers(range: string, chars: Iterable<string>): boolean {
  const spans = [...range.matchAll(/U\+([0-9A-F?]+)(?:-([0-9A-F]+))?/gi)].map(([, a, b]) => [parseInt(a.replace(/\?/g, '0'), 16), parseInt(b ?? a.replace(/\?/g, 'F'), 16)]);
  if (!spans.length) return true;
  for (const c of chars) {
    const code = c.codePointAt(0)!;
    if (spans.some(([lo, hi]) => code >= lo && code <= hi)) return true;
  }
  return false;
}
