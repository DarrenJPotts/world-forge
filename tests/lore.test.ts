import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { IDEAS, someIdeas } from '../shared/ideas';
import { lifeOf, listRows, listText, LORE_FORMS, LORE_TYPES, knowsLine, readKnows, renderLife, rumoursIn, tiesOf } from '../shared/lore';
import { readParts, writeParts } from '../shared/makers';
import { splitFrontmatter } from '../shared/markdown';
import { NAME_STYLES, namesFromWords, namesLike, readNameBook, setNames, setWords, suggestNames } from '../shared/names';
import { extractRelations } from '../shared/relations';
import { fromWorld, isPlain, numbered, readTable, withRows, writeTable } from '../shared/tables';
import { BUILTIN_TEMPLATES } from '../shared/templates';
import type { NoteMeta } from '../shared/types';
import { Vault } from '../server/vault';

/** The same "random" numbers every time. */
const seeded = (n = 7) => () => (n = (n * 16807) % 2147483647) / 2147483647;

test('new names sound like the examples, and are never one of them', () => {
  for (const s of NAME_STYLES) {
    for (const kind of ['people', 'families', 'places'] as const) {
      const made = namesLike(s[kind], 12, seeded(), ['Orla']);
      assert.ok(made.length >= 6, `${s.name}, ${kind}: ${made.join(', ')}`);
      const known = s[kind].map((n) => n.toLowerCase());
      for (const n of made) assert.ok(!known.includes(n.toLowerCase()) && n.length > 2 && /\p{Lu}/u.test(n), n);
      assert.equal(new Set(made).size, made.length);
    }
  }
  assert.deepEqual(namesLike([], 5), []);
  assert.ok(namesLike(NAME_STYLES.find((s) => s.id === 'gothic')!.families, 6, seeded()).every((n) => n.startsWith('von ')));
});

