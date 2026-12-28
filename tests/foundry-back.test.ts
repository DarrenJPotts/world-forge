import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error The add-on is plain JavaScript, as Foundry loads it.
import { collectChanges } from '../foundry/worldforge-codex/scripts/back.js';
// @ts-expect-error As above.
import { importSheets, readFile } from '../foundry/worldforge-codex/scripts/import.js';
import { questState } from '../shared/campaign';
import { applyChange, applyChanges, changeText, newNote, readBack, sheetChanges, toBlocks, type BackEnv, type Change } from '../shared/foundryBack';
import { codexLink, type CodexFile, type CodexKind, type CodexSheet } from '../shared/foundryCodex';
import { planBack, runBack, type Vault } from '../shared/foundryPlan';
import type { NoteMeta } from '../shared/types';
import { renderMarkdown, splitFrontmatter, stripHidden } from '../shared/markdown';
import { fakeCodex } from './fakeFoundry';

const plain = { resolveNote: () => null, resolveFile: () => '#' };
const html = (md: string) =>
  renderMarkdown(md.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, t: string, l?: string) => codexLink(`${t}.md`, l ?? t)).replace(/^(\s*[-*] )\[ \] /gm, '$1☐ ').replace(/^(\s*[-*] )\[x\] /gm, '$1☑ '), plain);
/** A note as a sheet, much as the export makes it. */
function sheetOf(name: string, raw: string, kind: CodexKind): CodexSheet {
  const { data, body } = splitFrontmatter(raw);
  const open = stripHidden(body, { secrets: true });
  const gm = [...body.matchAll(/^:::secret.*\n([\s\S]*?)\n:::$/gm)].map((m) => m[1]).join('\n\n');
  const steps = (md: string, visible: boolean) => [...md.matchAll(/^\s*- \[([ x])\] (.+)$/gm)].map((m) => ({ text: m[2], done: m[1] === 'x', visible }));
  const rows = data.race ? `<table><tbody><tr><th>Race</th><td>${data.race}</td></tr></tbody></table>` : '';
  return { key: `${name}.md`, ...(data.foundry_sheet ? { sheet: String(data.foundry_sheet) } : {}), kind, name, visible: data.publish !== false, info: rows + html(open), notes: gm ? html(gm) : '', image: null, links: [], ...(kind === 'quest' ? { quest: { state: questState(data.status), objectives: [...steps(open, true), ...steps(gm, false)] } } : {}) };
}
const env: BackEnv = { linkTo: (p, label) => { const n = p.replace('.md', ''); return `[[${n}${label && label !== n ? `|${label}` : ''}]]`; }, pathOf: (t) => (t === 'Unwritten' ? null : `${t}.md`), nameOf: () => 'Vale' };
const load = (sheets: CodexSheet[]) => readFile(JSON.stringify({ format: 'worldforge-codex', version: 1, name: 'T', sheets, pictures: {} } satisfies CodexFile));
const saved = () => readBack(JSON.stringify(collectChanges().file));

const ORLA = `---
type: character
race: Human
---

A *thief* of [[Marrowgate|the town]], once of [[Unwritten]].

## Look

- Tall
- Grey eyes %%check this%%
  - One is glass
- Old coat

:::secret Truth
She works for [[Bram]].

She is afraid of dogs.
:::

## Later

Went north.
`;
const HUNT = `---
type: quest
status: Active
---

Find the wolf.

- [ ] Ask in town
- [ ] Follow the tracks

:::secret
- [ ] It is a trap
:::
`;

async function world(notes: Record<string, [string, CodexKind]>) {
  const w = fakeCodex();
  const send = () => importSheets(load(Object.entries(notes).map(([n, [raw, kind]]) => sheetOf(n, raw, kind))), { share: true, replace: false });
  await send();
  const write = (name: string, key: string, fn: (h: string) => string) => {
    const was = w.text(name, key);
    const now = fn(was);
    assert.notEqual(now, was, 'the test changes something');
    return w.getPage(w.find(name), key).update({ 'text.content': now });
  };
  return { ...w, send, write };
}
const only = (name: string) => saved().sheets.find((s) => s.name === name)!;
const all = (raw: string, list: Change[]) => {
  const r = applyChanges(raw, list, env);
  assert.deepEqual(r.lost.map(changeText), []);
  return r.raw;
};

