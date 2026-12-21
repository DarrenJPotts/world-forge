import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyEvent, contextBlock, describeTool, wordDiff, type ChatItem } from '../shared/assistant';
import { toAnthropicMessages, toOpenAIMessages, type NeutralMessage } from '../server/assistant-providers';
import { ToolError, prepareWrite, runReadTool, validateInput } from '../server/assistant-tools';
import { Vault } from '../server/vault';

test('the editor context names the open note, the selection and @-mentions once each', () => {
  const c = contextBlock({ notePath: 'Characters/Ilsa.md', selection: 'She is tall.', mentions: ['Places/Thornwick.md', 'Places/Thornwick.md'] });
  assert.match(c, /open: Characters\/Ilsa\.md/);
  assert.match(c, /"""\nShe is tall\.\n"""/);
  assert.equal(c.match(/Thornwick/g)?.length, 1);
  assert.equal(contextBlock({}), '');
});

test('stream events build the chat, with streamed text replaced by the final text', () => {
  let items: ChatItem[] = [{ kind: 'user', text: 'hi' }];
  items = applyEvent(items, { type: 'text_delta', text: 'Hel' });
  items = applyEvent(items, { type: 'text_delta', text: 'lo' });
  assert.deepEqual(items[1], { kind: 'text', text: 'Hello', streaming: true });
  items = applyEvent(items, { type: 'text', text: 'Hello.' });
  assert.deepEqual(items[1], { kind: 'text', text: 'Hello.' });
  items = applyEvent(items, { type: 'tool', id: 't1', name: 'read_note', input: { path: 'a.md' } });
  items = applyEvent(items, { type: 'tool_result', id: 't1', text: 'body', isError: false });
  assert.equal((items[2] as Extract<ChatItem, { kind: 'tool' }>).result, 'body');
  items = applyEvent(items, { type: 'permission', id: 'p1', tool: 'edit_note', input: {} });
  items = applyEvent(items, { type: 'permission_closed', id: 'p1', allowed: false });
  assert.equal((items[3] as Extract<ChatItem, { kind: 'permission' }>).status, 'denied');
  // A card left waiting when the reply ends stays pending, and can still be answered.
  items = applyEvent(items, { type: 'permission', id: 'p2', tool: 'write_note', input: { path: 'b.md' } });
  items = applyEvent(items, { type: 'permission_waiting', id: 'p2' });
  assert.deepEqual([(items[4] as Extract<ChatItem, { kind: 'permission' }>).status, (items[4] as Extract<ChatItem, { kind: 'permission' }>).waiting], ['pending', true]);
  items = applyEvent(items, { type: 'result', ok: true, durationMs: 1200 });
  assert.equal(items.at(-1)?.kind, 'result');
});

const convo: NeutralMessage[] = [
  { role: 'user', text: 'Who is Ilsa?' },
  { role: 'assistant', text: 'Let me look.', toolCalls: [{ id: 'c1', name: 'read_note', input: { path: 'Ilsa.md' } }], raw: { providerId: 'a', model: 'claude-x', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'tool_use', id: 'c1', name: 'read_note', input: { path: 'Ilsa.md' } }] } },
  { role: 'tool', results: [{ id: 'c1', content: '# Ilsa', isError: false }] },
  { role: 'assistant', text: 'A ranger.', toolCalls: [] },
];

test('a conversation converts to OpenAI chat messages', () => {
  const m = toOpenAIMessages('SYS', convo);
  assert.deepEqual(m[0], { role: 'system', content: 'SYS' });
  assert.equal(m[2].role, 'assistant');
  assert.deepEqual((m[2] as { tool_calls: unknown[] }).tool_calls, [{ id: 'c1', type: 'function', function: { name: 'read_note', arguments: '{"path":"Ilsa.md"}' } }]);
  assert.deepEqual(m[3], { role: 'tool', tool_call_id: 'c1', content: '# Ilsa' });
  assert.equal('tool_calls' in m[4], false);
});

test('a conversation converts to Anthropic messages, keeping Claude’s own blocks for the same model only', () => {
  const same = toAnthropicMessages(convo, 'a', 'claude-x');
  assert.equal((same[1].content as { type: string }[])[0].type, 'thinking');
  assert.deepEqual(same[2], { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: '# Ilsa', is_error: undefined }] });
  const other = toAnthropicMessages(convo, 'a', 'claude-y');
  assert.deepEqual(
    (other[1].content as { type: string }[]).map((b) => b.type),
    ['text', 'tool_use'],
  );
});

