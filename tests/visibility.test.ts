/**
 * The rules that decide what players see. A bug here leaks secrets, so every
 * hiding rule has a test. Run with `npm test`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripHidden } from '../shared/markdown';
import { renderArticle, renderInfoboxRows } from '../shared/render';
import { folderState, noteVisible, rulesFrom, setOverride } from '../shared/visibility';
import { renderLeaflet, renderMap } from '../shared/maps';
import { markDropcap } from '../shared/layout';
import type { NoteMeta } from '../shared/types';

const env = { resolveNote: () => null, resolveFile: (t: string) => `/files/${t}` };

// ---------------------------------------------------------------------------
// Secrets inside notes
// ---------------------------------------------------------------------------

test(':::secret blocks are removed for players and kept for the GM', () => {
  const body = 'Public.\n\n:::secret Her real name\nShe is Nessa.\n:::\n\nAlso public.';
  const player = stripHidden(body, { secrets: true });
  assert.ok(!player.includes('Nessa'));
  assert.ok(!player.includes('Her real name'));
  assert.ok(player.includes('Public.') && player.includes('Also public.'));
  assert.ok(stripHidden(body, { secrets: false }).includes('Nessa'));
});

test('an unterminated secret block hides everything after it', () => {
  const player = stripHidden('Before\n:::secret\nhidden\nmore hidden', { secrets: true });
  assert.equal(player.trim(), 'Before');
});

test('GM headings hide their section down to the next heading of the same level', () => {
  const body = '## Role\nKnight.\n## GM Notes\nSecret plan.\n### Detail\nStill secret.\n## Allies\nPublic ally.';
  const player = stripHidden(body, { secrets: true });
  assert.ok(!player.includes('Secret plan') && !player.includes('Still secret'));
  assert.ok(player.includes('Knight.') && player.includes('Public ally.'));
});

for (const heading of ['Secrets', 'Secret', 'GM Notes', 'DM only', 'Game Master guidance', '**GM-only**']) {
  test(`heading "${heading}" is GM-only`, () => {
    assert.ok(!stripHidden(`#### ${heading}\nhidden text\n#### Next\nok`, { secrets: true }).includes('hidden text'));
  });
}

test('headings that merely contain the word are not hidden', () => {
  const player = stripHidden('## The Secret Garden\nA garden.', { secrets: true });
  assert.ok(player.includes('A garden.'));
});

test('%% comments %% are removed even for the GM', () => {
  assert.equal(stripHidden('a %%note to self%% b', { secrets: false }), 'a  b');
  assert.ok(!stripHidden('a %%\nmulti\nline\n%% b', { secrets: false }).includes('multi'));
});

test('HTML comments are removed for players', () => {
  assert.ok(!stripHidden('x <!-- hidden --> y', { secrets: true }).includes('hidden'));
});

test('secret markers inside code fences are left alone', () => {
  const body = '```\n:::secret\n```\nafter';
  assert.ok(stripHidden(body, { secrets: true }).includes('after'));
});

test('gm_ and secret_ frontmatter keys never reach the player infobox', () => {
  const rows = renderInfoboxRows({ title: 'x', role: 'Knight', gm_motive: 'Revenge', secret_name: 'Nessa' }, env, { player: true });
  assert.ok(rows.includes('Knight'));
  assert.ok(!rows.includes('Revenge') && !rows.includes('Nessa'));
  assert.ok(renderInfoboxRows({ gm_motive: 'Revenge' }, env, { player: false }).includes('Revenge'));
});

test('renderArticle in player mode drops secrets from the HTML', () => {
  const raw = '---\nsecret_true_name: Sorrel\n---\n# Nessa\nPublic.\n\n:::secret\nShe is Sorrel.\n:::\n';
  const a = renderArticle(raw, env, { player: true });
  assert.ok(!a.html.includes('Sorrel') && !a.rows.includes('Sorrel'));
  assert.ok(renderArticle(raw, env, { player: false }).html.includes('Sorrel'));
});

// ---------------------------------------------------------------------------
// Which notes are published
// ---------------------------------------------------------------------------

const rules = rulesFrom({
  hidden: ['NPCs/BBEG', 'Lore/Spoiler.md'],
  shown: ['Drafts/Ready', 'Sessions/Recap.md'],
  publishFolders: ['NPCs', 'Lore'],
  excludeFolders: ['Sessions'],
});
const flags = (publish: boolean | null = null, home = false) => ({ publish, home });

test('publish folders publish their notes unless they opt out', () => {
  assert.equal(noteVisible('NPCs/Ally.md', flags(), rules), true);
  assert.equal(noteVisible('NPCs/Ally.md', flags(false), rules), false);
});

test('notes outside publish folders need publish: true', () => {
  assert.equal(noteVisible('Misc/Note.md', flags(), rules), false);
  assert.equal(noteVisible('Misc/Note.md', flags(true), rules), true);
});

test('a hidden folder hides everything inside, even publish: true', () => {
  assert.equal(noteVisible('NPCs/BBEG/Father.md', flags(true), rules), false);
  assert.equal(noteVisible('npcs/bbeg/deeper/Father.md', flags(), rules), false, 'case-insensitive and nested');
});

test("a note's own toggle beats its folder", () => {
  assert.equal(noteVisible('Lore/Spoiler.md', flags(true), rules), false);
  assert.equal(noteVisible('Sessions/Recap.md', flags(), rules), true);
});

test('exclude folders beat publish: true unless a toggle says otherwise', () => {
  assert.equal(noteVisible('Sessions/Session 1.md', flags(true), rules), false);
});

test('a shown folder publishes its notes unless they opt out', () => {
  assert.equal(noteVisible('Drafts/Ready/A.md', flags(), rules), true);
  assert.equal(noteVisible('Drafts/Ready/A.md', flags(false), rules), false);
});

test('folderState reports where a state comes from', () => {
  assert.deepEqual(folderState('NPCs/BBEG', rules), { state: 'hidden', own: true, from: 'npcs/bbeg' });
  assert.deepEqual(folderState('NPCs/BBEG/Inner', rules), { state: 'hidden', own: false, from: 'npcs/bbeg' });
  assert.equal(folderState('Sessions', rules).state, 'hidden');
  assert.equal(folderState('Lore', rules).state, 'shown');
  assert.equal(folderState('Misc', rules).state, 'default');
});

test('setOverride drops overrides equal to the inherited state', () => {
  const file = { hidden: [], shown: [] };
  assert.deepEqual(setOverride(file, 'Lore/Book.md', 'shown', 'shown'), { hidden: [], shown: [] });
  assert.deepEqual(setOverride(file, 'Lore/Book.md', 'hidden', 'shown'), { hidden: ['Lore/Book.md'], shown: [] });
  assert.deepEqual(setOverride({ hidden: ['Lore/Book.md'], shown: [] }, 'lore/book.md', null, 'shown'), { hidden: [], shown: [] });
});

// ---------------------------------------------------------------------------
// Maps
// ---------------------------------------------------------------------------

const note = (path: string, title: string): NoteMeta => ({ path, title, type: null, tags: [], aliases: [], links: [], publish: true, gm: false } as unknown as NoteMeta);
const mapCtx = (visible: string[]) => ({
  lookup: (t: string) => (['Town', 'Lair'].includes(t) ? note(`${t}.md`, t) : null),
  noteHref: (p: string) => (visible.includes(p) ? `/${p}` : null),
  fileUrl: () => null,
  env,
});

test('GM pins and pins to hidden notes are dropped for players', () => {
  const data = { type: 'map', image: 'map.png', pins: [
    { x: 1, y: 1, label: 'Cove', gm: true },
    { x: 2, y: 2, link: '[[Lair]]' },
    { x: 3, y: 3, link: '[[Town]]' },
  ] };
  const html = renderMap(data, mapCtx(['Town.md']), { player: true });
  assert.ok(!html.includes('Cove') && !html.includes('Lair'));
  assert.ok(html.includes('Town'));
  const gm = renderMap(data, mapCtx(['Town.md']), { player: false });
  assert.ok(gm.includes('Cove') && gm.includes('Lair'));
});

test('Leaflet markers of GM types and to hidden notes are dropped for players', () => {
  const src = 'image: [[map.png]]\nbounds: [[0, 0], [100, 200]]\nmarker:\n  - "gm,10,10,,Smugglers"\n  - "default,50,100,[[Lair]],Lair"\n  - "default,20,30,[[Town]],Town"';
  const html = renderLeaflet(src, mapCtx(['Town.md']), { player: true });
  assert.ok(!html.includes('Smugglers') && !html.includes('Lair'));
  assert.match(html, /data-label="Town"/);
  assert.match(html, /left:15%;top:80%/, 'lat/long converted using bounds');
});

// ---------------------------------------------------------------------------
// Layout details
// ---------------------------------------------------------------------------

test('the drop cap skips nav lines made only of links', () => {
  const html = markDropcap('<p><a href="a">Home</a> · <a href="b">Map</a></p>\n<p>Drag to pan.</p>\n<p>More.</p>');
  assert.match(html, /<p class="wa-navline"><a/);
  assert.match(html, /<p class="wa-first">Drag/);
  assert.match(html, /<p>More/);
});

test('the drop cap ignores paragraphs inside blockquotes', () => {
  const html = markDropcap('<blockquote>\n<p>Quote</p>\n</blockquote>\n<p>Body</p>');
  assert.match(html, /<p class="wa-first">Body/);
});

import { secretFor, secretTitle } from '../shared/markdown';

test('secret blocks can be shared with named players', () => {
  assert.deepEqual(secretFor('secret for=Ilsa Dream'), ['Ilsa']);
  assert.deepEqual(secretFor('secret for="Ilsa, Bran"'), ['Ilsa', 'Bran']);
  assert.equal(secretFor('secret The plan'), null);
  assert.equal(secretTitle('secret for="Ilsa, Bran" The dream'), 'The dream');
  const body = 'Open.\n\n:::secret for=Ilsa\nFor Ilsa.\n:::\n\n:::secret for=Bran\nFor Bran.\n:::\n\n:::secret\nGM.\n:::\nEnd.';
  const ilsa = stripHidden(body, { secrets: true, player: 'ilsa' });
  assert.match(ilsa, /For Ilsa\./);
  assert.doesNotMatch(ilsa, /For Bran|GM\./);
  assert.match(ilsa, /End\./);
  const everyone = stripHidden(body, { secrets: true });
  assert.doesNotMatch(everyone, /For Ilsa|For Bran|GM\./);
});

test('Session Notes are GM only, like GM Notes', () => {
  const raw = '# Scenes\n\nOpen\n\n## Session Notes\n\nHidden plan\n\n### More\n\nHidden too\n\n## Session recap\n\nShown';
  const player = renderArticle(raw, env, { player: true }).html;
  assert.ok(player.includes('Open') && player.includes('Shown'));
  assert.ok(!/Session Notes|Hidden/.test(player));
  assert.ok(renderArticle(raw, env, { player: false }).html.includes('Hidden plan'));
});
