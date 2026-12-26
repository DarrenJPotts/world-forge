import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchNotes } from '../shared/search';
import { addSessionNotes } from '../shared/prep';

const doc = (title: string, body = '', aliases: string[] = []) => ({ path: `${title}.md`, title, aliases, body });

test('names come before text, and text brings the line it is in', () => {
  const docs = [
    doc('The Mill', '## Cellar\n- The **miller** hides a [[Silver Key|key]] under the stone.'),
    doc('Silver Key', 'Opens the cellar.'),
    doc('Ánna', 'Owes money.', ['The Miller']),
  ];
  assert.deepEqual(searchNotes(docs, 'miller').map((h) => h.title), ['Ánna', 'The Mill']);
  const hit = searchNotes(docs, 'miller')[1];
  assert.equal(hit.snippet, 'The miller hides a key under the stone.');
  assert.equal(hit.found, 'miller');
  assert.equal(searchNotes(docs, 'anna')[0].title, 'Ánna');
  assert.equal(searchNotes(docs, 'stone key')[0].title, 'The Mill');
  assert.deepEqual(searchNotes(docs, 'x'), []);
});

test('quick notes go under Session Notes, as bullets', () => {
  assert.equal(addSessionNotes('# Prep\nText\n\n# Session Notes\n\n- \n', 'Ann lied\n\nBo left'), '# Prep\nText\n\n# Session Notes\n\n- Ann lied\n- Bo left\n');
  assert.equal(addSessionNotes('# Session Notes\n\n- One\n\n# Next\nMore\n', '- Two'), '# Session Notes\n\n- One\n- Two\n\n# Next\nMore\n');
  assert.equal(addSessionNotes('---\ntype: session\n---\nPlan.\n', 'Late'), '---\ntype: session\n---\nPlan.\n\n# Session Notes\n\n- Late\n');
  assert.equal(addSessionNotes('Same', ' \n'), 'Same');
});
