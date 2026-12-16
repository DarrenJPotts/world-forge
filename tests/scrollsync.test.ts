import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripHidden, type RenderEnv } from '../shared/markdown';
import { renderArticle } from '../shared/render';
import { cleanAnchors, lineToTop, topToLine } from '../src/components/scrollSync';

const env: RenderEnv = { resolveNote: () => null, resolveFile: () => null };
const lines = (html: string) => [...html.matchAll(/<(\w+)[^>]*\bdata-line="(\d+)"/g)].map((m) => `${m[1]}:${m[2]}`);

test('preview blocks carry their line in the note, after frontmatter and comments', () => {
  const raw = ['---', 'type: npc', '---', '# Anima', 'First paragraph.', '', '%% a GM comment', 'still the comment %%', '', '## Garden', '- herbs', '- a well', '', '```', 'code', '```'].join('\n');
  const html = renderArticle(raw, { ...env, sourceLines: true }, { player: false }).html;
  assert.deepEqual(lines(html), ['p:4', 'h2:9', 'ul:10', 'li:10', 'li:11', 'code:13']);
});

test('the published site gets no line numbers', () => {
  const html = renderArticle('# A\n\nText', env, { player: false }).html;
  assert.equal(lines(html).length, 0);
});

test('stripHidden reports which body lines it kept', () => {
  const kept: number[] = [];
  const out = stripHidden('one\n:::secret\nhidden\n:::\ntwo\n%%x%%\nthree', { secrets: true }, kept);
  assert.equal(out.split('\n').length, kept.length);
  assert.deepEqual(kept, [0, 4, 5, 6]);
});

test('anchors: one per line, and never going back up the page', () => {
  assert.deepEqual(
    cleanAnchors([
      { line: 5, top: 300 },
      { line: 2, top: 100 },
      { line: 5, top: 320 },
      { line: 7, top: 250 }, // floated higher than line 5: skipped
      { line: 9, top: 500 },
    ]),
    [
      { line: 2, top: 100 },
      { line: 5, top: 300 },
      { line: 9, top: 500 },
    ],
  );
});

test('lines and positions convert both ways between the anchors', () => {
  const anchors = [
    { line: 2, top: 100 },
    { line: 10, top: 900 },
  ];
  assert.equal(lineToTop(anchors, 6, 20, 2000), 500);
  assert.equal(lineToTop(anchors, 1, 20, 2000), 50);
  assert.equal(lineToTop(anchors, 15, 20, 2000), 1450);
  assert.equal(topToLine(anchors, 500, 20, 2000), 6);
  assert.equal(topToLine(anchors, 1450, 20, 2000), 15);
  assert.equal(topToLine([], 1000, 20, 2000), 10);
});
