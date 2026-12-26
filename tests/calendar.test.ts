import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addEntry, dayFrom, dayNumber, formatDay, itemsBetween, moonOn, noteDay, parseDay, readCalendar, removeEntry, setToday, weekday, writeCalendar } from '../shared/calendar';
import { renderCalendar } from '../shared/calendarView';
import { splitFrontmatter } from '../shared/markdown';
import type { NoteMeta } from '../shared/types';

const RAW = `---
type: calendar
today: 12 Thaw 1884
era: AE
months:
  - Thaw: 30
  - Late Thaw: 31
  - {name: Harvest, days: 28}
weekdays: [Moonday, Fireday, Restday]
starts_on: Fireday
leap: { every: 4, month: Harvest }
moons:
  - { name: Vela, cycle: 28, new: 1 Thaw 1884 }
holidays:
  - { name: Midwinter Fair, date: 20 Thaw } # everyone comes
events:
  - { name: "[[The Duke]] arrives", date: 14 Thaw 1884, gm: true }
  - { name: The bridge falls, date: 3 Harvest 1884 }
---
Body
`;
const cal = readCalendar(splitFrontmatter(RAW).data)!;

test('days count on through months, years and leap years', () => {
  assert.equal(dayNumber(cal, { y: 1, m: 1, d: 1 }), 0);
  for (const n of [-200, -1, 0, 88, 89, 90, 355, 356, 357, 358, 1500, 167_000]) assert.equal(dayNumber(cal, dayFrom(cal, n)), n);
  assert.deepEqual(addDays(cal, { y: 4, m: 3, d: 28 }, 1), { y: 4, m: 3, d: 29 });
  assert.deepEqual(addDays(cal, { y: 5, m: 3, d: 28 }, 1), { y: 6, m: 1, d: 1 });
  assert.equal(cal.weekdays[weekday(cal, 0)], 'Fireday');
  assert.equal(cal.weekdays[weekday(cal, 2)], 'Moonday');
});

test('dates are read the ways people write them', () => {
  const day = { y: 1884, m: 1, d: 12 };
  for (const s of ['12 Thaw 1884', '12 thaw, 1884 AE', 'Thaw 12, 1884', 'the 12th of Thaw 1884', 'Restday, 12 Thaw 1884', '1884-01-12']) assert.deepEqual(parseDay(cal, s), day, s);
  assert.deepEqual(parseDay(cal, '3 Late Thaw 1,884'), { y: 1884, m: 2, d: 3 });
  assert.deepEqual(parseDay(cal, 'Thaw 1884'), { y: 1884, m: 1, d: null });
  assert.deepEqual(parseDay(cal, 'Spring, 1884 AE'), { y: 1884, m: null, d: null });
  assert.equal(parseDay(cal, '45 Thaw 1884'), null);
  assert.equal(formatDay(cal, day), '12 Thaw 1884 AE');
  assert.deepEqual(parseDay(cal, formatDay(cal, day)), day);
});

test('a session has its own in-world date; other notes use theirs', () => {
  assert.equal(noteDay(cal, { date: '2025-01-12' }, 'session'), null);
  assert.deepEqual(noteDay(cal, { date: '2025-01-12', world_date: '9 Thaw 1884' }, 'session'), { y: 1884, m: 1, d: 9 });
  assert.deepEqual(noteDay(cal, { date: '9 Thaw', year: 1200 }, 'event'), { y: 1200, m: 1, d: 9 });
  assert.equal(noteDay(cal, { date: '1884' }, 'event'), null);
});

test('moons turn on their days', () => {
  const n = dayNumber(cal, { y: 1884, m: 1, d: 1 });
  assert.deepEqual(moonOn(cal.moons[0], n), { phase: 0, turns: true });
  assert.deepEqual(moonOn(cal.moons[0], n + 1), { phase: 1, turns: false });
  assert.deepEqual(moonOn(cal.moons[0], n + 14), { phase: 4, turns: true });
  assert.deepEqual(moonOn(cal.moons[0], n - 7), { phase: 6, turns: true });
});

test('what falls between two days, without the GM’s reminders for players', () => {
  const from = dayNumber(cal, cal.today!);
  const note = { path: 'Ann.md', title: 'Ann is born', type: 'event', day: { y: 1884, m: 1, d: 13 } } as unknown as NoteMeta;
  assert.deepEqual(itemsBetween(cal, [note], from + 1, from + 10).map((i) => i.name), ['Ann is born', 'The Duke arrives', 'Midwinter Fair']);
  assert.deepEqual(itemsBetween(cal, [note], from + 1, from + 10, { player: true }).map((i) => i.name), ['Ann is born', 'Midwinter Fair']);
  const ctx = { notes: [note], noteHref: () => null, lookup: () => null };
  assert.ok(!renderCalendar(cal, ctx, { player: true }).includes('Duke'));
  assert.ok(renderCalendar(cal, ctx, { player: false }).includes('Duke'));
});

test('changes keep the rest of the note', () => {
  const next = setToday(RAW, cal, { y: 1884, m: 1, d: 13 });
  assert.equal(next, RAW.replace('today: 12 Thaw 1884', 'today: 13 Thaw 1884 AE').replace(/\{ /g, '{').replace(/ \}/g, '}'));
  const added = addEntry(RAW, cal, { name: 'Rent is due', day: { y: 1884, m: 1, d: 30 }, yearly: false, gm: true });
  assert.match(added, /- \{ ?name: Rent is due, date: 30 Thaw 1884 AE, gm: true ?\}/);
  assert.match(added, /# everyone comes/);
  const e = readCalendar(splitFrontmatter(added).data)!.entries.find((x) => x.name === 'Rent is due')!;
  assert.equal(removeEntry(added, e).includes('Rent'), false);
});

test('a new calendar is written from the form, with the right weekday', () => {
  const raw = writeCalendar('Hello', { months: [{ name: 'One', days: 30 }, { name: 'Two', days: 31 }], weekdays: ['A', 'B', 'C', 'D'], today: { y: 700, m: 2, d: 5 }, todayIs: 'C', era: '', leapEvery: 4, leapMonth: 2, moons: [{ name: 'Moon', cycle: 28.5, new: '1 Two 700' }] });
  const c = readCalendar(splitFrontmatter(raw).data)!;
  assert.equal(c.weekdays[weekday(c, dayNumber(c, c.today!))], 'C');
  assert.deepEqual(c.leap, { every: 4, month: 2 });
  assert.equal(c.moons[0].cycle, 28.5);
  assert.ok(raw.endsWith('---\nHello'));
});
