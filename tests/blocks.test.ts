import test from 'node:test';
import assert from 'node:assert/strict';
import { blankTable, blocksInShort, insertBlock, moveBlock, newBlock, readBlocks, removeBlock, withTableRows, writeBlocks, type BlockOf } from '../shared/blocks';
import { addPlace, addPrepScene, fresh, gmParts, headTitle, placeScene, readParts, scenesOf, sceneSpan, scenesToCome, stepScene, writeParts, type Part, type PartOf } from '../shared/makers';
import { addScenes, carryOver, isPrep } from '../shared/prep';
import { applyTemplate, BUILTIN_TEMPLATES } from '../shared/templates';

const piece = `Fog over the water.
- one
- [ ] not a list of its own

**Fight:** [[Raid]]

> [!example] Read aloud
> The bell rings.
>
> Twice.
- [ ] Find the key
- [x] Pay the ferryman

| d6 | Rumour |
| --- | --- |
| 1 | A [[Inn\\|tavern]] |

##### Day 2
**Loot**
- Rope
\`\`\`
| not | a table |
| --- | --- |
\`\`\`
:::secret for=Ada
It lies.
:::
> Just a quote
[[Not alone]] on its line`;

test('text is read as blocks, and comes back as it was', () => {
  const blocks = readBlocks(piece);
  assert.deepEqual(blocks.map((b) => b.kind), ['text', 'link', 'read', 'tasks', 'table', 'heading', 'label', 'secret', 'read', 'text']);
  assert.equal(writeBlocks(blocks), piece);
  assert.deepEqual(blocks[1], { ...blocks[1], label: 'Fight', target: 'Raid' });
  assert.deepEqual([(blocks[2] as BlockOf<'read'>).open, (blocks[2] as BlockOf<'read'>).text], ['[!example] Read aloud', 'The bell rings.\n\nTwice.']);
  assert.deepEqual((blocks[3] as BlockOf<'tasks'>).items, [{ done: false, text: 'Find the key' }, { done: true, text: 'Pay the ferryman' }]);
  assert.match((blocks[6] as BlockOf<'label'>).text, /not \| a table/);
  for (const t of ['', '\n\nA\n\n\n', '%% a hint %%', ':::secret\nnever closed\n| a |\n| - |', '```\nopen', '- [ ]', '**Where we left off:**\n\nThen.\n\nAnd then.', '- a\n- [ ] b\n  - c'])
    assert.equal(writeBlocks(readBlocks(t)), t.trim() ? t : '', JSON.stringify(t));
});