test('a culture’s names and a language’s words are read from their notes and written back', () => {
  let raw = '---\r\ntype: culture\r\n---\r\n\r\nHill folk.\r\n\r\n## GM Notes\r\n\r\nSecret\r\n';
  raw = setNames(raw, 'people', ['Orla', ' Bram ', '']);
  raw = setNames(raw, 'places', ['Thornwick']);
  raw = setNames(raw, 'people', ['Orla', 'Bram', 'Isbet']);
  assert.match(raw, /## Names\r\n\r\n\*\*People:\*\* Orla, Bram, Isbet\r\n\r\n\*\*Places:\*\* Thornwick\r\n\r\n## GM Notes/);
  assert.deepEqual(readNameBook(splitFrontmatter(raw).body), { people: ['Orla', 'Bram', 'Isbet'], families: [], places: ['Thornwick'], words: [] });
  assert.equal(readNameBook('Nothing here'), undefined);

  const text = setWords('Spoken in the hills.', [['var', 'red'], ['holt', 'wood, forest'], ['', '']]);
  assert.deepEqual(readNameBook(`## Words\n\n${text}`)!.words, [['var', 'red'], ['holt', 'wood, forest']]);
  assert.match(text, /^Spoken in the hills\.\n\n\| Word/);
  assert.equal(setWords(text, []).trim(), 'Spoken in the hills.');
  const made = namesFromWords([['var', 'red'], ['holt', 'wood, forest']], 5, seeded());
  assert.deepEqual(made.map((m) => `${m.name}: ${m.meaning}`).sort(), ['Holtvar: wood red', 'Varholt: red wood']);
  assert.ok(suggestNames({ people: [], families: [], places: [], words: [['var', 'red'], ['holt', 'wood'], ['mere', 'lake']] }, 'places', 4, seeded()).some((n) => n.meaning));
});

test('a list section is edited line by line, and other writing is left alone', () => {
  assert.deepEqual(listRows('- One\n- **Two**: three\n'), ['One', '**Two**: three']);
  assert.deepEqual(listRows('%% What people say %%'), []);
  assert.equal(listRows('Some words\n- One'), null);
  assert.equal(listRows('- One\n  - Under it'), null);
  assert.equal(listText(['One', 'Two\nthree', '']), '- One\n- Two three\n-');
  assert.deepEqual(rumoursIn('## Shops\n- A\n\n## GM: Rumours\n\n- The well sings\n- [[Orla]] lies\n\n## GM Notes\n- no\n'), ['The well sings', '[[Orla]] lies']);
});

test('whom someone knows is kept as relations', () => {
  const { data } = splitFrontmatter('---\nrelations:\n  - "[[Bran]] (Rival)"\n  - { link: "[[Orla]]", type: Old friend }\n  - "[[Wick]]"\n---\n');
  const knows = readKnows(data);
  assert.deepEqual(knows, [{ who: '[[Bran]]', how: 'Rival' }, { who: '[[Orla]]', how: 'Old friend' }, { who: '[[Wick]]', how: '' }]);
  const again = extractRelations({ relations: knows.map(knowsLine) });
  assert.deepEqual(again.map((r) => [r.kind, r.target]), extractRelations(data).map((r) => [r.kind, r.target]));
});

test('every kind has a form and a template with the same fields, and new notes come back unchanged', () => {
  for (const [maker, types] of Object.entries(LORE_TYPES)) {
    for (const type of types) {
      const form = LORE_FORMS[type];
      const raw = BUILTIN_TEMPLATES.find((t) => t.id === type)!.content;
      assert.ok(form, type);
      assert.ok(form.gm.every((f) => f.key.startsWith('gm_')), type);
      assert.equal(writeParts(raw, readParts(raw, maker as 'person')), raw);
    }
  }
  for (const [kind, list] of Object.entries(IDEAS)) assert.equal(new Set(list).size, list.length, kind);
  const used = [IDEAS.want[0]];
  assert.ok(!someIdeas('want', 99, used).includes(used[0]));
});

test('a table is read, numbered and written back in its place', () => {
  const raw = 'Ask around.\n\n| d6 | Rumour |\n| --- | --- |\n| 1-3 | The well sings |\n| 4-6 | [[Orla\\|She]] lies |\n\nMore.\n';
  const t = readTable(raw)!;
  assert.deepEqual(t, { die: 'd6', head: 'Rumour', rows: [{ roll: '1-3', text: 'The well sings' }, { roll: '4-6', text: '[[Orla|She]] lies' }] });
  assert.equal(isPlain(t), true);
  assert.equal(writeTable(raw, t), raw);
  const more = withRows(t, [...t.rows, { roll: '', text: 'New' }, { roll: '', text: 'Newer' }, { roll: '', text: 'Newest' }]);
  assert.deepEqual([more.die, more.rows.map((r) => r.roll)], ['d6', ['1–2', '3', '4', '5', '6']]);
  assert.match(writeTable(raw, more), /^Ask around\.\n\n\| d6 \| Rumour \|\n.*\n(\|.*\|\n){5}\nMore\.\n$/);
  // Numbers somebody chose stay as they are.
  const own = { ...t, die: '2d6', rows: [{ roll: '2-11', text: 'a' }, { roll: '12', text: 'b' }] };
  assert.equal(isPlain(own), false);
  assert.deepEqual(withRows(own, [...own.rows, { roll: '', text: 'c' }]).rows.map((r) => r.roll), ['2-11', '12', '']);
  assert.deepEqual(numbered(Array.from({ length: 7 }, () => ({ roll: '', text: '' }))).map((r) => r.roll), ['1–2', '3', '4', '5', '6', '7', '8']);
  assert.match(writeTable('---\ntype: table\n---\n\n## GM Notes\n\nx\n', { die: 'd4', head: '', rows: [] }), /\| d4 \| Result \|\n\| --- \| --- \|\n\n## GM Notes/);
});

test('a town’s page says who lives there and what they believe, without telling players more than they may see', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'wf-lore-'));
  const put = async (name: string, fields: string[], body = '') => writeFile(path.join(root, name), `---\npublish: true\n${fields.join('\n')}\n---\n${body}`);
  try {
    await mkdir(path.join(root, 'People'));
    await put('Marrowgate.md', ['type: settlement', 'religions: ["[[The Quiet Flame]]"]'], '\n## GM: Rumours\n\n- The well sings\n');
    await put('The Drowned Bell.md', ['type: building', 'location: "[[Marrowgate]]"']);
    await put('The Quiet Flame.md', ['type: religion']);
    await put('The Tide.md', ['type: religion', 'headquarters: "[[Marrowgate]]"']);
    await put('Hillfolk.md', ['type: culture', 'languages: ["[[Hill Speech]]"]'], '\n## Names\n\n**People:** Orla, Bram\n');
    await put('Hill Speech.md', ['type: language']);
    await put('People/Orla.md', ['type: character', 'location: Marrowgate', 'culture: "[[Hillfolk]]"', 'religion: "[[The Tide]]"']);
    await put('People/Bram.md', ['type: character', 'location: "[[The Drowned Bell]]"', 'culture: "[[Hillfolk]]"', 'gm_religion: "[[The Tide]]"']);
    await put('People/Old Wick.md', ['type: character', 'status: Dead', 'location: "[[Marrowgate]]"', 'culture: "[[Hillfolk]]"']);
    const { notes } = await new Vault(root, { watch: false }).index();
    const by = (t: string) => notes.find((n) => n.title === t)!;
    const say = (n: NoteMeta, player = false, list = notes) => lifeOf(n, list, player).map((r) => `${r.label}: ${r.items.map((i) => `${notes.find((x) => x.path === i.path)!.title}${i.note ? ` (${i.note})` : ''}`).join(', ')}`);
    assert.deepEqual(say(by('Marrowgate')), ['Who lives here: Bram (The Drowned Bell), Orla', 'Cultures: Hillfolk (2 of them)', 'What they believe: The Quiet Flame, The Tide (2 of them)', 'Places here: The Drowned Bell']);
    // Bram's faith is the game master's to know.
    assert.ok(say(by('Marrowgate'), true).includes('What they believe: The Quiet Flame, The Tide (one of them)'));
    assert.deepEqual(say(by('Hillfolk')), ['Its people: Bram, Orla', 'What they believe: The Tide (2 of them)', 'Languages: Hill Speech', 'The dead: Old Wick']);
    assert.deepEqual(say(by('Hill Speech')), ['Cultures: Hillfolk']);
    assert.deepEqual(say(by('The Tide'), true), ['Who follows it: Orla']);
    // Someone the viewer may not see is not named.
    const seen = notes.filter((n) => n.title !== 'Orla');
    assert.ok(!renderLife(by('Marrowgate'), seen, (p) => p, true).includes('Orla'));
    assert.deepEqual(by('Marrowgate').rumours, ['The well sings']);
    assert.deepEqual(by('Hillfolk').names!.people, ['Orla', 'Bram']);
    assert.deepEqual(fromWorld('rumours', notes), ['The well sings ([[Marrowgate]])']);
    assert.deepEqual(fromWorld('people', notes), ['[[Bram]]', '[[Orla]]']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('an event’s location is where it happened, not where it lives', () => {
  const ties = tiesOf({ location: '[[Harrow]]', gm_region: '[[North]]' }, 'event', (t) => `${t}.md`);
  assert.deepEqual(ties, [{ kind: 'happened', path: 'Harrow.md' }, { kind: 'within', path: 'North.md', gm: true }]);
});
