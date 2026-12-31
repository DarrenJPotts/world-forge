import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENTS, legsOf, newLeg, plansFor, rollEvent, sayShifts, shiftsFor, unplayed } from '../shared/journey';
import { changeLeg, dangerOf, findLeg, isLeg, legBody, legFields, legForFoundry, legInShort, putLegs, resetLeg, rollInLeg, sayRolled, setLegField, withLegBody, type LegForPrep } from '../shared/legs';
import { readBlocks } from '../shared/blocks';
import { SCENE_TEMPLATES } from '../shared/sceneTemplates';

/** Dice that come up as told. */
const dice = (...rolls: number[]) => () => (rolls.length ? (rolls.shift()! - 1) / 6 : 0);
const TEMPLATE = SCENE_TEMPLATES[0].text;
const leg = (over: Partial<LegForPrep> = {}): LegForPrep => ({ from: 'Ashford', to: 'Fenwick', distance: '120 km', shifts: 4, by: 'By cart', going: 'road', danger: 'settled', ...over });
const PREP = '---\ntype: session\n---\n\n# Scenes\n\n### The Fen\n\n#### The bridge\n- [ ] Scene complete\n\nA toll.\n\n# Session Notes\n\n- \n';

test('legs run between stops with a name', () => {
  const j = { points: [[0, 0], [1, 0], [2, 0], [3, 0]] as [number, number][], names: ['Ashford', null, 'Fenwick', null], legs: [{ ...newLeg(), by: 'cart' }] };
  assert.deepEqual(legsOf(j).map((l) => [l.from, l.to, l.points.length]), [['Ashford', 'Fenwick', 3], ['Fenwick', null, 2]]);
  // A new leg is travelled like the one before it.
  assert.deepEqual(plansFor(j).map((l) => l.by), ['cart', 'cart']);
  assert.equal(plansFor({ ...j, points: [], names: [] }).length, 0);
  assert.deepEqual(unplayed({ ...newLeg(), arrived: 2 }), newLeg());
});

test('two shifts of travel a day', () => {
  assert.deepEqual([0.1, 0.5, 1, 1.04, 1.2, 2].map(shiftsFor), [1, 1, 2, 2, 3, 4]);
  assert.deepEqual([1, 2, 3, 4].map(sayShifts), ['1 shift, half a day', '2 shifts, 1 day', '3 shifts, 1½ days', '4 shifts, 2 days']);
});

test('a D6 against the danger, then who, then what', () => {
  assert.deepEqual(rollEvent('settled', dice(3)), { roll: 3 });
  const wild = rollEvent('wild', dice(4, 3, 2));
  assert.deepEqual([wild.roll, wild.who, wild.text], [4, 'Quartermaster', EVENTS.Quartermaster[1]]);
  assert.equal(rollEvent('stricken', dice(6, 1)).roll, null);
  assert.equal(rollEvent('stricken', dice(6, 1)).who, 'Wayfarer');
});

test('a journey’s legs go in the prep, and what is written stays', () => {
  const one = putLegs(PREP, [leg(), leg({ from: 'Fenwick', to: 'Holt', shifts: 1, danger: 'wild' })]);
  assert.deepEqual([one.added, one.filled], [2, 0]);
  assert.ok(one.raw.includes('A toll.') && one.raw.includes('# Session Notes'));
  const text = findLeg(one.raw, 'Ashford', 'Fenwick')!.text;
  assert.match(text, /\| Length \| 120 km, 4 shifts \(two a day\) \|/);
  assert.match(text, /\| Travelling \| By cart \|/);
  assert.deepEqual([isLeg(text), dangerOf(text)], [true, 'settled']);
  assert.doesNotMatch(text, /Day \d/);
  // Again: nothing to do.
  assert.deepEqual(putLegs(one.raw, [leg()]), { raw: one.raw, added: 0, filled: 0 });
  // Written by hand: not written over.
  const mine = one.raw.replace('| Travelling | By cart |', '| Travelling | Two mules |');
  assert.equal(putLegs(mine, [leg({ by: 'Riding' })]).raw, mine);
});

