/**
 * The world's own calendar, kept in the frontmatter of a `type: calendar` note:
 *
 *   type: calendar
 *   today: 12 Thaw 1884
 *   era: AE
 *   months:
 *     - Thaw: 30
 *     - Seedtime: 31
 *   weekdays: [Moonday, Fireday, Restday]
 *   starts_on: Moonday              the weekday of the first day of year 1
 *   leap: { every: 4, month: Thaw } a day more in that month
 *   moons:
 *     - { name: Vela, cycle: 28, new: 1 Thaw 1884 }
 *   holidays:                       every year
 *     - { name: Midwinter Fair, date: 20 Thaw }
 *   events:                         once
 *     - { name: "The [[Duke]] arrives", date: 14 Thaw 1884, gm: true }
 *
 * Notes with a `date:` in it (sessions: `world_date:`, as their `date` is a real one)
 * show on their day. `gm: true` entries never reach players.
 */
import YAML from 'yaml';
import { linkText } from './campaign';
import { editFrontmatter } from './frontmatter';
import { splitFrontmatter, type Frontmatter } from './markdown';
import { isArchived, type NoteMeta } from './types';

/** A day; month and day count from 1, and are null when only the year (or month) is known. */
export interface Day {
  y: number;
  m: number | null;
  d: number | null;
}
export interface FullDay {
  y: number;
  m: number;
  d: number;
}
export interface Moon {
  name: string;
  cycle: number;
  /** Day number of a new moon. */
  anchor: number;
  color: string | null;
}
export interface CalendarEntry {
  name: string;
  /** The article it names, as a link target. */
  link: string | null;
  m: number;
  d: number;
  /** null: every year. */
  y: number | null;
  gm: boolean;
  /** Place in the note's `holidays` or `events` list. */
  src: number;
}
export interface Calendar {
  months: { name: string; days: number }[];
  weekdays: string[];
  /** Weekday (from 0) of the first day of year 1. */
  startsOn: number;
  era: string;
  leap: { every: number; month: number } | null;
  moons: Moon[];
  entries: CalendarEntry[];
  today: FullDay | null;
}

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** `- Thaw: 30`, `- {name: Thaw, days: 30}` or `- Thaw`. */
function named(v: unknown, key: string, fallback: number): { name: string; n: number; rest: Record<string, unknown> } | null {
  if (!isObj(v)) return text(v) ? { name: text(v), n: fallback, rest: {} } : null;
  const [name, n] = text(v.name) ? [text(v.name), v[key]] : (Object.entries(v)[0] ?? ['', null]);
  const num = Number(n);
  return name ? { name, n: Number.isFinite(num) && num > 0 ? num : fallback, rest: v } : null;
}

