import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSessionName, recapSection, sessionList } from '../shared/sessions';
import { matchScore } from '../src/components/QuickSwitcher';
import type { NoteMeta } from '../shared/types';

test('session names give numbers, ranges and titles', () => {
  assert.deepEqual(parseSessionName('Session 12-13 - Undertow'), { number: 12, endNumber: 13, title: 'Undertow' });
  assert.deepEqual(parseSessionName('Session 5.md'), { number: 5, endNumber: null, title: '' });
  assert.equal(parseSessionName('Sessions overview'), null);
});

test('the recap section runs to the next heading of its level', () => {
  const body = '# Prep\n\nSecret prep.\n\n## Player recap\n\nThey won.\n\n### Loot\n\nA sword.\n\n## GM notes\n\nNope.';
  assert.equal(recapSection(body), 'They won.\n\n### Loot\n\nA sword.');
  assert.equal(recapSection('## Recap\n\n## Next'), null);
});

const note = (path: string, extra: Partial<NoteMeta> = {}) => ({ path, title: path.split('/').pop()!.replace(/\.md$/, ''), type: null, date: null, year: null, gm: false, drawing: false, ...extra }) as NoteMeta;

test('notes are grouped by session folder, newest first; gm notes give no recap', () => {
  const s = sessionList([
    note('Sessions/Session 9 - Ambush/2. Fight.md'),
    note('Sessions/Session 9 - Ambush/0. Prep.md', { date: 'Spring', recap: { gm: 'GM text', player: 'They fled.' } }),
    note('Sessions/Session 10 - Embers/0. Prep.md', { gm: true, recap: { gm: 'x', player: 'x' } }),
    note('Lore/Dragons.md'),
  ]);
  assert.deepEqual(s.map((x) => [x.number, x.title, x.notes.length]), [[10, 'Embers', 1], [9, 'Ambush', 2]]);
  assert.equal(s[0].recap, null);
  assert.equal(s[1].recap?.player, 'They fled.');
  assert.equal(s[1].date, 'Spring');
  assert.match(s[1].notes[0], /Prep/);
});

test('quick switcher ranks prefixes above substrings above scattered letters', () => {
  assert.ok(matchScore('ils', 'Ilsa Varn') > matchScore('ils', 'The Ilsa Tree'));
  assert.ok(matchScore('varn', 'Ilsa Varn') > matchScore('varn', 'Avarnix'));
  assert.ok(matchScore('ivn', 'Ilsa Varn') > 0);
  assert.equal(matchScore('xyz', 'Ilsa Varn'), 0);
});
