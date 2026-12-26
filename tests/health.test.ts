import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResolver } from '../shared/resolver';
import { bracketToLink, buildHealth, linkFirstMention, wordCount } from '../shared/health';

const notes = [
  { path: 'Home.md', title: 'Home', aliases: [], body: '[[Marrowgate]] [[Missing Place]]', hub: true },
  { path: 'Places/Marrowgate.md', title: 'Marrowgate', aliases: [], body: 'A city.' },
  { path: 'Places/The Wold.md', title: 'The Wold', aliases: ['Wold'], body: 'Marrowgate sits in the region. [[Missing Place]]' },
  { path: 'People/Ann.md', title: 'Ann', aliases: [], body: 'Ann lives in The Wold. See `Marrowgate`.\n```\nMarrowgate\n```' },
  { path: 'A/Prep.md', title: 'Prep', aliases: [], body: 'x' },
  { path: 'B/Prep.md', title: 'Prep', aliases: [], body: 'y' },
];
const resolver = createResolver(notes, notes.map((n) => n.path));
const report = buildHealth(notes, resolver);

test('broken links are grouped by target with their sources', () => {
  assert.deepEqual(report.broken, [{ target: 'Missing Place', from: ['Home.md', 'Places/The Wold.md'] }]);
});

test('orphans and empty notes skip hub notes', () => {
  assert.ok(!report.orphans.includes('Home.md'));
  assert.ok(report.orphans.includes('People/Ann.md'));
  assert.ok(!report.empty.some((e) => e.path === 'Home.md'));
  assert.equal(report.empty.find((e) => e.path === 'Places/Marrowgate.md')?.inbound, 1);
});

test('duplicate names are found', () => {
  assert.deepEqual(report.duplicates, [{ name: 'Prep', paths: ['A/Prep.md', 'B/Prep.md'] }]);
});

test('unlinked mentions ignore code and existing links, and prefer longer names', () => {
  const vale = report.mentions.find((m) => m.path === 'Places/The Wold.md');
  const marrowgate = report.mentions.find((m) => m.path === 'Places/Marrowgate.md');
  assert.deepEqual(vale?.notes.map((n) => n.path), ['People/Ann.md']);
  // Marrowgate is linked from Home; The Wold names it in plain text; Ann only has it in code.
  assert.deepEqual(marrowgate?.notes.map((n) => n.path), ['Places/The Wold.md']);
  assert.ok(!report.mentions.some((m) => m.path === 'People/Ann.md'), 'too short to suggest');
});

test('ignored notes are not suggested', () => {
  const r = buildHealth(notes, resolver, { ignoreMentions: ['places/marrowgate.md'] });
  assert.ok(!r.mentions.some((m) => m.path === 'Places/Marrowgate.md'));
});

test('linkFirstMention links the first plain mention only, outside frontmatter, code and headings', () => {
  const raw = '---\nplace: Marrowgate\n---\n# Marrowgate notes\n`Marrowgate` then Marrowgate and Marrowgate.';
  assert.equal(linkFirstMention(raw, 'Marrowgate', 'Marrowgate'), '---\nplace: Marrowgate\n---\n# Marrowgate notes\n`Marrowgate` then [[Marrowgate]] and Marrowgate.');
});

test('linkFirstMention uses a label when the text differs, escaped in tables', () => {
  assert.equal(linkFirstMention('In the Wold.', 'Wold', 'The Wold'), 'In the [[The Wold|Wold]].');
  assert.equal(linkFirstMention('| x | Wold |', 'Wold', 'Places/The Wold'), '| x | [[Places/The Wold\\|Wold]] |');
  assert.equal(linkFirstMention('Nothing here.', 'Wold', 'The Wold'), null);
});

test('capitalised names match case-sensitively', () => {
  assert.equal(linkFirstMention('the magic of Magic', 'Magic', 'Magic'), 'the magic of [[Magic]]');
});

test('wordCount counts words, not markup', () => {
  assert.equal(wordCount('## Title\n- one [[Two Words]] three'), 4);
});

test('a note with only empty template sections still counts as empty', () => {
  const tpl = [
    { path: 'Home.md', title: 'Home', aliases: [], body: '[[Stub]] [[Real]]', hub: true },
    { path: 'Stub.md', title: 'Stub', aliases: [], body: '---\ntype: settlement\n---\n# Stub\n\n## Overview\n\n%% First impressions as travellers arrive. %%\n\n## Districts\n\n%% Neighbourhoods and what they are known for. %%\n' },
    { path: 'Real.md', title: 'Real', aliases: [], body: '## Overview\n\n' + 'word '.repeat(30) },
  ];
  const r = buildHealth(tpl, createResolver(tpl, tpl.map((n) => n.path)));
  assert.equal(r.empty.find((e) => e.path === 'Stub.md')?.words, 0);
  assert.ok(!r.empty.some((e) => e.path === 'Real.md'));
});

test('a link to a folder is not broken', () => {
  const r = buildHealth([{ path: 'Home.md', title: 'Home', aliases: [], body: '[[People]] [[03 - Places/Old Town/]] [[Nowhere]]', hub: true }, { path: '01 - World/People/Ann.md', title: 'Ann', aliases: [], body: 'x' }, { path: '03 - Places/Old Town/Inn.md', title: 'Inn', aliases: [], body: 'x' }], createResolver([], ['01 - World/People/Ann.md', '03 - Places/Old Town/Inn.md']));
  assert.deepEqual(r.broken.map((b) => b.target), ['Nowhere']);
});

test('names in single brackets are found, and other uses of brackets are not', () => {
  const body = '[The Wold] and [Nobody Yet], [text](http://x.y), [[Ann]], `[Code]`, [sic], [2d6], [^1]\n- [ ] Task\n- [x] Done\n> [!note] Callout\n[Ref]: http://x.y';
  const r = buildHealth([...notes, { path: 'B.md', title: 'B', aliases: [], body }], resolver);
  assert.deepEqual(r.brackets.map((b) => [b.path, b.names.map((n) => [n.text, n.to])]), [['B.md', [['The Wold', 'Places/The Wold.md'], ['Nobody Yet', null]]]]);
});

test('bracketToLink makes real links, outside code and frontmatter', () => {
  assert.equal(bracketToLink('---\na: "[Wold]"\n---\n[Wold], `[Wold]` and [Wold](x)\n| [Wold] | b |\n', 'Wold', 'The Wold'), '---\na: "[Wold]"\n---\n[[The Wold|Wold]], `[Wold]` and [Wold](x)\n| [[The Wold\\|Wold]] | b |\n');
  assert.equal(bracketToLink('See [Ann].', 'Ann', 'Ann'), 'See [[Ann]].');
});
