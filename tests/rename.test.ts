import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResolver } from '../shared/resolver';
import { nameCounter, newLinkTarget, planRename, renamePaths, rewriteLinks } from '../shared/rename';

const files = ['People/Ann.md', 'People/Bob.md', 'Places/Town.md', 'Places/Old/Ann.md', 'img/map.png', 'Home.md'];
const notes = files.filter((f) => f.endsWith('.md')).map((p) => ({ path: p, title: p.split('/').pop()!.replace(/\.md$/, ''), aliases: [] }));
const resolver = createResolver(notes, files);

function run(raw: string, from: string, to: string) {
  const renames = planRename(files, from, to);
  return rewriteLinks(raw, resolver, renames, nameCounter(files, renames));
}

test('planRename maps a file, or everything inside a folder', () => {
  assert.deepEqual([...planRename(files, 'People/Bob.md', 'People/Robert.md')], [['People/Bob.md', 'People/Robert.md']]);
  assert.deepEqual([...planRename(files, 'Places', 'World/Places')], [
    ['Places/Town.md', 'World/Places/Town.md'],
    ['Places/Old/Ann.md', 'World/Places/Old/Ann.md'],
  ]);
});

test('bare links follow a renamed note and keep headings and labels', () => {
  const { text, changed } = run('See [[Bob]], [[Bob#Past|his past]] and ![[Bob]].', 'People/Bob.md', 'People/Robert.md');
  assert.equal(text, 'See [[Robert|Bob]], [[Robert#Past|his past]] and ![[Robert]].');
  assert.equal(changed, 3);
});

test('moving a note with a unique name leaves bare links alone', () => {
  const { text, changed } = run('[[Town]]', 'Places/Town.md', 'World/Town.md');
  assert.equal(text, '[[Town]]');
  assert.equal(changed, 0);
});

test('path links get the new path, keeping extra leading folders', () => {
  const { text } = run('[[Places/Town]] [[My Vault/Places/Town|T]] [[Places/Town.md]]', 'Places/Town.md', 'World/Town.md');
  assert.equal(text, '[[World/Town]] [[My Vault/World/Town|T]] [[World/Town.md]]');
});

test('a rename that would make a name ambiguous writes the full path', () => {
  const { text } = run('[[Bob]]', 'People/Bob.md', 'People/Town.md');
  assert.equal(text, '[[People/Town|Bob]]');
});

test('links in frontmatter and tables are updated, code is not', () => {
  const raw = '---\nfeatured: "[[Bob]]"\n---\n| who | [[Bob\\|B]] |\n\n`[[Bob]]`\n```\n[[Bob]]\n```\n';
  const { text } = run(raw, 'People/Bob.md', 'People/Robert.md');
  assert.ok(text.includes('featured: "[[Robert|Bob]]"'));
  assert.ok(text.includes('[[Robert\\|B]]'));
  assert.ok(text.includes('`[[Bob]]`'));
  assert.ok(text.includes('```\n[[Bob]]\n```'));
});

test('attachments keep their extension and line endings are preserved', () => {
  const { text } = run('![[map.png]]\r\nnext', 'img/map.png', 'img/world.png');
  assert.equal(text, '![[world.png]]\r\nnext');
});

test('a label added inside a table row is escaped', () => {
  assert.equal(run('| a | [[Bob]] |', 'People/Bob.md', 'People/Robert.md').text, '| a | [[Robert\\|Bob]] |');
});

test('links to other notes are untouched', () => {
  assert.equal(run('[[Ann]] [[Home]]', 'People/Bob.md', 'People/Robert.md').changed, 0);
});

test('newLinkTarget keeps .md when the link had it', () => {
  assert.equal(newLinkTarget('Bob.md', 'People/Bob.md', 'People/Rob.md', () => 1), 'Rob.md');
});

test('renamePaths updates visibility overrides by prefix, case-insensitively', () => {
  assert.deepEqual(renamePaths(['places/old', 'People/Ann.md', 'Placesx'], 'Places', 'World'), ['World/old', 'People/Ann.md', 'Placesx']);
});
