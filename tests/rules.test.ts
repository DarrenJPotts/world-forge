import assert from 'node:assert/strict';
import { test } from 'node:test';
import YAML from 'yaml';
import { addCombatant, changeHp, combatStats, isDown, loadFoes, newEncounter, nextSides, parseFoe, standing, stateOf, takeTurn, updateCombatant, type Encounter } from '../shared/campaign';
import { abilitiesOf, isDrawSteel, readAbility } from '../shared/dsblock';
import { budgetOf, maliceFor, typical } from '../shared/drawsteel';
import { NEW_NOTE, readParts } from '../shared/makers';
import { renderMarkdown, splitFrontmatter, type RenderEnv } from '../shared/markdown';
import { dsGaps, foeLine, putTypical, readDsSheet, readFoe, setDsNumber, setNamed, sheetSystem } from '../shared/monsters';
import { findRules, SYSTEMS, systemOf } from '../shared/rules';
import { renderStatBlock, renderStatFence } from '../shared/statblock';
import type { NoteMeta } from '../shared/types';

const env: RenderEnv = { dice: true, resolveNote: () => null, resolveFile: () => null };
const note = (title: string, combat: NoteMeta['combat']) => ({ path: `${title}.md`, title, aliases: [], combat }) as unknown as NoteMeta;
const data = (raw: string) => splitFrontmatter(raw).data;

const REAVER = `level: 2
organization: Horde
role: Harrier
ev: 4
stamina: 20
speed: 6
size: 1S
stability: 0
free_strike: 2
might: -2
agility: 2
abilities:
  - |-
    Hooked Knife | Main action · Melee 1 · One creature
    Power roll +2
    11 or lower: 4 damage
    12-16: 5 damage
    17+: 7 damage; M < 2 slowed (save ends)
    2 Malice: It shifts 2 squares.
villain_actions:
  - Vanish | Everyone loses sight of it.
traits: { Slippery: It ignores difficult terrain. }
`;

// The Obsidian plugin's way of writing the same.
const PLUGIN = `name: Reef Warden
level: 3
organization: Minion
role: Support
keywords: [Humanoid]
ev: "5 for four minions"
stamina: "7"
speed: 5
immunities: ["-"]
weaknesses: [Fire 2]
with_captain: +1 bonus to speed
might: +1
features:
  - type: feature
    feature_type: ability
    name: Net
    ability_type: Signature Ability
    keywords: [Ranged, Strike]
    usage: Main action
    distance: Ranged 5
    target: One creature per minion
    effects:
      - roll: Power Roll + 2
        tier1: 2 damage
        tier2: 4 damage
        tier3: 5 damage
      - cost: 1 Malice
        effect: The target is slowed.
  - type: feature
    feature_type: ability
    name: Tide Turns
    ability_type: Villain Action 1
    usage: "-"
    distance: Self
    effects:
      - name: Effect
        effect: It moves.
  - type: feature
    feature_type: trait
    name: Gills
    effects:
      - effect: It breathes water.
`;

test('the vault’s system: Dragonbane unless another is chosen', () => {
  assert.deepEqual([systemOf(undefined), systemOf('drawsteel'), systemOf('constructor')], ['dragonbane', 'drawsteel', 'dragonbane']);
  for (const s of Object.values(SYSTEMS)) {
    const titles = s.reference.map((x) => x.title);
    assert.equal(new Set(titles).size, titles.length);
    for (const e of [...s.conditions, ...s.reference.flatMap((x) => x.entries)]) assert.ok(e.title && renderMarkdown(e.text, env).length > 10, e.title);
  }
  // The licence asks for this, word for word.
  assert.match(SYSTEMS.drawsteel.credit, /Worldforge is an independent product published under the DRAW STEEL Creator License and is not affiliated with MCDM Productions, LLC\. DRAW STEEL © 2026 MCDM Productions, LLC\./);
});

test('rules are found by every word', () => {
  assert.deepEqual(findRules(SYSTEMS.dragonbane, 'death successes three').flatMap((s) => s.entries.map((e) => e.title)), ['Death rolls']);
  assert.ok(findRules(SYSTEMS.drawsteel, 'taunted')[0].entries.length);
  assert.deepEqual(findRules(SYSTEMS.drawsteel, 'ferocity'), []);
});

