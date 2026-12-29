import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error The add-on is plain JavaScript, as Foundry loads it.
import { importSheets, readFile } from '../foundry/worldforge-codex/scripts/import.js';
// @ts-expect-error As above.
import { groupsOf, only, survey } from '../foundry/worldforge-codex/scripts/plan.js';
import { codexLink, codexPicture, pictureName, type CodexFile, type CodexSheet } from '../shared/foundryCodex';
import { fakeCodex } from './fakeFoundry';

type Row = { key: string; name: string; state: string; parts: string[]; mine: string[]; sheet: string | null; like: string | null };
const sheet = (key: string, kind: CodexSheet['kind'], more: Partial<CodexSheet> = {}): CodexSheet => ({ key, kind, name: key.replace('.md', ''), visible: true, info: `<p>${key}</p>`, notes: '', image: null, links: [], ...more });
const load = (sheets: CodexSheet[], pictures: Record<string, string> = {}) => readFile(JSON.stringify({ format: 'worldforge-codex', version: 1, name: 'T', sheets, pictures } satisfies CodexFile));
const shut = { share: false, replace: false };
const states = (rows: Row[]) => Object.fromEntries(rows.map((r) => [r.name, r.state]));
const png = 'data:image/png;base64,iVBORw0KGgo=';
const other = 'data:image/png;base64,iVBORw0KGgoAAAA=';

test('the overview says what is new, and only new ones players can read are ticked', async () => {
  const w = fakeCodex();
  await importSheets(load([sheet('Bram.md', 'npc')]), shut);
  const file = load([sheet('Orla.md', 'npc'), sheet('Bram.md', 'npc'), sheet('Den.md', 'location', { visible: false })]);
  const rows = survey(file, shut) as Row[];
  assert.deepEqual(states(rows), { Orla: 'new', Bram: 'same', Den: 'new' });
  const groups = groupsOf(rows) as { id: string; on: boolean | null; rows: Row[] }[];
  assert.deepEqual(groups.map((g) => [g.id, g.on, g.rows.map((r) => r.name)]), [['open', true, ['Orla']], ['hidden', false, ['Den']], ['rest', null, ['Bram']]]);
  assert.equal(w.journal.length, 1, 'looking makes nothing');
  await w.game.campaignCodex.createNPCJournal(null, 'Orla');
  assert.deepEqual((survey(file, shut) as Row[])[0].parts, ['text'], 'the same name is no change');
});

test('only the chosen sheets and their pictures are imported', async () => {
  const w = fakeCodex();
  const [a, b] = [pictureName(png)!, pictureName(other)!];
  const file = load([sheet('Orla.md', 'npc', { image: a, info: `<p>Of ${codexLink('Vale.md', 'the vale')}.</p>` }), sheet('Vale.md', 'region', { info: `<img src="${codexPicture(b)}" alt="">` })], { [a]: png, [b]: other });
  const r = await importSheets(only(file, survey(file, shut), new Set(['Orla.md'])), shut);
  assert.deepEqual([r.made, w.journal.map((j) => j.name), w.stored.size, w.text('Orla')], [1, ['Orla'], 1, '<p>Of the vale.</p>']);

  // The rest can follow later. Then the first has a link to gain, and the overview says so.
  await importSheets(only(file, survey(file, shut), new Set(['Vale.md'])), shut);
  const rows = survey(file, shut) as Row[];
  assert.deepEqual(rows.map((x) => [x.name, x.state, x.parts]), [['Orla', 'changed', ['text']], ['Vale', 'same', []]]);
  await importSheets(only(file, rows, new Set(['Orla.md'])), shut);
  assert.equal(w.text('Orla'), `<p>Of @UUID[${w.find('Vale').uuid}]{the vale}.</p>`);
  assert.deepEqual(states(survey(file, shut)), { Orla: 'same', Vale: 'same' });
});

test('what the overview says would change is what importing changes', async () => {
  const w = fakeCodex();
  const quest = { state: 'active' as const, objectives: [{ text: 'Go', done: false, visible: true }] };
  const first = [sheet('Orla.md', 'npc'), sheet('Bram.md', 'npc'), sheet('Hunt.md', 'quest', { quest }), sheet('Inn.md', 'shop'), sheet('Town.md', 'location'), sheet('Wood.md', 'location')];
  await importSheets(load(first), { share: true, replace: false });
  await w.getPage(w.find('Bram'), 'info').update({ 'text.content': '<p>Mine</p>' });
  const next = [
    { ...first[0], notes: '<p>New</p>' },
    { ...first[1], info: '<p>Theirs</p>' },
    { ...first[2], quest: { ...quest, state: 'done' as const } },
    { ...first[3], visible: false, links: [{ to: 'Town.md', how: 'inside' as const }] },
    first[4],
    { ...first[5], kind: 'region' as const },
  ];
  const rows = survey(load(next), shut) as Row[];
  assert.deepEqual(rows.map((r) => [r.name, r.state, r.parts, r.mine]), [
    ['Orla', 'changed', ['GM notes'], []], ['Bram', 'kept', [], ['text']], ['Hunt', 'changed', ['quest'], []],
    ['Inn', 'changed', ['closes to players', 'links'], []], ['Town', 'same', [], []], ['Wood', 'other', [], []],
  ]);
  assert.deepEqual((survey(load(next), { share: false, replace: true }) as Row[])[1].parts, ['text']);
  const r = await importSheets(load(next), shut);
  assert.deepEqual([r.made, r.updated, r.same, r.kept.length], [0, 3, 2, 2]);
  assert.deepEqual((survey(load(next), shut) as Row[]).filter((x) => x.state === 'changed'), []);
});

test('a sheet made here with the same name is connected, not doubled', async () => {
  const w = fakeCodex();
  const mine = await w.game.campaignCodex.createRegionJournal('The  fen');
  await w.getPage(mine, 'info').update({ 'text.content': '<p>By hand</p>' });
  await w.game.campaignCodex.createShopJournal('Rowan’s');
  const file = load([sheet('A/The Fen.md', 'region', { name: 'The Fen', notes: '<p>Secret</p>' }), sheet('B/The Fen.md', 'region', { name: 'The Fen' }), sheet('Rowan\'s.md', 'npc')]);
  const rows = survey(file, shut) as Row[];
  assert.deepEqual(rows.map((r) => [r.state, r.sheet, r.like, r.mine]), [['twin', mine.id, null, ['text']], ['new', null, 'region', []], ['new', null, 'shop', []]]);
  const r = await importSheets(only(file, rows, new Set(['A/The Fen.md'])), shut);
  assert.deepEqual([r.made, w.journal.length, w.text('The Fen'), w.text('The Fen', 'notes')], [0, 2, '<p>By hand</p>', '<p>Secret</p>']);
});

test('a sheet that belongs to a note left out is not given to another', async () => {
  const w = fakeCodex();
  await importSheets(load([sheet('Orla.md', 'npc')]), shut);
  const file = load([sheet('Orla.md', 'npc'), sheet('Copy.md', 'npc', { sheet: w.find('Orla').id })]);
  const r = await importSheets(only(file, survey(file, shut), new Set(['Copy.md'])), shut);
  assert.deepEqual([r.made, w.find('Orla').getFlag('worldforge-codex', 'key')], [1, 'Orla.md']);
});