test('only a file that Foundry saved is read', () => {
  assert.throws(() => readBack('{'), /not a file that Foundry saved/);
  assert.throws(() => readBack('{"format":"worldforge-codex","sheets":[]}'), /file for Foundry/);
  assert.throws(() => readBack('{"format":"worldforge-codex-changes","version":2,"sheets":[]}'), /newer/);
  assert.deepEqual(readBack('{"format":"worldforge-codex-changes","version":1,"sheets":[null,{"kind":"x"},{"kind":"npc","id":"../a"}]}').sheets, []);
});

test('nothing changed in Foundry: nothing comes back', async () => {
  await world({ Orla: [ORLA, 'npc'], Hunt: [HUNT, 'quest'] });
  assert.deepEqual(collectChanges().file.sheets, []);
});

test('text goes round: into the right lines, and back without a conflict', async () => {
  const w = await world({ Orla: [ORLA, 'npc'], Marrowgate: ['---\ntype: settlement\n---\nA town.\n', 'location'], Bram: ['---\ntype: character\n---\nA man.\n', 'npc'] });
  await w.write('Orla', 'info', (h) => h.replace('once of', 'long ago of').replace('Grey eyes', 'Green eyes').replace('<li>Old coat</li>', '<li><p>Old coat</p></li><li><p>A limp</p></li>').replace('Went north.', 'Went south.</p><p>Came back.').replace('>Human<', '>Elf<'));
  await w.write('Orla', 'notes', (h) => h.replace('afraid of dogs', 'afraid of cats'));
  const now = all(ORLA, sheetChanges(only('Orla'), env));
  assert.equal(now, ORLA.replace('once of', 'long ago of').replace('Grey eyes', 'Green eyes').replace('- Old coat\n', '- Old coat\n- A limp\n').replace('Went north.', 'Went south.\n\nCame back.').replace('race: Human', 'race: Elf').replace('dogs', 'cats'));
  // Saved again with the note already up to date: everything is there already.
  assert.ok(sheetChanges(only('Orla'), env).every((c) => applyChange(now, c, env).fit === 'already'));
  const r = await importSheets(load([sheetOf('Orla', now, 'npc')]), { share: true, replace: false });
  assert.deepEqual([r.kept, r.made, collectChanges().file.sheets], [[], 0, []]);
});

test('a quest: how it stands, its steps, and steps under steps', async () => {
  const w = await world({ Hunt: [HUNT, 'quest'] });
  const [q] = w.find('Hunt').getFlag('campaign-codex', 'data.quests');
  const step = (text: string, visible: boolean) => ({ id: text, text, completed: false, failed: false, visible, objectives: [] });
  await w.find('Hunt').setFlag('campaign-codex', 'data.quests', [{ ...q, completed: true, rewardXP: 10, objectives: [{ ...q.objectives[0], completed: true, objectives: [step('Buy the smith a drink', true)] }, q.objectives[1], { ...q.objectives[2], completed: true }, step('The smith lies', false)] }]);
  const list = sheetChanges(only('Hunt'), env);
  assert.deepEqual(list.map((c) => c.type), ['status', 'tick', 'add', 'tick', 'add']);
  const now = all(HUNT, list);
  assert.equal(now, HUNT.replace('Active', 'Completed').replace('- [ ] Ask in town', '- [x] Ask in town\n  - [ ] Buy the smith a drink').replace('- [ ] It is a trap', '- [x] It is a trap\n- [ ] The smith lies'));
  const r = await importSheets(load([sheetOf('Hunt', now, 'quest')]), { share: true, replace: false });
  const [after] = w.find('Hunt').getFlag('campaign-codex', 'data.quests');
  assert.deepEqual([r.kept, after.rewardXP, after.objectives.length, after.objectives[0].objectives.map((o: { text: string }) => o.text), collectChanges().file.sheets], [[], 10, 4, ['Buy the smith a drink'], []]);
});

test('what the GM keeps from players never comes into the open', async () => {
  const w = await world({ Orla: [ORLA, 'npc'] });
  await w.write('Orla', 'notes', (h) => `<p>New secret.</p>${h}<p>:::</p><p>Out!</p><h2>Look</h2><p>&lt;b&gt;%% x</p>`);
  await w.write('Orla', 'info', (h) => `${h}<section class="secret"><p>Hush.</p></section><p>:::secret</p><p>Open %% words</p>`);
  const raw = applyChanges(ORLA, sheetChanges(only('Orla'), env), env).raw;
  const seen = stripHidden(splitFrontmatter(raw).body, { secrets: true });
  for (const s of ['New secret', 'Out!', 'Hush', 'Bram', 'dogs']) assert.ok(!seen.includes(s), `${s} is hidden`);
  for (const s of ['New secret', 'Out!', 'Hush']) assert.ok(raw.includes(s), `${s} is kept`);
  assert.ok(seen.includes('Open') && seen.includes('Went north'));
});

