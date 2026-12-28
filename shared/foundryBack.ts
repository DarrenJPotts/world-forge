/**
 * Changes made to Campaign Codex sheets in Foundry, on their way back into the notes.
 *
 * The add-on saves each changed part as it was and as it is now. Both are turned into Markdown the
 * same way, so what differs between them is what the GM changed. Each difference is then looked up in
 * the note by its words: only that line or paragraph is written over, and the rest stays as it is.
 * What can't be found is said so, not guessed at.
 */
import type { QuestState } from './campaign';
import { common } from './diff';
import type { CodexKind } from './foundryCodex';
import { setFrontmatterField } from './frontmatter';
import { parseLinkInner, renderInline, renderMarkdown, splitFrontmatter, stripHidden, type RenderEnv } from './markdown';
import { basename } from './resolver';
import { isSecretKey, labelFor } from './render';
import { addToSection } from './suggestions';

// ---------------------------------------------------------------------------
// The file
// ---------------------------------------------------------------------------

/** A sheet that came from a note, or one that was made in Foundry. */
export type BackRef = { key: string } | { sheet: string } | null;
export interface BackStep {
  text: string;
  done: boolean;
  visible: boolean;
  depth: number;
}
export interface BackQuest {
  state: 'active' | 'inactive' | 'done' | 'failed';
  objectives: BackStep[];
}
interface Was<T> {
  from: T;
  to: T;
}
export interface BackSheet {
  /** The journal entry's id in Foundry. */
  id: string;
  /** The note it was made from; null when it was made in Foundry. */
  key: string | null;
  kind: CodexKind;
  name: string;
  /** Players can open it in Foundry. */
  open: boolean;
  changed?: { name?: Was<string>; info?: Was<string>; notes?: Was<string>; quest?: Was<BackQuest> };
  made?: { info: string; notes: string; quest?: BackQuest; within: BackRef; giver: BackRef; /** Quests on the sheet after the first. */ more: number };
}
export interface BackFile {
  world: string;
  saved: number;
  sheets: BackSheet[];
}

const KINDS: CodexKind[] = ['npc', 'tag', 'location', 'region', 'shop', 'quest'];
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Reads the file, and refuses anything that isn't one of ours. */
export function readBack(text: string): BackFile {
  let file: Json;
  try {
    file = obj(JSON.parse(text));
  } catch {
    file = {};
  }
  if (file.format === 'worldforge-codex') throw new Error('This is the file for Foundry. Pick the one Foundry saved with “Save for Worldforge”.');
  if (file.format !== 'worldforge-codex-changes' || !Array.isArray(file.sheets)) throw new Error('This is not a file that Foundry saved for Worldforge.');
  if (file.version !== 1) throw new Error('This file is from a newer add-on. Update Worldforge first.');
  const quest = (v: unknown): BackQuest => {
    const q = obj(v);
    return {
      state: (['active', 'inactive', 'done', 'failed'] as const).find((s) => s === q.state) ?? 'active',
      objectives: (Array.isArray(q.objectives) ? q.objectives : []).map(obj).filter((o) => str(o.text).trim()).map((o) => ({ text: str(o.text), done: o.done === true, visible: o.visible === true, depth: Number.isInteger(o.depth) ? Math.max(0, Math.min(6, o.depth as number)) : 0 })),
    };
  };
  const ref = (v: unknown): BackRef => (str(obj(v).key) ? { key: str(obj(v).key) } : str(obj(v).sheet) ? { sheet: str(obj(v).sheet) } : null);
  const was = <T>(v: unknown, read: (x: unknown) => T): Was<T> | undefined => (v && typeof v === 'object' ? { from: read(obj(v).from), to: read(obj(v).to) } : undefined);
  const sheets = file.sheets.map(obj).flatMap((s): BackSheet[] => {
    const kind = KINDS.find((k) => k === s.kind);
    if (!kind || !/^[A-Za-z0-9]{1,64}$/.test(str(s.id))) return [];
    const base = { id: str(s.id), key: str(s.key) || null, kind, name: str(s.name).trim() || 'Unnamed', open: s.open === true };
    if (base.key && s.changed) {
      const c = obj(s.changed);
      return [{ ...base, changed: { name: was(c.name, str), info: was(c.info, str), notes: was(c.notes, str), quest: was(c.quest, quest) } }];
    }
    if (base.key || !s.made) return [];
    const m = obj(s.made);
    return [{ ...base, made: { info: str(m.info), notes: str(m.notes), quest: m.quest ? quest(m.quest) : undefined, within: ref(m.within), giver: ref(m.giver), more: Number(m.more) || 0 } }];
  });
  return { world: str(file.world), saved: Number(file.saved) || 0, sheets };
}

// ---------------------------------------------------------------------------
// HTML, as Foundry keeps it, to Markdown
// ---------------------------------------------------------------------------

