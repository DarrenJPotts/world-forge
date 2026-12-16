import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEvent, buildPrompt, describeTool, historyItems, userText, wordDiff, writtenPath, type ChatItem } from '../shared/assistant';

test('the prompt puts the user words first and the editor context after', () => {
  const p = buildPrompt({ prompt: 'Tighten this up', notePath: 'Characters/Ilsa.md', selection: 'She is tall.', mentions: ['Places/Thornwick.md', 'Places/Thornwick.md'] });
  assert.ok(p.startsWith('Tighten this up\n'));
  assert.match(p, /open in Worldforge: Characters\/Ilsa\.md/);
  assert.match(p, /"""\nShe is tall\.\n"""/);
  assert.equal(p.match(/Thornwick/g)?.length, 1);
  assert.equal(userText(p), 'Tighten this up');
  assert.equal(buildPrompt({ prompt: 'Hello' }), 'Hello');
});

test('stream events build the chat, with streamed text replaced by the final text', () => {
  let items: ChatItem[] = [{ kind: 'user', text: 'hi' }];
  items = applyEvent(items, { type: 'text_delta', text: 'Hel' });
  items = applyEvent(items, { type: 'text_delta', text: 'lo' });
  assert.deepEqual(items[1], { kind: 'text', text: 'Hello', streaming: true });
  items = applyEvent(items, { type: 'text', text: 'Hello.' });
  assert.deepEqual(items[1], { kind: 'text', text: 'Hello.' });
  items = applyEvent(items, { type: 'tool', id: 't1', name: 'Read', input: { file_path: 'a.md' } });
  items = applyEvent(items, { type: 'tool_result', id: 't1', text: 'body', isError: false });
  assert.equal((items[2] as Extract<ChatItem, { kind: 'tool' }>).result, 'body');
  items = applyEvent(items, { type: 'permission', id: 'p1', tool: 'Edit', input: {}, canAlways: true });
  items = applyEvent(items, { type: 'permission_closed', id: 'p1', allowed: false });
  assert.equal((items[3] as Extract<ChatItem, { kind: 'permission' }>).status, 'denied');
  items = applyEvent(items, { type: 'result', ok: true, costUsd: 0.01, durationMs: 1200 });
  assert.equal(items.at(-1)?.kind, 'result');
});

test('a saved session becomes chat items, without the context block or bookkeeping turns', () => {
  const items = historyItems([
    { type: 'user', message: { role: 'user', content: buildPrompt({ prompt: 'Who is Ilsa?', notePath: 'Characters/Ilsa.md' }) } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Let me look.' }, { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'Characters/Ilsa.md' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: '# Ilsa' }] }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'A ranger.' }] }, parent_tool_use_id: null },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'subagent' }] }, parent_tool_use_id: 'x' },
    { type: 'user', message: { content: [{ type: 'text', text: '<local-command-stdout></local-command-stdout>' }] } },
  ]);
  assert.deepEqual(
    items.map((i) => i.kind),
    ['user', 'text', 'tool', 'text'],
  );
  assert.equal((items[0] as { text: string }).text, 'Who is Ilsa?');
  assert.equal((items[2] as { result?: string }).result, '# Ilsa');
});

test('tools that write files are recognised and described relative to the vault', () => {
  assert.equal(writtenPath('Edit', { file_path: 'C:/v/a.md' }), 'C:/v/a.md');
  assert.equal(writtenPath('Read', { file_path: 'C:/v/a.md' }), null);
  assert.equal(describeTool('Edit', { file_path: 'C:\\Vault\\Characters\\Ilsa.md' }, 'C:\\Vault'), 'Edited Characters/Ilsa.md');
  assert.equal(describeTool('Grep', { pattern: 'dragon' }), 'Searched for “dragon”');
});

test('the word diff marks only what changed', () => {
  const parts = wordDiff('The old tower stands.', 'The ruined tower stands tall.');
  const del = parts.filter((p) => p.op === 'del').map((p) => p.text.trim()).join(' ');
  const add = parts.filter((p) => p.op === 'add').map((p) => p.text.trim()).join(' ');
  assert.equal(del, 'old stands.');
  assert.match(add, /ruined/);
  assert.match(add, /tall\./);
  assert.equal(parts.filter((p) => p.op !== 'del').map((p) => p.text).join(''), 'The ruined tower stands tall.');
});
