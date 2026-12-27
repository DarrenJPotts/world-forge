/**
 * Tables to roll on, kept as plain Markdown ("| d6 | Rumour |"): a note's first one read as rows
 * for the table maker, and written back in its place.
 */
import { DICE_HEAD_RE, parseDice } from './dice';
import type { NoteMeta } from './types';
import { linkFor } from './resolver';
import { questsByState } from './campaign';
import { isArchived } from './types';

export interface TableRow {
  /** What is rolled for it: "3", "4–6". */
  roll: string;
  text: string;
}

export interface RollTable {
  die: string;
  /** What the second column is called. */
  head: string;
  rows: TableRow[];
}

/** The cells of a row, not split at the "\|" inside [[Name\|shown]]. */
const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|\s*$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

function find(lines: string[]): { from: number; to: number } | null {
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) fence = !fence;
    if (fence || !/^\s*\|/.test(lines[i]) || !DICE_HEAD_RE.test(cells(lines[i])[0] ?? '') || !/^\s*\|[\s:|-]+$/.test(lines[i + 1] ?? '')) continue;
    let to = i + 2;
    while (to < lines.length && /^\s*\|/.test(lines[to])) to++;
    return { from: i, to };
  }
  return null;
}

/** The first table to roll on in a note; null when it has none. */
export function readTable(body: string): RollTable | null {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const at = find(lines);
  if (!at) return null;
  const [die, ...heads] = cells(lines[at.from]);
  return {
    die: DICE_HEAD_RE.exec(die)![1].toLowerCase().replace(/\s+/g, ''),
    head: heads.join(' / ').replace(/\*/g, '') || 'Result',
    // Further columns are kept in the text of the row.
    rows: lines.slice(at.from + 2, at.to).map((l) => {
      const [roll, ...rest] = cells(l);
      return { roll: roll.replace(/\*/g, ''), text: rest.filter(Boolean).join(' / ') };
    }),
  };
}

/** Writes the table in place of the note's first one, or before its GM notes, or at the end. */
export function writeTable(raw: string, table: RollTable): string {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const cell = (s: string) => s.replace(/\s*\n\s*/g, ' ').replace(/(?<!\\)\|/g, '\\|').trim();
  const made = [`| ${table.die} | ${cell(table.head) || 'Result'} |`, '| --- | --- |', ...table.rows.map((r) => `| ${cell(r.roll)} | ${cell(r.text)} |`)];
  const at = find(lines);
  if (at) lines.splice(at.from, at.to - at.from, ...made);
  else {
    const gm = lines.findIndex((l) => /^ {0,3}#{1,6}\s+(gm|dm)\b/i.test(l));
    const to = gm < 0 ? lines.length : gm;
    lines.splice(to, 0, ...(lines[to - 1]?.trim() ? [''] : []), ...made, '');
  }
  return lines.join(eol);
}

const DICE = [2, 3, 4, 6, 8, 10, 12, 20, 100];
/** The smallest die with a side for every row. */
export const dieFor = (rows: number) => DICE.find((d) => d >= rows) ?? 100;

/** Shares a die's sides out over the rows; the first ones get what is left over. */
export function numbered(rows: TableRow[], sides = dieFor(rows.length)): TableRow[] {
  const each = Math.floor(sides / Math.max(1, rows.length));
  const over = sides - each * rows.length;
  let next = 1;
  return rows.map((r, i) => {
    const from = next;
    next += each + (i < over ? 1 : 0);
    return { ...r, roll: next - from > 1 ? `${from}–${next - 1}` : String(from) };
  });
}

const same = (a: string, b: string) => a.replace(/\s/g, '').replace(/-/g, '–') === b.replace(/\s/g, '').replace(/-/g, '–');
/** Whether the rows are numbered the usual way, so that they can be numbered again when one is added. */
export function isPlain(table: RollTable): boolean {
  const die = parseDice(table.die);
  if (!die || die.length !== 1 || die[0].count !== 1 || die[0].sides === 66) return false;
  return table.rows.length <= die[0].sides && numbered(table.rows, die[0].sides).every((r, i) => same(r.roll, table.rows[i].roll));
}

/** Changes the rows. A table numbered the usual way gets the die and numbers that fit it. */
export function withRows(table: RollTable, rows: TableRow[], renumber = isPlain(table)): RollTable {
  return renumber && rows.length <= 100 ? { ...table, die: `d${dieFor(rows.length)}`, rows: numbered(rows) } : { ...table, rows };
}

/** What the world already has to put in a table. */
export const FROM_WORLD = { rumours: 'Rumours and quests not begun', items: 'Items nobody has', people: 'People', places: 'Places', creatures: 'Creatures' } as const;
export type WorldSource = keyof typeof FROM_WORLD;

export function fromWorld(source: WorldSource, notes: NoteMeta[]): string[] {
  const live = notes.filter((n) => !n.drawing && !isArchived(n.path));
  const link = (n: NoteMeta) => linkFor(n.path, notes);
  const about = (n: NoteMeta) => `${link(n)}${n.summary ? `: ${n.summary}` : ''}`;
  switch (source) {
    case 'rumours':
      return [...live.flatMap((n) => (n.rumours ?? []).map((r) => (r.includes('[[') ? r : `${r} (${link(n)})`))), ...(questsByState(live).find((s) => s.id === 'rumour')?.quests ?? []).map(about)];
    case 'items':
      return live.filter((n) => n.type === 'item' && !n.item?.owner).map(about);
    case 'people':
      return live.filter((n) => n.type === 'character' && !n.dead && !n.player && n.party !== true).map(about);
    case 'places':
      return live.filter((n) => /^(settlement|location|building)$/.test(n.type ?? '')).map(about);
    case 'creatures':
      return live.filter((n) => n.type === 'creature').map(about);
  }
}