test('a leg is a scene like any other, with fields for the travel', () => {
  assert.deepEqual(legFields(TEMPLATE).map((f) => [f.name, f.value]), [['Length', ''], ['Travelling', ''], ['Going', ''], ['Danger', ''], ['Travel notes', '']]);
  assert.match(legFields(TEMPLATE)[4].hint, /^Supplies, who takes/);
  const body = legBody(TEMPLATE);
  assert.ok(!body.includes('This leg') && body.startsWith('> [!example] Read aloud'));
  assert.equal(withLegBody(TEMPLATE, body), TEMPLATE);
  // A field is written in the table, and nothing else changes.
  const noted = setLegField(setLegField(TEMPLATE, 'Travel notes', 'Six days of food.\nNo tent | two cloaks.'), 'Length', '60 km, 3 days');
  assert.match(noted, /\| Travel notes \| Six days of food\.<br>No tent \\\| two cloaks\. \|/);
  assert.deepEqual([legFields(noted)[0].value, legFields(noted)[4].value], ['60 km, 3 days', 'Six days of food.\nNo tent | two cloaks.']);
  assert.equal(legBody(noted), body);
  assert.equal(setLegField(noted, 'Travel notes', '').includes('Six days'), false);
  const written = withLegBody(noted, '> [!example] Read aloud\n> White dust.\n\n**Loot**\n- A boot');
  assert.deepEqual(readBlocks(written).map((b) => b.kind), ['table', 'read', 'label']);
  assert.equal(legInShort(written).startsWith('60 km, 3 days · '), true);
  assert.equal(withLegBody('No table.', 'x'), 'x');
});

/** As legs were written while they were divided into shifts. */
const OLD = `| This leg | |
| --- | --- |
| Why this way | The bridge is out. |
| Length | 120 km / 6 travel shifts / 3 days by cart |
| Danger | Settled (event on 1–2) |

##### Before they set out

- [x] Food

##### Event

| d6 | Who | What happens |
| --- | --- | --- |
| 1–2 | Scout | Riders at the ford. |

##### Day 1, morning: the ferry

Brown water.

##### Day 1, afternoon: travel

%% A landmark, an obstacle or a choice. %%

##### Day 1, evening: spare shift

%% My own reminder. %%

##### Day 1, night: sleep

##### Day 2, morning: travel

A cart passes.

##### Arrival

Gulls.

##### Keeping track

| So far | |
| --- | --- |
| Shifts | 4 |`;

