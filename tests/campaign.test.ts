import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCombatant, combatStats, currentTurn, drawRound, foeLines, loadFoes, newEncounter, parseFoe, partyOf, questInfo, questState, questsByState, setPlayed, swapTurns, turnOrder, updateCombatant } from '../shared/campaign';
import { sheetText, setSheetText } from '../shared/handout';
import { sameName } from '../shared/foundry';
import type { NoteMeta } from '../shared/types';

const note = (path: string, extra: Partial<NoteMeta> = {}) => ({ path, title: path.split('/').pop()!.replace('.md', ''), type: null, aliases: [], tags: [], drawing: false, ...extra }) as NoteMeta;

test('foes are read however they are written', () => {
  assert.deepEqual(parseFoe('[[Bestiary/Grey Wolf|Wolf]] x3'), { name: 'Wolf', count: 3, hp: null });
  assert.deepEqual(parseFoe('3 Bandits (10 HP)'), { name: 'Bandits', count: 3, hp: 10 });
  assert.deepEqual(parseFoe('Cultist (HP: 12) x2'), { name: 'Cultist', count: 2, hp: 12 });
  assert.deepEqual(parseFoe('Sphinx'), { name: 'Sphinx', count: 1, hp: null });
  assert.deepEqual(foeLines(['3 Bandits', { Wolf: 2 }, [['Wolf']]]), ['3 Bandits', 'Wolf x2', 'Wolf']);
  assert.deepEqual(foeLines('Wolf x2, Bandit'), ['Wolf x2', 'Bandit']);
});

test('a prepared fight takes numbers from the notes, and numbers its foes', () => {
  const troll = note('Bestiary/Troll.md', { combat: { hp: 30, ferocity: 2, armour: 3 } });
  const e = loadFoes(newEncounter('x'), ['Troll', '3 Bandits (10 HP)', 'Bandit'], (n) => (n === 'Troll' ? troll : null));
  assert.deepEqual(e.combatants.map((c) => [c.name, c.hp, c.turns]), [['Troll', 30, 2], ['Bandit 1', 10, 1], ['Bandit 2', 10, 1], ['Bandit 3', 10, 1], ['Bandit 4', null, 1]]);
  const two = addCombatant(addCombatant(newEncounter(), { name: 'Wolf' }), { name: 'Wolf' });
  assert.deepEqual(two.combatants.map((c) => c.name), ['Wolf 1', 'Wolf 2']);
});

test('initiative: a card for each turn, the party first on a tie, and the fallen skipped', () => {
  let e = addCombatant(newEncounter(), { name: 'Troll', hp: 30, max: 30, turns: 2 });
  e = addCombatant(e, { name: 'Ada', side: 'party' });
  e = drawRound(e, () => 0); // cards in order: 1, 2 for the troll, 3 for Ada
  assert.equal(e.round, 1);
  assert.deepEqual(turnOrder(e).map((t) => t.card), [1, 2, 3]);
  const [first, second, ada] = turnOrder(e);
  assert.deepEqual(currentTurn(setPlayed(e, first, true)), second);
  assert.equal(turnOrder(swapTurns(e, first, ada))[0].id, ada.id);
  assert.equal(currentTurn(updateCombatant(e, first.id, { hp: 0 }))!.id, ada.id);
  // More turns than cards: everyone still gets one.
  const crowd = drawRound(addCombatant(newEncounter(), { name: 'Rat' }, 14));
  assert.ok(crowd.combatants.every((c) => c.cards.length === 1 && c.cards[0] >= 1 && c.cards[0] <= 10));
});

test('numbers for a fight come from stats: or the first stat table', () => {
  assert.deepEqual(combatStats({ HP: 14, Ferocity: 2, armor: '3 (hide)' }, ''), { hp: 14, ferocity: 2, armour: 3 });
  assert.deepEqual(combatStats(undefined, '| Stat | Value |\n|---|---|\n| **HP** | 22 |\n| Movement | 12 |\n\n| HP | 5 |\n'), { hp: 22, movement: 12 });
  assert.equal(combatStats(undefined, 'Nothing here'), null);
});

test('quests: status in plain words, steps from tick boxes, archived ones left out', () => {
  assert.deepEqual(['', 'Active', 'done!', 'On hold', 'Failed', 'Rumour'].map(questState), ['active', 'active', 'done', 'hold', 'failed', 'rumour']);
  const q = questInfo({ status: 'Active', quest_giver: '[[People/Ada Moss|Ada]]' }, '- [x] One\n- [ ] Find the [[Old Mill]]\n');
  assert.deepEqual([q.giver, q.done, q.total, q.next], ['Ada', 1, 2, 'Find the Old Mill']);
  const groups = questsByState([note('Quests/A.md', { quest: q }), note('Archive/B.md', { quest: q })]);
  assert.deepEqual(groups.find((g) => g.id === 'active')!.quests.map((n) => n.title), ['A']);
});

test('the party: marked characters, or the Characters folder kept apart from the NPCs', () => {
  const c = { type: 'character' };
  const plain = [note('03 - Characters/Ada.md', c), note('03 - Characters/NPCs/Bram.md', c), note('Lore/Cid.md', c)];
  assert.deepEqual(partyOf(plain).map((n) => n.title), ['Ada']);
  assert.deepEqual(partyOf([note('Characters/Ada.md', c), note('NPCs/Bram.md', c)]).map((n) => n.title), ['Ada']);
  assert.deepEqual(partyOf([...plain, note('Lore/Dee.md', { ...c, player: 'Sam' })]).map((n) => n.title), ['Dee']);
  assert.deepEqual(partyOf([note('Party/Ada.md', c), note('Party/Bo.md', { ...c, party: false })]).map((n) => n.title), ['Ada']);
});

test('names match between the notes and Foundry', () => {
  assert.ok(sameName('Ada Moss', 'ada  moss'));
  assert.ok(sameName('Ada', 'Ada Moss'));
  assert.ok(!sameName('Ada', 'Adam'));
  assert.ok(!sameName('', 'Ada'));
});

test('the letter box edits only the words players read', () => {
  const raw = '---\ntype: handout\n---\n\nDear all,\n\nCome soon.\n\n## GM Notes\n\nA trap.\n';
  assert.equal(sheetText(raw), 'Dear all,\n\nCome soon.');
  assert.equal(setSheetText(raw, 'Stay away.'), '---\ntype: handout\n---\n\nStay away.\n\n## GM Notes\n\nA trap.\n');
  assert.equal(sheetText('---\ntype: handout\n---\n\nDear %%fake%% all\n'), null);
});
