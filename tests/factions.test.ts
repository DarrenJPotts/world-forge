import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agendaOf, factionsAtWork, goingOn, setAgenda, withGoingOn } from '../shared/factions';
import { carryOver } from '../shared/prep';
import { splitFrontmatter, stripHidden } from '../shared/markdown';
import { renderInfoboxRows } from '../shared/render';
import type { NoteMeta } from '../shared/types';

const of = (raw: string) => agendaOf(splitFrontmatter(raw).data);
const note = (path: string, raw: string) => ({ path, title: path.replace('.md', ''), drawing: false, agenda: of(raw) }) as NoteMeta;

test('a faction’s goal, progress and moves are kept in its note', () => {
  let raw = '---\r\ntype: guild\r\nleader: Orla # for now\r\n---\r\nText\r\n';
  assert.deepEqual(of(raw), { goal: '', done: 0, size: 6, moves: [] });
  raw = setAgenda(raw, { goal: 'Take the river tolls', size: 8 });
  raw = setAgenda(raw, { done: 2, move: 'Bribed the\nlock keeper', day: '2026-04-12' });
  raw = setAgenda(raw, { move: 'Laid low: "quiet"' });
  assert.deepEqual(of(raw), { goal: 'Take the river tolls', done: 2, size: 8, moves: ['2026-04-12: Bribed the lock keeper (2 of 8)', 'Laid low: "quiet"'] });
  assert.match(raw, /leader: Orla # for now\r\n/);
  assert.equal(of(setAgenda(raw, { done: 99 }))!.done, 8);
  assert.equal(of(setAgenda(raw, { done: -1 }))!.done, 0);
  assert.equal(of(setAgenda(raw, { goal: '' }))!.goal, '');
});

test('only factions, and notes that track a goal, have an agenda', () => {
  assert.equal(of('---\ntype: character\ngm_goal: Revenge\n---\n'), undefined);
  assert.equal(of('---\ntype: character\ngm_goal: Revenge\ngm_progress: 1/4\n---\n')!.size, 4);
  const { active, idle } = factionsAtWork([note('A.md', '---\ntype: guild\n---\n'), note('B.md', '---\ntype: guild\ngm_goal: x\n---\n'), note('C.md', '---\ntype: guild\ngm_goal: x\ngm_progress: 3/4\n---\n')]);
  assert.deepEqual([active.map((n) => n.title), idle.map((n) => n.title)], [['C', 'B'], ['A']]);
});

test('players see nothing of it', () => {
  const { data } = splitFrontmatter(setAgenda('---\ntype: guild\n---\n', { goal: 'Secret plan', done: 1, move: 'Secret move' }));
  const env = { resolveNote: () => null, resolveFile: () => null } as never;
  assert.equal(renderInfoboxRows(data, env, { player: true }), '');
  const prep = withGoingOn('# Strong Start\n\nGo\n\n# Scenes\n\nOpen\n', '**[[Guild]]** (1 of 6): Secret plan');
  const seen = stripHidden(prep, { secrets: true });
  assert.ok(!seen.includes('Secret plan') && seen.includes('Open') && seen.includes('Go'));
});

test('the next prep says what is new since the last one', () => {
  const guild = '---\ntype: guild\ngm_goal: Tolls\ngm_progress: 2/6\ngm_moves: ["One (1 of 6)", "Two (2 of 6)"]\n---\n';
  const cult = '---\ntype: cult\ngm_goal: Wake it\n---\n';
  const link = (p: string) => `[[${p.replace('.md', '')}]]`;
  const first = withGoingOn('# Strong Start\n\n# Scenes\n\n## Mill\n', goingOn([note('Guild.md', guild), note('Cult.md', cult)], link, null));
  assert.equal(first, "# Strong Start\n\n# GM: What's Going On\n\n**[[Guild]]** (2 of 6): Tolls\n\n- One (1 of 6)\n- Two (2 of 6)\n\n**[[Cult]]** (0 of 6): Wake it\n\n- Nothing yet.\n\n# Scenes\n\n## Mill\n");
  // Carried over to the next session: the section is replaced, not repeated.
  const moved = setAgenda(cult, { done: 1, move: 'Found the bell' });
  const text = goingOn([note('Guild.md', guild), note('Cult.md', moved)], link, first);
  const second = withGoingOn(carryOver(first, '---\n---\n\n# Strong Start\n'), text);
  assert.equal(second.match(/Going On/g)!.length, 1);
  assert.match(second, /\*\*\[\[Cult\]\]\*\* \(1 of 6\): Wake it\n\n- Found the bell \(1 of 6\)\n\n\*\*\[\[Guild\]\]\*\* \(2 of 6\): Tolls\n\n- Nothing new\. Last: Two \(2 of 6\)\n\n# Scenes/);
  const third = goingOn([note('Guild.md', guild)], link, second);
  assert.match(third, /Nothing new/);
  assert.equal(withGoingOn('Just text', ''), 'Just text');
});