test('pasted pictures go to each provider in its own form; ones not read in are left out', () => {
  const pic: NeutralMessage[] = [
    { role: 'user', text: 'What is this?', images: [{ file: 'c-1.png', mediaType: 'image/png', data: 'AAAA' }, { file: 'c-2.png', mediaType: 'image/png' }] },
  ];
  const oa = toOpenAIMessages('SYS', pic)[1] as { content: unknown };
  assert.deepEqual(oa.content, [
    { type: 'text', text: 'What is this?' },
    { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
  ]);
  const an = toAnthropicMessages(pic, 'a', 'claude-x')[0];
  assert.deepEqual(an.content, [
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
    { type: 'text', text: 'What is this?' },
  ]);
  // A picture-only message has no empty text block.
  const only = toAnthropicMessages([{ role: 'user', text: '', images: [{ file: 'x.png', mediaType: 'image/png', data: 'B' }] }], 'a', 'm')[0];
  assert.deepEqual((only.content as { type: string }[]).map((b) => b.type), ['image']);
  // Without pictures, still plain text.
  assert.equal(toAnthropicMessages([{ role: 'user', text: 'hi', images: [] }], 'a', 'm')[0].content, 'hi');
});

function tempVault() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-assist-'));
  fs.mkdirSync(path.join(dir, 'People'));
  fs.mkdirSync(path.join(dir, '.obsidian'));
  fs.writeFileSync(path.join(dir, 'People', 'Ilsa.md'), '---\ntype: character\n---\r\nIlsa is a ranger.\r\nShe guards the old tower.\r\n');
  fs.writeFileSync(path.join(dir, 'Tower.md'), 'The old tower. Ilsa lives near [[Ilsa]].\n');
  return { dir, vault: new Vault(dir, { watch: false }) };
}

test('reading tools list, search and read notes', async () => {
  const { dir, vault } = tempVault();
  try {
    assert.match(await runReadTool(vault, 'list_notes', {}), /People\/Ilsa\.md \(character\)/);
    assert.match(await runReadTool(vault, 'list_notes', { folder: 'People' }), /^1 note/);
    assert.match(await runReadTool(vault, 'search_vault', { query: 'old tower' }), /People\/Ilsa\.md:5: She guards the old tower\./);
    assert.match(await runReadTool(vault, 'read_note', { path: 'Tower.md' }), /\[\[Ilsa\]\]/);
    await assert.rejects(runReadTool(vault, 'read_note', { path: '../outside.md' }), ToolError);
    await assert.rejects(runReadTool(vault, 'read_note', { path: '.obsidian/app.md' }), ToolError);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('edit_note replaces exactly one match and keeps CRLF line endings', async () => {
  const { dir, vault } = tempVault();
  try {
    await assert.rejects(prepareWrite(vault, 'edit_note', { path: 'People/Ilsa.md', old_text: 'dragon', new_text: 'x' }), /not found/);
    const edit = await prepareWrite(vault, 'edit_note', { path: 'People/Ilsa.md', old_text: 'a ranger.\nShe', new_text: 'a ranger and scout.\nShe' });
    assert.match(edit.before ?? '', /Ilsa is a ranger/);
    await edit.run();
    assert.equal(fs.readFileSync(path.join(dir, 'People', 'Ilsa.md'), 'utf8'), '---\ntype: character\n---\r\nIlsa is a ranger and scout.\r\nShe guards the old tower.\r\n'.replace(/\r?\n/g, '\r\n'));
    await assert.rejects(prepareWrite(vault, 'edit_note', { path: 'Tower.md', old_text: 'e', new_text: 'x' }), /appears \d+ times/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('write_note creates notes, and rename_note moves them and updates links', async () => {
  const { dir, vault } = tempVault();
  try {
    const create = await prepareWrite(vault, 'write_note', { path: 'Places/Thornwick.md', content: '# Thornwick\n' });
    assert.equal(create.before, null);
    await create.run();
    assert.ok(fs.existsSync(path.join(dir, 'Places', 'Thornwick.md')));
    await assert.rejects(prepareWrite(vault, 'write_note', { path: 'notes.txt', content: 'x' }), /Markdown/);
    const move = await prepareWrite(vault, 'rename_note', { from: 'People/Ilsa.md', to: 'People/Ilsa Varn.md' });
    const done = await move.run();
    assert.ok(done.changed.includes('Tower.md'));
    assert.match(fs.readFileSync(path.join(dir, 'Tower.md'), 'utf8'), /\[\[Ilsa Varn/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tool input is checked before anything runs', () => {
  assert.deepEqual(validateInput('read_note', { path: 'a.md', extra: 1 }), { path: 'a.md' });
  assert.throws(() => validateInput('read_note', {}), /missing/);
  assert.throws(() => validateInput('read_note', { path: 5 }), /string/);
  assert.throws(() => validateInput('delete_everything', {}), /no tool/);
});

test('tool calls are described in plain words', () => {
  assert.equal(describeTool('edit_note', { path: 'People/Ilsa.md' }), 'Edited People/Ilsa.md');
  assert.equal(describeTool('search_vault', { query: 'dragon' }), 'Searched for “dragon”');
});

test('the word diff marks only what changed', () => {
  const parts = wordDiff('The old tower stands.', 'The ruined tower stands tall.');
  assert.equal(parts.filter((p) => p.op === 'del').map((p) => p.text.trim()).join(' '), 'old stands.');
  assert.equal(parts.filter((p) => p.op !== 'del').map((p) => p.text).join(''), 'The ruined tower stands tall.');
});
