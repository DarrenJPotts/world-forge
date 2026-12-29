import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, type RenderEnv } from '../shared/markdown';

const env: RenderEnv = { resolveNote: () => null, resolveFile: () => null };

test('dialog is a box with the speaker above it, who can be a link', () => {
  const html = renderMarkdown('> [!dialog] [[NPCs/Ilsa|Ilsa]]\n> Go. *quietly* Now.\n>\n> I mean it.', env);
  assert.match(html, /<blockquote class="callout callout-dialog">\s*<div class="callout-title"><[^>]*wikilink[^>]*>Ilsa<\/\w+><\/div>\s*<p>Go\. <em>quietly<\/em> Now\.<\/p>\s*<p>I mean it\.<\/p>/);
  assert.match(renderMarkdown('> [!dialogue] Ilsa\n> Go.', env), /callout-dialog"/);
  assert.doesNotMatch(html, /\[\[/);
});

test('other callouts keep their titles', () => {
  assert.match(renderMarkdown('> [!note] Salt & iron\n> x', env), /<div class="callout-title">Salt &amp; iron<\/div>/);
  assert.match(renderMarkdown('> [!tip]\n> x', env), /<div class="callout-title">Tip<\/div>/);
});