interface El {
  tag: string;
  attrs: Record<string, string>;
  kids: (El | string)[];
}
const VOID = new Set('br hr img input col wbr source link meta area embed'.split(' '));
const BLOCKS = new Set('p h1 h2 h3 h4 h5 h6 ul ol table blockquote pre hr div section aside article figure details dl header footer'.split(' '));
const DROP = new Set('script style template iframe object svg video audio colgroup'.split(' '));
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (all, d: string, x: string, name: string) => {
    const code = d ? Number(d) : x ? parseInt(x, 16) : 0;
    return name ? ENTITIES[name.toLowerCase()] ?? all : code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
  });

/** Foundry keeps tidy HTML, so this only has to read it, and not to mend it. Works without a browser. */
function parseHtml(html: string): El {
  const root: El = { tag: '', attrs: {}, kids: [] };
  const open = [root];
  const top = () => open[open.length - 1];
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</g)) {
    if (m[0].startsWith('<!--')) continue;
    const tag = m[2]?.toLowerCase();
    if (!tag) {
      top().kids.push(decode(m[0]));
      continue;
    }
    if (m[1]) {
      const at = open.map((e) => e.tag).lastIndexOf(tag);
      if (at > 0) open.length = at;
      continue;
    }
    if (top().tag === 'p' && BLOCKS.has(tag)) open.pop();
    const el: El = { tag, attrs: {}, kids: [] };
    for (const a of m[3].matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) el.attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
    top().kids.push(el);
    if (!VOID.has(tag)) open.push(el);
  }
  return root;
}

const UUID = /@UUID\[(worldforge|worldforge-new):([^\]]+)\]\{([^}]*)\}/g;
const ROLL = /\[\[\/\w+\s+([^\]]+?)\s*\]\](?:\{([^}]*)\})?/g;
const wordsOf = (s: string) => s.replace(UUID, '$3').replace(ROLL, (_m, dice: string, label?: string) => label || dice);

const textOf = (n: El | string): string => (typeof n === 'string' ? wordsOf(n) : DROP.has(n.tag) ? '' : n.tag === 'br' ? '\n' : n.kids.map(textOf).join(''));

/** Two texts with the same letters are the same text: spaces, capitals and how dice are written don't count. */
export const sameKey = (s: string) => s.toLowerCase().replace(/[−–]/g, '-').replace(/\b1d(?=\d)/g, 'd').replace(/[☐☑\s\u00a0\ufe0f]+/g, '');

/** Where links go in the vault. */
export interface BackEnv {
  /** The link to write for a note, or null when it is gone. */
  linkTo(path: string, label: string): string | null;
  /** The note a link's target means, by path. */
  pathOf(target: string): string | null;
  /** What a sheet made in Foundry is called. */
  nameOf(sheet: string): string | null;
}

/** Text that means nothing to Markdown, nor to our hidden blocks. */
const plainText = (s: string) => s.replace(/[\\`*]/g, '\\$&').replace(/%%/g, '%&#37;').replace(/<(?=[a-z/!?])/gi, '&lt;').replace(/&(?=#?\w+;)(?!lt;|#37;)/g, '&amp;').replace(/\[(?=\[)/g, '\\[').replace(/(^|\W)_(?=\w)|(\w)_(?=\W|$)/g, (_m, a?: string, b?: string) => `${a ?? b ?? ''}\\_`);
/** What would start a heading, a list, a quote or a block at the front of a line. */
const plainStart = (s: string) => s.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+](?=\s)|>|:::|={3,}|-{3,}|~{3,}|\|)/gm, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s)/gm, '$1\\$2');

function inline(nodes: (El | string)[], env: BackEnv): string {
  const out: string[] = [];
  const around = (mark: string, inner: string, end = mark) => {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)!;
    out.push(m[2] ? `${m[1]}${mark}${m[2]}${end}${m[3]}` : inner);
  };
  for (const n of nodes) {
    if (typeof n === 'string') {
      let at = 0;
      const s = n.replace(/\s+/g, ' ').replace(ROLL, (_m, dice: string, label?: string) => label || dice);
      for (const m of s.matchAll(UUID)) {
        out.push(plainText(s.slice(at, m.index)));
        let target = m[2];
        try {
          target = decodeURIComponent(m[2]);
        } catch { /* as it is written */ }
        const name = m[1] === 'worldforge-new' ? env.nameOf(target) : null;
        const label = m[3].replace(/[[\]|\n]/g, '').trim();
        out.push(m[1] === 'worldforge' ? env.linkTo(target, label) ?? plainText(label) : name ? `[[${name}${label && label !== name ? `|${label}` : ''}]]` : plainText(label));
        at = m.index + m[0].length;
      }
      out.push(plainText(s.slice(at)));
      continue;
    }
    const inner = () => inline(n.kids, env);
    if (DROP.has(n.tag) || n.tag === 'img' || n.tag === 'input') continue;
    if (n.tag === 'br') out.push('\n');
    else if (n.tag === 'strong' || n.tag === 'b') around('**', inner());
    else if (n.tag === 'em' || n.tag === 'i') around('*', inner());
    else if (n.tag === 's' || n.tag === 'del' || n.tag === 'strike') around('~~', inner());
    else if (n.tag === 'code') around('`', textOf(n).replace(/`/g, '’'));
    else if (/^(u|sub|sup|mark)$/.test(n.tag)) around(`<${n.tag}>`, inner(), `</${n.tag}>`);
    else if (n.tag === 'a' && /^(https?:|mailto:)[^\s<>()"]+$/i.test(n.attrs.href ?? '')) {
      const words = inner().trim();
      out.push(!words || textOf(n).trim() === n.attrs.href ? n.attrs.href : `[${words.replace(/[[\]]/g, '')}](${n.attrs.href})`);
    } else out.push(inner());
  }
  return out.join('');
}

/** A paragraph, heading, line of a list or row of a table. */
export interface Block {
  kind: 'text' | 'head' | 'item' | 'row' | 'code';
  /** Without what stands in front of it: "## ", "- ", "> ". */
  md: string;
  key: string;
  level: number;
  /** For a line of a list: how deep, and its tick box. */
  depth: number;
  ordered: boolean;
  box: ' ' | 'x' | null;
  quote: boolean;
  /** In one of Foundry's secret blocks. */
  secret: boolean;
  cells?: { md: string; key: string; head: boolean }[];
  /** Which one of the blocks with these same words. */
  nth: number;
  of: number;
}

const block = (kind: Block['kind'], md: string, words: string, more: Partial<Block> = {}): Block => ({ kind, md, key: sameKey(words), level: 0, depth: 0, ordered: false, box: null, quote: false, secret: false, nth: 0, of: 1, ...more });
const neat = (md: string) => md.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]{2,}/g, ' ').trim();
const tidy = (md: string) => plainStart(neat(md));