test('a Draw Steel stat block, written plainly', () => {
  const stats = YAML.parse(REAVER);
  assert.equal(isDrawSteel(stats), true);
  assert.deepEqual(combatStats(stats, ''), { hp: 20, system: 'drawsteel', ev: 4, level: 2, movement: 6, role: 'Horde Harrier', size: '1S' });
  const html = renderStatBlock('Reaver', stats, env);
  assert.match(html, /Level 2 Horde Harrier · EV 4/);
  assert.match(html, /data-pool="Stamina"><dt>Stamina<\/dt><dd>20/);
  assert.match(html, /<dt>Might<\/dt><dd>−2<[\s\S]*<dt>Agility<\/dt><dd>\+2</);
  assert.match(html, /data-power="2" data-name="Hooked Knife"/);
  assert.match(html, /data-tier="3"><dt>17\+<\/dt><dd>7 damage; M &lt; 2 slowed/);
  assert.match(html, /<b>2 Malice:<\/b> It shifts/);
  assert.match(html, /Villain actions<\/h4>[\s\S]*Vanish[\s\S]*Traits<\/h4>[\s\S]*Slippery/);
});

test('the blocks of the Obsidian plugin are read too, and are the GM’s', () => {
  const all = abilitiesOf(YAML.parse(PLUGIN));
  assert.deepEqual([all.abilities, all.villain, all.traits].map((l) => l.map((a) => a.name)), [['Net'], ['Tide Turns'], ['Gills']]);
  assert.deepEqual(all.abilities[0].parts, [{ kind: 'roll', bonus: 2, tiers: ['2 damage', '4 damage', '5 damage'] }, { kind: 'text', label: '1 Malice', text: 'The target is slowed.' }]);
  const html = renderStatFence(PLUGIN, 'x', env, false)!;
  assert.match(html, /Reef Warden[\s\S]*Weakness<\/dt><dd>Fire 2/);
  assert.doesNotMatch(html, /Immunity/);
  assert.equal(renderStatFence(PLUGIN, 'x', env, true), '');
  // A block in the text brings its numbers to a fight.
  assert.deepEqual(combatStats(undefined, `Text.\n\n\`\`\`ds-sb\n${PLUGIN}\`\`\`\n`), { hp: 7, system: 'drawsteel', ev: 5, level: 3, movement: 5, role: 'Minion Support' });
  assert.equal(combatStats(undefined, '```ds-sb\nscc.v1:mcdm.monsters.v1/x\n```\n'), null);
  // Without the block drawn, nothing of it gets out.
  assert.doesNotMatch(renderMarkdown(`\`\`\`ds-statblock\n${PLUGIN}\`\`\``, env), /Reef/);
});

test('tiers are read however they are written', () => {
  for (const [a, b, c] of [['≤11: x', '12–16: y', '17+: z'], ['- **≤11:** x', '- **12-16:** y', '- **17+:** z'], ['t1: x', 'tier 2: y', '17 or higher: z'], ['<= 11 x', '12 to 16 y', '17+ z']])
    assert.deepEqual(readAbility('A', `Power Roll + 3:\n${a}\n${b}\n${c}`).parts, [{ kind: 'roll', bonus: 3, tiers: ['x', 'y', 'z'] }], a);
  assert.deepEqual(readAbility('A', '2d10 − 1\n17+: 11 damage').parts, [{ kind: 'roll', bonus: -1, tiers: ['', '', '11 damage'] }]);
});

test('Dragonbane creatures stay Dragonbane’s', () => {
  assert.equal(isDrawSteel({ hp: 20, ferocity: 2, size: 'Large' }), false);
  assert.equal(isDrawSteel({ stamina: 5, size: 'Normal' }), false);
  const html = renderStatBlock('Troll', { hp: 40, ferocity: 2, skills: 'Awareness 12' }, env);
  assert.match(html, /data-check="12" data-name="Awareness" data-npc="1"/);
  // A hero's roll can be pushed.
  assert.doesNotMatch(renderStatBlock('Ada', { hp: 14, skills: 'Awareness 12' }, env), /data-npc/);
});

