import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { pack, ZIP } from '../foundry/pack.mjs';
// @ts-expect-error The add-on is plain JavaScript, as Foundry loads it.
import { importSheets, readFile } from '../foundry/worldforge-codex/scripts/import.js';
import { codexKind, codexLink, codexLinks, codexPicture, pictureName, widePlaces, type CodexFile, type CodexSheet } from '../shared/foundryCodex';
import type { NoteMeta } from '../shared/types';
import { Doc, fakeFoundry, randomID } from './fakeFoundry';

const note = (path: string, type: string, more: Partial<NoteMeta> = {}) => ({ path, title: path.replace('.md', ''), type, ...more }) as NoteMeta;

test('notes become the sheets Codex has', () => {
  const vale = note('Vale.md', 'location');
  const town = note('Marrowgate.md', 'settlement', { ties: [{ kind: 'within', path: 'Vale.md' }] });
  const wide = widePlaces([vale, town]);
  assert.deepEqual([vale, town, note('Wood.md', 'Location'), note('Inn.md', 'building'), note('Orla.md', 'character'), note('Order.md', 'organization'), note('Hunt.md', 'quest'), note('Sword.md', 'item')].map((n) => codexKind(n, wide)), ['region', 'location', 'location', 'shop', 'npc', 'tag', 'quest', null]);
  assert.equal(codexKind(note('X.md', 'location'), wide, 'Forest kingdom'), 'region');
});

test('links leave out what only the GM knows', () => {
  const orla = note('Orla.md', 'character', { ties: [{ kind: 'lives', path: 'Marrowgate.md' }, { kind: 'faith', path: 'Sun.md' }, { kind: 'lives', path: 'Den.md', gm: true }], relations: [{ kind: 'ally', path: 'Bram.md', gm: false }, { kind: 'memberOf', path: 'Cult.md', gm: true }] });
  assert.deepEqual(codexLinks(orla, {}, () => null), [{ to: 'Marrowgate.md', how: 'inside' }, { to: 'Bram.md', how: 'with' }]);
  const hunt = note('Hunt.md', 'quest');
  const all: Record<string, NoteMeta> = { Orla: orla, Wood: note('Wood.md', 'location'), Wolf: note('Wolf.md', 'character') };
  assert.deepEqual(codexLinks(hunt, { quest_giver: '[[Orla|her]]', location: 'Wood', gm_related: '[[Wolf]]' }, (t) => all[t] ?? null), [{ to: 'Orla.md', how: 'giver' }, { to: 'Wood.md', how: 'with' }]);
});

const png = 'data:image/png;base64,iVBORw0KGgo=';
const sheet = (key: string, kind: CodexSheet['kind'], more: Partial<CodexSheet> = {}): CodexSheet => ({ key, kind, name: key.replace('.md', ''), visible: true, info: `<p>${key}</p>`, notes: '', image: null, links: [], ...more });
const file = (sheets: CodexSheet[], pictures: Record<string, string> = {}): CodexFile => ({ format: 'worldforge-codex', version: 1, name: 'T', sheets, pictures });
const load = (f: CodexFile) => readFile(JSON.stringify(f));