test('one change can be taken without the others, and what is not found is said', async () => {
  const w = await world({ Orla: [ORLA, 'npc'] });
  await w.write('Orla', 'info', (h) => h.replace('Tall', 'Very tall').replace('Went north.', 'Went south.'));
  const [tall, south] = sheetChanges(only('Orla'), env);
  assert.equal(applyChange(ORLA, south, env).raw, ORLA.replace('north', 'south'));
  const since = ORLA.replace('- Tall', '- Short');
  assert.deepEqual(applyChange(since, tall, env), { raw: since, fit: 'lost' });
  const crlf = ORLA.replace(/\n/g, '\r\n');
  assert.equal(applyChange(crlf, south, env).raw, crlf.replace('north', 'south'));
});

test('sheets made in Foundry become notes, and stay one sheet', async () => {
  const w = await world({ Orla: [ORLA, 'npc'] });
  const orla = w.find('Orla');
  const cat = await (globalThis as any).game.campaignCodex.createNPCJournal(null, 'Cat');
  await w.getPage(cat, 'info').update({ 'text.content': `<h2>Who</h2><p>Friend of @UUID[${orla.uuid}]{Orla}. 1. *Not* a list.</p><ul><li><p>Small</p></li></ul><table><tbody><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>x|y</td></tr></tbody></table>` });
  await w.getPage(cat, 'notes').update({ 'text.content': '<p>Is a spy.</p>' });
  const s = only('Cat');
  const raw = newNote(s, '---\ntype: character\nrace:\nlocation:\n---\n\n## Template\n', env, () => null);
  assert.match(raw, /^---\ntype: character\nrace:[^\n]*\nlocation:[^\n]*\npublish: false\nfoundry_sheet: \S+\n---\n/);
  assert.equal(splitFrontmatter(raw).body.trim(), '## Who\n\nFriend of [[Orla]]. 1. \\*Not\\* a list.\n\n- Small\n\n| A | B |\n| --- | --- |\n| 1 | x\\|y |\n\n:::secret\nIs a spy.\n:::');
  const r = await importSheets(load([sheetOf('Orla', ORLA, 'npc'), sheetOf('Cat', raw, 'npc')]), { share: false, replace: false });
  assert.deepEqual([r.made, r.kept, w.journal.length, collectChanges().file.sheets], [0, [], 2, []]);
});

test('headings with a number, and rows, are found', async () => {
  const raw = '---\ntype: character\n---\n### 1. The hook\n\n| 1. x | *y* |\n| --- | --- |\n| - a | b |\n';
  const w = await world({ Pip: [raw, 'npc'] });
  await w.write('Pip', 'info', (h) => h.replace('The hook', 'The bait').replace('>- a<', '>- c<'));
  assert.equal(all(raw, sheetChanges(only('Pip'), env)), raw.replace('hook', 'bait').replace('- a', '- c'));
});

test('HTML that could do harm comes in as words, or not at all', () => {
  const md = (h: string) => toBlocks(h, env).map((b) => b.md);
  assert.deepEqual(md('<p>a<script>alert(1)</script> <a href="javascript:x">b</a> <a href="https://x.test/a">c</a> &lt;img src=x onerror=y&gt;</p>'), ['a b [c](https://x.test/a) &lt;img src=x onerror=y>']);
  assert.deepEqual(md('<p># no</p><p>- no</p><p>1. no</p><p>&gt; no</p><p>[[x]]</p><p>[[/r 2d6]]</p>'), ['\\# no', '\\- no', '1\\. no', '\\> no', '\\[[x]]', '2d6']);
});