test('an encounter’s budget: five heroes of level 1 are worth 30', () => {
  const foes = (ev: number) => [{ name: 'Ogre', count: 1, stats: { hp: 9, ev, level: 1, role: 'Platoon Brute' } }];
  const party = { heroes: 5, level: 1, victories: 0 };
  const level = (ev: number, p = party) => budgetOf(foes(ev), p)!.level;
  assert.deepEqual([23, 24, 29, 30, 36, 37, 48, 49].map((n) => level(n)), ['Trivial', 'Easy', 'Easy', 'Standard', 'Standard', 'Hard', 'Hard', 'Extreme']);
  // Two Victories are one more hero.
  assert.equal(budgetOf(foes(30), { ...party, victories: 2 })!.strength, 36);
  const minions = budgetOf([{ name: 'Rat', count: 8, stats: { hp: 4, ev: 3, level: 1, role: 'Minion Harrier' } }, { name: 'Stranger', count: 1 }], party)!;
  assert.equal(minions.ev, 6);
  assert.match(minions.notes.join(), /No EV for Stranger/);
  assert.match(budgetOf([{ name: 'Old One', count: 1, stats: { hp: 9, ev: 84, level: 3, role: 'Solo' } }], party)!.notes.join(), /too high a level/);
  assert.equal(budgetOf([{ name: 'Stranger', count: 1 }], party), null);
});

test('Malice: Victories once, then heroes and the round', () => {
  assert.deepEqual([maliceFor(1, 5, 3), maliceFor(2, 5, 3)], [9, 7]);
});

const battle = (): Encounter => {
  const find = (n: string) => ({ Rat: note('Rat', { hp: 5, role: 'Minion Harrier', system: 'drawsteel' }), Ogre: note('Ogre', { hp: 40, role: 'Platoon Brute', system: 'drawsteel' }), Wyrm: note('Wyrm', { hp: 200, role: 'Solo', system: 'drawsteel' }) })[n] ?? null;
  let e = loadFoes(newEncounter('x', 'drawsteel'), ['Rat x10', '2 Ogres'], find);
  e = addCombatant(e, { name: 'Ada', side: 'party', hp: 30, max: 30 });
  return { ...addCombatant(e, { name: 'Bram', side: 'party', hp: 25, max: 25 }), victories: 1 };
};

test('minions come as squads, and each line of foes is a group', () => {
  const e = battle();
  assert.deepEqual(e.combatants.filter((c) => c.side === 'foe').map((c) => [c.name, c.hp, c.squad?.count, c.group]), [['Rat 1', 40, 8, 1], ['Rat 2', 10, 2, 2], ['Ogre 1', 40, undefined, 3], ['Ogre 2', 40, undefined, 3]]);
  const hurt = changeHp(e, e.combatants[0].id, -11).combatants[0];
  assert.equal(standing(hurt), 6);
  assert.equal(stateOf(hurt, 'drawsteel'), '');
});

test('the sides take turns, groups act together, and the one with turns left finishes', () => {
  let e = nextSides(battle(), 'foe');
  assert.deepEqual([e.round, e.up, e.malice], [1, 'foe', 4]);
  const id = (name: string) => e.combatants.find((c) => c.name === name)!.id;
  e = takeTurn(e, id('Ogre 1'));
  assert.equal(e.up, 'party');
  assert.deepEqual(e.combatants.filter((c) => c.played.length).map((c) => c.name), ['Ogre 1', 'Ogre 2']);
  e = takeTurn(e, id('Ada'));
  // Pressed by mistake: back to the heroes.
  e = takeTurn(e, id('Ada'), true);
  assert.equal(e.up, 'party');
  e = takeTurn(takeTurn(e, id('Ada')), id('Rat 1'));
  e = takeTurn(e, id('Bram'));
  assert.equal(e.up, 'foe');
  e = takeTurn(e, id('Rat 2'));
  assert.equal(e.up, null);
  e = nextSides(e);
  assert.deepEqual([e.round, e.up, e.malice], [2, 'foe', 8]);
  // Nobody left on one side: the other has the round.
  const alone = { ...e, combatants: e.combatants.map((c) => (c.side === 'foe' ? { ...c, hp: 0 } : c)) };
  assert.equal(nextSides(alone).up, 'party');
});

test('a solo takes two turns a round', () => {
  const e = loadFoes(newEncounter('x', 'drawsteel'), ['Wyrm'], () => note('Wyrm', { hp: 200, role: 'Solo' }));
  const once = takeTurn(nextSides(e, 'foe'), e.combatants[0].id);
  assert.equal(once.up, 'foe');
  assert.equal(takeTurn(once, e.combatants[0].id).up, null);
});

