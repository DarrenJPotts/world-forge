/**
 * Dice: "2d6+3", rolls against a skill, and tables whose first column is a die
 * ("| d6 | Event |"). The page scripts roll them; nothing is rolled when a page is made.
 */

export interface DiceTerm {
  count: number;
  /** 0 for a plain number. */
  sides: number;
  sign: 1 | -1;
}

const TERM = String.raw`\d{0,2}d(?:100|66|20|12|10|8|6|4|3|2)`;
/** Dice written in running text: "2d6", "1D8 + 2", "d20". Not "d6s" or "abd6". */
export const DICE_TEXT_RE = new RegExp(String.raw`(?<![\w-])${TERM}(?:\s?[+\-−–]\s?(?:${TERM}|\d{1,3})(?![\w]))*(?![\w])`, 'gi');
/** A table's first heading when it is rolled on. */
export const DICE_HEAD_RE = new RegExp(String.raw`^\W*(${TERM}(?:\s?\+\s?\d{1,2})?)\W*$`, 'i');

export function parseDice(expr: string): DiceTerm[] | null {
  const s = expr.toLowerCase().replace(/[−–]/g, '-').replace(/\s+/g, '');
  if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(s)) return null;
  const terms = [...s.matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/g)].map((m): DiceTerm => ({
    sign: m[1] === '-' ? -1 : 1,
    count: m[3] ? Number(m[2] || 1) : Number(m[4]),
    sides: m[3] ? Number(m[3]) : 0,
  }));
  return terms.some((t) => t.count > 999 || (t.sides && (t.count < 1 || t.count > 100 || t.sides < 2 || t.sides > 1000))) ? null : terms;
}

export interface Roll {
  total: number;
  /** What each die showed: "4 + 2 + 3". */
  detail: string;
}

export type Rng = () => number;
const die = (sides: number, rng: Rng) => 1 + Math.floor(rng() * sides);

export function rollDice(expr: string, rng: Rng = Math.random): Roll | null {
  const terms = parseDice(expr);
  if (!terms) return null;
  let total = 0;
  const parts: string[] = [];
  for (const t of terms) {
    // d66: two d6 read as tens and ones.
    const values = !t.sides ? [t.count] : Array.from({ length: t.count }, () => (t.sides === 66 ? die(6, rng) * 10 + die(6, rng) : die(t.sides, rng)));
    for (const v of values) {
      parts.push(`${parts.length ? (t.sign < 0 ? ' − ' : ' + ') : t.sign < 0 ? '−' : ''}${v}`);
      total += t.sign * v;
    }
  }
  return { total, detail: parts.length > 1 ? parts.join('') : '' };
}

export interface CheckRoll {
  rolls: number[];
  value: number;
  outcome: 'dragon' | 'success' | 'failure' | 'demon';
}

/** A Dragonbane skill roll: d20 at or under the skill. A boon keeps the lower of two dice, a bane the higher. */
export function rollCheck(target: number, mode: 'boon' | 'bane' | null = null, rng: Rng = Math.random): CheckRoll {
  const rolls = mode ? [die(20, rng), die(20, rng)] : [die(20, rng)];
  const value = mode === 'bane' ? Math.max(...rolls) : Math.min(...rolls);
  return { rolls, value, outcome: value === 1 ? 'dragon' : value === 20 ? 'demon' : value <= target ? 'success' : 'failure' };
}

/** The rolls a table row stands for: "3", "1–2", "4 - 6 Wolves", "00", "11+". Null for other text. */
export function rowRange(text: string): [number, number] | null {
  const m = /^\W*(\d{1,3})(?:\s*(?:-|–|—|to)\s*(\d{1,3})|(\+))?(?!\w)/.exec(text.trim());
  if (!m) return null;
  const n = (s: string) => (s === '00' || s === '000' ? 100 : Number(s));
  const from = n(m[1]);
  return [from, m[3] ? Infinity : m[2] ? n(m[2]) : from];
}

/** The row a roll lands on, by each row's first cell; -1 when none covers it. */
export function rowFor(total: number, firstCells: string[]): number {
  return firstCells.findIndex((c) => {
    const r = rowRange(c);
    return !!r && total >= r[0] && total <= r[1];
  });
}
