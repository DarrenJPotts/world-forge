import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResolver } from '../shared/resolver';
import { buildHealth, linkFirstMention, wordCount } from '../shared/health';

const notes = [
  { path: 'Home.md', title: 'Home', aliases: [], body: '[[Valehall]] [[Missing Place]]', hub: true },
  { path: 'Places/Valehall.md', title: 'Valehall', aliases: [], body: 'A city.' },
  { path: 'Places/The Vale.md', title: 'The Vale', aliases: ['Vale'], body: 'Valehall sits in the region. [[Missing Place]]' },
  { path: 'People/Ann.md', title: 'Ann', aliases: [], body: 'Ann lives in The Vale. See `Valehall`.\n```\nValehall\n```' },
  { path: 'A/Prep.md', title: 'Prep', aliases: [], body: 'x' },
  { path: 'B/Prep.md', title: 'Prep', aliases: [], body: 'y' },
];
const resolver = createResolver(notes, notes.map((n) => n.path));
const report = buildHealth(notes, resolver);

test('broken links are grouped by target with their sources', () => {
  assert.deepEqual(report.broken, [{ target: 'Missing Place', from: ['Home.md', 'Places/The Vale.md'] }]);
});

test('orphans and empty notes skip hub notes', () => {
  assert.ok(!report.orphans.includes('Home.md'));
  assert.ok(report.orphans.includes('People/Ann.md'));
  assert.ok(!report.empty.some((e) => e.path === 'Home.md'));
  assert.equal(report.empty.find((e) => e.path === 'Places/Valehall.md')?.inbound, 1);
});

test('duplicate names are found', () => {
  assert.deepEqual(report.duplicates, [{ name: 'Prep', paths: ['A/Prep.md', 'B/Prep.md'] }]);
});

test('unlinked mentions ignore code and existing links, and prefer longer names', () => {
  const vale = report.mentions.find((m) => m.path === 'Places/The Vale.md');
  const valehall = report.mentions.find((m) => m.path === 'Places/Valehall.md');
  assert.deepEqual(vale?.notes.map((n) => n.path), ['People/Ann.md']);
  // Valehall is linked from Home; The Vale names it in plain text; Ann only has it in code.
  assert.deepEqual(valehall?.notes.map((n) => n.path), ['Places/The Vale.md']);
  assert.ok(!report.mentions.some((m) => m.path === 'People/Ann.md'), 'too short to suggest');
});

test('ignored notes are not suggested', () => {
  const r = buildHealth(notes, resolver, { ignoreMentions: ['places/valehall.md'] });
  assert.ok(!r.mentions.some((m) => m.path === 'Places/Valehall.md'));
});

test('linkFirstMention links the first plain mention only, outside frontmatter, code and headings', () => {
  const raw = '---\nplace: Valehall\n---\n# Valehall notes\n`Valehall` then Valehall and Valehall.';
  assert.equal(linkFirstMention(raw, 'Valehall', 'Valehall'), '---\nplace: Valehall\n---\n# Valehall notes\n`Valehall` then [[Valehall]] and Valehall.');
});

test('linkFirstMention uses a label when the text differs, escaped in tables', () => {
  assert.equal(linkFirstMention('In the Vale.', 'Vale', 'The Vale'), 'In the [[The Vale|Vale]].');
  assert.equal(linkFirstMention('| x | Vale |', 'Vale', 'Places/The Vale'), '| x | [[Places/The Vale\\|Vale]] |');
  assert.equal(linkFirstMention('Nothing here.', 'Vale', 'The Vale'), null);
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