function count(blocks: Block[]): Block[] {
  const all = new Map<string, Block[]>();
  for (const b of blocks) all.set(b.key, [...(all.get(b.key) ?? []), b]);
  for (const list of all.values()) list.forEach((b, i) => Object.assign(b, { nth: i, of: list.length }));
  return blocks;
}

/** `flat`: everything here is the GM's, so a secret block in it is nothing special. */
export function toBlocks(html: string, env: BackEnv, flat = false): Block[] {
  const out: Block[] = [];
  const add = (b: Block) => void (b.key && out.push(b));
  const walk = (nodes: (El | string)[], at: { quote: boolean; secret: boolean; list?: { depth: number; ordered: boolean } }) => {
    let loose: (El | string)[] = [];
    const flush = () => {
      const nodesHere = loose;
      loose = [];
      const words = nodesHere.map(textOf).join('');
      if (!words.trim()) return;
      add(block('text', tidy(inline(nodesHere, env)), words, { quote: at.quote, secret: at.secret }));
    };
    for (const n of nodes) {
      if (typeof n === 'string' || !(BLOCKS.has(n.tag) || n.tag === 'li' || DROP.has(n.tag))) {
        // Something in a line, unless it only holds blocks.
        if (typeof n !== 'string' && n.kids.some((k) => typeof k !== 'string' && BLOCKS.has(k.tag))) (flush(), walk(n.kids, at));
        else loose.push(n);
        continue;
      }
      if (DROP.has(n.tag)) continue;
      flush();
      if (n.tag === 'hr') continue;
      if (/^h[1-6]$/.test(n.tag)) add(block('head', neat(inline(n.kids, env)).replace(/\n/g, ' '), textOf(n), { level: Number(n.tag[1]), secret: at.secret }));
      else if (n.tag === 'pre') add(block('code', textOf(n), textOf(n), { secret: at.secret }));
      else if (n.tag === 'ul' || n.tag === 'ol') {
        const list = { depth: (at.list?.depth ?? -1) + 1, ordered: n.tag === 'ol' };
        for (const li of n.kids) {
          if (typeof li === 'string') continue;
          if (li.tag !== 'li') {
            walk([li], { ...at, list });
            continue;
          }
          // The line itself is what stands before the first list or second paragraph in it.
          const kids = [...li.kids];
          while (typeof kids[0] === 'string' && !kids[0].trim()) kids.shift();
          const first = kids[0];
          const own = typeof first !== 'string' && first?.tag === 'p' ? (kids.shift(), first.kids) : [];
          if (!own.length) while (kids.length && (typeof kids[0] === 'string' || !BLOCKS.has(kids[0].tag))) own.push(kids.shift()!);
          const words = own.map(textOf).join('');
          const box = /^\s*([☐☑])/.exec(words)?.[1];
          add(block('item', tidy(inline(own, env).replace(/^\s*[☐☑]\ufe0f?\s*/, '')), words, { ...list, box: box ? (box === '☑' ? 'x' : ' ') : null, quote: at.quote, secret: at.secret }));
          walk(kids, { ...at, list });
        }
      } else if (n.tag === 'table') {
        const rows: El[] = [];
        const find = (e: El) => e.kids.forEach((k) => typeof k !== 'string' && (k.tag === 'tr' ? rows.push(k) : find(k)));
        find(n);
        for (const r of rows) {
          const cells = r.kids.filter((k): k is El => typeof k !== 'string' && /^t[dh]$/.test(k.tag)).map((c) => {
            const kids = c.kids.flatMap((k) => (typeof k !== 'string' && k.tag === 'p' ? k.kids : [k]));
            return { md: neat(inline(kids, env)).replace(/\n/g, '<br>'), key: sameKey(kids.map(textOf).join('')), head: c.tag === 'th' };
          });
          add(block('row', cells.map((c) => c.md).join(' | '), cells.map((c) => c.key).join(''), { cells, quote: at.quote, secret: at.secret }));
        }
      } else walk(n.kids, { ...at, quote: at.quote || n.tag === 'blockquote', secret: at.secret || (!flat && /(^|\s)secret(\s|$)/.test(n.attrs.class ?? '')) });
    }
    flush();
  };
  walk(parseHtml(html).kids, { quote: false, secret: false });
  return count(out);
}

