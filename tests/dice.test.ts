import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDice, rollCheck, rollDice, rollPower, rowFor, rowRange } from '../shared/dice';
import { renderMarkdown, type RenderEnv } from '../shared/markdown';
import { hasStats, renderStatBlock, renderStatFence } from '../shared/statblock';

const env: RenderEnv = { dice: true, resolveNote: () => null, resolveFile: () => null };
const seq = (...values: number[]) => () => values.shift()!;

test('dice are read and rolled', () => {
  assert.deepEqual(rollDice('2d6+3', seq(0, 0.99)), { total: 10, detail: '1 + 6 + 3' });
  assert.deepEqual(rollDice('D20 − 1', seq(0.5)), { total: 10, detail: '11 − 1' });
  assert.deepEqual(rollDice('d66', seq(0.2, 0.9)), { total: 26, detail: '' });
  for (const bad of ['', 'd', '2d', 'd1', '999d6', 'd6; alert(1)', '2d6+']) assert.equal(rollDice(bad), null, bad);
  assert.equal(parseDice('d6+d4+2')!.length, 3);
});

test('skill rolls: at or under succeeds, 1 is a dragon, 20 a demon', () => {
  assert.equal(rollCheck(14, 0, seq(13 / 20)).outcome, 'success');
  assert.equal(rollCheck(14, 0, seq(14 / 20)).outcome, 'failure');
  assert.equal(rollCheck(20, 0, seq(0.99)).outcome, 'demon');
  assert.equal(rollCheck(3, 1, seq(0.9, 0)).outcome, 'dragon');
  assert.equal(rollCheck(14, -1, seq(0, 0.7)).value, 15);
});

test('boons and banes stack, cancel out, and can be added to a roll already made', () => {
  const d = (n: number) => (n - 1) / 20;
  const three = rollCheck(10, 2, seq(d(15), d(9), d(12)));
  assert.deepEqual([three.rolls, three.value, three.outcome], [[15, 9, 12], 9, 'success']);
  // One boon fewer uses the dice there are; a bane turns to the higher of them.
  assert.equal(rollCheck(10, 1, seq(), three.rolls).value, 9);
  assert.equal(rollCheck(10, 0, seq(), three.rolls).value, 15);
  assert.equal(rollCheck(10, -1, seq(), three.rolls).value, 15);
  assert.deepEqual(rollCheck(10, 1, seq(d(1)), [15]).rolls, [15, 1]);
});

test('power rolls: three tiers, edges and banes, and a natural 19', () => {
  const at = (a: number, b: number, bonus = 0, net = 0) => rollPower(bonus, net, undefined, [a, b]);
  assert.deepEqual([at(5, 6).tier, at(6, 6).tier, at(8, 8).tier, at(9, 8).tier], [1, 2, 2, 3]);
  assert.deepEqual([at(5, 5, 2).total, at(5, 5, 2).tier], [12, 2]);
  assert.deepEqual([at(5, 5, 0, 1).total, at(5, 5, 0, 1).tier, at(6, 6, 0, -1).tier], [12, 2, 1]);
  // A double moves the tier and adds nothing.
  assert.deepEqual([at(5, 5, 0, 2).total, at(5, 5, 0, 2).tier, at(9, 8, 0, -2).tier, at(9, 8, 0, 5).tier], [10, 2, 2, 3]);
  assert.deepEqual([at(10, 9, -5, -2).tier, at(10, 9).natural, at(9, 9).natural], [3, true, false]);
});

test('a roll finds its row', () => {
  assert.deepEqual(rowRange('**1–5**'), [1, 5]);
  assert.deepEqual(rowRange('4 - 6 Wolves'), [4, 6]);
  assert.deepEqual(rowRange('00'), [100, 100]);
  assert.deepEqual(rowRange('11+'), [11, Infinity]);
  assert.equal(rowRange('Nudge'), null);
  assert.equal(rowFor(4, ['1', '2', '3–4', '5', '6']), 2);
  assert.equal(rowFor(7, ['1', '2']), -1);
});