test('a changed block is written again, and the others are left alone', () => {
  const blocks = readBlocks(piece);
  const t = blocks[4] as BlockOf<'table'>;
  assert.equal(t.rows[0][1], 'A [[Inn|tavern]]');
  const out = writeBlocks(blocks.map((b) => (b === t ? fresh(t, { rows: [['1', 'A [[Inn|tavern]] | bar\nby the sea']] }) : b)));
  assert.match(out, /\| 1 \| A \[\[Inn\\\|tavern\]\] \\\| bar<br>by the sea \|\n\n##### Day 2/);
  assert.ok(out.startsWith(piece.slice(0, piece.indexOf('| d6'))));
  // Every kind says the same after being written afresh.
  const strip = (l: ReturnType<typeof readBlocks>) => l.map(({ id: _i, src: _s, ...b }) => ({ ...b, rule: 0 }));
  assert.deepEqual(strip(readBlocks(writeBlocks(blocks.map((b) => fresh(b))))), strip(blocks));
  // A line that would end the hiding early is dropped.
  assert.equal(writeBlocks([newBlock({ kind: 'secret', open: 'secret', text: 'a\n:::\nb' })]), ':::secret\na\nb\n:::');
});

test('blocks are added, moved and taken out without running into each other', () => {
  const blocks = readBlocks('One\n| a | b |\n| --- | --- |\n| 1 | 2 |\nTwo');
  assert.equal(writeBlocks(removeBlock(blocks, blocks[1].id)), 'One\n\nTwo');
  assert.equal(writeBlocks(moveBlock(blocks, blocks[2].id, 0)), 'Two\n\nOne\n\n| a | b |\n| --- | --- |\n| 1 | 2 |');
  assert.equal(writeBlocks(moveBlock(blocks, blocks[0].id, 3)), '| a | b |\n| --- | --- |\n| 1 | 2 |\n\nTwo\n\nOne');
  assert.equal(moveBlock(blocks, blocks[0].id, 1), blocks);
  assert.equal(writeBlocks(insertBlock(blocks, 1, newBlock({ kind: 'link', label: 'Fight', target: 'Raid' }))), 'One\n\n**Fight:** [[Raid]]\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nTwo');
});

test('a table to roll on keeps its numbers in step with its rows', () => {
  const t = newBlock(blankTable(true)) as BlockOf<'table'>;
  const more = withTableRows(t, [...t.rows, ['', 'Seven'], ['', 'Eight']]);
  assert.equal(more.head[0], 'd8');
  assert.deepEqual(more.rows.map((r) => r[0]), ['1', '2', '3', '4', '5', '6', '7', '8']);
  const own = fresh(t, { rows: [['1-5', 'Often'], ['6', 'Rarely']] });
  assert.deepEqual(withTableRows(own, own.rows.slice(1)).rows, [['6', 'Rarely']]);
  assert.equal(withTableRows(newBlock(blankTable(false)) as BlockOf<'table'>, [['', '']]).head[0], 'Name');
});

test('a folded scene says what is in it', () => {
  assert.equal(blocksInShort('%% a hint %%'), '');
  assert.equal(blocksInShort('She is *sweet*, says [[Ada Moss|Ada]].\n\n**Fight:** [[Raid]]\n\n- [x] a\n- [ ] b'), 'She is sweet, says Ada. · Fight: Raid · 1 of 2 ticked');
});

const prep = `---
type: session
---

# Session Info
**Where we left off:**

# 3. Scenes
## City
#### The Cook
- [ ] Scene complete

Sweet.
###### If they ask
She lies.
## Outside
### Heartlands
- [ ] Scene complete

#### The Hunter
- [ ] Scene complete

Pale.
### The Road
- [ ] Scene complete

##### Day 1
Rain.
## Later

# 4. Secrets & Clues
- x
`;
const shape = (parts: Part[]) => parts.flatMap((p) => ('head' in p && p.head ? [`${p.kind === 'scene' ? '*' : ''}${p.head}`] : []));

test('a prep is read as places and scenes, and comes back as it was', () => {
  const parts = readParts(prep, 'session');
  assert.equal(writeParts(prep, parts), prep);
  assert.deepEqual(shape(parts), ['# Session Info', '# 3. Scenes', '## City', '*#### The Cook', '## Outside', '### Heartlands', '*#### The Hunter', '*### The Road', '## Later', '# 4. Secrets & Clues']);
  const [cook, , road] = scenesOf(parts);
  assert.deepEqual([cook.done, cook.text], [false, 'Sweet.\n###### If they ask\nShe lies.']);
  assert.equal(road.text, '##### Day 1\nRain.');
  const ticked = writeParts(prep, parts.map((p) => (p.id === cook.id ? fresh(cook, { done: true }) : p)));
  assert.equal(ticked, prep.replace('#### The Cook\n- [ ]', '#### The Cook\n- [x]').replace('She lies.\n## Outside', 'She lies.\n\n## Outside'));
});

test('scenes are added and moved between places, at a size that fits', () => {
  let parts = readParts(prep, 'session');
  const id = (name: string) => parts.find((p) => 'head' in p && p.head && headTitle(p.head) === name)!.id;
  parts = placeScene(parts, id('The Road'), id('Heartlands'), 'after');
  // Heartlands is as big as The Road was, so The Road becomes smaller, and Day 1 with it.
  assert.deepEqual(shape(parts).slice(4, 9), ['## Outside', '### Heartlands', '*#### The Road', '*#### The Hunter', '## Later']);
  assert.match(writeParts(prep, parts), /#### The Road\n- \[ \] Scene complete\n\n###### Day 1\nRain\./);
  parts = addPrepScene(parts, 'The Feast', id('Later'));
  assert.match(writeParts(prep, parts), /## Later\n\n#### The Feast\n- \[ \] Scene complete\n\n# 4/);
  // One step at a time, through the headings, and never out of the scenes.
  let steps = 0;
  for (let next: Part[] | null = parts; (next = stepScene(parts, id('The Feast'), -1)); steps++) parts = next;
  assert.equal(steps, 7);
  assert.deepEqual(shape(parts).slice(1, 4), ['# 3. Scenes', '*#### The Feast', '## City']);
  parts = addPlace(parts, 'Night');
  assert.deepEqual(shape(parts).slice(-2), ['## Night', '# 4. Secrets & Clues']);
  // A scene before the first place carries over like the others.
  assert.match(carryOver(writeParts(prep, parts), prep), /# 3\. Scenes\n+#### The Feast\n- \[ \] Scene complete/);
});

test('a note without scenes gets them before its clues', () => {
  const parts = addPrepScene(readParts('# Notes\nx\n\n# 4. Clues\n- y\n', 'session'), 'A');
  assert.equal(writeParts('# Notes\nx\n\n# 4. Clues\n- y\n', parts), '# Notes\nx\n\n# Scenes\n\n#### A\n- [ ] Scene complete\n\n# 4. Clues\n- y\n');
  assert.equal(sceneSpan(readParts('# Notes', 'session')), null);
});

test('the new template works with the maker, carry-over and quests', () => {
  const raw = applyTemplate(BUILTIN_TEMPLATES.find((t) => t.id === 'session-prep')!.content, 'Session 7');
  assert.ok(isPrep(raw));
  let parts = readParts(raw, 'session');
  assert.equal(writeParts(raw, parts), raw);
  assert.deepEqual(scenesOf(parts).map((s) => headTitle(s.head)), ['Scene 1']);
  assert.deepEqual(parts.filter((p) => gmParts(parts).has(p.id)).map((p) => (p as PartOf<'text'>).head), ['# Session Notes']);
  const quest = '## Steps\n### The Ford\n- [x] Scene complete\n### The Keep\nTall.\n\n**Loot**\n- Gold\n';
  const scenes = scenesToCome(readParts(quest, 'quest'));
  assert.deepEqual(scenes.map((s) => s.title), ['The Keep']);
  parts = readParts(addScenes(writeParts('', parts), '[[The Bell]]', scenes).raw, 'session');
  assert.match(writeParts(raw, parts), /## \[\[The Bell\]\]\n\n#### The Keep\n- \[ \] Scene complete\n\nTall\.\n\n\*\*Loot\*\*\n- Gold\n\n# Clues to Drop/);
});
