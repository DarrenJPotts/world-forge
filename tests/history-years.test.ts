import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseChronology } from '../shared/chronology';
import { addSpan, addToChronology, lanesOf, readSpan, renderRows, renderYear, setSpans, spanLine, spanText, yearIn, yearScale } from '../shared/history';
import { timelineData, type PageContext } from '../shared/layout';
import { relationIndex } from '../shared/relations';
import { createResolver } from '../shared/resolver';
import { Vault } from '../server/vault';

async function world(files: Record<string, string>, player = false) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'wf-years-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), text);
    }
    const all = (await new Vault(root, { watch: false }).index()).notes;
    const notes = player ? all.filter((n) => n.publish) : all;
    const resolver = createResolver(notes, []);
    const byPath = new Map(notes.map((n) => [n.path, n]));
    const ctx = {
      notes,
      relations: relationIndex(notes, { player, visible: (p) => byPath.has(p) }),
      lookup: (t: string) => byPath.get(resolver.note(t) ?? '') ?? null,
      noteHref: (p: string) => (byPath.has(p) ? `#/${p}` : null),
    } as unknown as PageContext;
    return { notes, ctx, data: timelineData(notes, { player }) };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('a name and its years are read however they are written', () => {
  const y = (s: string) => { const r = readSpan(s); return [r.who, r.from, r.to]; };
  assert.deepEqual(y('[[Orla]] (1180–1204)'), ['[[Orla]]', 1180, 1204]);
  assert.deepEqual(y('[[Orla]] (1,180 - 1,204)'), ['[[Orla]]', 1180, 1204]);
  assert.deepEqual(y('Orla (1204–)'), ['Orla', 1204, null]);
  assert.deepEqual(y('Orla (since 1204)'), ['Orla', 1204, null]);
  assert.deepEqual(y('Orla (–1180)'), ['Orla', null, 1180]);
  assert.deepEqual(y('Orla (until 1180)'), ['Orla', null, 1180]);
  assert.deepEqual(y('Orla (1190)'), ['Orla', 1190, 1190]);
  assert.deepEqual(y('Orla (-40 – -12)'), ['Orla', -40, -12]);
  assert.deepEqual(y('Orla (the Elder)'), ['Orla (the Elder)', null, null]);
  for (const s of ['[[Orla]] (1180–1204)', 'Orla (1204–)', 'Orla (–1180)', 'Orla (1190)', 'Orla', 'Orla (-40–-12)']) assert.equal(spanLine(readSpan(s)), s);
  assert.equal(spanText({ from: 1204, to: null }), 'from 1204');
  assert.deepEqual([yearIn(1180), yearIn('12 March 1884'), yearIn('about 40 BC'), yearIn('long ago'), yearIn('1,204 AE')], [1180, 1884, -40, null, 1204]);
});

test('who ruled is written down in order, and only the present ruler leads', async () => {
  let raw = '---\ntype: settlement\n---\nA town.';
  raw = addSpan(raw, 'rulers', { who: '[[Bram]]', from: 1204, to: null });
  raw = addSpan(raw, 'rulers', { who: '[[Orla]]', from: 1180, to: 1204 });
  assert.match(raw, /rulers:\n {2}- "\[\[Orla\]\] \(1180–1204\)"\n {2}- "\[\[Bram\]\] \(1204–\)"/);
  assert.doesNotMatch(setSpans(raw, 'rulers', () => []), /rulers/);
  const { notes } = await world({ 'Marrowgate.md': raw, 'Orla.md': '---\ntype: character\nborn: 1150\ndied: 1204\n---\n', 'Bram.md': '---\ntype: character\n---\n' });
  const town = notes.find((n) => n.title === 'Marrowgate')!;
  assert.deepEqual(town.spans!.map((s) => [s.who, s.path, s.from, s.to]), [['Orla', 'Orla.md', 1180, 1204], ['Bram', 'Bram.md', 1204, null]]);
  assert.deepEqual(town.relations!.map((r) => [r.kind, r.path]), [['leader', 'Bram.md']]);
  assert.deepEqual(notes.find((n) => n.title === 'Orla')!.life, { from: 1150, to: 1204 });
});