// ---------------------------------------------------------------------------
// The note, in the same pieces
// ---------------------------------------------------------------------------

interface Unit {
  from: number;
  to: number;
  kind: Block['kind'];
  /** "> " and what else stands before the marker. */
  before: string;
  /** "- ", "3. ", "## ". */
  marker: string;
  box: ' ' | 'x' | null;
  /** As it is written, without the above. */
  text: string;
  key: string;
  /** Players never see it. */
  hidden: boolean;
}

const PLAIN: RenderEnv = { resolveNote: () => null, resolveFile: () => '#' };
const keyOf = (md: string) => sameKey(textOf(parseHtml(renderMarkdown(md, PLAIN))));
/** For headings and cells, where "1." or "-" starts nothing. */
const lineKey = (md: string) => sameKey(textOf(parseHtml(renderInline(md, PLAIN))));
const bodyOf = (raw: string) => splitFrontmatter(raw).body;
const QUOTE = /^\s*(?:>\s?)+/;
const HEAD = /^( {0,3}#{1,6}\s+)(.*?)(?:\s+#+)?\s*$/;
const ITEM = /^(\s*)([-*+]|\d+[.)])(\s+)(?:\[([ xX])\]\s+)?(.*)$/;
const cellsIn = (row: string) => row.trim().replace(/^\|/, '').replace(/(?<!\\)\|\s*$/, '').split(/(?<!\\)\|/).map((c) => c.trim());

function unitsOf(body: string): Unit[] {
  const lines = body.split(/\r?\n/);
  // What the GM reads, with comments out, and which of those lines players get.
  const numbers: number[] = [];
  const mine = stripHidden(body, { secrets: false }, numbers).split('\n');
  const open: number[] = [];
  stripHidden(body, { secrets: true }, open);
  const shown = new Set(open);
  const out: Unit[] = [];
  const special = (s: string) => !s.trim() || HEAD.test(s) || ITEM.test(s) || /^\s*(```|~~~|:::|\|)/.test(s) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(s);
  for (let i = 0; i < mine.length; i++) {
    const quote = QUOTE.exec(mine[i])?.[0] ?? '';
    const line = mine[i].slice(quote.length);
    const push = (kind: Unit['kind'], marker: string, text: string, last: number, key = keyOf(text.replace(/<!--[\s\S]*?-->/g, '')), box: Unit['box'] = null) => {
      if (key) out.push({ from: numbers[i], to: numbers[last] + 1, kind, before: quote, marker, box, text, key, hidden: !shown.has(numbers[i]) });
    };
    const fence = /^\s*(```|~~~)/.exec(line)?.[1];
    if (fence) {
      let end = i + 1;
      while (end < mine.length && !mine[end].slice(quote.length).trim().startsWith(fence)) end++;
      const code = mine.slice(i + 1, end).map((l) => l.slice(quote.length)).join('\n');
      push('code', '', code, Math.min(end, mine.length - 1), sameKey(code));
      i = end;
      continue;
    }
    const callout = quote ? /^(\[![\w-]+\][+-]?\s*)(.*)$/.exec(line) : null;
    if (callout) {
      push('text', callout[1], callout[2], i);
      continue;
    }
    const head = HEAD.exec(line);
    if (head) {
      push('head', head[1], head[2], i, lineKey(head[2]));
      continue;
    }
    if (/^\s*\|/.test(line)) {
      if (!/^[\s|:-]+$/.test(line)) push('row', '', line, i, cellsIn(line).map(lineKey).join(''));
      continue;
    }
    if (special(line) && !ITEM.test(line)) continue;
    // Lines run on until something else starts.
    let last = i;
    while (last + 1 < mine.length && numbers[last + 1] === numbers[last] + 1 && (QUOTE.exec(mine[last + 1])?.[0].trim() ?? '') === quote.trim() && !special(mine[last + 1].slice(QUOTE.exec(mine[last + 1])?.[0].length ?? 0))) last++;
    const more = mine.slice(i + 1, last + 1).map((l) => l.slice(QUOTE.exec(l)?.[0].length ?? 0).trim());
    const item = ITEM.exec(line);
    if (item) push('item', `${item[1]}${item[2]}${item[3]}`, [item[5], ...more].join('\n'), last, undefined, item[4] ? (item[4] === ' ' ? ' ' : 'x') : null);
    else push('text', /^\s*/.exec(line)![0], [line.trim(), ...more].join('\n'), last);
    i = last;
  }
  return out;
}