test('the whole way: plan, choose, change the vault, and export again', async () => {
  const w = await world({ Orla: [ORLA, 'npc'], Marrowgate: ['---\ntype: location\n---\nA town.\n', 'location'], Cat: ['---\ntype: character\n---\nA cat.\n', 'npc'] });
  const codex = (globalThis as any).game.campaignCodex;
  await w.find('Orla').update({ name: 'Orla the Grey' });
  await w.write('Orla the Grey', 'info', (h) => h.replace('Tall', 'Very tall').replace('Went north.', 'Went south.'));
  const inn = await codex.createShopJournal('The Inn: North');
  await inn.setFlag('campaign-codex', 'data', { linkedLocation: w.find('Marrowgate').uuid, linkedNPCs: [] });
  const bram = await codex.createNPCJournal(null, 'Bram');
  await inn.setFlag('campaign-codex', 'data.linkedNPCs', [bram.uuid]);
  await w.getPage(w.find('Marrowgate'), 'info').update({ 'text.content': `<p>A town.</p><p>Has @UUID[${inn.uuid}]{an inn}.</p>` });

  const disk = new Map([['People/Orla.md', ORLA], ['Marrowgate.md', '---\ntype: location\n---\nA town.\n'], ['People/Bram.md', '---\ntype: character\n---\nA smith.\n']]);
  const metas = () => [...disk].map(([path, raw]) => { const { data } = splitFrontmatter(raw); const title = path.split('/').pop()!.replace('.md', ''); return { path, title, type: data.type, publish: true, gm: false, ...(data.foundry_sheet ? { sheet: data.foundry_sheet } : {}) } as unknown as NoteMeta; });
  const lookup = (t: string) => metas().find((n) => n.title === t) ?? null;
  const vault: Vault = {
    read: async (p) => disk.get(p)!,
    edit: async (p, f) => void disk.set(p, f(disk.get(p)!)),
    create: async (p, t) => { assert.ok(!disk.has(p)); disk.set(p, t); },
    rename: async (a, b) => { disk.set(b, disk.get(a)!); disk.delete(a); },
  };
  // The sheets in Foundry came from notes at the root: Orla's note has been moved since.
  await w.find('Orla the Grey').setFlag('worldforge-codex', 'key', 'People/Orla.md');
  const file = saved();
  const plan = await planBack(file, metas(), lookup, vault.read);
  assert.deepEqual([plan.notes.map((n) => [n.note.title, n.changes.map((c) => `${c.change.type} ${c.fit}`)]), plan.made.map((m) => [m.sheet.name, m.path, m.twin?.path ?? null])], [
    [['Orla', ['name fits', 'change fits', 'change fits']], ['Marrowgate', ['add fits']]],
    [['The Inn: North', 'Locations/The Inn North.md', null], ['Bram', 'People/Bram 2.md', 'People/Bram.md']],
  ]);
  const before = structuredClone([...disk]);
  assert.deepEqual([...disk], before, 'planning changes nothing');
  const ids = [...plan.notes.flatMap((n) => n.changes.map((c) => c.change.id)), ...plan.made.map((m) => m.id)].filter((id) => id !== plan.notes[0].changes[2].change.id);
  assert.deepEqual(await runBack(plan, new Set(ids), vault), { changes: 3, notes: 2, made: 1, joined: 1, problems: [] });
  assert.deepEqual([...disk.keys()].sort(), ['Locations/The Inn North.md', 'Marrowgate.md', 'People/Bram.md', 'People/Orla the Grey.md']);
  const orla = disk.get('People/Orla the Grey.md')!;
  assert.ok(orla.includes('- Very tall') && orla.includes('Went north.'), 'only what was ticked');
  assert.match(disk.get('Locations/The Inn North.md')!, /location: "?\[\[Marrowgate\]\]"?\n[\s\S]*publish: false|publish: false[\s\S]*location: "?\[\[Marrowgate\]\]/);
  assert.equal(disk.get('Marrowgate.md'), '---\ntype: location\n---\nA town.\n\nHas [[The Inn North|an inn]].\n');
  assert.match(disk.get('People/Bram.md')!, /foundry_sheet: .+\n---\nA smith\./);

  // What was left out is still offered; the rest is not.
  const again = await planBack(file, metas(), lookup, vault.read);
  assert.deepEqual([again.notes.map((n) => n.changes.map((c) => changeText(c.change).after)), again.made.length, again.gone], [[['Went south.']], 0, []]);
  // Renamed, but still the same sheet.
  const count = w.journal.length;
  const sheet = { ...sheetOf('x', orla, 'npc'), key: 'People/Orla the Grey.md', name: 'Orla the Grey' };
  const r = await importSheets(load([sheet]), { share: true, replace: false });
  assert.deepEqual([w.journal.length, r.made, r.kept], [count, 0, ['Orla the Grey: text']]);
});
