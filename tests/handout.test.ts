import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS } from '../shared/paper';
import { gmText, HANDOUT_STYLES, handoutSettings, hiddenPart, newHandout, rangeCovers, setGmText, setSheetText, sheetText, transliterate } from '../shared/handout';
import { renderArticlePage, renderHandout, type PageContext } from '../shared/layout';
import { splitFrontmatter } from '../shared/markdown';
import type { NoteMeta } from '../shared/types';

const ctx = {
  env: {
    resolveNote: (t: string) => (t === 'Aunt Rose' ? { href: '#rose', title: 'Aunt Rose' } : null),
    resolveFile: (t: string) => `/files/${t}`,
  },
  worldTitle: 'World',
  homeHref: '#',
  categoryHref: (s: string) => `#c/${s}`,
  noteHref: () => null,
  fileUrl: () => null,
  subfolders: true,
} as unknown as PageContext;
const meta = { path: 'Handouts/The Letter.md', title: 'The Letter', type: 'handout', tags: [], links: [] } as unknown as NoteMeta;
const page = (raw: string, player: boolean) => renderArticlePage(meta, raw, ctx, { player, mentions: [] }).html;
const sheetOf = (html: string) => html.slice(html.indexOf('<div class="ho-page">'), html.indexOf('wa-handout-gm') < 0 ? undefined : html.indexOf('wa-handout-gm'));

const LETTER = `---
type: handout
style: letter
signature: Rose
seal: green
gm_truth: She is a hag
---

Dear [[Aunt Rose|child]],

Come to the *mill*.

:::secret Trap
The mill is watched.
:::

## GM Notes

She wrote it at midnight.
`;

test('missing or misspelt handout settings fall back to the style', () => {
  assert.equal(handoutSettings({}).style.id, 'letter');
  const s = handoutSettings({ style: 'Wanted', font: 'comic', edges: 'BURNT', seal: 'mauve', stains: 'yes' });
  assert.equal(s.style.id, 'wanted');
  assert.equal(s.font, 'print');
  assert.equal(s.edges, 'burnt');
  assert.equal(s.seal, null);
  assert.equal(s.stains, true);
  // The seal carries the first letter of the signature unless told otherwise.
  assert.equal(handoutSettings({ signature: 'Rose' }).sealText, 'R');
  assert.equal(handoutSettings({ signature: 'Rose', seal_text: 'X' }).sealText, 'X');
});

test('the sheet never holds GM text, in the GM view or on the site', () => {
  for (const player of [true, false]) {
    const sheet = sheetOf(page(LETTER, player));
    assert.match(sheet, /ho-letter/);
    assert.match(sheet, /child/);
    assert.match(sheet, /ho-seal-green/);
    assert.doesNotMatch(sheet, /watched|midnight|hag|GM Notes/);
  }
  assert.doesNotMatch(renderHandout(meta, LETTER, ctx), /watched|midnight|hag/);
  assert.doesNotMatch(page(LETTER, true), /watched|midnight|hag|Only you see this/);
  // The GM gets it all under the sheet.
  assert.match(page(LETTER, false), /Only you see this[\s\S]*hag[\s\S]*watched[\s\S]*midnight/);
});

