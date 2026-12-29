/**
 * The makers' view of a note: heroic paths, items, quests, creatures and encounters read as parts
 * to fill in (tiers, powers, scenes, stat tables), and written back as the same plain Markdown.
 *
 * Every piece keeps the lines it was read from (`src`) until it is changed, so a note opened and
 * saved comes back exactly as it was, and an edit touches only the piece it was made in.
 */
import YAML from 'yaml';
import { DICE_HEAD_RE } from './dice';
import { editFrontmatter } from './frontmatter';
import { isSecretHeading, secretFor, splitFrontmatter, type Frontmatter } from './markdown';
import type { PrepScene } from './prep';
import { isParty, isScenes, SCENE_BOX, SCENE_BOX_RE } from './prep';
import { isStatTable } from './statblock';

/** A handout is kept whole: its form (shared/handout.ts) changes the text itself, not parts of it. */
export type Maker = 'session' | 'path' | 'item' | 'quest' | 'creature' | 'encounter' | 'handout' | 'table' | import('./lore').LoreKind;
export const MAKERS: Maker[] = ['session', 'person', 'place', 'culture', 'religion', 'species', 'language', 'path', 'item', 'quest', 'creature', 'encounter', 'handout', 'table'];

/** Text with the lines it was read from; a changed one has no `src`. */
export interface Chunk {
  text: string;
  src?: string[];
}

export type Stat = [label: string, value: string];

export interface Ability {
  id: number;
  name: string;
  /** "Passive Buff" or "Dedicated Passive Buff" before its name. */
  passive: string;
  stats: Stat[];
  text: string;
  /** Hidden from players in a :::secret block; `for` names the players who know it. */
  secret: { for: string[] } | null;
  src?: string[];
}

/** Something to mark off: "0/1 Name: what happens". */
export interface Mark {
  id: number;
  name: string;
  text: string;
  done: number;
  max: number;
  /** Written with a ⬜ instead of numbers. */
  box: boolean;
  src?: string[];
}

export interface SceneBlock {
  label: string;
  text: string;
}

/** A row of a "| Stat | Value |" table. */
export interface NumberRow {
  id: number;
  label: string;
  value: string;
  src?: string[];
}

/** A row of a creature's table of attacks: "| 1-2 | **Claws!** Hits everyone. |" */
export interface RollRow {
  id: number;
  roll: string;
  name: string;
  text: string;
  src?: string[];
}

export type Tier = 'passive' | 'novice' | 'journeyman' | 'master';

export type Part = { id: number } & (
  | { kind: 'text'; head: string | null; text: string; src?: string[] }
  /** The path's "**Type:** Damage, Control" line. */
  | { kind: 'roles'; value: string; src?: string[] }
  | { kind: 'abilities'; head: string; tier: Tier | null; pre: Chunk; list: Ability[] }
  | { kind: 'marks'; head: string; pre: Chunk; list: Mark[] }
  | { kind: 'scene'; head: string; done: boolean | null; text: string; blocks: SceneBlock[]; leads: string[]; src?: string[] }
  /** Tables in a creature's note. `top` is their heading and the line under it. */
  | { kind: 'numbers'; top: string[]; rows: NumberRow[] }
  | { kind: 'rolls'; top: string[]; rows: RollRow[] }
);
export type PartOf<K extends Part['kind']> = Extract<Part, { kind: K }>;

let lastId = 0;
export const newId = () => ++lastId;

// ---------------------------------------------------------------------------
// Headings and lines
// ---------------------------------------------------------------------------

