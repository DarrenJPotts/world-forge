import test from 'node:test';
import assert from 'node:assert/strict';
import { combatStats, foeLines } from '../shared/campaign';
import { fresh, NEW_NOTE, readParts, writeParts, sidesOf, withSides, type PartOf } from '../shared/makers';
import { splitFrontmatter } from '../shared/markdown';
import {
  clockLine, creatureGaps, damageOf, dangerOf, fightersOf, foeLine, noteDamage, putSheet, readClock, readFoe, readPlan, readSheet, readWave, setLines, setNamed, setNumber, setOpen, setSkills, SHAPES, sheetFrom, turnDamage, waveLine, waveRound,
} from '../shared/monsters';
import { renderInfoboxRows } from '../shared/render';
import { renderStatBlock } from '../shared/statblock';
import type { NoteMeta } from '../shared/types';

const env = { resolveNote: () => null, resolveFile: () => null };
const data = (raw: string) => splitFrontmatter(raw).data;

const hound = `---
type: creature
---
A pale dog.

### Stat Block

| Attribute | Value |
|---|---|
| **Ferocity** | 2 |
| **Armor** | 1 |
| **HP** | 24 |

### Attacks (D6)
| D6 | Attack | Effect |
|---|---|---|
| **1–4** | **Bite** | One target. **2D6 piercing damage**. |
| **5** | **Rush** | Moves 4 metres, then uses Bite. |
| **6** | **Howl** | Everyone who hears it is Scared. |

After the table.
`;

test('a creature’s tables are read as rows, and written back as they were', () => {
  const parts = readParts(hound, 'creature');
  assert.equal(writeParts(hound, parts), hound);
  assert.deepEqual(parts.map((p) => p.kind), ['text', 'text', 'numbers', 'text', 'text', 'rolls', 'text']);
  const numbers = parts.find((p): p is PartOf<'numbers'> => p.kind === 'numbers')!;
  const rolls = parts.find((p): p is PartOf<'rolls'> => p.kind === 'rolls')!;
  assert.deepEqual(numbers.rows.map((r) => [r.label, r.value]), [['Ferocity', '2'], ['Armor', '1'], ['HP', '24']]);
  assert.deepEqual([rolls.rows[0].roll, rolls.rows[0].name, sidesOf(rolls)], ['1–4', 'Bite', 6]);
  const changed = writeParts(hound, parts.map((p) => {
    if (p === numbers) return { ...numbers, rows: numbers.rows.map((r, i) => (i === 2 ? fresh(r, { value: '30' }) : r)) };
    if (p === rolls) return withSides({ ...rolls, rows: rolls.rows.map((r, i) => (i === 2 ? fresh(r, { text: 'One | two\nthree' }) : r)) }, 8);
    return p;
  }));
  assert.equal(changed, hound.replace('| **HP** | 24 |', '| **HP** | 30 |').replace('| D6 |', '| D8 |').replace('Everyone who hears it is Scared.', 'One \\| two<br>three'));
  const again = readParts(changed, 'creature').find((p): p is PartOf<'rolls'> => p.kind === 'rolls')!;
  assert.equal(again.rows[2].text, 'One | two\nthree');
});

test('other tables, and tables in code, are left as text', () => {
  const raw = '| Name | Trade |\n|---|---|\n| Orla | Smith |\n\n```\n| D6 | x |\n|---|---|\n| 1 | a |\n```\n';
  assert.deepEqual(readParts(raw, 'creature').map((p) => p.kind), ['text']);
  assert.equal(writeParts(raw, readParts(raw, 'creature')), raw);
});

test('a creature’s sheet is kept in its details, and the stat block shows it', () => {
  let raw = NEW_NOTE.creature;
  raw = setNumber(raw, 'HP', '20');
  raw = setNumber(raw, 'Damage bonus', 'D4');
  raw = setSkills(raw, 'Awareness 12, Sneaking 14, Swimming');
  raw = setNamed(raw, 'attacks', [{ name: 'Claws!', text: 'Rakes one target. 2D6 slashing damage.' }, { name: '', text: 'Note: it hides.' }, { name: 'Roar', text: '' }, { name: '', text: '' }]);
  const s = readSheet(data(raw));
  assert.deepEqual(s.numbers, { HP: '20', 'Damage bonus': 'D4' });
  assert.equal(s.skills, 'Awareness 12, Sneaking 14');
  assert.deepEqual(s.attacks, [{ name: 'Claws!', text: 'Rakes one target. 2D6 slashing damage.' }, { name: '', text: 'Note: it hides.' }, { name: 'Roar', text: '' }]);
  assert.match(renderStatBlock('Marrow Hound', data(raw).stats as Record<string, unknown>, env), /D3[\s\S]*Claws![\s\S]*Roar/);
  assert.equal(readSheet(data(setOpen(raw, true))).open, true);
  // Emptied again, nothing is left behind; the body never changed.
  const bare = setNamed(setSkills(setNumber(setNumber(raw, 'HP', ''), 'Damage bonus', ''), ''), 'attacks', []);
  assert.equal(data(bare).stats, undefined);
  assert.equal(splitFrontmatter(raw).body, splitFrontmatter(NEW_NOTE.creature).body);
  // Written another way, it keeps its own names.
  assert.match(setNumber('---\nstats:\n  hit points: 8\n---\n', 'HP', '9'), /hit points: 9/);
});

