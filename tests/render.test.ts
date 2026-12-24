import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RenderEnv } from '../shared/markdown';
import { renderArticle } from '../shared/render';

const env: RenderEnv = { resolveNote: () => null, resolveFile: () => null };

test('sections with nothing written yet are left out of the article', () => {
  const raw = '---\ntype: character\n---\nIntro line.\n\n## Appearance\n\n%% Build, features. %%\n\n## History\n\n### Early years\n\nBorn in the Vale.\n\n### Later\n\n## Relationships\n\n```\n## not a heading\n```\n\n## GM Notes\n\nSecret plan.\n';
  const gm = renderArticle(raw, env, { player: false });
  assert.ok(!gm.html.includes('Appearance'), 'empty section dropped');
  assert.ok(gm.html.includes('Early years') && !gm.html.includes('Later'), 'empty subsection dropped, written one kept');
  assert.ok(gm.html.includes('History'), 'parent with a written subsection kept');
  assert.ok(gm.html.includes('Relationships'), 'a code block counts as content');
  assert.deepEqual(gm.toc.map((t) => t.text), ['History', 'Early years', 'Relationships', 'GM Notes']);
  const player = renderArticle(raw, env, { player: true });
  assert.ok(!player.html.includes('GM Notes') && !player.html.includes('Secret plan'));
});

test('dropped sections keep the editor preview lined up with the note', () => {
  const raw = '---\ntype: x\n---\nFirst.\n\n## Empty\n\n%% prompt %%\n\n## Kept\n\nLast paragraph.\n';
  const html = renderArticle(raw, { ...env, sourceLines: true }, { player: false }).html;
  assert.ok(!html.includes('Empty'));
  // "Last paragraph." is on line 12 of the note (0-based 11).
  assert.match(html, /data-line="11"[^>]*>Last paragraph\./);
});

test('several # headings are sections, not the title', () => {
  const raw = '# Info\n\nA\n\n# Scenes\n\n## Town\n\nB\n\n### Inn\n\nC';
  const a = renderArticle(raw, env, { player: false, name: 'Session 27' });
  assert.equal(a.ownTitle, null);
  assert.ok(a.html.includes('<h1'));
  assert.deepEqual(a.toc.map((t) => [t.level, t.text]), [[2, 'Info'], [2, 'Scenes'], [3, 'Town']]);
  // The first is still the title when it is the only one, or repeats the note's name.
  const one = renderArticle('# Info\n\n## Town\n\nB', env, { player: false, name: 'Session 27' });
  assert.equal(one.ownTitle, 'Info');
  assert.deepEqual(one.toc.map((t) => [t.level, t.text]), [[2, 'Town']]);
  const named = renderArticle(raw, env, { player: false, name: 'info' });
  assert.equal(named.ownTitle, 'Info');
  assert.deepEqual(named.toc.map((t) => t.text), ['Scenes', 'Town']);
});
