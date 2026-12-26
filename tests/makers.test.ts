import test from 'node:test';
import assert from 'node:assert/strict';
import { splitFrontmatter, stripHidden } from '../shared/markdown';
import {
  addScene, addTier, fresh, headTitle, moved, NEW_NOTE, newAbility, pathGaps, pathInfo, readParts, readWalks, removeScene, renameScene, sceneFlow, scenesOf, setWalk, statOf, withStat, writeParts,
  type Part, type PartOf,
} from '../shared/makers';
import { addScenes } from '../shared/prep';
import { questInfo } from '../shared/campaign';
import { renderItemCard } from '../shared/card';

const abilities = (parts: Part[]) => parts.filter((p): p is PartOf<'abilities'> => p.kind === 'abilities');
const swap = (parts: Part[], p: Part) => parts.map((x) => (x.id === p.id ? p : x));

const path = `**Type:** Protection, Control

Wardens hold the line.

#### Dedicated Passive:
**Rooted**
You can't be pushed.

#### Novice
**Shield Wall**
**Willpower:** 2  
**Activation:** Reaction, once per round  

An ally takes no damage.
- **Close:** within 2 metres

#### Journeyman
**Dedicated Passive Buff: Iron Skin**
Gain +1 armour.

**Counter**
Willpower: 3
Requirement: Shield 15
Strike back.

#### Master
**Last Stand**
**Willpower:** 1

Fight on at 0 HP.

## Design Notes

**Old idea**
Kept here.
`;

test('a path is read into its tiers, and comes back as it was', () => {
  const parts = readParts(path, 'path');
  assert.equal(writeParts(path, parts), path);
  const crlf = path.replace(/\n/g, '\r\n');
  assert.equal(writeParts(crlf, readParts(crlf, 'path')), crlf);
  assert.deepEqual(abilities(parts).map((t) => [t.tier, t.list.map((a) => a.name)]), [
    ['passive', ['Rooted']],
    ['novice', ['Shield Wall']],
    ['journeyman', ['Iron Skin', 'Counter']],
    ['master', ['Last Stand']],
  ]);
  const [wall] = abilities(parts)[1].list;
  assert.deepEqual(wall.stats, [['Willpower', '2'], ['Activation', 'Reaction, once per round']]);
  assert.equal(wall.text, 'An ally takes no damage.\n- **Close:** within 2 metres');
  const [skin, counter] = abilities(parts)[2].list;
  assert.equal(skin.passive, 'Dedicated Passive Buff');
  assert.equal(statOf(counter, 'Requirement'), 'Shield 15');
  assert.equal(counter.text, 'Strike back.');
});