/** The calendar in a note's frontmatter; null when it has no months. */
export function readCalendar(data: Frontmatter): Calendar | null {
  const months = list(data.months).flatMap((v) => {
    const m = named(v, 'days', 30);
    return m ? [{ name: m.name, days: Math.min(400, Math.max(1, Math.round(m.n))) }] : [];
  });
  if (!months.length) return null;
  const weekdays = list(data.weekdays).map(text).filter(Boolean);
  const cal: Calendar = {
    months,
    weekdays,
    startsOn: Math.max(0, weekdays.findIndex((w) => fold(w) === fold(text(data.starts_on)))),
    era: text(data.era),
    leap: null,
    moons: [],
    entries: [],
    today: null,
  };
  if (isObj(data.leap)) {
    const every = Math.round(Number(data.leap.every));
    const month = Number(data.leap.month) || months.findIndex((m) => fold(m.name) === fold(text((data.leap as Frontmatter).month))) + 1;
    if (every > 0 && month >= 1 && month <= months.length) cal.leap = { every, month };
  }
  cal.today = full(parseDay(cal, text(data.today)));
  for (const v of list(data.moons)) {
    const m = named(v, 'cycle', 28);
    if (!m) continue;
    const from = full(parseDay(cal, text(m.rest.new)));
    const color = text(m.rest.color);
    cal.moons.push({ name: m.name, cycle: Math.max(2, m.n), anchor: from ? dayNumber(cal, from) : 0, color: /^#[0-9a-f]{3,8}$/i.test(color) ? color : null });
  }
  for (const [key, yearly] of [['holidays', true], ['events', false]] as const)
    list(data[key]).forEach((v, src) => {
      if (!isObj(v) || !text(v.name)) return;
      const day = parseDay(cal, text(v.date));
      if (!day?.m || (!yearly && !Number.isFinite(day.y))) return;
      cal.entries.push({
        name: linkText(text(v.name)),
        link: /\[\[([^\]|#]+)/.exec(text(v.name))?.[1] ?? (text(v.link).replace(/^\[\[|\]\]$/g, '') || null),
        m: day.m,
        d: day.d ?? 1,
        y: yearly ? null : day.y,
        gm: v.gm === true || v.gm === 'true',
        src,
      });
    });
  return cal;
}

export const isLeap = (cal: Calendar, y: number) => !!cal.leap && y % cal.leap.every === 0;
export const daysIn = (cal: Calendar, y: number, m: number) => cal.months[m - 1].days + (isLeap(cal, y) && cal.leap!.month === m ? 1 : 0);
const plainYear = (cal: Calendar) => cal.months.reduce((n, m) => n + m.days, 0);
/** Days before the first of year `y`, counted from year 1. */
const before = (cal: Calendar, y: number) => (y - 1) * plainYear(cal) + (cal.leap ? Math.floor((y - 1) / cal.leap.every) : 0);

/** Days since the first day of year 1. */
export function dayNumber(cal: Calendar, { y, m, d }: FullDay): number {
  let n = before(cal, y) + d - 1;
  for (let i = 1; i < m; i++) n += daysIn(cal, y, i);
  return n;
}

export function dayFrom(cal: Calendar, n: number): FullDay {
  let y = Math.floor(n / (plainYear(cal) + (cal.leap ? 1 / cal.leap.every : 0))) + 1;
  while (before(cal, y) > n) y--;
  while (before(cal, y + 1) <= n) y++;
  let rest = n - before(cal, y);
  let m = 1;
  while (rest >= daysIn(cal, y, m)) rest -= daysIn(cal, y, m++);
  return { y, m, d: rest + 1 };
}

export const addDays = (cal: Calendar, day: FullDay, by: number) => dayFrom(cal, dayNumber(cal, day) + by);
export const weekday = (cal: Calendar, n: number) => (cal.weekdays.length ? (((n + cal.startsOn) % cal.weekdays.length) + cal.weekdays.length) % cal.weekdays.length : 0);

export const PHASES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
const quarter = (moon: Moon, n: number) => Math.floor(((n - moon.anchor) / moon.cycle) * 4 + 1e-9);
const mod = (n: number, by: number) => ((n % by) + by) % by;

/** The moon on a day: its phase (0–7, see PHASES), and whether a new, full or half moon falls on that very day. */
export function moonOn(moon: Moon, n: number): { phase: number; turns: boolean } {
  const q = quarter(moon, n);
  const turns = q !== quarter(moon, n - 1);
  return { phase: mod(q, 4) * 2 + (turns ? 0 : 1), turns };
}

/** Reads "12 Thaw 1884", "Thaw 12, 1884 AE", "the 3rd of Thaw, 1884", "Thaw 1884", "1884-01-12" or "1884". */
export function parseDay(cal: Calendar, written: string | null | undefined): Day | null {
  let s = fold(written ?? '').trim();
  if (!s) return null;
  const count = cal.months.length;
  const fit = (y: number, m: number, d: number | null): Day | null => (m >= 1 && m <= count && (d === null || (d >= 1 && d <= cal.months[m - 1].days + (cal.leap?.month === m ? 1 : 0))) ? { y, m, d } : null);
  const iso = /^(-?\d+)-(\d{1,2})-(\d{1,3})$/.exec(s);
  if (iso) return fit(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const bc = /\b(bc|bce|b\.c\.|be|before)\b/.test(s) ? -1 : 1;
  // Longest names first, so "Late Thaw" isn't read as "Thaw".
  const word = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${fold(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u');
  const month = cal.months.map((m, i) => ({ i, at: word(m.name).exec(s) })).filter((x) => x.at).sort((a, b) => b.at![0].length - a.at![0].length)[0];
  s = s.replace(/(\d),(?=\d{3}\b)/g, '$1');
  const nums = (t: string) => (t.match(/(?<![\p{L}\d])-?\d+(?=(?:st|nd|rd|th)?(?![\p{L}\d]))/gu) ?? []).map(Number);
  if (!month) {
    const [y] = nums(s);
    return y === undefined ? null : { y: y > 0 ? y * bc : y, m: null, d: null };
  }
  const [head, ...tail] = s.split(month.at![0]);
  const [a, b] = [nums(head), nums(tail.join(' '))];
  const m = month.i + 1;
  const year = (y: number | undefined) => (y === undefined ? NaN : y > 0 ? y * bc : y);
  if (a.length) return fit(year(b[0]), m, a[a.length - 1]);
  if (b.length > 1) return fit(year(b[1]), m, b[0]);
  if (b.length) return b[0] > cal.months[m - 1].days || b[0] < 1 ? fit(year(b[0]), m, null) : fit(NaN, m, b[0]);
  return fit(NaN, m, null);
}

export const full = (day: Day | null): FullDay | null => (day?.m && day.d && Number.isFinite(day.y) ? { y: day.y, m: day.m, d: day.d } : null);

export function formatDay(cal: Calendar, { y, m, d }: Day, opts: { year?: boolean } = {}): string {
  const year = opts.year === false || !Number.isFinite(y) ? '' : `${y}${cal.era ? ` ${cal.era}` : ''}`;
  return [d && m ? String(d) : '', m ? cal.months[m - 1].name : '', year].filter(Boolean).join(' ');
}

/** The campaign's calendar note: the first one that isn't archived. */
export const calendarNote = (notes: NoteMeta[]): (NoteMeta & { calendar: Calendar }) | null =>
  (notes.find((n) => n.calendar && !isArchived(n.path)) as (NoteMeta & { calendar: Calendar }) | undefined) ?? null;

export interface DayItem {
  n: number;
  day: FullDay;
  name: string;
  kind: 'holiday' | 'event' | 'note' | 'session';
  /** Its article: a path for notes, a link target for the calendar's own entries. */
  path: string | null;
  link: string | null;
  gm: boolean;
  entry: CalendarEntry | null;
}

/** Everything that falls between two days (both included), in order. */
export function itemsBetween(cal: Calendar, notes: NoteMeta[], from: number, to: number, opts: { player?: boolean } = {}): DayItem[] {
  const out: DayItem[] = [];
  const years = [dayFrom(cal, from).y, dayFrom(cal, to).y];
  for (const e of cal.entries) {
    if (opts.player && e.gm) continue;
    for (let y = e.y ?? years[0]; y <= (e.y ?? years[1]); y++) {
      const day = { y, m: e.m, d: Math.min(e.d, daysIn(cal, y, e.m)) };
      const n = dayNumber(cal, day);
      if (n >= from && n <= to) out.push({ n, day, name: e.name, kind: e.y === null ? 'holiday' : 'event', path: null, link: e.link, gm: e.gm, entry: e });
    }
  }
  for (const note of notes) {
    if (!note.day?.m || !note.day.d) continue;
    const day = { y: note.day.y, m: note.day.m, d: note.day.d };
    const n = dayNumber(cal, day);
    if (n >= from && n <= to) out.push({ n, day, name: note.title, kind: note.type === 'session' || note.type === 'session-prep' ? 'session' : 'note', path: note.path, link: null, gm: false, entry: null });
  }
  const order = { holiday: 0, event: 1, session: 2, note: 3 };
  return out.sort((a, b) => a.n - b.n || order[a.kind] - order[b.kind] || a.name.localeCompare(b.name));
}

/** The day a note is set on, by this calendar. */
export function noteDay(cal: Calendar, data: Frontmatter, type: string | null): Day | null {
  const own = parseDay(cal, text(data.world_date));
  // A session's own `date` is when it was played.
  const day = own ?? (type === 'session' ? null : parseDay(cal, text(data.date)));
  if (!day?.m) return null;
  if (!Number.isFinite(day.y)) day.y = Number(text(data.year) || NaN);
  return Number.isFinite(day.y) ? day : null;
}

// ---- Changing the note ------------------------------------------------------

export const setToday = (raw: string, cal: Calendar, day: FullDay) => editFrontmatter(raw, (doc) => doc.set('today', formatDay(cal, day)));

/** Moves the current day on (or back), from the day the note has now. */
export function moveOn(raw: string, by: number): string {
  const cal = readCalendar(splitFrontmatter(raw).data);
  return cal ? setToday(raw, cal, addDays(cal, cal.today ?? { y: 1, m: 1, d: 1 }, by)) : raw;
}

/** Adds a day to remember: every year, or once. */
export function addEntry(raw: string, cal: Calendar, e: { name: string; day: FullDay; yearly: boolean; gm: boolean }): string {
  return editFrontmatter(raw, (doc) => {
    const key = e.yearly ? 'holidays' : 'events';
    if (!YAML.isSeq(doc.get(key))) doc.set(key, doc.createNode([]));
    const seq = doc.get(key) as YAML.YAMLSeq;
    seq.flow = false;
    const item = doc.createNode({ name: e.name, date: formatDay(cal, e.day, { year: !e.yearly }), ...(e.gm ? { gm: true } : {}) }) as YAML.YAMLMap;
    item.flow = true;
    seq.add(item);
  });
}

export const removeEntry = (raw: string, e: Pick<CalendarEntry, 'y' | 'src'>) => editFrontmatter(raw, (doc) => doc.deleteIn([e.y === null ? 'holidays' : 'events', e.src]));

export interface CalendarSetup {
  months: { name: string; days: number }[];
  weekdays: string[];
  /** Today, and the weekday it is. */
  today: FullDay;
  todayIs: string | null;
  era: string;
  leapEvery: number | null;
  leapMonth: number;
  moons: { name: string; cycle: number; new: string }[];
}

/** Writes a calendar's shape into a note, leaving its holidays and events. */
export function writeCalendar(raw: string, s: CalendarSetup): string {
  return editFrontmatter(raw, (doc) => {
    const put = (key: string, value: unknown, flowItems = false) => {
      const empty = value === null || value === '' || (Array.isArray(value) && !value.length);
      if (empty) return void doc.delete(key);
      const node = doc.createNode(value);
      if (flowItems && YAML.isSeq(node)) node.items.forEach((i) => YAML.isMap(i) && (i.flow = true));
      if (key === 'weekdays' || key === 'leap') (node as YAML.YAMLSeq | YAML.YAMLMap).flow = true;
      doc.set(key, node);
    };
    doc.set('type', 'calendar');
    put('era', s.era);
    put('months', s.months.map((m) => ({ [m.name]: m.days })));
    put('leap', s.leapEvery ? { every: s.leapEvery, month: s.months[s.leapMonth - 1]?.name } : null);
    put('weekdays', s.weekdays);
    const cal = readCalendar({ months: s.months, era: s.era, weekdays: s.weekdays, leap: s.leapEvery ? { every: s.leapEvery, month: s.leapMonth } : null })!;
    const today = { ...s.today, d: Math.min(s.today.d, daysIn(cal, s.today.y, s.today.m)) };
    const want = s.todayIs ? s.weekdays.indexOf(s.todayIs) : -1;
    put('starts_on', want < 0 ? null : s.weekdays[mod(want - dayNumber(cal, today), s.weekdays.length)]);
    put('moons', s.moons.map((m) => ({ name: m.name, cycle: m.cycle, ...(m.new ? { new: m.new } : {}) })), true);
    put('today', formatDay(cal, today));
  });
}
