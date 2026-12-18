import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categorize, categoryTree, usualFolder } from '../shared/layout';
import type { NoteMeta } from '../shared/types';

const note = (path: string, type: string | null = null) => ({ path, type, title: path.split('/').pop()!.replace(/\.md$/, '') }) as NoteMeta;

test('a category made from type: knows its type, a folder category knows its folder', () => {
  const cats = categorize([note('06 - World & Lore/The Omen of Salt.md', 'Myth'), note('05 - Locations/Thornwick.md')]);
  const myths = cats.find((c) => c.type === 'myth')!;
  assert.equal(myths.folder, null);
  assert.equal(categoryTree(myths).type, 'myth');
  const places = cats.find((c) => c.folder === '05 - Locations')!;
  assert.equal(places.type, null);
  assert.equal(categoryTree(places).type, null);
});

test('usualFolder picks the folder most of the notes are in', () => {
  assert.equal(usualFolder([]), '');
  assert.equal(usualFolder([note('Root.md')]), '');
  assert.equal(usualFolder([note('Lore/A.md'), note('World/B.md'), note('World/C.md')]), 'World');
  // A tie goes to the first folder alphabetically, so it doesn't jump around.
  assert.equal(usualFolder([note('World/B.md'), note('Lore/A.md')]), 'Lore');
});