/** Codex's functions, as the add-on uses them. */
function fakeCodex() {
  const f = fakeFoundry();
  const calls: string[] = [];
  const quest = (name: string) => ({ id: randomID(), title: name, inactive: true, completed: false, failed: false, visible: false, questGiverUuid: '', relatedUuids: [], objectives: [], rewardXP: 0 });
  const make = (type: string) => async (name: string) => {
    const [i, g] = [randomID(), randomID()];
    const page = (key: string, _id: string) => ({ _id, name: key, type: 'text', text: { content: '' }, flags: { 'campaign-codex': { contentKey: key } } });
    return (globalThis as any).JournalEntry.create({ name, flags: { 'campaign-codex': { type, data: type === 'quest' ? { quests: [quest(name)] } : {} } }, pages: [page('info', i), page('notes', g)] });
  };
  const link = (fn: string) => async (a: Doc, b: Doc) => void calls.push(`${fn} ${a.name} ${b.name}`);
  f.game.campaignCodex = {
    createNPCJournal: (_a: null, n: string) => make('npc')(n), createTagJournal: (_a: null, n: string) => make('tag')(n), createLocationJournal: make('location'), createRegionJournal: make('region'), createShopJournal: make('shop'), createQuestJournal: make('quest'),
    createDefaultQuestData: quest, initializeJournalRelationships: async (d: Doc) => void calls.push(`quest ${d.name}`),
    ...Object.fromEntries(['linkNPCToNPC', 'linkLocationToNPC', 'linkRegionToNPC', 'linkShopToNPC', 'linkLocationToShop', 'linkRegionToShop', 'linkRegionToLocation', 'linkRegionToRegion'].map((k) => [k, link(k)])),
  };
  const getPage = (d: Doc, key: string) => [...(d.pages as any)].find((p: Doc) => p.getFlag('campaign-codex', 'contentKey') === key);
  f.game.modules.set('campaign-codex', { api: { journalContentHelper: { getPage, set: (d: Doc, key: string, v: string) => getPage(d, key).update({ 'text.content': v }) } } });
  const text = (name: string, key = 'info') => getPage(f.find(name), key).text.content as string;
  return { ...f, calls, text, getPage };
}

test('only files from Worldforge are read, and only pictures are stored', () => {
  assert.throws(() => readFile('{'), /not a Worldforge file/);
  assert.throws(() => readFile('{"sheets":[]}'), /not a Worldforge file/);
  assert.throws(() => readFile('{"format":"worldforge-codex","version":2,"sheets":[]}'), /newer/);
  const f = readFile(JSON.stringify({ format: 'worldforge-codex', version: 1, sheets: [{ key: 'a', kind: 'constructor' }, { key: 'b', kind: 'npc' }, null], pictures: { '../x.png': png, 'a.html': 'data:text/html;base64,AA==', 'ab1.png': png, 'b.png': 'data:text/html;base64,AA==' } }));
  assert.deepEqual([f.sheets.map((s: { key: string }) => s.key), [...f.pictures.keys()]], [['b'], ['ab1.png']]);
});

test('sheets are made, filled in, linked and given pictures', async () => {
  const w = fakeCodex();
  const pic = pictureName(png)!;
  const r = await importSheets(load(file([
    sheet('Orla.md', 'npc', { info: `<p>Of ${codexLink('Marrowgate.md', 'the town')} and ${codexLink('Gone.md', 'nowhere')}.</p><img src="${codexPicture(pic)}" alt="a > b"><img src="${codexPicture('missing.png')}" alt="x">`, notes: '<p>A thief.</p>', image: pic, links: [{ to: 'Marrowgate.md', how: 'inside' }, { to: 'Order.md', how: 'with' }, { to: 'Gone.md', how: 'with' }] }),
    sheet('Marrowgate.md', 'location', { links: [{ to: 'Vale.md', how: 'inside' }, { to: 'Orla.md', how: 'with' }] }),
    sheet('Vale.md', 'region'), sheet('Inn.md', 'shop', { links: [{ to: 'Marrowgate.md', how: 'inside' }] }), sheet('Order.md', 'tag', { visible: false }),
    sheet('Hunt.md', 'quest', { links: [{ to: 'Orla.md', how: 'giver' }, { to: 'Vale.md', how: 'with' }], quest: { state: 'done', objectives: [{ text: 'Find it', done: true, visible: true }, { text: 'It is a trap', done: false, visible: false }] } }),
  ], { [pic]: png })), { share: true, replace: false });
  assert.deepEqual([r.made, r.updated, r.failed, r.kept, r.pictures], [6, 0, [], [], 0]);
  const at = `worlds/test/worldforge/${pic}`;
  assert.equal(w.text('Orla'), `<p>Of @UUID[${w.find('Marrowgate').uuid}]{the town} and nowhere.</p><img src="${at}" alt="a > b">`);
  assert.equal(w.text('Orla', 'notes'), '<p>A thief.</p>');
  assert.equal(w.find('Orla').getFlag('campaign-codex', 'image'), at);
  assert.deepEqual(w.calls.filter((c) => !c.startsWith('quest')), ['linkLocationToNPC Marrowgate Orla', 'linkNPCToNPC Orla Order', 'linkRegionToLocation Vale Marrowgate', 'linkLocationToNPC Marrowgate Orla', 'linkLocationToShop Marrowgate Inn']);
  const [q] = w.find('Hunt').getFlag('campaign-codex', 'data.quests');
  assert.deepEqual([q.inactive, q.completed, q.visible, q.questGiverUuid, q.relatedUuids], [false, true, true, w.find('Orla').uuid, [w.find('Vale').uuid]]);
  assert.deepEqual(q.objectives.map((o: any) => [o.text, o.completed, o.visible]), [['Find it', true, true], ['It is a trap', false, false]]);
  // Players may open what they can read, and nothing else.
  assert.deepEqual(['Orla', 'Order'].map((n) => w.find(n).ownership.default), [2, 0]);
});