// ---------------------------------------------------------------------------
// What changed
// ---------------------------------------------------------------------------

export type Part = 'info' | 'notes' | 'quest' | 'name';
export interface Change {
  id: string;
  part: Part;
  /** Only the GM may read it. */
  hidden: boolean;
  type: 'change' | 'add' | 'remove' | 'tick' | 'status' | 'name';
  old?: Block;
  now?: Block;
  /** What stands before and after it in Foundry, nearest first. */
  after: Block[];
  next: Block[];
  /** How many of the new block there are in Foundry. */
  total: number;
  /** For a quest's state and a new name. */
  to?: string;
  from?: string;
}

const mark = (b: Block) => `${b.kind}|${b.level}|${b.box ?? ''}|${b.md}`;
const pairs = (s: string) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
/** From 0 to 1: how much two texts have in common. */
function alike(a: string, b: string): number {
  const [x, y] = [pairs(a), pairs(b)];
  if (!x.size || !y.size) return a === b ? 1 : 0;
  return (2 * [...x].filter((p) => y.has(p)).length) / (x.size + y.size);
}

function changesOf(was: Block[], now: Block[], part: Part, hidden: (b: Block) => boolean): Omit<Change, 'id'>[] {
  const out: Omit<Change, 'id'>[] = [];
  const total = (b: Block) => now.filter((x) => x.key === b.key).length;
  const around = (j: number) => ({ after: now.slice(0, j).reverse().slice(0, 12), next: now.slice(j + 1, j + 5) });
  let i = 0;
  let j = 0;
  for (const [x, y] of [...common(was.map(mark), now.map(mark)), [was.length, now.length] as [number, number]]) {
    const gone = was.slice(i, x);
    let from = 0;
    for (let k = j; k < y; k++) {
      const came = now[k];
      // The first one left that is much the same; with one of each, it is a change however different.
      let at = gone.findIndex((g, n) => n >= from && g.kind === came.kind && (g.key === came.key || alike(g.key, came.key) >= 0.4));
      if (at < 0 && gone.length === 1 && y - j === 1 && gone[0].kind === came.kind) at = 0;
      if (at < 0) {
        out.push({ part, hidden: hidden(came), type: 'add', now: came, ...around(k), total: total(came) });
        continue;
      }
      gone.slice(from, at).forEach((g) => out.push({ part, hidden: hidden(g), type: 'remove', old: g, after: [], next: [], total: 0 }));
      from = at + 1;
      out.push({ part, hidden: hidden(came), type: 'change', old: gone[at], now: came, ...around(k), total: total(came) });
    }
    gone.slice(from).forEach((g) => out.push({ part, hidden: hidden(g), type: 'remove', old: g, after: [], next: [], total: 0 }));
    i = x + 1;
    j = y + 1;
  }
  return out;
}

const STATUS: Record<BackQuest['state'], (was: QuestState) => string> = { active: () => 'Active', done: () => 'Completed', failed: () => 'Failed', inactive: (was) => (was === 'rumour' ? 'Rumour' : 'On hold') };
const stepBlock = (o: BackStep, env: BackEnv) => {
  const inside = [o.text];
  return block('item', tidy(inline(inside, env)).replace(/\n/g, ' '), textOf(o.text), { box: o.done ? 'x' : ' ', depth: o.depth, secret: !o.visible });
};

/** Everything that was changed on one sheet, one thing at a time. */
export function sheetChanges(sheet: BackSheet, env: BackEnv, state: QuestState = 'active'): Change[] {
  const c = sheet.changed;
  if (!c) return [];
  const out: Omit<Change, 'id'>[] = [];
  const bare = { after: [], next: [], total: 0 };
  if (c.name && c.name.to.trim() && c.name.to.trim() !== c.name.from.trim()) out.push({ part: 'name', hidden: false, type: 'name', from: c.name.from, to: c.name.to.trim(), ...bare });
  if (c.quest) {
    const { from, to } = c.quest;
    if (from.state !== to.state) out.push({ part: 'quest', hidden: false, type: 'status', from: STATUS[from.state](state), to: STATUS[to.state](state), ...bare });
    const steps = (q: BackQuest) => count(q.objectives.map((o) => stepBlock(o, env)));
    for (const x of changesOf(steps(from), steps(to), 'quest', (b) => b.secret)) out.push(x.type === 'change' && x.old!.md === x.now!.md ? { ...x, type: 'tick' } : x);
  }
  if (c.info) out.push(...changesOf(toBlocks(c.info.from, env), toBlocks(c.info.to, env), 'info', (b) => b.secret));
  if (c.notes) out.push(...changesOf(toBlocks(c.notes.from, env, true), toBlocks(c.notes.to, env, true), 'notes', () => true));
  return out.map((x, i) => ({ ...x, id: `${sheet.id}-${i}` }));
}