test('a new creature starts from a shape, or from another’s tables', () => {
  for (const shape of SHAPES) {
    const raw = putSheet(NEW_NOTE.creature, shape.sheet);
    assert.deepEqual(readSheet(data(raw)), shape.sheet);
    assert.ok(combatStats(data(raw).stats, '')!.hp > 0);
    assert.deepEqual(creatureGaps(shape.sheet.numbers, shape.sheet.attacks, null), []);
  }
  const copy = sheetFrom(hound);
  assert.deepEqual(copy.numbers, { Ferocity: '2', Armour: '1', HP: '24' });
  // As likely as before: four of the six are the bite.
  assert.deepEqual(copy.attacks.map((a) => a.name), ['Bite', 'Bite', 'Bite', 'Bite', 'Rush', 'Howl']);
});

test('what an attack does on average', () => {
  assert.equal(damageOf('Takes **2D8 slashing damage**.'), 9);
  assert.equal(damageOf('Moves D6 metres. D8+2 damage.'), 6.5);
  assert.equal(damageOf('Moves D6 metres.'), null);
  assert.equal(turnDamage([{ name: 'Bite', text: '2D6 damage' }, { name: 'Howl', text: 'Scared.' }]), 3.5);
  assert.equal(turnDamage([{ name: 'Howl', text: 'Scared.' }]), null);
  // The rush bites too.
  assert.ok(Math.abs(noteDamage(data(hound), hound)! - (5 * 7) / 6) < 0.001);
});

test('gaps in an attack table are pointed out', () => {
  const a = (roll: string) => ({ roll, name: roll, text: 'x' });
  assert.deepEqual(creatureGaps({ HP: '9', Ferocity: '1' }, [a('1-2'), a('2-3'), a('5')], 6), ['Nothing happens on a roll of 4, 6.', 'More than one attack for a roll of 2.']);
  assert.equal(creatureGaps({}, [], null).length, 3);
});

test('foes, reinforcements and clocks', () => {
  const isNote = (n: string) => n === 'Marrow Hound';
  assert.equal(foeLine({ ...readFoe('2 Guards (12 HP)') }, isNote), '2 Guards (12 HP)');
  assert.equal(foeLine({ name: 'Marrow Hound', count: 3, hp: null }, isNote), '[[Marrow Hound]] x3');
  assert.equal(foeLine({ name: 'Guard', count: 2, hp: 12 }, isNote), '2 Guard (12 HP)');
  assert.deepEqual(readWave('Round 3 | [[Marrow Hound|hounds]] x2, 2 Guards'), { when: 'Round 3', foes: ['[[Marrow Hound|hounds]] x2', '2 Guards'] });
  assert.equal(waveRound(readWave('Round 3 | 2 Guards')), 3);
  assert.equal(waveRound(readWave('When the gate falls | 2 Guards')), null);
  assert.deepEqual(readClock('The gate holds | 1/4'), { name: 'The gate holds', done: 1, max: 4 });
  let raw = setLines(NEW_NOTE.encounter, 'foes', ['[[Marrow Hound]] x3', '2 Guards (12 HP)']);
  raw = setLines(raw, 'waves', [waveLine({ when: 'Round 3', foes: ['[[Marrow Hound]]'] })]);
  raw = setLines(raw, 'clocks', [clockLine({ name: 'The gate holds', done: 0, max: 4 })]);
  assert.deepEqual(foeLines(data(raw).foes), ['[[Marrow Hound]] x3', '2 Guards (12 HP)']);
  assert.deepEqual(readPlan(data(raw)), { objective: '', waves: [{ when: 'Round 3', foes: ['[[Marrow Hound]]'] }], clocks: [{ name: 'The gate holds', done: 0, max: 4 }] });
  assert.equal(data(setLines(raw, 'waves', [])).waves, null);
  // Players don't read who is waiting for them.
  assert.doesNotMatch(renderInfoboxRows(data(raw), env, { player: true }), /Hound|gate/);
  assert.match(renderInfoboxRows(data(raw), env, { player: false }), /Hound[\s\S]*Round 3: [\s\S]*The gate holds: 0\/4/);
});

test('the danger of a fight grows with its foes, and falls with more heroes', () => {
  const party = { heroes: 4, hp: 14, damage: 9, armour: 2 };
  const hounds = (count: number) => [[{ name: 'Hound', count, hp: 20, stats: { hp: 20, damage: 7, ferocity: 1 } }]];
  const share = (n: number, heroes = 4) => dangerOf(hounds(n), { ...party, heroes })!.share;
  assert.ok(share(1) < share(3) && share(3) < share(6));
  assert.ok(share(3, 5) < share(3, 3));
  assert.equal(dangerOf(hounds(1), party)!.level, 'Light');
  assert.equal(dangerOf(hounds(8), party)!.level, 'Deadly');
  assert.equal(dangerOf([], party), null);
  // Coming one after the other is easier than all at once.
  assert.ok(dangerOf([...hounds(2), ...hounds(2)], party)!.taken < dangerOf(hounds(4), party)!.taken);
  const note = { title: 'Bandit', combat: { hp: 10, damage: 5 } } as NoteMeta;
  const f = fightersOf(['3 Bandits', 'Stranger'], (n) => (n === 'Bandit' ? note : null));
  assert.equal(f[0].stats?.hp, 10);
  assert.deepEqual(dangerOf([f], party)!.guessed, ['Stranger']);
});
