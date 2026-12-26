import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renameIn } from '../server/table';

test('pins and boards follow a renamed note or folder, and what was typed stays as it is', () => {
  const renames = new Map([['People/Ann.md', 'Heroes/Ann.md']]);
  const value = { paths: ['People/Ann.md', 'People', 'People/Old', 'Peoples'], boards: [{ name: 'People', panels: [{ path: 'People/Ann.md', text: 'People/Ann.md', w: 4 }] }], open: null };
  assert.deepEqual(renameIn(value, renames, 'People', 'Heroes'), {
    paths: ['Heroes/Ann.md', 'Heroes', 'Heroes/Old', 'Peoples'],
    boards: [{ name: 'People', panels: [{ path: 'Heroes/Ann.md', text: 'People/Ann.md', w: 4 }] }],
    open: null,
  });
});
