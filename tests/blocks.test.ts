import test from 'node:test';
import assert from 'node:assert/strict';
import { blankTable, blocksInShort, insertBlock, isDialog, moveBlock, newBlock, readBlocks, removeBlock, withTableRows, writeBlocks, type BlockOf } from '../shared/blocks';
import { addPlace, addPrepScene, fresh, gmParts, headTitle, placeScene, promptOf, readParts, scenesOf, sceneSpan, scenesToCome, stepScene, writeParts, type Part, type PartOf } from '../shared/makers';
import { addScenes, carryOver, isPrep } from '../shared/prep';
import { rowFor } from '../shared/dice';
import { addDay, nextDay, SCENE_TEMPLATES, templateTitle } from '../shared/sceneTemplates';
import { renderArticle } from '../shared/render';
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

test('what an NPC says is a box of its own', () => {
  const text = '> [!dialog] [[Ilsa Varn|Ilsa]]\n> Go. *quietly* Now.';
  const [b] = readBlocks(text);
  assert.ok(isDialog(b));
  assert.equal(writeBlocks([b]), text);
  assert.equal(blocksInShort(`${text}\n\n> [!dialog]\n> Hm.\n\n> [!example] Read aloud\n> Fog.`), 'Ilsa · dialog · read aloud');
  assert.equal(writeBlocks([newBlock({ kind: 'read', open: '[!dialog] Ilsa', text: 'Go.\n\nNow.' })]), '> [!dialog] Ilsa\n> Go.\n>\n> Now.');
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

/** Adds a subheading with text under it to a part, as the maker does, and reads the saved note again. */
const withSubheading = (raw: string, title: string, level: number) => {
  const parts = readParts(raw, 'session').map((p) => {
    if (!('head' in p) || !p.head || headTitle(p.head) !== title) return p;
    const list = readBlocks((p as PartOf<'text'>).text);
    const text = writeBlocks([...list, newBlock({ kind: 'heading', level, text: 'Upstairs' }), newBlock({ kind: 'text', text: 'Dust.' })]);
    return fresh(p as PartOf<'text'>, { text }) as Part;
  });
  const saved = writeParts(raw, parts);
  return { saved, parts: readParts(saved, 'session') };
};
const kindsIn = (parts: Part[], title: string) => readBlocks((parts.find((p) => 'head' in p && p.head && headTitle(p.head) === title) as PartOf<'text'>).text).map((b) => b.kind);

test('a subheading in a scene stays in it when the note is opened again', () => {
  const { saved, parts } = withSubheading(prep, 'The Hunter', 5);
  assert.match(saved, /Pale\.\n\n##### Upstairs\n\nDust\.\n\n### The Road/);
  assert.deepEqual(shape(parts), shape(readParts(prep, 'session')));
  assert.deepEqual(kindsIn(parts, 'The Hunter'), ['text', 'heading', 'text']);
  // Moved up, it is still one piece of the scene.
  const hunter = scenesOf(parts).find((s) => headTitle(s.head) === 'The Hunter')!;
  const list = readBlocks(hunter.text);
  assert.equal(writeBlocks(moveBlock(list, list[1].id, 0)), '##### Upstairs\n\nPale.\n\nDust.');
});

test('a heading as big as its scene is made smaller, or bold where nothing is', () => {
  const scenes = (raw: string) => scenesOf(readParts(raw, 'session')).map((s) => headTitle(s.head));
  const big = withSubheading(prep, 'The Hunter', 2);
  assert.match(big.saved, /\n##### Upstairs\n/);
  assert.deepEqual(scenes(big.saved), scenes(prep));
  const deep = '# Scenes\n##### Attic\n###### The Trunk\n- [ ] Scene complete\n\nLocked.\n';
  const { saved, parts } = withSubheading(deep, 'The Trunk', 6);
  assert.match(saved, /Locked\.\n\n\*\*Upstairs\*\*\n\nDust\./);
  assert.deepEqual(scenes(saved), ['The Trunk']);
  assert.deepEqual(kindsIn(parts, 'The Trunk'), ['text', 'label']);
  // In code it is not a heading.
  const code = writeParts(deep, readParts(deep, 'session').map((p) => (p.kind === 'scene' ? fresh(p, { text: '```\n# x\n```' }) : p)));
  assert.match(code, /```\n# x\n```/);
});

test('a subheading in a section stays in it, and hidden ones stand apart', () => {
  const { saved, parts } = withSubheading(prep, 'Session Info', 2);
  assert.deepEqual(shape(parts), shape(readParts(prep, 'session')));
  assert.deepEqual(kindsIn(parts, 'Session Info'), ['label', 'heading', 'text']);
  assert.equal(writeParts(saved, parts), saved);
  const heads = (raw: string) => {
    const read = readParts(raw, 'session');
    assert.equal(writeParts(raw, read), raw);
    return shape(read);
  };
  assert.deepEqual(heads('# Start\n## Upstairs\nx\n### Attic\n# Notes\n## GM Notes\ny\n## Later\n### Night\n# Scenes\n'), ['# Start', '# Notes', '## GM Notes', '## Later', '# Scenes']);
  // Everything under the note's own name is not one section.
  assert.deepEqual(heads('# Session 5\n## Start\n### Upstairs\n## Scenes\n### The Mill\n- [ ] Scene complete\n'), ['# Session 5', '## Start', '## Scenes', '*### The Mill']);
  assert.deepEqual(heads('# Session 5\n## Start\n### Upstairs\n## Clues\n'), ['# Session 5', '## Start', '## Clues']);
});

test('a subheading does not become a scene when the prep carries over', () => {
  const raw = '# Scenes\n\n#### The Mill\n- [ ] Scene complete\n\nWind.\n\n##### Upstairs\n\nDust.\n';
  const next = carryOver(raw, '---\ntype: session\n---\n');
  assert.equal(next.match(/Scene complete/g)!.length, 1);
  assert.deepEqual(scenesOf(readParts(next, 'session')).map((s) => headTitle(s.head)), ['The Mill']);
});

test('a scene from a template is one scene, wherever it is put', () => {
  for (const t of SCENE_TEMPLATES) {
    const title = t.title([]);
    // Under places of every size, by itself, and beside another of the same.
    for (const raw of [prep, '# Notes\n', '# Scenes\n##### Attic\n']) {
      const start = readParts(raw, 'session');
      const place = start.findLast((p) => 'head' in p && p.head && ['Heartlands', 'Attic'].includes(headTitle(p.head)))?.id;
      const parts = addPrepScene(addPrepScene(start, title, place, t.text), title, place, t.text);
      const saved = writeParts(raw, parts);
      const read = readParts(saved, 'session');
      assert.deepEqual(shape(read), shape(parts));
      assert.equal(writeParts(saved, read), saved);
      const mine = scenesOf(read).filter((s) => headTitle(s.head) === title);
      assert.deepEqual(mine.map((s) => s.done), [false, false]);
      const next = carryOver(saved, '---\ntype: session\n---\n');
      assert.equal(scenesOf(readParts(next, 'session')).filter((s) => headTitle(s.head) === title).length, 2);
    }
    assert.equal(writeBlocks(readBlocks(t.text)), t.text);
  }
  const leg = readBlocks(SCENE_TEMPLATES.find((t) => t.name === 'Journey leg')!.text);
  assert.deepEqual(leg.flatMap((b) => (b.kind === 'heading' ? [b.text] : [])), ['Before they set out', 'Event', 'Day 1, morning: travel', 'Day 1, afternoon: travel', 'Day 1, evening: spare shift', 'Day 1, night: sleep', 'Arrival', 'Keeping track']);
  const events = leg.find((b): b is BlockOf<'table'> => b.kind === 'table' && b.head[0] === 'd6')!;
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => events.rows[rowFor(n, events.rows.map((r) => r[0]))]?.[1]), ['Scout', 'Scout', 'Quartermaster', 'Quartermaster', 'Wayfarer', 'Wayfarer']);
});

test('the next leg of a journey starts where the last one ended', () => {
  const t = SCENE_TEMPLATES.find((x) => x.name === 'Journey leg')!;
  const raw = '# Scenes\n## North\n#### Journey Leg: The Ford → [[Old Mill]]\n- [x] Scene complete\n#### The Raid\n- [ ] Scene complete\n## South\n#### Journey Leg: [Start] → [Destination]\n- [ ] Scene complete\n';
  const parts = readParts(raw, 'session');
  const at = (name: string) => parts.find((p) => 'head' in p && p.head && headTitle(p.head) === name)!.id;
  assert.equal(templateTitle(t, parts, at('North')), 'Journey Leg: [[Old Mill]] → [Destination]');
  assert.equal(templateTitle(t, parts, at('South')), 'Journey Leg: [Start] → [Destination]');
  assert.equal(templateTitle(t, parts), 'Journey Leg: [[Old Mill]] → [Destination]');
  assert.equal(templateTitle(t, []), 'Journey Leg: [Start] → [Destination]');
});

test('the hints of a template are not on the page', () => {
  for (const t of SCENE_TEMPLATES) {
    const { html } = renderArticle(`#### A\n\n${t.text}`, { resolveNote: () => null, resolveFile: () => null }, { player: false });
    assert.doesNotMatch(html, /%%/);
    // Each has its box to itself, or it would be there as text.
    const boxes = readBlocks(t.text).flatMap((b) => ('text' in b ? [b.text] : b.kind === 'table' ? b.rows.flat() : []));
    assert.ok(boxes.every((x) => !x.includes('%%') || promptOf(x) !== null));
    for (const [, hint] of t.text.matchAll(/%% (.+?) %%/g)) assert.ok(!html.includes(hint), hint);
  }
});

test('a day is four shifts, added after the last one', () => {
  const heads = (text: string) => readBlocks(text).flatMap((b) => (b.kind === 'heading' ? [`${b.level} ${b.text.split(':')[0]}`] : []));
  const shifts = (n: number, level = 5) => ['morning', 'afternoon', 'evening', 'night'].map((x) => `${level} Day ${n}, ${x}`);
  const leg = SCENE_TEMPLATES.find((x) => x.name === 'Journey leg')!.text;
  assert.equal(nextDay(leg), 2);
  const three = addDay(addDay(leg));
  assert.deepEqual(heads(three).slice(2), [...shifts(1), ...shifts(2), ...shifts(3), '5 Arrival', '5 Keeping track']);
  assert.equal(nextDay(three), 4);
  // What is written stays, with the smaller headings in it.
  const own = '###### Day 4, night: sleep\n\nWolves.\n\n[[Raid]]';
  assert.ok(addDay(own).startsWith(`${own}\n\n###### Day 5, morning: travel\n\n%% `));
  assert.deepEqual(heads(addDay('##### Day 1, night: sleep\n\n###### A dream\n\nFog.\n\n##### Arrival')), ['5 Day 1, night', '6 A dream', ...shifts(2), '5 Arrival']);
  // Days of another kind are left alone.
  assert.equal(nextDay('##### Day 1\nRain.'), null);
  assert.equal(addDay('##### Day 1\nRain.'), '##### Day 1\nRain.');
  // A shift nobody wrote in is not on the page.
  const html = (text: string) => renderArticle(`#### A\n\n${text}`, { resolveNote: () => null, resolveFile: () => null }, { player: false }).html;
  assert.doesNotMatch(html(leg), /Day 1/);
  assert.match(html(leg.replace(/(Day 1, night: sleep\n\n)%%.*?%%/, '$1Wolves.')), /Day 1, night: sleep<\/h5>\s*<p>Wolves/);
});
