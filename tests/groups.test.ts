import test from 'node:test';
import assert from 'node:assert/strict';
import { byFolder, byKind, byTens, noteGroups, type Group } from '../shared/groups';
import { placeGroups, readParts } from '../shared/makers';
import { TYPE_CHOICES } from '../shared/details';
import type { NoteMeta } from '../shared/types';

const note = (path: string, type: string | null = 'character') => ({ path, type, title: path.split('/').pop()!.replace('.md', '') }) as NoteMeta;
const shape = (groups: Group<NoteMeta>[]) => groups.map(([name, list]) => `${name}: ${list.map((n) => n.title).join(', ')}`);

test('notes of one kind are under the folders they are in', () => {
  assert.deepEqual(
    shape(byFolder([
      note('03 - People/NPCs/Harrow/Zed.md'), note('03 - People/NPCs/Harrow/Abe.md'), note('03 - People/Ada.md'),
      note('03 - People/NPCs/2 - Guild/Masters/Old/Bo.md'), note('03 - People/NPCs/Loose.md'),
    ])),
    ['People: Ada, Loose', 'Guild › Masters: Bo', 'Harrow: Abe, Zed'],
  );
  assert.deepEqual(shape(byFolder([note('Items/B.md', 'item'), note('Items/A.md', 'item')])), ['Items: A, B']);
  assert.deepEqual(shape(byFolder([note('A.md'), note('People/B.md')])), ['No folder: A', 'People: B']);
  assert.deepEqual(byFolder([]), []);
});

test('notes of many kinds are under what they are', () => {
  const list = [note('a/Plain.md', null), note('a/Fort.md', 'settlement'), note('a/Guild.md', 'organization'), note('a/Bo.md'), note('b/Clan.md', 'faction'), note('b/Odd.md', 'tavern')];
  assert.deepEqual(shape(noteGroups(list)), ['Characters: Bo', 'Organizations: Clan, Guild', 'Settlements: Fort', 'Taverns: Odd', 'Other notes: Plain']);
});

test('every kind of article has a heading', () => {
  const groups = byKind(TYPE_CHOICES, (t) => t.id);
  assert.deepEqual(groups.map(([name]) => name), ['People and beliefs', 'Places', 'For the game', 'Things and magic', 'History and lore']);
  assert.equal(groups.flatMap(([, l]) => l).length, TYPE_CHOICES.length);
});

test('sessions are by tens once there are many', () => {
  const upTo = (n: number) => Array.from({ length: n }, (_, i) => ({ number: n - i }));
  assert.deepEqual(byTens(upTo(5)).map(([name, l]) => [name, l.length]), [['', 5]]);
  assert.deepEqual(byTens(upTo(21)).map(([name, l]) => [name, l.length]), [['Sessions 20 to 29', 2], ['Sessions 10 to 19', 10], ['Sessions 1 to 9', 9]]);
});

test('the places of a prep: smaller ones are under the bigger ones', () => {
  const names = (raw: string) => placeGroups(readParts(raw, 'session')).map(([name, l]) => [name, l.map((x) => x.name)]);
  assert.deepEqual(
    names('# Scenes\n## Tonight\n#### A\n- [ ] Scene complete\n## If they go there\n### City\n#### B\n- [ ] Scene complete\n### Road\n#### C\n- [ ] Scene complete\n## Later\n\n# Clues\n'),
    [['', ['Tonight']], ['If they go there', ['Not in a smaller group', 'City', 'Road']], ['', ['Later']]],
  );
  assert.deepEqual(names('# Notes\nx\n'), []);
});
