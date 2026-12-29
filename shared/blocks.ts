/**
 * A piece of a session prep read as blocks (text, tables, boxed text, checklists, things from the
 * vault), and written back as the same plain Markdown. Like the makers' parts, a block keeps the
 * lines it was read from (`src`) until it is changed.
 */
import { DICE_HEAD_RE } from './dice';
import { fresh, newId } from './makers';
import { isPlain, withRows, type RollTable } from './tables';

export interface Task {
  done: boolean;
  text: string;
}

export type Block = { id: number; src?: string[] } & (
  | { kind: 'text'; text: string }
  /** A subheading inside a scene or section: "##### Day 1". */
  | { kind: 'heading'; level: number; text: string }
  /** A quote or callout. `open` is its first line after the ">", "[!example] Read aloud"; empty for a plain quote. */
  | { kind: 'read'; open: string; text: string }
  | { kind: 'tasks'; items: Task[] }
  | { kind: 'table'; head: string[]; rule: string[]; rows: string[][] }
  /** `open`: "secret", or "secret for=Ada". */
  | { kind: 'secret'; open: string; text: string }
  /** A line in bold, and what is under it: "**Loot**". */
  | { kind: 'label'; label: string; text: string }
  /** A note of the vault on a line of its own: "**Fight:** [[Raid]]". */
  | { kind: 'link'; label: string; target: string }
);
export type BlockOf<K extends Block['kind']> = Extract<Block, { kind: K }>;
/** A block without its id, as it is made. */
export type NewBlock = Block extends infer B ? (B extends Block ? Omit<B, 'id' | 'src'> : never) : never;

/** What an NPC says: "[!dialog] Ilsa". */
export const isDialog = (b: Block): boolean => b.kind === 'read' && /^\[!dialog(ue)?\]/i.test(b.open);