test('dice in text become buttons, but not in code, links or words', () => {
  const html = renderMarkdown('Takes 2D8 + 2 damage. `1d6` [d6 rules](x) the d6s, D&D5, room d-6, 3rd6x', env);
  assert.equal(html.match(/wa-dice/g)?.length, 1);
  assert.match(html, /data-roll="2d8\+2"[^>]*>2D8 \+ 2</);
  assert.doesNotMatch(renderMarkdown('Takes 2D8.', { ...env, dice: false }), /wa-dice/);
});

test('a table headed by a die can be rolled on', () => {
  const html = renderMarkdown('| **D6** | Event |\n|---|---|\n| 1–3 | Rain, 1d4 hours |\n| 4–6 | [[#Storms]] |\n', env);
  assert.match(html, /<table class="wa-roll-table">/);
  assert.match(html, /<th><button[^>]*data-roll="d6" data-table="1"[^>]*>D6<\/button><\/th>/);
  assert.match(html, /<a class="wikilink" href="#storms" data-toc="storms">/);
  // A column that only mentions a die is not one.
  assert.doesNotMatch(renderMarkdown('| d6 | Cost |\n|---|---|\n| Sword | 10 |\n', env), /wa-roll-table/);
});

test('a table pasted with tabs is a table too', () => {
  const html = renderMarkdown('**Targets**\nd4\tTarget\n1\tHound\n2\tHorse\n3 - 4 Rider\n\nAfter.', env);
  assert.match(html, /<p><strong>Targets<\/strong><\/p>\s*<table class="wa-roll-table">/);
  assert.match(html, /<td>3 - 4<\/td>\s*<td>Rider<\/td>/);
  assert.match(html, /<p>After\.<\/p>/);
  // Ordinary text with a tab stays text.
  assert.doesNotMatch(renderMarkdown('d6\tthings\nand more words', env), /<table/);
});

test('a Stat | Value table is a stat block, with skills to roll', () => {
  const html = renderMarkdown('| Stat | Value |\n|---|---|\n| Ferocity | 2 |\n| HP | 60 |\n| Movement | 10 |\n| Skills | AWARENESS 14, SLEIGHT OF HAND 9, moves 20 metres |\n', env);
  assert.match(html, /wa-stat-table/);
  assert.match(html, /data-check="14" data-name="AWARENESS"/);
  assert.match(html, /data-check="9" data-name="SLEIGHT OF HAND"/);
  assert.equal(html.match(/data-check/g)?.length, 2);
  assert.doesNotMatch(renderMarkdown('| Size | Cost |\n|---|---|\n| Movement | 2 |\n', env), /wa-stat-table/);
});

test('stats from frontmatter', () => {
  const stats = { hp: 40, ferocity: 2, armour: 3, str: 16, skills: 'Awareness 14, Sneaking 12', traits: { 'Thick hide': 'Halves 1D6 damage' }, attacks: ['Bite! | 2D8 damage', 'Roar | Everyone flees'], weakness: '<b>fire</b>' };
  assert.equal(hasStats(stats), true);
  assert.equal(hasStats({ hp: null }), false);
  const html = renderStatBlock('Troll', stats, env);
  // In the usual order, whatever order they were written in.
  assert.ok(html.indexOf('Ferocity') < html.indexOf('Armour') && html.indexOf('Armour') < html.indexOf('<dt>HP'));
  assert.match(html, /data-pool="HP"/);
  assert.match(html, /data-check="12" data-name="Sneaking"/);
  assert.match(html, /data-roll="d2" data-table="1"/);
  assert.match(html, /data-roll="2d8"/);
  assert.match(html, /Weakness/);
});

test('a statblock block is for the GM unless it is public', () => {
  assert.match(renderStatFence('hp: 10\nferocity: 1', 'Wolf', env, false)!, /Wolf/);
  assert.equal(renderStatFence('hp: 10', 'Wolf', env, true), '');
  assert.match(renderStatFence('hp: 10\npublic: true', 'Wolf', env, true)!, /Wolf/);
  assert.equal(renderStatFence('hp: [', 'Wolf', env, false), null);
});