// ---------------------------------------------------------------------------
// Into the note
// ---------------------------------------------------------------------------

/** `end`: there was no telling where it goes, so it is at the end. `lost`: it has to be done by hand. */
export type Fit = 'fits' | 'end' | 'already' | 'lost';

const pipes = (s: string) => s.replace(/(?<!\\)\|/g, '\\|');
const rowText = (b: Block) => `| ${(b.cells ?? []).map((c) => pipes(c.md)).join(' | ')} |`;
const spread = (first: string, rest: string, md: string) => md.split('\n').map((l, i) => (i ? rest : first) + l);
const indentOf = (marker: string) => ' '.repeat(marker.length);

/** A new block, written out by itself. */
function written(b: Block): string[] {
  const quote = b.quote ? '> ' : '';
  if (b.kind === 'head') return [`${'#'.repeat(b.level)} ${b.md}`];
  if (b.kind === 'row') return [quote + rowText(b)];
  if (b.kind === 'code') return ['```', ...b.md.replace(/`{3,}/g, "'''").replace(/\n$/, '').split('\n'), '```'];
  if (b.kind === 'item') {
    const marker = `${quote}${'  '.repeat(b.depth)}${b.ordered ? '1.' : '-'} `;
    return spread(marker + (b.box ? `[${b.box}] ` : ''), indentOf(marker), b.md);
  }
  return spread(quote, quote, b.md);
}

/** Keeps the links, embedded pictures and comments the old words had, where Foundry's version still has the words. */
function keep(old: string, md: string, env: BackEnv): string {
  const pieces = md.split(/(\[\[[^\]\n]+\]\])/);
  const shown = (inner: string) => {
    const l = parseLinkInner(inner);
    const name = basename(l.target).replace(/\.md$/i, '');
    return { path: env.pathOf(l.target), label: l.label ?? (l.heading ? (name ? `${name} › ${l.heading}` : l.heading) : name) };
  };
  for (const m of old.matchAll(/(?<!!)\[\[([^[\]\n]+)\]\]/g)) {
    const was = shown(m[1]);
    const at = pieces.findIndex((p, i) => i % 2 === 1 && p !== m[0] && shown(p.slice(2, -2)).label === was.label && shown(p.slice(2, -2)).path === was.path);
    if (at >= 0) {
      pieces[at] = m[0];
      continue;
    }
    // A link to an article that isn't written yet went to Foundry as plain words.
    if (was.path || !was.label || pieces.includes(m[0])) continue;
    const words = plainText(was.label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const word = new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, 'u');
    const spot = pieces.findIndex((p, i) => i % 2 === 0 && word.test(p));
    if (spot < 0) continue;
    const hit = word.exec(pieces[spot])!;
    pieces.splice(spot, 1, pieces[spot].slice(0, hit.index), m[0], pieces[spot].slice(hit.index + hit[0].length));
  }
  const pictures = old.match(/!\[\[[^\]\n]+\]\]|!\[[^\]\n]*\]\([^)\n]+\)/g) ?? [];
  return [...pictures, pieces.join('')].join(' ').trim();
}

/** The unit a block stands for: with several the same, the one in the same place. */
function find(units: Unit[], b: Block, hidden: boolean): Unit | null {
  const all = units.filter((u) => u.hidden === hidden && u.key === b.key);
  const like = all.filter((u) => u.kind === b.kind);
  const list = like.length ? like : all;
  return list.length <= 1 ? list[0] ?? null : list.length === b.of ? list[b.nth] : null;
}

/** The detail at the side of the article that says this. */
function fieldOf(raw: string, b: Block, hidden: boolean): { key: string; value: string } | null {
  const { data } = splitFrontmatter(raw);
  for (const [key, value] of Object.entries(data)) {
    if ((typeof value !== 'string' && typeof value !== 'number') || isSecretKey(key) !== hidden || !String(value).trim()) continue;
    const same = (k: string) => lineKey(String(value)) === k;
    if (b.cells ? b.cells.length === 2 && b.cells[0].head && b.cells[0].key === sameKey(labelFor(key)) && same(b.cells[1].key) : /^(summary|quote|quote_author|quote-author)$/i.test(key) && same(b.key)) return { key, value: String(value) };
  }
  return null;
}
/** The summary is in italics only on the page. */
const bareMd = (md: string) => md.replace(/^\*([^*]+)\*/, '$1');

const openText = (raw: string) => {
  const { data, body } = splitFrontmatter(raw);
  return JSON.stringify([Object.entries(data).filter(([k]) => !isSecretKey(k)), stripHidden(body, { secrets: true }).replace(/\s+/g, '')]);
};
const secretKeys = (raw: string) => unitsOf(bodyOf(raw)).filter((u) => u.hidden).map((u) => u.key);