test('importing again updates sheets, and keeps what was changed in Foundry', async () => {
  const w = fakeCodex();
  const first = [sheet('Orla.md', 'npc', { info: '<p>One<br/>two</p>', notes: '<p>N</p>', links: [{ to: 'Bram.md', how: 'with' }] }), sheet('Bram.md', 'npc'), sheet('Hunt.md', 'quest', { quest: { state: 'active', objectives: [{ text: 'Go', done: false, visible: true }] } })];
  await importSheets(load(file(first)), { share: true, replace: false });
  w.calls.length = 0;
  let r = await importSheets(load(file(first)), { share: false, replace: false });
  assert.deepEqual([r.made, r.updated, r.same, w.journal.length, w.calls], [0, 0, 3, 3, []]);

  // Changed in Foundry: Orla's text, and how the quest stands.
  await w.getPage(w.find('Orla'), 'info').update({ 'text.content': '<p>Mine</p>' });
  const [q] = w.find('Hunt').getFlag('campaign-codex', 'data.quests');
  await w.find('Hunt').setFlag('campaign-codex', 'data.quests', [{ ...q, rewardXP: 50, objectives: [{ ...q.objectives[0], completed: true }] }]);
  const second = [{ ...first[0], name: 'Orla the Grey', info: '<p>New</p>', notes: '<p>N2</p>' }, { ...first[1], visible: false }, { ...first[2], quest: { state: 'done' as const, objectives: [{ text: 'Go', done: false, visible: true }] } }];
  r = await importSheets(load(file(second)), { share: false, replace: false });
  assert.deepEqual(r.kept, ['Orla the Grey: text', 'Hunt: quest']);
  assert.deepEqual([w.text('Orla the Grey'), w.text('Orla the Grey', 'notes')], ['<p>Mine</p>', '<p>N2</p>']);
  assert.deepEqual([w.find('Orla the Grey').ownership.default, w.find('Bram').ownership.default], [2, 0], 'hidden in Worldforge since: shut to players again');

  r = await importSheets(load(file(second)), { share: false, replace: true });
  const [after] = w.find('Hunt').getFlag('campaign-codex', 'data.quests');
  assert.deepEqual([r.kept, w.text('Orla the Grey'), after.completed, after.rewardXP, after.objectives[0].id === q.objectives[0].id], [[], '<p>New</p>', true, 50, true]);
  r = await importSheets(load(file([{ ...first[1], kind: 'location' }])), { share: false, replace: false });
  assert.match(r.kept[0], /^Bram: it is another kind/);
});

test('the packed add-on is the one in the folder', () => {
  assert.ok(fs.readFileSync(ZIP).equals(pack()), 'run npm run foundry:pack');
  const m = JSON.parse(fs.readFileSync(new URL('../foundry/worldforge-codex/module.json', import.meta.url), 'utf8'));
  assert.ok(m.esmodules.every((f: string) => fs.existsSync(new URL(`../foundry/worldforge-codex/${f}`, import.meta.url))));
});