test('an older leg keeps all that was written, without its empty shifts', () => {
  assert.deepEqual(legFields(OLD).map((f) => f.name), ['Length', 'Travelling', 'Going', 'Danger', 'Why this way', 'Travel notes']);
  const heads = readBlocks(legBody(OLD)).flatMap((b) => (b.kind === 'heading' ? [b.text] : []));
  assert.deepEqual(heads, ['Before they set out', 'Event', 'Day 1, morning: the ferry', 'Day 1, evening: spare shift', 'Day 2, morning: travel', 'Arrival', 'Keeping track']);
  const saved = withLegBody(OLD, legBody(OLD));
  for (const said of ['The bridge is out.', 'Brown water.', '%% My own reminder. %%', 'A cart passes.', 'Gulls.', 'Riders at the ford.', '- [x] Food', '| Shifts | 4 |']) assert.ok(saved.includes(said), said);
  assert.equal(legBody(saved), legBody(OLD));
  // Notes go in a table that had no row for them.
  assert.match(setLegField(OLD, 'Travel notes', 'Wet.'), /\| Danger \| .* \|\n\| Travel notes \| Wet\. \|\n\n##### Before/);
  // A shift with smaller headings in it is in use.
  assert.match(legBody('| This leg | |\n| --- | --- |\n| Danger | Wild |\n\n##### Day 1, night: sleep\n\n###### A dream\n\nFog.'), /^##### Day 1, night: sleep/);
});

test('rolling uses your own events, and a reset takes only rolls out', () => {
  const { text, rolled } = rollInLeg(OLD, 'settled', dice(2, 1, 5));
  assert.equal(sayRolled(rolled), 'Rolled 2: something happens to the Scout.');
  assert.match(text, /Riders at the ford\. \|\n\n\*\*Rolled event: Scout\*\*\nRiders at the ford\.\n\n##### Day 1, morning/);
  // Rolled again: in place of the last one.
  const quiet = rollInLeg(text, 'settled', dice(6));
  assert.equal(sayRolled(quiet.rolled), 'Rolled 6: a quiet leg.');
  assert.equal(quiet.text.trim(), OLD.trim());
  // In a new leg it goes under Events, before the arrival.
  const fresh = rollInLeg(TEMPLATE, 'stricken', dice(3, 2)).text;
  assert.match(fresh, new RegExp(`\\*\\*Events\\*\\*\\n%%.*%%\\n\\n\\*\\*Rolled event: Quartermaster\\*\\*\\n${EVENTS.Quartermaster[1]}\\n\\n\\*\\*Arrival\\*\\*`));
  assert.equal(resetLeg(fresh).trim(), TEMPLATE.trim());
  assert.match(rollInLeg('| This leg | |\n| --- | --- |\n| Danger | Stricken |\n\nMud.', 'stricken', dice(1, 1)).text, /Mud\.\n\n\*\*Rolled event: Scout/);
  // Ticks and counts go; what was prepared stays.
  const back = resetLeg(text);
  assert.ok(back.includes('- [ ] Food') && !back.includes('Rolled event') && back.includes('A cart passes.') && /\| Shifts \|\s*\|/.test(back), back);
  // A roll that was written further is yours now.
  const edited = text.replace('**Rolled event: Scout**\nRiders at the ford.', '**Rolled event: Scout**\nRiders at the ford, led by her brother.');
  assert.match(resetLeg(edited), /\*\*Event: Scout\*\*\nRiders at the ford, led by her brother\./);
  const raw = putLegs(PREP, [leg()]).raw;
  assert.match(changeLeg(raw, 'Ashford', 'Fenwick', (t) => rollInLeg(t, 'stricken', dice(1, 1)).text), /Rolled event: Scout/);
});

test('a leg to paste into Foundry', () => {
  const old = legForFoundry('Journey Leg: [[Ashford]] → Fenwick', OLD);
  assert.ok(old.startsWith('#### Journey Leg: Ashford → Fenwick\n\n') && old.includes('##### Day 1, morning: the ferry') && !old.includes('%%'), old);
  // Without days, the scenes are spread over the leg in their order, and a camp is in the evening.
  const mine = withLegBody(setLegField(setLegField(TEMPLATE, 'Length', '120 km, 6 shifts'), 'Travel notes', 'A tent.'), '> [!example] Read aloud\n> White dust.\n\n##### The ferry\n\nBrown water.\n\n**Event: Scout**\nRiders.\n\n##### Camp at the mill\n\n###### A dream\n\nFog.\n\n**Arrival**\nGulls.');
  const out = legForFoundry('Journey Leg: Ashford → Fenwick', mine);
  assert.deepEqual([...out.matchAll(/^##### (.*)$/gm)].map((m) => m[1]), ['Day 1, morning: travel', 'Day 2, morning: The ferry', 'Day 3, evening: Camp at the mill', 'Arrival']);
  for (const said of ['White dust.', '**Event: Scout**\nRiders.', '###### A dream', 'Gulls.', 'A tent.']) assert.ok(out.includes(said), said);
  assert.deepEqual([...legForFoundry('A → B', TEMPLATE).matchAll(/^##### (.*)$/gm)].map((m) => m[1]), ['Arrival'], 'nothing written yet');
  const many = withLegBody(TEMPLATE, ['One', 'Two', 'Night one', 'Three', 'Night two'].map((h) => `##### ${h}\n\nx`).join('\n\n'));
  assert.deepEqual([...legForFoundry('A → B', many).matchAll(/^##### (.*?):/gm)].map((m) => m[1]), ['Day 1, morning', 'Day 1, afternoon', 'Day 2, evening', 'Day 2, night', 'Day 3, evening']);
});
