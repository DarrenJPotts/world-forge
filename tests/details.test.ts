import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detailFields, fieldKind, linkValue, shownValue } from '../shared/details';
import { keepOut } from '../src/components/detailsBlock';
import { setFrontmatterField } from '../shared/frontmatter';
import { splitFrontmatter } from '../shared/markdown';
import type { NoteMeta } from '../shared/types';

const note = (path: string, title: string, aliases: string[] = []) => ({ path, title, aliases, drawing: false }) as unknown as NoteMeta;

test('a kind of article has its own fields, then whatever else the note has', () => {
  const f = detailFields('settlement', { type: 'settlement', summary: 'x', ruler: 'Ann', motto: 'Hold fast', position: 3 });
  assert.deepEqual(f, ['settlement_type', 'region', 'population', 'ruler', 'trade', 'cultures', 'religions', 'founded', 'demonym', 'gm_trouble', 'motto']);
  assert.ok(detailFields('session', {}).includes('date'));
  assert.deepEqual(detailFields(null, {}), []);
});

test('each field gets the right control', () => {
  assert.equal(fieldKind('ruler', null), 'link');
  assert.equal(fieldKind('ruler', '[[Ann]]'), 'link');
  assert.equal(fieldKind('ruler', 'the heirs of [[Ann]]'), 'text');
  assert.equal(fieldKind('parents', []), 'links');
  assert.equal(fieldKind('tags', null), 'list');
  assert.equal(fieldKind('stats', { hp: 3 }), 'complex');
  assert.equal(fieldKind('pins', [{ x: 1 }]), 'complex');
  assert.equal(fieldKind('fog', true), 'check');
  assert.equal(fieldKind('year', 312), 'number');
  assert.equal(fieldKind('year', 'about 300'), 'text');
});

test('a typed name becomes a link when there is such an article', () => {
  const notes = [note('People/Ann Reed.md', 'Ann Reed', ['The Reeve']), note('A/Prep.md', 'Prep'), note('B/Prep.md', 'Prep'), note('Places/harrow-town.md', 'Harrow')];
  assert.equal(linkValue('ann reed', notes), '[[Ann Reed]]');
  assert.equal(linkValue('The Reeve', notes), '[[Ann Reed|The Reeve]]');
  assert.equal(linkValue('Harrow', notes), '[[harrow-town|Harrow]]');
  assert.equal(linkValue('Prep', notes), '[[A/Prep|Prep]]');
  assert.equal(linkValue('Nobody', notes), 'Nobody');
  assert.equal(shownValue('[[Ann Reed|The Reeve]]'), 'The Reeve');
});

test('lists are written as lists and keep their style', () => {
  const block = setFrontmatterField('---\ntype: character\n---\nBody', 'parents', ['[[Ann]]', 'Bo']);
  assert.deepEqual(splitFrontmatter(block).data.parents, ['[[Ann]]', 'Bo']);
  assert.match(block, /parents:\n {2}- "\[\[Ann\]\]"\n {2}- Bo\n---\nBody$/);
  assert.match(setFrontmatterField('---\ntags: [a]\n---\n', 'tags', ['a', 'b']), /tags: \[a, b\]/);
  assert.match(setFrontmatterField('---\ntags:\n  - a\n---\n', 'tags', []), /tags: \[\]\n/);
});

test('typing and deleting at the edge of the details leaves them alone', () => {
  // "---\na: 1\n---\nBody": the block ends at 13.
  assert.equal(keepOut([{ from: 14, to: 14, insert: 'x' }], 13, 17, true), null);
  assert.deepEqual(keepOut([{ from: 0, to: 13, insert: '' }], 13, 17, true), []);
  assert.deepEqual(keepOut([{ from: 0, to: 17, insert: 'New' }], 13, 17, true), [{ from: 13, to: 17, insert: 'New' }]);
  // Nothing after the closing line yet: what is typed starts a line of its own.
  assert.deepEqual(keepOut([{ from: 12, to: 12, insert: 'x' }], 12, 12, false), [{ from: 12, to: 12, insert: '\nx' }]);
});