test('Draw Steel heroes go below 0 and die at minus half', () => {
  const start = addCombatant(newEncounter('x', 'drawsteel'), { name: 'Ada', side: 'party', hp: 31, max: 31 });
  const id = start.combatants[0].id;
  const after = (by: number) => changeHp(start, id, by).combatants[0];
  assert.deepEqual([-15, -16, -31, -45, -46, -99].map((n) => stateOf(after(n), 'drawsteel')), ['', 'Winded', 'Dying', 'Dying', 'Dead', 'Dead']);
  assert.equal(after(-99).hp, -15);
  assert.equal(changeHp(changeHp(start, id, -40), id, 10).combatants[0].hp, 1);
});

test('Dragonbane heroes make death rolls at 0', () => {
  const start = addCombatant(newEncounter(), { name: 'Ada', side: 'party', hp: 5, max: 12 });
  const id = start.combatants[0].id;
  const c = (e: Encounter) => e.combatants[0];
  let e = changeHp(start, id, -8);
  assert.deepEqual([c(e).hp, c(e).death, stateOf(c(e))], [0, { good: 0, bad: 0 }, 'Death rolls']);
  // Hurt while down: a failure.
  e = changeHp(e, id, -1);
  assert.equal(c(e).death!.bad, 1);
  assert.equal(c(changeHp(e, id, 4)).death, undefined);
  assert.equal(isDown(c(updateCombatant(e, id, { death: { good: 0, bad: 3 } }))), true);
  // As far below 0 as their full hit points, in one blow.
  assert.equal(stateOf(c(changeHp(start, id, -16))), 'Death rolls');
  assert.equal(stateOf(c(changeHp(start, id, -17))), 'Dead');
});

test('Stamina in a line of foes', () => {
  assert.deepEqual(parseFoe('2 Guards (20 Stamina)'), { name: 'Guards', count: 2, hp: 20 });
  assert.equal(foeLine({ ...readFoe('Guard x2'), src: undefined, hp: 20 }, () => false, 'Stamina'), '2 Guard (20 Stamina)');
});

test('a new creature has the numbers its kind usually has', () => {
  assert.deepEqual(typical(1, 'Minion', 'Harrier'), { ev: 3, stamina: 4, freeStrike: 1, best: 2, damage: [1, 2, 3] });
  assert.deepEqual(typical(1, 'Platoon', 'Brute'), { ev: 6, stamina: 40, freeStrike: 4, best: 2, damage: [6, 9, 12] });
  for (const org of ['Minion', 'Horde', 'Platoon', 'Elite', 'Leader', 'Solo'] as const)
    for (let level = 1; level <= 10; level++) {
      const t = typical(level, org, 'Harrier');
      assert.ok(t.damage[0] <= t.damage[1] && t.damage[1] <= t.damage[2] && t.damage[0] > 0, `${org} ${level}`);
    }
  let raw = putTypical(NEW_NOTE.creature, 3, 'Solo', '');
  const s = readDsSheet(data(raw));
  assert.deepEqual([s.numbers.Organization, s.numbers.EV, s.abilities.length, s.villain.length], ['Solo', '60', 1, 3]);
  assert.deepEqual(dsGaps(s), []);
  assert.match(renderStatBlock('Wyrm', data(raw).stats as Record<string, unknown>, env), /data-power="3"[\s\S]*data-tier="3"/);
  assert.equal(splitFrontmatter(raw).body, splitFrontmatter(NEW_NOTE.creature).body);
  // Changed and written again, an ability keeps its lines.
  raw = setNamed(setDsNumber(raw, 'Stamina', '99'), 'abilities', s.abilities);
  assert.deepEqual([readDsSheet(data(raw)).abilities, combatStats(data(raw).stats, '')!.hp], [s.abilities, 99]);
});

test('whose sheet a creature is on', () => {
  assert.equal(sheetSystem({}, 'drawsteel'), 'drawsteel');
  assert.equal(sheetSystem({ stats: { hp: 9, ferocity: 1 } }, 'drawsteel'), 'dragonbane');
  assert.equal(sheetSystem({ stats: YAML.parse(REAVER) }, 'dragonbane'), 'drawsteel');
  assert.equal(readDsSheet({ stats: YAML.parse(PLUGIN) }).elsewhere, true);
  const table = '| Stat | Value |\n|---|---|\n| Level | 1 |\n| Stamina | 15 |\n| EV | 3 |\n';
  assert.equal(readParts(table, 'creature').some((p) => p.kind === 'numbers'), true);
  assert.equal(combatStats(undefined, table)!.system, 'drawsteel');
});