const FILES = {
  'House Harrow.md': '---\ntype: house\npublish: true\nmembers: ["[[Isbet]]"]\nfounded: 1100\ncolor: "#334455"\n---\n',
  'Lamplighters.md': '---\ntype: guild\npublish: true\n---\n',
  'Quiet Order.md': '---\ntype: order\npublish: true\n---\n',
  'Isbet.md': '---\ntype: character\npublish: true\nborn: 1150\n---\n',
  'Siege.md': '---\ntype: event\npublish: true\nyear: 1190\n---\n[[Isbet]] held the gate.\n\n## GM Notes\n\nThe [[Lamplighters]] opened it.\n',
  'Fire.md': '---\ntype: event\npublish: true\nyear: 1201\n---\nNobody knows who.\n',
  'Annals.md': '---\npublish: true\n---\n# Old days\n\n## Year 1100\n\n**The Lamplighters are founded**\n\n**A Harrow is crowned**\n\n## Year 1150\n\n**A birth**\n[[House Harrow|The Harrows]] rejoice.\n\n## Year 1160\n\n**Rain**\n',
  'Marrowgate.md': '---\ntype: settlement\npublish: true\nheld_by: ["[[House Harrow]] (1150–1190)"]\ngm_rulers: ["[[Lamplighters]] (1190–)"]\n---\n',
};

test('each faction has its row: what links to it, what its people did, and what names it', async () => {
  const gm = await world(FILES);
  const rows = lanesOf(gm.data, gm.ctx, false);
  const of = (l: typeof rows) => Object.fromEntries(l.factions.map((x) => [x.note.title, x.events.map((e) => e.title)]));
  assert.deepEqual(of(rows), { 'House Harrow': ['A Harrow is crowned', 'A birth', 'Siege'], Lamplighters: ['The Lamplighters are founded', 'Siege'] });
  assert.deepEqual(rows.rest.map((e) => e.title), ['Rain', 'Fire']);
  assert.deepEqual(rows.lands.map((l) => l.spans.map((s) => s.who)), [['House Harrow', 'Lamplighters']]);
  // Players aren't told who opened the gate, or who has held the town since.
  const seen = await world(FILES, true);
  const theirs = lanesOf(seen.data, seen.ctx, true);
  assert.deepEqual(of(theirs), { 'House Harrow': ['A Harrow is crowned', 'A birth', 'Siege'], Lamplighters: ['The Lamplighters are founded'] });
  assert.deepEqual(theirs.lands.map((l) => l.spans.map((s) => s.who)), [['House Harrow']]);
  assert.match(renderRows(gm.data, gm.ctx, false), /background:#334455/);
  const year = renderYear(seen.data, seen.ctx, true);
  assert.doesNotMatch(year, /GM|1190 –|from 1190/);
  assert.match(year, /data-from="1150" data-to="1190"[^]*held by[^]*House Harrow/);
  assert.match(renderYear(gm.data, gm.ctx, false), /from 1190/);
});

test('busy years get room on the scale, and time never runs backwards', () => {
  const s = yearScale([-1000, 1180, 1181, 1182, 1183]);
  assert.equal(s.at(-1000), 0);
  assert.equal(s.at(1183), s.width);
  assert.ok(s.at(1181) - s.at(1180) > 100);
  for (let y = -1000, last = -1; y <= 1183; y++) (assert.ok(s.at(y) >= last), (last = s.at(y)));
  assert.equal(yearScale([5]).at(5), 0);
});

test('an event is written into a history under its year', () => {
  const raw = '---\r\ntitle: Annals\r\n---\r\n# Old days\r\n\r\n## Year 590\r\n\r\n**Rain**\r\n\r\n---\r\n\r\n# New days\r\n\r\n## Year 1,200\r\n\r\n**Sun**\r\nWarm.\r\n';
  const add = (e: Parameters<typeof addToChronology>[1], to = raw) => addToChronology(to, e);
  const same = add({ title: 'Flood', year: 590, text: 'Wet\nfeet.' });
  assert.match(same, /\*\*Rain\*\*\r\n\r\n\*\*Flood\*\*\r\nWet feet\.\r\n\r\n---\r\n\r\n# New days/);
  // A new year stays in the age of the year before it.
  assert.match(add({ title: 'Frost', year: 700 }), /\*\*Rain\*\*\r\n\r\n## Year 700\r\n\r\n\*\*Frost\*\*\r\n\r\n---\r\n\r\n# New days/);
  assert.match(add({ title: 'Dawn', year: 10 }), /# Old days\r\n\r\n## Year 10\r\n\r\n\*\*Dawn\*\*\r\n\r\n## Year 590/);
  const war = add({ title: 'War', year: 1250, endYear: 1260 });
  assert.match(war, /Warm\.\r\n\r\n## Year 1,250 – 1,260\r\n\r\n\*\*War\*\*\r\n$/);
  assert.ok(!/[^\r]\n/.test(war));
  const read = parseChronology(add({ title: 'Frost', year: 700, text: '([[House Harrow]])' }))!;
  assert.deepEqual(read.events.map((e) => [e.year, e.title]), [[590, 'Rain'], [700, 'Frost'], [1200, 'Sun']]);
  assert.deepEqual(read.events[1].links, ['House Harrow']);
  assert.match(add({ title: 'First', year: 3 }, 'Nothing yet.\n'), /Nothing yet\.\n\n## Year 3\n\n\*\*First\*\*\n/);
});
