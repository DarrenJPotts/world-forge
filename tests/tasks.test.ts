import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, toggleTask, type RenderEnv } from '../shared/markdown';

const env: RenderEnv = { resolveNote: () => null, resolveFile: () => null };
const boxes = (html: string) => [...html.matchAll(/<input type="checkbox"[^>]*>/g)].map((m) => m[0]);

test('task list items render as checkboxes, read-only unless the editor asks', () => {
  const html = renderMarkdown('- [ ] Buy rope\n- [x] Find the map\n- plain item', env);
  assert.match(html, /<ul class="task-list">/);
  assert.match(html, /<li class="task-item"><input type="checkbox" class="task-check" data-task="0" disabled> Buy rope<\/li>/);
  assert.match(html, /data-task="1" checked disabled> Find the map/);
  assert.match(html, /<li>plain item<\/li>/);
  assert.doesNotMatch(renderMarkdown('- [ ] Buy rope', { ...env, toggleTasks: true }), /disabled/);
});

test('tasks in numbered, nested and loose lists count in order', () => {
  const html = renderMarkdown('1. [ ] First\n   - [X] Nested\n\n2. [ ] Third', env);
  assert.deepEqual(
    boxes(html).map((b) => b.match(/data-task="(\d)"/)![1]),
    ['0', '1', '2'],
  );
  assert.match(html, /<ol class="task-list">/);
});

test('square brackets that are not a task stay as text', () => {
  for (const src of ['- [link](http://x.y)', '- [] empty', '- [ ]no space', 'Not a list [ ] here', '```\n- [ ] code\n```']) {
    assert.equal(boxes(renderMarkdown(src, env)).length, 0, src);
  }
});

test('ticking a box changes that task line only', () => {
  const raw = '---\ntags: [x]\n---\n- [ ] One\n- [x] Two\n> - [ ] Quoted';
  assert.equal(toggleTask(raw, 0), raw.replace('- [ ] One', '- [x] One'));
  assert.equal(toggleTask(raw, 1), raw.replace('- [x] Two', '- [ ] Two'));
  assert.equal(toggleTask(raw, 2), raw.replace('> - [ ] Quoted', '> - [x] Quoted'));
  assert.equal(toggleTask(raw, 9), raw);
});

test('task numbering skips code blocks and %% comments, as the preview does', () => {
  const raw = '```\n- [ ] in code\n```\n%%\n- [ ] in comment\n%%\n- [ ] Real\r\n- [ ] Second';
  assert.equal(toggleTask(raw, 0), raw.replace('- [ ] Real', '- [x] Real'));
  assert.equal(toggleTask(raw, 1), raw.replace('- [ ] Second', '- [x] Second'));
});