test('changing one ability leaves the rest of the note alone', () => {
  const parts = readParts(path, 'path');
  const novice = abilities(parts)[1];
  const next = swap(parts, { ...novice, list: [fresh(novice.list[0], { stats: withStat(withStat(novice.list[0].stats, 'Range', '2 metres'), 'Willpower', '3') })] });
  const out = writeParts(path, next);
  assert.match(out, /\*\*Shield Wall\*\*\n\*\*Willpower:\*\* 3\n\*\*Activation:\*\* Reaction, once per round\n\*\*Range:\*\* 2 metres\n\nAn ally/);
  const others = (s: string) => s.replace(/#### Novice[\s\S]*?(?=#### Journeyman)/, '');
  assert.equal(others(out), others(path));
  // Written afresh, it reads the same again.
  assert.equal(writeParts(out, readParts(out, 'path')), out);
});

test('abilities can be moved, and stay apart when the last one had no blank line after it', () => {
  const raw = '#### Novice\n**One**\nFirst.\n\n**Two**\nSecond.';
  const parts = readParts(raw, 'path');
  const t = abilities(parts)[0];
  assert.equal(writeParts(raw, swap(parts, { ...t, list: moved(t.list, 1, 0) })), '#### Novice\n**Two**\nSecond.\n\n**One**\nFirst.\n');
});

test('a missing tier is added where it belongs', () => {
  const raw = '## Novice\n**A**\nx\n\n## Master\n**B**\ny\n\n## Notes\nz\n';
  assert.equal(writeParts(raw, addTier(readParts(raw, 'path'), 'journeyman')), '## Novice\n**A**\nx\n\n## Journeyman\n## Master\n**B**\ny\n\n## Notes\nz\n'.replace('Journeyman\n', 'Journeyman\n\n'));
});

test('what a path teaches, and what it lacks', () => {
  assert.deepEqual(pathInfo(null, path)?.roles, ['Protection', 'Control']);
  assert.deepEqual(pathInfo(null, path)?.tiers[1].abilities, [{ name: 'Shield Wall', passive: false, wp: 2 }]);
  assert.equal(pathInfo('character', 'A novice.\n\n# Novice friends\n'), null);
  assert.deepEqual(pathGaps(readParts(path, 'path')), ['Last Stand (1 WP) costs less than Counter (3 WP) from an earlier tier.']);
  assert.deepEqual(pathGaps(readParts(NEW_NOTE.path, 'path')), ['Nothing yet for Dedicated Passive, Novice, Journeyman, Master.']);
});

test('a character’s paths: tiers, and only one dedicated', () => {
  let raw = '---\ntype: character\nheroic_paths:\n  - "[[Warden]] (dedicated, Novice)"\n---\nHi\n';
  assert.deepEqual(readWalks(splitFrontmatter(raw).data), [{ target: 'Warden', tiers: ['passive', 'novice'] }]);
  raw = setWalk(raw, '[[Paths/Reaver]]', ['passive'], (t) => t === 'Paths/Reaver');
  assert.deepEqual(readWalks(splitFrontmatter(raw).data), [{ target: 'Warden', tiers: ['novice'] }, { target: 'Paths/Reaver', tiers: ['passive'] }]);
  raw = setWalk(raw, '[[Warden]]', null, (t) => t === 'Warden');
  raw = setWalk(raw, '[[Paths/Reaver]]', null, (t) => t === 'Paths/Reaver');
  assert.equal(raw, '---\ntype: character\n---\nHi\n');
});

const item = `---
type: item
---

*cold*

A lantern of black glass.

## Powers

**Light the Lost**
**Willpower:** 1

It shows the way.

:::secret for="Orla"
**True Flame**
It burns the dead.
:::

## Consequences

It wants something back.

**0/3 Ash Hands:** Your hands go grey.

**⬜️ Hollow**
You cast no shadow.

## GM Notes

A trap.
`;

test('an item’s powers, hidden powers and consequences', () => {
  const parts = readParts(item, 'item');
  assert.equal(writeParts(item, parts), item);
  const powers = abilities(parts)[0];
  assert.deepEqual(powers.list.map((a) => [a.name, a.secret]), [['Light the Lost', null], ['True Flame', { for: ['Orla'] }]]);
  assert.equal(powers.list[1].text, 'It burns the dead.');
  const marks = parts.find((p): p is PartOf<'marks'> => p.kind === 'marks')!;
  assert.equal(marks.pre.text, 'It wants something back.');
  assert.deepEqual(marks.list.map((m) => [m.name, m.done, m.max, m.box]), [['Ash Hands', 0, 3, false], ['Hollow', 0, 1, true]]);
  const out = writeParts(item, swap(parts, { ...marks, list: marks.list.map((m) => fresh(m, { done: 1 })) }));
  assert.match(out, /\*\*1\/3 Ash Hands:\*\* Your hands go grey\.\n\n\*\*☑️ Hollow\*\*\nYou cast no shadow\./);
  assert.deepEqual(readParts(out, 'item').find((p): p is PartOf<'marks'> => p.kind === 'marks')!.list.map((m) => m.done), [1, 1]);
});

test('a hidden power never reaches players, whatever is typed in it', () => {
  const parts = readParts(item, 'item');
  const powers = abilities(parts)[0];
  const sly = newAbility('Sly', { secret: { for: [] }, text: 'before\n:::\nleak\n:::secret\nmore' });
  const out = writeParts(item, swap(parts, { ...powers, list: [...powers.list, sly] }));
  const seen = stripHidden(splitFrontmatter(out).body, { secrets: true });
  assert.doesNotMatch(seen, /Sly|leak|more|True Flame|trap/);
  assert.match(seen, /Light the Lost/);
  assert.match(seen, /Ash Hands/);
  // Revealed, it is an ordinary power.
  const shown = writeParts(item, swap(parts, { ...powers, list: powers.list.map((a) => (a.secret ? fresh(a, { secret: null }) : a)) }));
  assert.match(stripHidden(splitFrontmatter(shown).body, { secrets: true }), /\*\*True Flame\*\*\nIt burns the dead\./);
});

const quest = `---
type: quest
---

## Objective
Find the bell.

## Steps
#### Sections
##### **The Docks:**
Fog over the water.

**Notables**
- A sign

**Loot**
- A ring

##### The Mill
- [x] Scene complete

It is quiet.
###### Upstairs
Dust.

**Leads to:** [[#The Docks]]

## Outcome
`;

test('a quest’s scenes', () => {
  const parts = readParts(quest, 'quest');
  assert.equal(writeParts(quest, parts), quest);
  const scenes = scenesOf(parts);
  assert.deepEqual(scenes.map((s) => [headTitle(s.head), s.done, s.blocks.map((b) => b.label), s.leads]), [
    ['The Docks', null, ['Notables', 'Loot'], []],
    ['The Mill', true, [], ['The Docks']],
  ]);
  assert.match(scenes[1].text, /It is quiet\.\n###### Upstairs\nDust\./);
  const renamed = writeParts(quest, renameScene(parts, scenes[0].id, 'The Pier'));
  assert.match(renamed, /##### The Pier\nFog over the water\./);
  assert.match(renamed, /\*\*Leads to:\*\* \[\[#The Pier\]\]/);
  assert.doesNotMatch(writeParts(quest, removeScene(parts, scenes[0].id)), /Docks|Leads to/);
});

test('scenes added to a new quest go under Steps', () => {
  let parts = readParts(NEW_NOTE.quest, 'quest');
  parts = addScene(addScene(parts, 'The Ford'), 'The Keep');
  const out = writeParts(NEW_NOTE.quest, parts);
  assert.match(out, /## Steps\n\n### The Ford\n- \[ \] Scene complete\n\n### The Keep\n- \[ \] Scene complete\n\n## Complications/);
  assert.deepEqual(scenesOf(readParts(out, 'quest')).map((s) => headTitle(s.head)), ['The Ford', 'The Keep']);
  // The quest board says which scene is next, not "Scene complete".
  assert.equal(questInfo({}, splitFrontmatter(out).body).next, 'The Ford');
  assert.match(writeParts('Just text', addScene(readParts('Just text', 'quest'), 'A')), /^Just text\n\n## Steps\n\n### A\n/);
});

test('scenes are laid out by what leads to what', () => {
  const s = (title: string, ...leads: string[]) => ({ head: `### ${title}`, leads });
  const f = sceneFlow([s('A', 'B', 'C'), s('B', 'D'), s('C', 'D', 'Nowhere'), s('D', 'A'), s('Alone')]);
  assert.deepEqual(f.at, [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 1, row: 1 }, { col: 2, row: 0 }, null]);
  assert.deepEqual([f.cols, f.rows, f.edges.length], [3, 2, 5]);
  assert.deepEqual(sceneFlow([s('A')]).at, [null]);
});

test('a quest’s scenes go into a session prep once', () => {
  const prep = '---\ntype: session\n---\n# 3. Scenes\n## City\n#### Market\n- [ ] Scene complete\n\nBusy.\n\n# 4. Secrets & Clues\n- x\n';
  const scenes = [{ title: 'The Docks', lines: ['Fog.', '###### Below', 'Rats.'] }, { title: 'The Mill', lines: [] }];
  const one = addScenes(prep, '[[The Bell]]', scenes.slice(0, 1));
  assert.equal(one.added, 1);
  assert.match(one.raw, /Busy\.\n\n## \[\[The Bell\]\]\n\n#### The Docks\n- \[ \] Scene complete\n\nFog\.\n##### Below\nRats\.\n\n# 4\. Secrets & Clues\n- x\n$/);
  const two = addScenes(one.raw, '[[The Bell]]', scenes);
  assert.equal(two.added, 1);
  assert.equal(two.raw.match(/## \[\[The Bell\]\]/g)!.length, 1);
  assert.match(two.raw, /Rats\.\n\n#### The Mill\n- \[ \] Scene complete\n\n# 4/);
  assert.equal(addScenes(two.raw, '[[The Bell]]', scenes).raw, two.raw);
  // Its own heading, further down, is used; the end of the note stays as it was.
  const deep = '# Scenes\n## City\n### The Bell\nA hook.\n## Road\n#### Camp\nCold.';
  assert.equal(addScenes(deep, '[[The Bell]]', [{ title: 'The Mill', lines: ['Dust.', '', ''] }]).raw, '# Scenes\n## City\n### The Bell\nA hook.\n\n#### The Mill\n- [ ] Scene complete\n\nDust.\n\n## Road\n#### Camp\nCold.');
  assert.match(addScenes('', 'Bell', scenes).raw, /^# Scenes\n\n## Bell\n\n#### The Docks/m);
});

test('an item’s card has only what players may see', () => {
  const env = { resolveNote: () => null, resolveFile: () => null };
  const raw = item.replace('type: item', 'type: item\nrarity: Rare\nowner: "[[Ilsa Varn]]"');
  const full = renderItemCard('Lantern', raw, env, { rules: true });
  assert.match(full, /Light the Lost[\s\S]*1 WP[\s\S]*It shows the way[\s\S]*Ash Hands[\s\S]*Held by .*Ilsa Varn/);
  assert.doesNotMatch(full, /True Flame|burns the dead|A trap|GM Notes/);
  const names = renderItemCard('Lantern', raw, env, { rules: false });
  assert.match(names, /Light the Lost/);
  assert.doesNotMatch(names, /It shows the way|True Flame/);
  // The one it is shared with has it on theirs.
  assert.match(renderItemCard('Lantern', raw, env, { rules: true, player: 'Orla' }), /True Flame/);
});