function put(raw: string, c: Change, env: BackEnv): { raw: string; fit: Fit } {
  const lost = { raw, fit: 'lost' as Fit };
  if (c.type === 'name') return lost;
  if (c.type === 'status') return String(splitFrontmatter(raw).data.status ?? '').trim().toLowerCase() === c.to!.toLowerCase() ? { raw, fit: 'already' } : { raw: setFrontmatterField(raw, 'status', c.to!), fit: 'fits' };
  const body = bodyOf(raw);
  const top = raw.slice(0, raw.length - body.length);
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = body.split(/\r?\n/);
  const units = unitsOf(body);
  const done = (fit: Fit = 'fits') => ({ raw: top + lines.join(eol), fit });
  const have = (b: Block) => units.filter((u) => u.hidden === c.hidden && u.key === b.key && (b.box === null || u.box === null || u.box === b.box));

  if (c.type === 'remove') {
    const u = find(units, c.old!, c.hidden);
    if (!u) return units.some((x) => x.hidden === c.hidden && x.key === c.old!.key) || fieldOf(raw, c.old!, c.hidden) ? lost : { raw, fit: 'already' };
    lines.splice(u.from, u.to - u.from);
    if (!lines[u.from]?.trim() && !lines[u.from - 1]?.trim() && lines.length > u.from) lines.splice(u.from, 1);
    return done();
  }
  const now = c.now!;
  if (c.type === 'change' || c.type === 'tick') {
    const old = c.old!;
    const u = find(units, old, c.hidden);
    if (!u) {
      const field = fieldOf(raw, old, c.hidden);
      if (field && (!now.cells || (now.cells.length === 2 && now.cells[0].key === old.cells![0].key))) {
        const value = keep(field.value, now.cells ? now.cells[1].md : bareMd(now.md), env).replace(/\n|<br>/g, ' ');
        return { raw: setFrontmatterField(raw, field.key, value || null), fit: 'fits' };
      }
      return have(now).length || fieldOf(raw, now, c.hidden) ? { raw, fit: 'already' } : lost;
    }
    if (u.kind === 'code') return lost;
    const box = now.box ?? null;
    if (old.key === now.key && u.box === box && old.md === now.md) return { raw, fit: 'already' };
    // Only the box: the words stay as they are written here.
    const text = old.md === now.md ? null : keep(u.text, now.md, env);
    const comments = text === null ? [] : lines.slice(u.from, u.to).join('\n').match(/%%[^%]*%%/g) ?? [];
    if (text === null) {
      if (box === null || u.box === null) return u.kind === 'head' && now.level && now.level !== old.level ? (lines.splice(u.from, 1, `${u.before}${'#'.repeat(now.level)} ${u.text}`), done()) : lost;
      lines[u.from] = lines[u.from].replace(/\[[ xX]\]/, `[${box}]`);
      return done();
    }
    const md = [text, ...comments].join(' ');
    const marker = u.kind === 'head' ? (now.level !== old.level ? `${'#'.repeat(now.level)} ` : u.marker) : u.marker;
    const fresh = u.kind === 'row' && now.cells ? [u.before + rowText({ ...now, cells: now.cells.map((x, i) => ({ ...x, md: keep(cellsIn(u.text)[i] ?? '', x.md, env) })) })]
      : spread(u.before + marker + (box !== null && u.kind === 'item' ? `[${box}] ` : ''), u.before + indentOf(u.kind === 'text' && /^\[!/.test(marker) ? '' : marker), u.kind === 'head' ? md.replace(/\n/g, ' ') : md);
    lines.splice(u.from, u.to - u.from, ...fresh);
    return done();
  }

  // Something new.
  if (have(now).length >= c.total) return { raw, fit: 'already' };
  const fresh = written(now);
  const close = (u: Unit) => (u.kind === 'item' && now.kind === 'item') || (u.kind === 'row' && now.kind === 'row');
  const insert = (at: number, near: Unit, below: boolean) => {
    if (now.kind === 'item' && near.kind === 'item') {
      // In step with the list it joins.
      const same = c.after.find((b) => b.kind === 'item' && find(units, b, c.hidden) === near);
      const marker = /^(\s*)([-*+]|\d+[.)])(\s+)$/.exec(near.marker)!;
      const indent = !same || same.depth === now.depth ? marker[1] : '  '.repeat(now.depth);
      const sign = /\d/.test(marker[2]) ? `${parseInt(marker[2]) + (below ? 1 : 0)}${marker[2].slice(-1)}` : marker[2];
      const front = `${near.before}${indent}${sign} `;
      fresh.splice(0, fresh.length, ...spread(front + (now.box ? `[${now.box}] ` : ''), indentOf(front), now.md));
    }
    const text = close(near) ? fresh : below ? ['', ...fresh, ...(lines[at]?.trim() ? [''] : [])] : [...fresh, ''];
    lines.splice(at, 0, ...text);
  };
  for (const b of c.after) {
    const u = find(units, b, c.hidden);
    if (!u || (now.kind === 'row' && u.kind !== 'row')) continue;
    insert(u.to, u, true);
    return done();
  }
  if (now.kind === 'row') return lost;
  const next = c.next.map((b) => find(units, b, c.hidden)).find(Boolean);
  if (next) {
    insert(next.from, next, false);
    return done();
  }
  if (!c.hidden) return { raw: addToSection(raw, null, fresh.join('\n')), fit: 'end' };
  return { raw: atEnd(raw, fresh), fit: 'end' };
}