/** A heading as it reads, without its marks: "##### **The Market:**" is "The Market". */
export const headTitle = (head: string) => head.replace(/^\s*#+\s*/, '').replace(/\s#+\s*$/, '').replace(/[*_`~]/g, '').replace(/\s*:\s*$/, '').trim();
const headLevel = (head: string) => /^\s*(#+)/.exec(head)?.[1].length ?? 0;
/** The same heading with another name; unchanged when the name is the same. */
export const withTitle = (head: string, title: string) => (headTitle(head) === title.trim() ? head : `${'#'.repeat(headLevel(head) || 2)} ${title.replace(/\s*\n\s*/g, ' ')}`);

interface Section {
  head: string | null;
  level: number;
  lines: string[];
}

function sections(lines: string[]): Section[] {
  const out: Section[] = [{ head: null, level: 0, lines: [] }];
  let fence: string | null = null;
  let secret = false;
  for (const line of lines) {
    const f = /^\s*(```|~~~)/.exec(line);
    if (f && (!fence || fence === f[1])) fence = fence ? null : f[1];
    // A heading inside a secret block belongs to the block.
    else if (!fence && /^\s*:::\s*secret\b/i.test(line)) secret = true;
    else if (!fence && /^\s*:::\s*$/.test(line)) secret = false;
    const h = fence || f || secret ? null : /^ {0,3}(#{1,6})\s+\S/.exec(line);
    if (h) out.push({ head: line, level: h[1].length, lines: [] });
    else out[out.length - 1].lines.push(line);
  }
  return out;
}

const trimLines = (lines: string[]) => {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a].trim()) a++;
  while (b > a && !lines[b - 1].trim()) b--;
  return lines.slice(a, b);
};
const textOf = (lines: string[]) => trimLines(lines).join('\n');
const linesOf = (text: string) => trimLines(text.split('\n'));

/** What a template asks for in a section nobody has written yet ("%% Where it has been. %%"). */
export function promptOf(text: string): string | null {
  const m = /^\s*%%([\s\S]*?)%%\s*$/.exec(text);
  return m && !m[1].includes('%%') ? m[1].trim() : null;
}

// ---------------------------------------------------------------------------
// Abilities and powers
// ---------------------------------------------------------------------------

/** The lines under an ability's name, in the order they are written. */
export const STATS = ['Willpower', 'Activation', 'Range', 'Limit', 'Duration', 'Requirement'] as const;
const STAT_NAMES = /^(willpower|wp|activation|range|limit|duration|requirements?|cost|roll|target|area|trigger|health|frequency|unlock)$/i;
const sameStat = (a: string, b: string) => {
  const norm = (s: string) => s.toLowerCase().replace(/^wp$/, 'willpower').replace(/s$/, '');
  return norm(a) === norm(b);
};

export const statOf = (a: Pick<Ability, 'stats'>, label: string) => a.stats.find(([l]) => sameStat(l, label))?.[1] ?? '';

export function withStat(stats: Stat[], label: string, value: string): Stat[] {
  const i = stats.findIndex(([l]) => sameStat(l, label));
  if (!value.trim()) return i < 0 ? stats : stats.filter((_, n) => n !== i);
  if (i >= 0) return stats.map((s, n) => (n === i ? [s[0], value] : s));
  const rank = (l: string) => {
    const r = STATS.findIndex((s) => sameStat(s, l));
    return r < 0 ? 99 : r;
  };
  const at = stats.findIndex(([l]) => rank(l) > rank(label));
  const next = [...stats];
  next.splice(at < 0 ? stats.length : at, 0, [label, value]);
  return next;
}

/** The willpower an ability costs, when it starts with a number. */
export const wpOf = (a: Pick<Ability, 'stats'>): number | null => {
  const m = /^\D{0,3}(\d+)/.exec(statOf(a, 'Willpower'));
  return m ? Number(m[1]) : null;
};

function readStat(line: string): Stat | null {
  const m = /^\s*\*\*([^*:]+):?\*\*\s*:?\s*(.*?)\s*$/.exec(line) ?? /^\s*\*\*([^*:]+):\s*([^*]+?)\s*\*\*\s*$/.exec(line) ?? /^\s*([A-Za-z]+):\s+(.*?)\s*$/.exec(line);
  return m && STAT_NAMES.test(m[1].trim()) ? [m[1].trim(), m[2]] : null;
}

/** A line that is only bold text names what follows; "**Willpower:** 2" and "**On a success:**" don't. */
function boldTitle(line: string): string | null {
  const m = /^\s*\*\*([^*]+)\*\*\s*:?\s*$/.exec(line);
  if (!m || readStat(line)) return null;
  const name = m[1].replace(/\s*:\s*$/, '').trim();
  return !name || /^on an? /i.test(name) || /[.!?]$/.test(name) || STAT_NAMES.test(name) ? null : name;
}

const PASSIVE_RE = /^((?:dedicated\s+)?passive(?:\s+buff)?)(?:\s*:\s*(.*))?$/i;
const SECRET_OPEN = /^\s*:::\s*(secret\b.*)$/i;
const SECRET_CLOSE = /^\s*:::\s*$/;

function readAbility(src: string[], secret: Ability['secret']): Ability {
  const lines = secret ? trimLines(src).slice(1, -1) : src;
  const start = lines.findIndex((l) => l.trim());
  const title = boldTitle(lines[start])!;
  const p = PASSIVE_RE.exec(title);
  let i = start + 1;
  const stats: Stat[] = [];
  // The numbers come straight after the name, with at most blank lines between.
  for (let j = i; j < lines.length; j++) {
    if (!lines[j].trim()) {
      if (stats.length) break;
      continue;
    }
    const s = readStat(lines[j]);
    if (!s) break;
    stats.push(s);
    i = j + 1;
  }
  return { id: newId(), name: p ? p[2] ?? '' : title, passive: p ? p[1] : '', stats, text: textOf(lines.slice(i)), secret, src };
}

function readAbilities(lines: string[]): { pre: Chunk; list: Ability[] } {
  const groups: { lines: string[]; secret: Ability['secret'] }[] = [];
  const pre: string[] = [];
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (!fence) {
      const open = SECRET_OPEN.exec(line);
      if (open) {
        const close = lines.findIndex((l, n) => n > i && SECRET_CLOSE.test(l));
        const end = close < 0 ? lines.length : close;
        const inner = lines.slice(i + 1, end);
        const after = lines.slice(end + 1).find((l) => l.trim());
        const first = inner.find((l) => l.trim());
        const alone = close > 0 && first !== undefined && boldTitle(first) && inner.filter((l) => boldTitle(l)).length === 1 && (after === undefined || boldTitle(after) || SECRET_OPEN.test(after));
        if (alone) {
          let stop = end + 1;
          while (stop < lines.length && !lines[stop].trim()) stop++;
          groups.push({ lines: lines.slice(i, stop), secret: { for: secretFor(open[1]) ?? [] } });
          i = stop - 1;
          continue;
        }
        // Anything else hidden stays as it is, in the text around it.
        (groups[groups.length - 1]?.lines ?? pre).push(...lines.slice(i, end + 1));
        i = end;
        continue;
      }
      if (boldTitle(line)) {
        groups.push({ lines: [line], secret: null });
        continue;
      }
    }
    (groups[groups.length - 1]?.lines ?? pre).push(line);
  }
  return { pre: { text: textOf(pre), src: pre }, list: groups.map((g) => readAbility(g.lines, g.secret)) };
}

function abilityLines(a: Ability): string[] {
  if (a.src) return a.src;
  const title = a.passive ? `**${a.passive}:${a.name.trim() ? ` ${a.name.trim()}` : ''}**` : `**${a.name.trim() || 'Unnamed'}**`;
  const stats = a.stats.filter(([, v]) => v.trim()).map(([l, v]) => `**${l}:** ${v.trim()}`);
  // A ::: line inside a hidden power would end the hiding early.
  const text = a.secret ? linesOf(a.text).filter((l) => !/^\s*:::/.test(l)) : linesOf(a.text);
  const out = [title, ...stats, ...(stats.length && text.length ? [''] : []), ...text];
  return a.secret ? [`:::secret${a.secret.for.length ? ` for="${a.secret.for.join(', ')}"` : ''}`, ...out, ':::', ''] : [...out, ''];
}

export const newAbility = (name = '', over: Partial<Ability> = {}): Ability => ({ id: newId(), name, passive: '', stats: [], text: '', secret: null, ...over });

// ---------------------------------------------------------------------------
// Marks: consequences, trials
// ---------------------------------------------------------------------------

const BOXES_DONE = /[☑✅✔☒⬛]/u;
function readMark(line: string): Omit<Mark, 'id' | 'src'> | null {
  let m = /^\s*(?:[-*+]\s+)?\*\*\s*(\d+)\s*\/\s*(\d+)\s+([^*]+?)\s*:?\s*\*\*\s*:?\s*(.*)$/.exec(line);
  if (m) return { done: Number(m[1]), max: Number(m[2]), name: m[3], text: m[4], box: false };
  m = /^\s*(?:[-*+]\s+)?(\d+)\s*\/\s*(\d+)\s+(\S.*)$/.exec(line);
  if (m) return { done: Number(m[1]), max: Number(m[2]), name: '', text: m[3], box: false };
  const b = /^\s*(?:[-*+]\s+)?\*\*\s*([⬜☐☑✅✔☒⬛])\uFE0F?\s*([^*]+?)\s*:?\s*\*\*\s*:?\s*(.*)$/u.exec(line);
  return b ? { done: BOXES_DONE.test(b[1]) ? 1 : 0, max: 1, name: b[2], text: b[3], box: true } : null;
}

function readMarks(lines: string[]): { pre: Chunk; list: Mark[] } {
  const pre: string[] = [];
  const groups: string[][] = [];
  for (const line of lines) {
    if (readMark(line)) groups.push([line]);
    else (groups[groups.length - 1] ?? pre).push(line);
  }
  return {
    pre: { text: textOf(pre), src: pre },
    list: groups.map((src) => {
      const first = readMark(src[0])!;
      return { id: newId(), ...first, text: textOf([first.text, ...src.slice(1)]), src };
    }),
  };
}

function markLines(m: Mark): string[] {
  if (m.src) return m.src;
  const text = linesOf(m.text);
  if (m.box) return [`**${m.done ? '☑' : '⬜'}️ ${m.name.trim() || 'Unnamed'}**`, ...text, ''];
  const count = `${m.done}/${m.max}`;
  if (!m.name.trim()) return [`${count} ${text[0] ?? ''}`.trimEnd(), ...text.slice(1), ''];
  return [`**${count} ${m.name.trim()}:** ${text[0] ?? ''}`.trimEnd(), ...text.slice(1), ''];
}

export const newMark = (name = '', max = 1): Mark => ({ id: newId(), name, text: '', done: 0, max, box: false });

// ---------------------------------------------------------------------------
// Scenes
// ---------------------------------------------------------------------------

export const SCENE_LABELS = ['Notables', 'Checks', 'Events', 'Loot', 'If it goes wrong'];
const LEADS_RE = /^\s*\*\*\s*leads to\s*:?\s*\*\*\s*:?\s*(.*)$/i;

function readScene(head: string, lines: string[]): PartOf<'scene'> {
  let done: boolean | null = null;
  const leads: string[] = [];
  const blocks: { label: string; lines: string[] }[] = [];
  const text: string[] = [];
  for (const line of lines) {
    const box: RegExpExecArray | null = done === null && !blocks.length && !textOf(text) ? SCENE_BOX_RE.exec(line) : null;
    const to = LEADS_RE.exec(line);
    const label = to ? null : boldTitle(line);
    if (box) done = box[1] !== ' ';
    else if (to) {
      const links = [...to[1].matchAll(/\[\[#([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map((m) => m[1]);
      leads.push(...(links.length ? links : to[1].split(',')).map((s) => headTitle(s)).filter(Boolean));
    } else if (label) blocks.push({ label, lines: [] });
    else (blocks[blocks.length - 1]?.lines ?? text).push(line);
  }
  return { id: newId(), kind: 'scene', head, done, text: textOf(text), blocks: blocks.map((b) => ({ label: b.label, text: textOf(b.lines) })), leads, src: [head, ...lines] };
}

/** A scene of a session prep, whose text is read as blocks (shared/blocks.ts). */
function readPrepScene(head: string, lines: string[]): PartOf<'scene'> {
  const at = lines.findIndex((l) => l.trim());
  const box = at < 0 ? null : SCENE_BOX_RE.exec(lines[at]);
  return { id: newId(), kind: 'scene', head, done: box ? box[1] !== ' ' : null, text: textOf(box ? lines.slice(at + 1) : lines), blocks: [], leads: [], src: [head, ...lines] };
}

/** Headings in a scene are smaller than its own, or it would be read back as two. Where there is no smaller one they are a line in bold. */
function smallerThan(head: string, lines: string[]): string[] {
  const level = headLevel(head);
  return sections(lines).flatMap((s) => {
    if (s.head === null) return s.lines;
    return [s.level > level ? s.head : level < 6 ? s.head.replace(/#+/, '#'.repeat(level + 1)) : `**${headTitle(s.head)}**`, ...s.lines];
  });
}

function sceneLines(s: PartOf<'scene'>): string[] {
  if (s.src) return s.src;
  const text = smallerThan(s.head, linesOf(s.text));
  return [
    s.head,
    ...(s.done === null ? [] : [s.done ? SCENE_BOX.replace('[ ]', '[x]') : SCENE_BOX, '']),
    ...(text.length ? [...text, ''] : []),
    ...s.blocks.flatMap((b) => (b.text.trim() ? [`**${b.label}**`, ...linesOf(b.text), ''] : [])),
    ...(s.leads.length ? [`**Leads to:** ${s.leads.map((l) => `[[#${l}]]`).join(', ')}`, ''] : []),
  ];
}

export const newScene = (title: string, level = 4): PartOf<'scene'> => ({ id: newId(), kind: 'scene', head: `${'#'.repeat(level)} ${title}`, done: false, text: '', blocks: [], leads: [] });

export const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// ---------------------------------------------------------------------------
// A creature's tables
// ---------------------------------------------------------------------------

const cellsOf = (line: string) => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
const shownCell = (c: string) => c.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n');
const cell = (t: string) => t.trim().replace(/(?<!\\)\|/g, '\\|').replace(/\s*\n\s*/g, '<br>');
const unbold = (t: string) => t.replace(/[*_]{2}/g, '').trim();

/** How many sides the die of an attack table has. */
export const sidesOf = (p: PartOf<'rolls'>) => Number(/d(\d+)/i.exec(cellsOf(p.top[0])[0])?.[1] ?? 0) || null;
export const withSides = (p: PartOf<'rolls'>, sides: number): PartOf<'rolls'> => ({ ...p, top: [p.top[0].replace(/\d*d\d+/i, `D${sides}`), ...p.top.slice(1)] });

function readTable(lines: string[]): Part | null {
  if (lines.length < 2 || !/^[\s|:-]+$/.test(lines[1]) || !lines[1].includes('-')) return null;
  const top = lines.slice(0, 2);
  const cols = cellsOf(top[0]).length;
  const rows = lines.slice(2);
  if (cols === 2 && isStatTable(rows.map((l) => cellsOf(l)[0])))
    return { id: newId(), kind: 'numbers', top, rows: rows.map((l) => ({ id: newId(), label: unbold(cellsOf(l)[0]).replace(/:$/, ''), value: shownCell(cellsOf(l)[1] ?? ''), src: [l] })) };
  if ((cols === 2 || cols === 3) && DICE_HEAD_RE.test(cellsOf(top[0])[0]))
    return {
      id: newId(), kind: 'rolls', top,
      rows: rows.map((l) => {
        const c = cellsOf(l);
        const m = cols === 2 ? /^\*\*(.+?)\*\*\s*([\s\S]*)$/.exec(c[1] ?? '') : null;
        return { id: newId(), roll: unbold(c[0]), name: cols === 3 ? unbold(c[1] ?? '') : m ? m[1].replace(/[.:]$/, '').trim() : '', text: shownCell(cols === 3 ? c[2] ?? '' : m ? m[2] : c[1] ?? ''), src: [l] };
      }),
    };
  return null;
}

/** A section's text with its tables taken out as parts of their own. */
function readCreature(s: Section): Part[] {
  const out: Part[] = [];
  let text: string[] = [];
  let fence = false;
  const flush = (first: boolean) => {
    if (first ? s.head !== null || text.length : text.length) out.push({ id: newId(), kind: 'text', head: first ? s.head : null, text: textOf(text), src: first && s.head !== null ? [s.head, ...text] : text });
    text = [];
  };
  for (let i = 0; i < s.lines.length; i++) {
    if (/^\s*(```|~~~)/.test(s.lines[i])) fence = !fence;
    let end = i;
    while (!fence && end < s.lines.length && /^\s*\|/.test(s.lines[end])) end++;
    const table = end > i ? readTable(s.lines.slice(i, end)) : null;
    if (table) {
      flush(!out.length);
      out.push(table);
    } else text.push(...s.lines.slice(i, Math.max(end, i + 1)));
    i = Math.max(end, i + 1) - 1;
  }
  flush(!out.length);
  return out;
}

function tableLines(p: PartOf<'numbers'> | PartOf<'rolls'>): string[] {
  const wide = cellsOf(p.top[0]).length === 3;
  // Labels in bold stay in bold.
  const bold = p.rows.some((r) => /^\s*\|?\s*\*\*/.test(r.src?.[0] ?? '')) ? '**' : '';
  if (p.kind === 'numbers') return [...p.top, ...p.rows.flatMap((r) => r.src ?? (r.label.trim() ? [`| ${bold}${cell(r.label)}${bold} | ${cell(r.value)} |`] : []))];
  return [
    ...p.top,
    ...p.rows.flatMap((r) => {
      const name = cell(r.name);
      return r.src ?? [wide ? `| ${bold}${cell(r.roll)}${bold} | ${name ? `**${name}**` : ''} | ${cell(r.text)} |` : `| ${bold}${cell(r.roll)}${bold} | ${name ? `**${name}${/[!?.]$/.test(name) ? '' : '.'}** ` : ''}${cell(r.text)} |`];
    }),
  ];
}

// ---------------------------------------------------------------------------
// Whole notes
// ---------------------------------------------------------------------------

export const TIERS: { id: Tier; name: string }[] = [
  { id: 'passive', name: 'Dedicated Passive' },
  { id: 'novice', name: 'Novice' },
  { id: 'journeyman', name: 'Journeyman' },
  { id: 'master', name: 'Master' },
];
const tierOf = (title: string): Tier | null => (/^(dedicated\s+)?passives?$/i.test(title) ? 'passive' : (/^(novice|journeyman|master)$/i.exec(title)?.[1].toLowerCase() as Tier | undefined) ?? null);

const POWERS_RE = /^(powers?|abilit(y|ies)|propert(y|ies)|myster(y|ies)|moves)\b/i;
const MARKS_RE = /^(consequences?|corruption|awakening|trials?|tasks)\b/i;
const STEPS_RE = /^(steps|scenes|situations|stages)\b/i;

/** Reads a note's body as parts. Joined again unchanged, they are the same text. */
export function readParts(raw: string, maker: Maker): Part[] {
  const list = sections(bodyOf(raw).split('\n'));
  const parts: Part[] = [];
  const text = (s: Section) => parts.push({ id: newId(), kind: 'text', head: s.head, text: textOf(s.lines), src: s.head === null ? s.lines : [s.head, ...s.lines] });
  // Smaller headings under a tier, a power or a scene are part of it.
  const under = (i: number) => {
    let end = i + 1;
    while (end < list.length && list[end].level > list[i].level) end++;
    return { end, lines: [...list[i].lines, ...list.slice(i + 1, end).flatMap((s) => [s.head!, ...s.lines])] };
  };

  if (maker === 'creature') return list.flatMap(readCreature);
  if (maker === 'session') return readPrep(list);

  let first = 0;
  if (maker === 'path') {
    const { lines } = list[0];
    const at = lines.findIndex((l) => l.trim());
    const m = at < 0 ? null : /^\s*\*\*(?:type|roles?)\s*:?\s*\*\*\s*:?\s*(.*?)\s*$/i.exec(lines[at]);
    if (m) {
      parts.push({ id: newId(), kind: 'roles', value: m[1], src: lines.slice(0, at + 1) });
      if (lines.length > at + 1) text({ ...list[0], lines: lines.slice(at + 1) });
      first = 1;
    }
  }

  // Where a quest's scenes are.
  const steps = maker === 'quest' ? list.findIndex((s) => s.head !== null && STEPS_RE.test(headTitle(s.head))) : -1;
  let stepsEnd = steps + 1;
  while (steps >= 0 && stepsEnd < list.length && list[stepsEnd].level > list[steps].level) stepsEnd++;

  for (let i = first; i < list.length; i++) {
    const s = list[i];
    const title = s.head === null ? '' : headTitle(s.head);
    const tier = maker === 'path' && s.head !== null ? tierOf(title) : null;
    if (tier) {
      const { end, lines } = under(i);
      parts.push({ id: newId(), kind: 'abilities', head: s.head!, tier, ...readAbilities(lines) });
      i = end - 1;
    } else if (maker === 'item' && s.head !== null && POWERS_RE.test(title) && !isSecretHeading(title)) {
      parts.push({ id: newId(), kind: 'abilities', head: s.head, tier: null, ...readAbilities(s.lines) });
    } else if (maker === 'item' && s.head !== null && MARKS_RE.test(title)) {
      parts.push({ id: newId(), kind: 'marks', head: s.head, ...readMarks(s.lines) });
    } else if (steps >= 0 && i > steps && i < stepsEnd) {
      // A heading with only smaller headings under it groups scenes; it isn't one.
      const group = !textOf(s.lines) && list[i + 1]?.level > s.level && i + 1 < stepsEnd;
      if (group) text(s);
      else {
        const { end, lines } = under(i);
        parts.push(readScene(s.head!, lines));
        i = end - 1;
      }
    } else text(s);
  }
  return parts;
}

/** A session prep: its scenes under the places they are in, and everything else as text, with the smaller headings in it. */
function readPrep(list: Section[]): Part[] {
  const text = (s: Section): Part => ({ id: newId(), kind: 'text', head: s.head, text: textOf(s.lines), src: s.head === null ? s.lines : [s.head, ...s.lines] });
  const at = list.findIndex((s) => s.head !== null && isScenes(headTitle(s.head)));
  // The parts of the prep are as big as Scenes; without it, the biggest size there is more than one of.
  const main = at >= 0 ? list[at].level : [1, 2, 3, 4, 5, 6].find((n) => list.filter((s) => s.level && s.level <= n).length > 1) ?? 1;
  // What is hidden from players, and who is in the party, are shown as sections of their own.
  const apart = (s: Section) => isSecretHeading(headTitle(s.head!)) || isParty(headTitle(s.head!));
  const texts = (from: number, to: number) => {
    const parts: Part[] = [];
    for (let i = from; i < to; ) {
      let stop = i + 1;
      while (stop < to && list[stop].level > list[i].level) stop++;
      const inside = list.slice(i + 1, stop);
      const whole = list[i].level >= main && !inside.some(apart);
      parts.push(text(whole ? { ...list[i], lines: [...list[i].lines, ...inside.flatMap((s) => [s.head!, ...s.lines])] } : list[i]));
      i = whole ? stop : i + 1;
    }
    return parts;
  };
  if (at < 0) return texts(0, list.length);
  let end = at + 1;
  while (end < list.length && list[end].level > list[at].level) end++;
  const place = Math.min(...list.slice(at + 1, end).map((s) => s.level));
  const boxed = (s: Section) => s.lines.some((l) => SCENE_BOX_RE.test(l));
  const out = [...texts(0, at), text(list[at])];
  for (let i = at + 1; i < end; i++) {
    const s = list[i];
    let to = i + 1;
    while (to < end && list[to].level > s.level) to++;
    const inside = list.slice(i + 1, to);
    const own = textOf(s.lines.filter((l) => !SCENE_BOX_RE.test(l)));
    // A heading with a box and nothing else groups the scenes under it that have boxes of their own.
    const group = boxed(s) ? !own && inside.some(boxed) : s.level === place ? inside.length > 0 || !own : inside.length > 0 && !own;
    if (group) out.push(text(s));
    else {
      out.push(readPrepScene(s.head!, [...s.lines, ...inside.flatMap((x) => [x.head!, ...x.lines])]));
      i = to - 1;
    }
  }
  return [...out, ...texts(end, list.length)];
}

function partLines(p: Part): string[] {
  switch (p.kind) {
    case 'roles':
      return p.src ?? [`**Type:** ${p.value.trim()}`.trimEnd(), ''];
    case 'text': {
      if (p.src) return p.src;
      const text = linesOf(p.text);
      return [...(p.head === null ? [] : [p.head, '']), ...(text.length ? [...text, ''] : [])];
    }
    case 'scene':
      return sceneLines(p);
    case 'numbers':
    case 'rolls':
      return tableLines(p);
    default: {
      const pre = p.pre.src ?? (p.pre.text.trim() ? [...linesOf(p.pre.text), ''] : []);
      return [p.head, ...pre, ...(p.kind === 'abilities' ? p.list.flatMap(abilityLines) : p.list.flatMap(markLines))];
    }
  }
}

const bodyOf = (raw: string) => splitFrontmatter(raw).body.replace(/\r\n/g, '\n');

/** The note with its body written from `parts`; its details stay as they are in `raw`. */
export function writeParts(raw: string, parts: Part[]): string {
  const { body } = splitFrontmatter(raw);
  const old = body.replace(/\r\n/g, '\n');
  const lines: string[] = [];
  for (const p of parts) {
    const add = partLines(p);
    // A new or moved heading keeps a blank line above it.
    const last = lines[lines.length - 1];
    // Text right under a table would become a row of it.
    if (p.kind === 'text' && !p.src && add[0]?.trim() && /^\s*\|/.test(last ?? '')) lines.push('');
    else if (add.length && /^#/.test(add[0]) && last?.trim() && !old.includes(`${last}\n${add[0]}`)) lines.push('');
    lines.push(...add);
  }
  let next = lines.join('\n');
  if (next === old) return raw;
  next = `${next.trimEnd()}\n`;
  // The blank line under the details stays.
  if (/^\n/.test(old) && !/^\n/.test(next)) next = `\n${next}`;
  if (raw.includes('\r\n')) next = next.replace(/\n/g, '\r\n');
  return raw.slice(0, raw.length - body.length) + next;
}

/** Forgets the lines a piece was read from, so that it is written afresh. */
export const fresh = <T extends { src?: string[] }>(x: T, change: Partial<T> = {}): T => ({ ...x, ...change, src: undefined });

/** Puts something in another place in a list. */
export function moved<T extends { src?: string[] }>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  // The last one in a note may have no blank line after it, so those that moved are written again.
  return next.map((y, i) => (y === list[i] ? y : fresh(y)));
}

/** Adds a section, before the first of the sections that come after it by custom, or at the end. */
export function addPart(parts: Part[], part: Part, before: RegExp): Part[] {
  const i = parts.findIndex((p) => 'head' in p && p.head !== null && before.test(headTitle(p.head)));
  return i < 0 ? [...parts, part] : [...parts.slice(0, i), part, ...parts.slice(i)];
}

/** The sections players never see: those under a GM heading, down to the next heading as big. */
export function gmParts(parts: Part[]): Set<number> {
  const out = new Set<number>();
  let level = 0;
  for (const p of parts) {
    const head = 'head' in p ? p.head : null;
    const l = head === null ? 0 : headLevel(head);
    if (level && l && l <= level) level = 0;
    if (!level && head !== null && isSecretHeading(head.replace(/^\s*#+\s*/, ''))) level = l;
    if (level) out.add(p.id);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Heroic paths
// ---------------------------------------------------------------------------

export function newTier(tier: Tier, level = 4): PartOf<'abilities'> {
  return { id: newId(), kind: 'abilities', head: `${'#'.repeat(level)} ${TIERS.find((t) => t.id === tier)!.name}`, tier, pre: { text: '' }, list: [] };
}

/** Adds a tier where it belongs among the others. */
export function addTier(parts: Part[], tier: Tier): Part[] {
  const rank = (t: Tier | null) => TIERS.findIndex((x) => x.id === t);
  const isTier = (p: Part): p is PartOf<'abilities'> => p.kind === 'abilities' && p.tier !== null;
  const level = headLevel(parts.find(isTier)?.head ?? '####');
  let at = parts.findIndex((p) => isTier(p) && rank(p.tier) > rank(tier));
  if (at < 0) {
    at = parts.findLastIndex(isTier) + 1;
    if (!at) {
      at = parts.findIndex((p) => p.kind === 'text' && p.head !== null);
      if (at < 0) at = parts.length;
    }
  }
  return [...parts.slice(0, at), newTier(tier, level), ...parts.slice(at)];
}

export interface PathInfo {
  roles: string[];
  tiers: { id: Tier; abilities: { name: string; passive: boolean; wp: number | null }[] }[];
}

const isPathType = (type: unknown) => typeof type === 'string' && /^(heroic[ -_]?)?path$/i.test(type.trim());

/** What a heroic path teaches, or null for any other note. One is known by its type, or by its tiers. */
export function pathInfo(type: unknown, raw: string): PathInfo | null {
  if (!isPathType(type) && !(/^#{1,6}\s+\W*novice\W*$/im.test(raw) && /^#{1,6}\s+\W*(journeyman|master)\W*$/im.test(raw))) return null;
  const parts = readParts(raw, 'path');
  return {
    roles: parts.flatMap((p) => (p.kind === 'roles' ? p.value.split(',') : [])).map((r) => r.trim()).filter(Boolean),
    tiers: parts.flatMap((p) => (p.kind === 'abilities' && p.tier ? [{ id: p.tier, abilities: p.list.map((a) => ({ name: a.name || a.passive, passive: !!a.passive || p.tier === 'passive', wp: wpOf(a) })) }] : [])),
  };
}

/** What a path still needs, and what looks out of step with the usual one. */
export function pathGaps(parts: Part[]): string[] {
  const out: string[] = [];
  const tiers = parts.filter((p): p is PartOf<'abilities'> => p.kind === 'abilities' && p.tier !== null);
  const missing = TIERS.filter((t) => !tiers.some((p) => p.tier === t.id && (p.list.length || p.pre.text.trim()))).map((t) => t.name);
  if (missing.length) out.push(`Nothing yet for ${missing.join(', ')}.`);
  type Cost = { name: string; wp: number };
  let last = null as Cost | null;
  for (const t of tiers) {
    let top = null as Cost | null;
    for (const a of t.list) {
      const name = a.name.trim() || a.passive || 'An unnamed ability';
      if (!a.text.trim()) out.push(`${name} doesn’t say what it does.`);
      if (t.tier === 'passive' || a.passive) continue;
      const wp = wpOf(a);
      if (!statOf(a, 'Willpower')) {
        // Something that improves another ability costs what that one does.
        if (!/\bWP\b|willpower/i.test(a.text)) out.push(`${name} has no willpower cost.`);
      } else if (wp !== null && (!top || wp > top.wp)) top = { name, wp };
    }
    if (top && last && top.wp < last.wp) out.push(`${top.name} (${top.wp} WP) costs less than ${last.name} (${last.wp} WP) from an earlier tier.`);
    if (top) last = top;
  }
  return out;
}

/** Which paths a character follows: `heroic_paths: ["[[The Warden]] (dedicated, Novice)"]`. */
export interface Walk {
  target: string;
  tiers: Tier[];
}
const WALK_KEY = 'heroic_paths';
export function readWalks(data: Frontmatter): Walk[] {
  const v = data[WALK_KEY];
  // Unquoted, - [[Name]] is a list in a list to YAML.
  const list = (Array.isArray(v) ? v.map((x) => (Array.isArray(x) ? `[[${x.flat().join(', ')}]]` : String(x ?? ''))) : typeof v === 'string' ? [v] : []).filter((s) => s.trim());
  return list.map((s) => {
    const m = /\[\[([^\]|#]+)[^\]]*\]\]/.exec(s);
    const inside = /\(([^)]*)\)\s*$/.exec(s)?.[1].toLowerCase() ?? '';
    return { target: (m?.[1] ?? s.replace(/\([^)]*\)\s*$/, '')).trim(), tiers: TIERS.filter((t) => new RegExp(`\\b${t.id === 'passive' ? 'dedicated' : t.id}\\b`).test(inside)).map((t) => t.id) };
  });
}

/** Writes which tiers of a path a character has; null takes the path off them. Only one path can be dedicated. */
export function setWalk(raw: string, link: string, tiers: Tier[] | null, same: (target: string) => boolean): string {
  const old = readWalks(splitFrontmatter(raw).data);
  const text = (l: string, t: Tier[]) => l + (t.length ? ` (${TIERS.filter((x) => t.includes(x.id)).map((x) => (x.id === 'passive' ? 'dedicated' : x.name)).join(', ')})` : '');
  const dedicated = !!tiers?.includes('passive');
  const next = old.flatMap((w) => (same(w.target) ? (tiers ? [text(link, tiers)] : []) : [text(`[[${w.target}]]`, dedicated ? w.tiers.filter((t) => t !== 'passive') : w.tiers)]));
  if (tiers && !old.some((w) => same(w.target))) next.push(text(link, tiers));
  return editFrontmatter(raw, (doc) => {
    if (!next.length) return void doc.delete(WALK_KEY);
    const list = doc.createNode(next) as YAML.YAMLSeq;
    list.flow = false;
    doc.set(WALK_KEY, list);
  });
}

// ---------------------------------------------------------------------------
// Quests
// ---------------------------------------------------------------------------

export const scenesOf = (parts: Part[]) => parts.filter((p): p is PartOf<'scene'> => p.kind === 'scene');

/** Adds a scene after the others, making the Steps section when there is none. */
export function addScene(parts: Part[], title: string): Part[] {
  const last = parts.findLastIndex((p) => p.kind === 'scene');
  if (last >= 0) return [...parts.slice(0, last + 1), newScene(title, headLevel((parts[last] as PartOf<'scene'>).head)), ...parts.slice(last + 1)];
  const isSteps = (p: Part) => p.kind === 'text' && p.head !== null && STEPS_RE.test(headTitle(p.head));
  const list = parts.some(isSteps) ? parts : addPart(parts, { id: newId(), kind: 'text', head: '## Steps', text: '' }, /^(complications?|rewards?|outcome|(gm|dm)\b)/i);
  const at = list.findIndex(isSteps);
  // "%% The situations along the way %%" has been answered.
  const steps = list[at] as PartOf<'text'>;
  return [...list.slice(0, at), promptOf(steps.text) ? fresh(steps, { text: '' }) : steps, newScene(title, Math.min(6, headLevel(steps.head!) + 1)), ...list.slice(at + 1)];
}

/** Renames a scene, and what leads to it. */
export function renameScene(parts: Part[], id: number, title: string): Part[] {
  const scene = scenesOf(parts).find((s) => s.id === id);
  if (!scene) return parts;
  const old = headTitle(scene.head);
  return parts.map((p) => {
    if (p.kind !== 'scene') return p;
    const leads = old ? p.leads.map((l) => (sameTitle(l, old) ? title.trim() : l)) : p.leads;
    if (p.id === id) return fresh(p, { head: withTitle(p.head, title), leads });
    return old && p.leads.some((l) => sameTitle(l, old)) ? fresh(p, { leads: leads.filter(Boolean) }) : p;
  });
}

/** Takes a scene out, and every way to it. */
export function removeScene(parts: Part[], id: number): Part[] {
  const gone = headTitle(scenesOf(parts).find((s) => s.id === id)?.head ?? '');
  return parts.filter((p) => p.id !== id).map((p) => (p.kind === 'scene' && p.leads.some((l) => sameTitle(l, gone)) ? fresh(p, { leads: p.leads.filter((l) => !sameTitle(l, gone)) }) : p));
}

/** A quest's scenes not yet done, as they are copied into a session prep. */
export const scenesToCome = (parts: Part[]): PrepScene[] =>
  scenesOf(parts).filter((s) => !s.done).map((s) => ({
    title: headTitle(s.head),
    lines: [...(s.text.trim() ? [...s.text.trim().split('\n'), ''] : []), ...s.blocks.filter((b) => b.text.trim()).flatMap((b) => [`**${b.label}**`, ...b.text.trim().split('\n'), '']), ...(s.leads.length ? [`**Leads to:** ${s.leads.join(', ')}`] : [])],
  }));

// ---------------------------------------------------------------------------
// Session preps
// ---------------------------------------------------------------------------

/** Where a prep's scenes are among its parts: from the Scenes heading (`at`) up to `end`. */
export function sceneSpan(parts: Part[]): { at: number; end: number } | null {
  const at = parts.findIndex((p) => p.kind === 'text' && p.head !== null && isScenes(headTitle(p.head)));
  if (at < 0) return null;
  const level = headLevel((parts[at] as PartOf<'text'>).head!);
  let end = at + 1;
  while (end < parts.length && 'head' in parts[end] && headLevel((parts[end] as PartOf<'text'>).head ?? '') > level) end++;
  return { at, end };
}

const withScenes = (parts: Part[]): Part[] =>
  sceneSpan(parts) ? parts : addPart(parts, { id: newId(), kind: 'text', head: '# Scenes', text: '' }, /^(\d+\s*[.):-]\s*)?(clues|secrets|rumou?rs|at hand|session notes?|(gm|dm)\b)/i);

/** Puts a scene at `index`, its heading and those inside it made smaller where the place it is in needs that. */
function putScene(parts: Part[], scene: PartOf<'scene'>, index: number): Part[] {
  let up = index - 1;
  while (up >= 0 && parts[up].kind !== 'text') up--;
  const over = headLevel((parts[up] as PartOf<'text'> | undefined)?.head ?? '');
  const now = headLevel(scene.head);
  const by = now > over ? 0 : Math.min(6, Math.max(over + 1, 4)) - now;
  const deeper = (l: string) => l.replace(/^#{1,6}(?=\s)/, (h) => '#'.repeat(Math.min(6, h.length + by)));
  const put = fresh(scene, by ? { head: deeper(scene.head), text: scene.text.split('\n').map(deeper).join('\n') } : {});
  return [...parts.slice(0, index), put, ...parts.slice(index)];
}

/** Adds a scene at the end of a place, or after all the others. `text`: what it starts with. */
export function addPrepScene(parts: Part[], title: string, place?: number, text = ''): Part[] {
  const list = withScenes(parts);
  const { at, end } = sceneSpan(list)!;
  const from = place === undefined ? at : list.findIndex((p) => p.id === place);
  let to = place === undefined ? end : from + 1;
  while (place !== undefined && to < end && list[to].kind === 'scene') to++;
  // After a scene with a bigger heading it needs one as big, or it would be read back as a piece of that one.
  const before = list[to - 1];
  const level = before.kind === 'scene' ? headLevel(before.head) : 4;
  if (level < 4) return [...list.slice(0, to), { ...newScene(title, level), text }, ...list.slice(to)];
  return putScene(list, { ...newScene(title), text }, to);
}

/** Adds a heading to put scenes under. */
export function addPlace(parts: Part[], title: string): Part[] {
  const list = withScenes(parts);
  const { at, end } = sceneSpan(list)!;
  const levels = list.slice(at + 1, end).flatMap((p) => (p.kind === 'text' && p.head ? [headLevel(p.head)] : []));
  const level = Math.min(6, levels.length ? Math.min(...levels) : headLevel((list[at] as PartOf<'text'>).head!) + 1);
  return [...list.slice(0, end), { id: newId(), kind: 'text', head: `${'#'.repeat(level)} ${title}`, text: '' }, ...list.slice(end)];
}

/** Moves a scene to just before or after another one, or to the top of a place. */
export function placeScene(parts: Part[], id: number, by: number, where: 'before' | 'after'): Part[] {
  const scene = parts.find((p): p is PartOf<'scene'> => p.id === id && p.kind === 'scene');
  if (!scene || id === by) return parts;
  const rest = parts.filter((p) => p.id !== id);
  const at = rest.findIndex((p) => p.id === by);
  return at < 0 ? parts : putScene(rest, scene, at + (where === 'after' ? 1 : 0));
}

/** One step up or down, out of one place and into the next; null at either end. */
export function stepScene(parts: Part[], id: number, by: 1 | -1): Part[] | null {
  const span = sceneSpan(parts);
  const at = parts.findIndex((p) => p.id === id);
  const next = parts[at + by];
  if (!span || at < 0 || !next || at + by <= span.at || at + by >= span.end) return null;
  return placeScene(parts, id, next.id, by < 0 ? 'before' : 'after');
}

export interface Flow {
  /** Column and row of each scene; null for one nothing leads to or from. */
  at: ({ col: number; row: number } | null)[];
  edges: [from: number, to: number][];
  cols: number;
  rows: number;
}

/** Lays a quest's scenes out from left to right by what leads to what. */
export function sceneFlow(scenes: Pick<PartOf<'scene'>, 'head' | 'leads'>[]): Flow {
  const index = new Map(scenes.map((s, i) => [headTitle(s.head).toLowerCase(), i]));
  const edges = scenes.flatMap((s, i) => [...new Set(s.leads.map((l) => index.get(l.trim().toLowerCase())))].filter((t): t is number => t !== undefined && t !== i).map((t): [number, number] => [i, t]));
  const joined = scenes.map((_, i) => edges.some((e) => e.includes(i)));
  const col: (number | null)[] = scenes.map(() => null);
  const spread = (start: number[]) => {
    let now = start;
    now.forEach((i) => (col[i] = 0));
    while (now.length) {
      const next: number[] = [];
      for (const i of now) for (const [a, b] of edges) if (a === i && col[b] === null) next.push(((col[b] = col[i]! + 1), b));
      now = next;
    }
  };
  spread(scenes.map((_, i) => i).filter((i) => joined[i] && !edges.some((e) => e[1] === i)));
  // Scenes that only lead round to each other start from the first of them.
  for (let i = 0; i < scenes.length; i++) if (joined[i] && col[i] === null) spread([i]);
  const rows: number[] = [];
  const at = scenes.map((_, i) => (col[i] === null ? null : { col: col[i]!, row: (rows[col[i]!] = (rows[col[i]!] ?? 0) + 1) - 1 }));
  return { at, edges, cols: rows.length, rows: Math.max(0, ...rows.map((r) => r ?? 0)) };
}

// ---------------------------------------------------------------------------
// New notes
// ---------------------------------------------------------------------------

const details = (type: string, fields: string[]) => ['---', `type: ${type}`, 'publish: false', 'summary:', 'image:', ...fields, 'tags: []', '---', ''].join('\n');

/** Handouts, session preps and the world's articles start from templates of their own. */
export const NEW_NOTE: Record<Exclude<Maker, 'session' | 'handout' | import('./lore').LoreKind>, string> = {
  table: '---\ntype: table\npublish: false\nsummary:\ntags: []\n---\n\n| d6 | Result |\n| --- | --- |\n',
  path: `${details('heroic-path', [])}\n**Type:**\n\n%% Who follows this path, and what they are like in a fight. %%\n\n${TIERS.map((t) => `#### ${t.name}\n`).join('\n')}`,
  item: `${details('item', ['item_type:', 'rarity:', 'owner:', 'creator:'])}\n%% What it looks like, and how it feels to hold. %%\n\n## Powers\n\n## Consequences\n\n%% What using it does to its bearer. Leave this empty for a harmless item. %%\n\n## History\n\n%% Where it has been. %%\n\n## GM Notes\n\n%% True properties and curses. Players never see this section. %%\n`,
  quest: `${details('quest', ['status: Rumour', 'quest_giver:', 'location:', 'started:', 'reward:', 'related: []'])}\n## The hook\n\n%% How the party hears of it, and why they should care. %%\n\n## Objective\n\n%% What they are asked to do, as they understand it. %%\n\n## Steps\n\n## Complications\n\n%% What goes wrong, who gets in the way, the clock that is ticking. %%\n\n## Rewards\n\n%% Pay, favours, items, knowledge, reputation. %%\n\n## Outcome\n\n%% What happened, once it is over. %%\n\n## GM Notes\n\n%% What is really going on, the twist, and what happens if the party never comes. Players never see this section. %%\n`,
  creature: `${details('creature', ['habitat:', 'diet:', 'danger_level:', 'stats:'])}\n%% What it looks like, and how they know it is near. %%\n\n## Habitat\n\n%% Where it lives, and what lives with it. %%\n\n## Lore\n\n%% What people believe about it, right or wrong. %%\n\n## GM Notes\n\n%% How it fights, what it wants, when it runs and what it is weak to. Players never see this section. %%\n`,
  encounter: `${details('encounter', ['location:', 'objective:', 'foes:', 'waves:', 'clocks:'])}\n## The ground\n\n%% Where it happens: cover, light, things to climb, break or fall off. %%\n\n## What they want\n\n%% How they fight, and when they run. %%\n\n## If the party wins\n\n%% What is saved, and what it cost. %%\n\n## If the party loses\n\n%% What happens then, so that the story goes on. %%\n\n## Loot\n`,
};

/** The places of a prep as they are set out: those with smaller places in them are a heading over these. */
export function placeGroups(parts: Part[]): [string, { id: number; name: string }[]][] {
  const span = sceneSpan(parts);
  if (!span) return [];
  const places = parts.slice(span.at + 1, span.end).filter((p): p is PartOf<'text'> => p.kind === 'text' && p.head !== null);
  const level = (p: PartOf<'text'>) => /^\s*(#+)/.exec(p.head!)?.[1].length ?? 0;
  const top = Math.min(...places.map(level));
  const groups: [string, { id: number; name: string }[]][] = [];
  places.forEach((p, i) => {
    const name = headTitle(p.head!);
    const next = places[i + 1];
    if (level(p) > top && groups.length) groups[groups.length - 1][1].push({ id: p.id, name });
    else if (next && level(next) > top) groups.push([name, [{ id: p.id, name: 'Not in a smaller group' }]]);
    else groups.push(['', [{ id: p.id, name }]]);
  });
  return groups;
}