export const newBlock = (b: NewBlock): Block => ({ ...b, id: newId() }) as Block;

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^ {0,3}(#{1,6})\s+(\S.*?)\s*#*\s*$/;
const TASK = /^[-*+]\s+\[([ xX])\](?:\s+(.*?))?\s*$/;
const LABEL = /^\s*\*\*([^*]+)\*\*\s*(:?)\s*$/;
const LINK = /^\s*(?:\*\*([^*]+?)\s*:?\s*\*\*\s*:?\s*)?\[\[([^[\]]+)\]\]\s*$/;
const RULE = /^\s*\|?[\s|:-]*-[\s|:-]*$/;

const cellsOf = (line: string) => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n'));
const cell = (t: string) => t.trim().replace(/(?<!\\)\|/g, '\\|').replace(/\s*\n\s*/g, '<br>');
const blank = (l: string | undefined) => l === undefined || !l.trim();
const trimmed = (lines: string[]) => {
  let a = 0;
  let b = lines.length;
  while (a < b && blank(lines[a])) a++;
  while (b > a && blank(lines[b - 1])) b--;
  return lines.slice(a, b);
};

/** Reads text as blocks. Written again unchanged, they are the same text. */
export function readBlocks(text: string): Block[] {
  if (!text.trim()) return [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: Block[] = [];
  // The text or label block that plain lines go into.
  let open: { label: string | null; lines: string[]; src: string[] } | null = null;
  const lead: string[] = [];
  const push = (b: NewBlock, src: string[]) => out.push({ ...b, id: newId(), src: [...lead.splice(0), ...src] } as Block);
  const flush = () => {
    if (!open) return;
    const t = trimmed(open.lines).join('\n');
    push(open.label === null ? { kind: 'text', text: t } : { kind: 'label', label: open.label, text: t }, open.src);
    open = null;
  };
  const plain = (add: string[]) => {
    open ??= { label: null, lines: [], src: [] };
    open.lines.push(...add);
    open.src.push(...add);
  };
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    const until = (stop: (l: string) => boolean) => {
      let end = i + 1;
      while (end < lines.length && !stop(lines[end])) end++;
      return end;
    };
    if (blank(line)) {
      if (open) plain([line]);
      else if (out.length) out[out.length - 1].src!.push(line);
      else lead.push(line);
      i++;
      continue;
    }
    const f = FENCE.exec(line);
    if (f) {
      const end = until((l) => l.trim().startsWith(f[1])) + 1;
      plain(lines.slice(i, end));
      i = end;
      continue;
    }
    if (/^\s*:::/.test(line)) {
      const end = until((l) => /^\s*:::\s*$/.test(l));
      const name = line.replace(/^\s*:::\s*/, '').trim();
      // One left open hides everything after it, so it stays as it is written.
      if (end < lines.length && /^secret\b/i.test(name)) {
        flush();
        push({ kind: 'secret', open: name, text: trimmed(lines.slice(i + 1, end)).join('\n') }, lines.slice(i, end + 1));
      } else plain(lines.slice(i, end + 1));
      i = end + 1;
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      flush();
      push({ kind: 'heading', level: h[1].length, text: h[2] }, [line]);
      i++;
      continue;
    }
    if (/^ {0,3}>/.test(line)) {
      const end = until((l) => !/^ {0,3}>/.test(l));
      const inner = lines.slice(i, end).map((l) => l.replace(/^\s*>\s?/, ''));
      const callout = /^\[!\w+\]/.test(inner[0]);
      flush();
      push({ kind: 'read', open: callout ? inner[0].trim() : '', text: trimmed(callout ? inner.slice(1) : inner).join('\n') }, lines.slice(i, end));
      i = end;
      continue;
    }
    if (/^\s*\|/.test(line) && RULE.test(lines[i + 1] ?? '')) {
      const end = until((l) => !/^\s*\|/.test(l));
      const [head, rule, ...rows] = lines.slice(i, end).map(cellsOf);
      flush();
      push({ kind: 'table', head, rule, rows }, lines.slice(i, end));
      i = end;
      continue;
    }
    if (TASK.test(line) && !/^\s*([-*+]|\d+[.)])\s/.test(lines[i - 1] ?? '')) {
      const end = until((l) => !TASK.test(l));
      // A longer list with other lines in it is left as text.
      if (blank(lines[end]) || !/^(\s|[-*+]\s|\d+[.)]\s)/.test(lines[end])) {
        flush();
        push({ kind: 'tasks', items: lines.slice(i, end).map((l) => TASK.exec(l)!).map((m) => ({ done: m[1] !== ' ', text: m[2] ?? '' })) }, lines.slice(i, end));
      } else plain(lines.slice(i, end));
      i = end;
      continue;
    }
    const link = blank(lines[i - 1]) && blank(lines[i + 1]) ? LINK.exec(line) : null;
    const label = link ? null : LABEL.exec(line);
    if (link) {
      flush();
      push({ kind: 'link', label: link[1] ?? '', target: link[2] }, [line]);
    } else if (label) {
      flush();
      open = { label: `${label[1].trim()}${label[2]}`, lines: [], src: [line] };
    } else plain([line]);
    i++;
  }
  flush();
  return out;
}

function blockLines(b: Block): string[] {
  if (b.src) return b.src;
  const text = 'text' in b ? trimmed(b.text.split('\n')) : [];
  switch (b.kind) {
    case 'text':
      return text.length ? [...text, ''] : [];
    case 'heading':
      return b.text.trim() ? [`${'#'.repeat(b.level)} ${b.text.replace(/\s*\n\s*/g, ' ').trim()}`, ''] : [];
    case 'read':
      return [...(b.open ? [`> ${b.open}`] : []), ...(text.length ? text : ['']).map((l) => (l ? `> ${l}` : '>')), ''];
    case 'tasks':
      return [...b.items.map((t) => `- [${t.done ? 'x' : ' '}] ${t.text.replace(/\s*\n\s*/g, ' ').trim()}`), ''];
    case 'table': {
      const row = (cells: string[]) => `| ${b.head.map((_, i) => cell(cells[i] ?? '')).join(' | ')} |`;
      return [row(b.head), `| ${b.head.map((_, i) => b.rule[i] || '---').join(' | ')} |`, ...b.rows.map(row), ''];
    }
    case 'secret':
      // A ::: line inside it would end the hiding early.
      return [`:::${b.open || 'secret'}`, ...text.filter((l) => !/^\s*:::/.test(l)), ':::', ''];
    case 'label':
      return [`**${b.label.replace(/\*/g, '').trim() || 'Notes'}**`, ...text, ''];
    case 'link':
      return [`${b.label.trim() ? `**${b.label.replace(/\*/g, '').trim()}:** ` : ''}[[${b.target}]]`, ''];
  }
}