const atEnd = (raw: string, lines: string[]) => {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  return `${raw.trimEnd()}${eol}${eol}${[':::secret', ...lines, ':::'].join(eol)}${eol}`;
};

/** Puts one change in the note. Nothing the GM keeps from players may come into the open by it. */
export function applyChange(raw: string, c: Change, env: BackEnv): { raw: string; fit: Fit } {
  const done = put(raw, c, env);
  if (done.raw === raw) return done;
  if (c.hidden && c.type !== 'status') {
    if (openText(done.raw) === openText(raw)) return done;
    if (c.type === 'add') {
      const end = atEnd(raw, written(c.now!));
      if (openText(end) === openText(raw)) return { raw: end, fit: 'end' };
    }
    return { raw, fit: 'lost' };
  }
  // Every hidden line must still be hidden, and what is new must be where players can read it.
  const left = secretKeys(done.raw);
  const kept = secretKeys(raw).every((k) => {
    const i = left.indexOf(k);
    if (i >= 0) left.splice(i, 1);
    return i >= 0;
  });
  if (!kept || left.length) return { raw, fit: 'lost' };
  return done;
}

/** Several, one after the other. Says which found no place. */
export function applyChanges(raw: string, list: Change[], env: BackEnv): { raw: string; lost: Change[] } {
  const lost: Change[] = [];
  for (const c of list) {
    if (c.type === 'name') continue;
    const r = applyChange(raw, c, env);
    if (r.fit === 'lost') lost.push(c);
    raw = r.raw;
  }
  return { raw, lost };
}

/** How a change reads, before and after. */
export function changeText(c: Change): { before: string; after: string } {
  const show = (b?: Block) => (b ? written(b).join('\n') : '');
  if (c.type === 'name' || c.type === 'status') return { before: c.from ?? '', after: c.to ?? '' };
  return { before: show(c.old), after: show(c.now) };
}

// ---------------------------------------------------------------------------
// Sheets made in Foundry
// ---------------------------------------------------------------------------

/** The type a sheet's note gets, so that it goes back as the same kind of sheet. */
export const NOTE_TYPE: Record<CodexKind, string> = { npc: 'character', tag: 'organization', location: 'location', region: 'region', shop: 'building', quest: 'quest' };
/** The note's own name for the sheet it belongs to. */
export const SHEET_KEY = 'foundry_sheet';

/** A sheet made in Foundry, as a note. `template`: the usual note of its type, whose details it starts with. */
export function newNote(sheet: BackSheet, template: string, env: BackEnv, linkOf: (r: BackRef) => string | null): string {
  const made = sheet.made!;
  const body = bodyOf(template);
  let raw = template.slice(0, template.length - body.length) || '---\n---\n';
  const { data } = splitFrontmatter(raw);
  raw = setFrontmatterField(raw, 'type', NOTE_TYPE[sheet.kind]);
  // Shut to players in Foundry: shut here too, until the GM says otherwise.
  raw = setFrontmatterField(raw, 'publish', sheet.open);
  // The template's own examples ("Forest") say nothing about this place.
  for (const k of Object.keys(data)) if (/_type$/.test(k)) raw = setFrontmatterField(raw, k, '');
  const within = linkOf(made.within);
  if (within) raw = setFrontmatterField(raw, sheet.kind === 'location' || sheet.kind === 'region' ? 'region' : 'location', within);
  const giver = linkOf(made.giver);
  if (giver) raw = setFrontmatterField(raw, 'quest_giver', giver);
  if (made.quest) raw = setFrontmatterField(raw, 'status', made.quest.state === 'inactive' ? 'Rumour' : STATUS[made.quest.state]('active'));
  raw = setFrontmatterField(raw, SHEET_KEY, sheet.id);
  const page = (blocks: Block[]) => blocks.reduce<string[]>((out, b, i) => [...out, ...(i && !(b.kind === blocks[i - 1].kind && (b.kind === 'item' || b.kind === 'row')) ? [''] : []), ...written(b), ...(b.kind === 'row' && blocks[i - 1]?.kind !== 'row' ? [`| ${(b.cells ?? []).map(() => '---').join(' | ')} |`] : [])], []);
  const info = toBlocks(made.info, env);
  const steps = (made.quest?.objectives ?? []).map((o) => stepBlock(o, env));
  const told = new Set(info.map((b) => b.key));
  const open = [...info.filter((b) => !b.secret), ...steps.filter((b) => !b.secret && !told.has(b.key))];
  const secret = [...info.filter((b) => b.secret), ...toBlocks(made.notes, env, true), ...steps.filter((b) => b.secret && !told.has(b.key))];
  const text = `${raw.trimEnd()}\n\n${page(open).join('\n')}`.trimEnd() + '\n';
  if (!secret.length) return text;
  const whole = atEnd(text, page(secret));
  if (openText(whole) !== openText(text)) throw new Error(`The GM’s notes of “${sheet.name}” could not be kept apart from the rest.`);
  return whole;
}