test('hiddenPart is what players lose, and nothing else', () => {
  const h = hiddenPart(LETTER);
  assert.match(h, /^:::secret Trap\nThe mill is watched\.\n:::/);
  assert.match(h, /## GM Notes\s+She wrote it at midnight\.$/);
  assert.doesNotMatch(h, /mill\*|Dear/);
});

test('an unknown script leaves no trace of the plain text for players', () => {
  const raw = LETTER.replace('seal: green', 'seal: green\nscript: runes\nheading: The Summons').replace('Come to the *mill*.', '## Midnight oath\n\nCome to the *mill*, 12 of you. ![[secret-map.png]]');
  const player = page(raw, true);
  const sheet = sheetOf(player);
  assert.match(sheet, /[ᚠ-ᛯ]{3,}/u);
  assert.doesNotMatch(sheet, /mill|Rose|child|Midnight|oath|Summons|\b12\b/i);
  // Tags survive, so line breaks and emphasis still show.
  assert.match(sheet, /<em>[ᚠ-ᛯ]+<\/em>/u);
  assert.match(page(raw, false), /What it says[\s\S]*mill/);
  assert.equal(transliterate('The king', 'runes'), 'ᚦᛖ ᚲᛁᛜ');
  assert.equal(transliterate('Élan 9', 'ogham').trim(), 'ᚓᚂᚐᚅ');
});

test('every style draws, and a new one starts private with its GM notes hidden', () => {
  for (const s of HANDOUT_STYLES) {
    const raw = newHandout(s.id);
    const { data } = splitFrontmatter(raw);
    assert.equal(data.type, 'handout');
    assert.equal(data.publish, false);
    assert.equal(handoutSettings(data).style.id, s.id);
    assert.match(page(raw, true), new RegExp(`ho-${s.id} `));
  }
  // The outlaw's name is a heading with little under it; it must not be dropped as an empty section.
  assert.match(page('---\ntype: handout\nstyle: wanted\n---\n\n## Old Tom\n', true), /Old Tom/);
});

test('a handout made from a selection keeps the text and drops the sample lines', () => {
  const raw = newHandout('letter', '  Beware the fox.\n');
  assert.match(raw, /---\n\nBeware the fox\.\n\n## GM Notes/);
  assert.match(raw, /seal: red/);
  assert.doesNotMatch(raw, /signature|My dear friend/);
});

test('torn edges and stains are the same each time, and differ between handouts', () => {
  const raw = '---\ntype: handout\nstyle: note\nedges: burnt\nstains: true\n---\nHi';
  assert.equal(renderHandout(meta, raw, ctx), renderHandout(meta, raw, ctx));
  assert.notEqual(renderHandout(meta, raw, ctx), renderHandout({ ...meta, title: 'Other' }, raw, ctx));
});

test('paper sizes: a page is cut to size, sideways if asked, and anything else grows with its text', () => {
  const sheet = (fm: string, body = 'Hi') => renderHandout(meta, `---\ntype: handout\n${fm}---\n${body}\n`, ctx);
  assert.match(sheet('size: A5\n'), /class="ho-pages" data-paper="[^"]*A5[^"]*"><div class="ho [^"]*ho-sized[^"]*" style="width:559px;--h:793px;/);
  const wide = sheet('size: a4\nlandscape: true\nenvelope: true\n');
  assert.match(wide, /style="width:1122px;--h:793px;/);
  assert.match(wide, /A4 landscape/);
  assert.match(wide, /class="ho-mail" style="width:1122px"/);
  for (const fm of ['', 'size: huge\n', 'landscape: true\n']) assert.doesNotMatch(sheet(fm), /ho-pages|ho-sized/);
});

test('a line with \\\\page starts a new page, with the heading on the first and the signature on the last', () => {
  const raw = '---\ntype: handout\nheading: The Lamp\nsignature: Ilsa\nedges: torn\n---\nOne.\n\\page\nTwo.\n\n```\n\\page\n```\n';
  const pages = renderHandout(meta, raw, ctx).split('<div class="ho ').slice(1);
  assert.equal(pages.length, 2);
  assert.match(pages[0], /The Lamp[\s\S]*One\./);
  assert.doesNotMatch(pages[0], /Ilsa|Two/);
  assert.match(pages[1], /Two\.[\s\S]*\\page[\s\S]*Ilsa/);
  assert.doesNotMatch(pages[1], /The Lamp/);
  // Each page is torn in its own way.
  const edge = (p: string) => /clip-path:[^"]*/.exec(p)![0];
  assert.notEqual(edge(pages[0]), edge(pages[1]));
  // Nothing of the marker is left, on Windows line endings too, and one at the end adds no empty page.
  for (const html of [renderHandout(meta, raw.replace(/\n/g, '\r\n'), ctx), page(raw, false), page(raw.replace('type: handout', 'type: handout\nscript: runes'), false)]) assert.doesNotMatch(html, /\uE000/);
  assert.doesNotMatch(renderHandout(meta, '---\ntype: handout\n---\nOne.\n\n\\page\n', ctx), /ho-pages/);
});

test('effects: a list or a line of them, what is misspelt left out, and GM text on no page', () => {
  assert.deepEqual(handoutSettings({ effects: 'Blood, slime, nail' }).effects, ['blood', 'nail']);
  assert.deepEqual(handoutSettings({ effects: ['wax', 'ink'] }).effects, ['ink', 'wax']);
  assert.deepEqual(handoutSettings({}).effects, []);
  const plain = renderHandout(meta, LETTER, ctx);
  for (const e of EFFECTS) assert.notEqual(renderHandout(meta, LETTER.replace('seal: green', `seal: green\neffects: ${e.id}`), ctx), plain, e.id);
  const raw = LETTER.replace('seal: green', 'seal: green\nsize: a6\neffects: blood, faded').replace(':::secret', '\\page\n\n:::secret').replace('She wrote', '\\page\nShe wrote');
  assert.doesNotMatch(renderHandout(meta, raw, ctx), /watched|midnight|hag/);
  assert.doesNotMatch(page(raw, true), /watched|midnight|hag/);
});

test('font files are picked by the characters they cover', () => {
  assert.equal(rangeCovers('U+0000-00FF, U+0131', 'abc'), true);
  assert.equal(rangeCovers('U+16A0-16EA', 'abc'), false);
  assert.equal(rangeCovers('U+16??', 'ᚠ'), true);
  assert.equal(rangeCovers('', 'x'), true);
});

test('the maker’s box of GM notes writes under the text, and never onto the sheet', () => {
  const start = newHandout('letter');
  // The hint a new one comes with is not something the GM wrote.
  assert.equal(gmText(start), '');
  const one = setGmText(start, 'Orla wrote it.\n\n## Clue\nThe ink is blood.\n# Bigger');
  assert.equal(sheetText(one), sheetText(start));
  assert.equal(gmText(one), 'Orla wrote it.\n\n### Clue\nThe ink is blood.\n### Bigger');
  const sheet = renderHandout(meta, one, ctx);
  for (const word of ['Orla', 'Clue', 'blood', 'Bigger']) assert.ok(!sheet.includes(word), word);
  // Changing the words keeps the notes, and the other way round.
  assert.equal(gmText(setSheetText(one, 'New words')), gmText(one));
  assert.equal(setGmText(one, gmText(one)!), one);
  assert.equal(gmText(setGmText(one, '')), '');
});

test('GM notes: one without them gets a heading, and one laid out another way is left alone', () => {
  const bare = '---\ntype: handout\n---\n\nMeet me.\n';
  assert.equal(setGmText(bare, ' '), bare);
  assert.equal(setGmText(bare, 'A trap'), '---\ntype: handout\n---\n\nMeet me.\n\n## GM Notes\n\nA trap\n');
  assert.equal(setGmText(bare.replace(/\n/g, '\r\n'), 'A\ntrap'), '---\r\ntype: handout\r\n---\r\n\r\nMeet me.\r\n\r\n## GM Notes\r\n\r\nA\r\ntrap\r\n');
  assert.equal(renderHandout(meta, setGmText(bare.replace('Meet me.', 'Meet me.\n\n###### GM'), '# Trap'), ctx).includes('Trap'), false);
  // Something players see comes after the hidden part.
  const mixed = `${bare}\n## GM Notes\nA trap\n\n## Postscript\nBring gold.\n`;
  assert.equal(gmText(mixed), null);
  assert.equal(setGmText(mixed, 'x'), mixed);
});