export function writeBlocks(blocks: Block[]): string {
  const lines: string[] = [];
  blocks.forEach((b, i) => {
    const add = blockLines(b);
    // Changed or moved, a block stands apart from what is around it.
    if (add.length && lines.length && lines[lines.length - 1].trim() && !(b.src && blocks[i - 1]?.src)) lines.push('');
    lines.push(...add);
  });
  const text = lines.join('\n');
  return blocks.every((b) => b.src) ? text : text.trim();
}

// ---------------------------------------------------------------------------
// Changing the list
// ---------------------------------------------------------------------------

/** The blocks beside a change are written again, so that they don't run into each other. */
const loosen = (list: Block[], ...at: number[]) => list.map((b, i) => (at.includes(i) ? fresh(b) : b));

export const insertBlock = (list: Block[], at: number, b: Block): Block[] => loosen([...list.slice(0, at), b, ...list.slice(at)], at - 1, at + 1);
export const removeBlock = (list: Block[], id: number): Block[] => {
  const i = list.findIndex((b) => b.id === id);
  return i < 0 ? list : loosen(list.filter((b) => b.id !== id), i - 1, i);
};
/** Puts a block before the one now at `to` (or last, at the length of the list). */
export function moveBlock(list: Block[], id: number, to: number): Block[] {
  const from = list.findIndex((b) => b.id === id);
  if (from < 0 || to === from || to === from + 1) return list;
  return insertBlock(removeBlock(list, id), to > from ? to - 1 : to, fresh(list[from]));
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

/** The die a table is rolled with: "d6" in its first heading. */
export const dieOf = (b: BlockOf<'table'>) => DICE_HEAD_RE.exec(b.head[0] ?? '')?.[1].toLowerCase().replace(/\s+/g, '') ?? null;

export const blankTable = (rolled: boolean): NewBlock =>
  rolled
    ? { kind: 'table', head: ['d6', 'Result'], rule: [], rows: Array.from({ length: 6 }, (_, i) => [String(i + 1), '']) }
    : { kind: 'table', head: ['Name', 'Notes'], rule: [], rows: [['', ''], ['', '']] };

/** Changes a table's rows. One to roll on, numbered the usual way, gets the numbers and the die that fit. */
export function withTableRows(b: BlockOf<'table'>, rows: string[][]): BlockOf<'table'> {
  const die = dieOf(b);
  if (!die || !rows.length) return fresh(b, { rows });
  const asRolls = (list: string[][]) => list.map((r) => ({ roll: r[0] ?? '', text: '' }));
  const now: RollTable = { die, head: '', rows: asRolls(b.rows) };
  if (!isPlain(now)) return fresh(b, { rows });
  const next = withRows(now, asRolls(rows), true);
  return fresh(b, { head: [b.head[0].replace(/\d*\s*d\s*\d+/i, next.die), ...b.head.slice(1)], rows: rows.map((r, i) => [next.rows[i]?.roll ?? '', ...r.slice(1)]) });
}

/** What is in a piece of a prep, in a few words, for when it is folded. */
export function blocksInShort(text: string): string {
  const names = readBlocks(text.replace(/%%[\s\S]*?%%/g, '')).flatMap((b) => {
    const clean = (s: string) => s.replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/[*_`#>]|~~/g, '').replace(/\s+/g, ' ').trim();
    if (b.kind === 'text') return clean(b.text) ? [clean(b.text).length > 90 ? `${clean(b.text).slice(0, 88).trimEnd()}…` : clean(b.text)] : [];
    if (b.kind === 'link') return [`${b.label ? `${b.label}: ` : ''}${clean(`[[${b.target}]]`)}`];
    if (b.kind === 'heading') return [clean(b.text)];
    if (b.kind === 'label') return [b.label.replace(/:$/, '')];
    if (b.kind === 'tasks') return [`${b.items.filter((t) => t.done).length} of ${b.items.length} ticked`];
    if (isDialog(b)) return [clean((b as BlockOf<'read'>).open.replace(/^\[!\w+\][+-]?/, '')) || 'dialog'];
    return [{ read: 'read aloud', table: 'a table', secret: 'a secret' }[b.kind]];
  });
  return names.slice(0, 5).join(' · ');
}
