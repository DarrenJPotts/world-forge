import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claudeLinesToChat, cleanUserText, codexItemsToChat, inVault, parseMeta, relPath } from '../server/assistant-claudian';
import { recentMessages, type NeutralMessage } from '../server/assistant-providers';

const ROOT = 'C:\\Vaults\\Pathfinder';

test('reads Claudian meta files from either version', () => {
  const codex = parseMeta({
    id: 'conv-1797107838962-ij28zek1d',
    providerId: 'codex',
    title: 'Close off the arc',
    createdAt: '1797107838967',
    lastResponseAt: '1797162990358',
    selectedModel: 'openai-codex/gpt-6.1-sol',
    providerState: JSON.stringify({ threadId: 'thread-1', sessionFilePath: 'C:\\x.jsonl' }),
    currentNote: 'Dolmir/02 - Sessions/Prep.md',
  })!;
  assert.equal(codex.sessionId, 'thread-1');
  assert.equal(codex.model, 'gpt-6.1-sol');
  assert.equal(codex.createdAt, 1797107838967);
  assert.equal(codex.updatedAt, 1797162990358);
  const claude = parseMeta({ id: 'conv-1-abc', providerId: 'claude', title: '', createdAt: 5, sessionId: 's', selectedModel: 'haiku', providerState: { providerSessionId: 'sess-2' } })!;
  assert.equal(claude.sessionId, 'sess-2');
  assert.equal(claude.title, 'Claudian chat');
  assert.equal(parseMeta({ id: '../etc' }), null);
});

test('keeps chats for this vault, and ones with no open note', () => {
  const m = (currentNote?: string) => parseMeta({ id: 'conv-1-a', currentNote })!;
  assert.equal(inVault(m('Dolmir - Dragonbane/a.md'), 'Dolmir - Dragonbane'), true);
  assert.equal(inVault(m('Solum/a.md'), 'Dolmir - Dragonbane'), false);
  assert.equal(inVault(m(), 'Dolmir - Dragonbane'), true);
  assert.equal(inVault(m('Solum/a.md'), ''), true);
});

test('drops the note and selection Claudian adds to a message', () => {
  assert.equal(cleanUserText('What now?\n[Current note: Dolmir/a.md]'), 'What now?');
  assert.equal(cleanUserText('List events\n[Editor selection from Dolmir/a.md:\n\t- a line\n\n]'), 'List events');
  assert.equal(cleanUserText('Keep [[links]] as they are'), 'Keep [[links]] as they are');
});

test('turns Codex history into chat rows', () => {
  const { messages, items } = codexItemsToChat(
    [
      { type: 'userMessage', content: [{ type: 'text', text: 'Where is \nAnima?\n[Current note: Dolmir/03/Anima.md]' }] },
      { type: 'userMessage', content: [{ type: 'text', text: 'Where is  Anima?' }] },
      { type: 'reasoning', summary: [] },
      { type: 'commandExecution', id: 'c1', command: 'powershell -Command ...', commandActions: [{ type: 'read', command: 'Get-Content x', path: 'Dolmir/03/Anima.md' }], aggregatedOutput: 'She lives in a hut.', exitCode: 0 },
      { type: 'agentMessage', text: 'In a hut.' },
      { type: 'agentMessage', text: 'Near Ashveil.' },
      { type: 'fileChange', id: 'f1', changes: [{ path: `${ROOT}\\Dolmir\\03\\Anima.md`, kind: { type: 'update' }, diff: '+well' }], status: 'completed' },
      { type: 'commandExecution', id: 'c2', command: 'x', commandActions: [{ type: 'unknown', command: "rg -n\n  'Vaelor'" }], aggregatedOutput: '', exitCode: 1 },
      { type: 'mcpToolCall', id: 'm1', server: 'notes', tool: 'find', arguments: { q: 'a' }, result: { content: [{ type: 'text', text: 'found' }] }, error: null },
      { type: 'webSearch', id: 'w1', query: 'veil lore' },
    ],
    ROOT,
    'Dolmir',
  );
  assert.deepEqual(
    messages.map((m) => m.role),
    ['user', 'assistant'],
  );
  assert.equal((messages[1] as { text: string }).text, 'In a hut.\n\nNear Ashveil.');
  assert.deepEqual(
    items.map((i) => (i.kind === 'tool' ? `tool:${i.name}:${JSON.stringify(i.input)}${i.isError ? '!' : ''}` : `${i.kind}:${(i as { text: string }).text}`)),
    [
      'user:Where is \nAnima?',
      'tool:read_note:{"path":"03/Anima.md"}',
      'text:In a hut.',
      'text:Near Ashveil.',
      'tool:edit_note:{"path":"03/Anima.md"}',
      'tool:command:{"command":"rg -n \'Vaelor\'"}!',
      'tool:notes: find:{"q":"a"}',
      'tool:web_search:{"query":"veil lore"}',
    ],
  );
});

test('turns a Claude Code transcript into chat rows', () => {
  const lines = [
    { type: 'user', message: { role: 'user', content: 'Summarise Anima\n[Current note: Dolmir/03/Anima.md]' } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Reading.' }, { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: `${ROOT}\\Dolmir\\03\\Anima.md` } }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'note text' }] } },
    { type: 'assistant', isSidechain: true, message: { role: 'assistant', content: [{ type: 'text', text: 'subagent' }] } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'She is a healer.' }] } },
  ]
    .map((l) => JSON.stringify(l))
    .join('\n');
  const { messages, items } = claudeLinesToChat(lines, ROOT, 'Dolmir');
  assert.deepEqual(messages.map((m) => m.role), ['user', 'assistant']);
  assert.equal((messages[1] as { text: string }).text, 'Reading.\n\nShe is a healer.');
  const tool = items.find((i) => i.kind === 'tool') as Extract<(typeof items)[number], { kind: 'tool' }>;
  assert.equal(tool.name, 'read_note');
  assert.equal(tool.input.path, '03/Anima.md');
  assert.equal(tool.result, 'note text');
});

test('long chats send only their latest part, from a user message', () => {
  const big = 'x'.repeat(100);
  const msgs: NeutralMessage[] = [
    { role: 'user', text: big },
    { role: 'assistant', text: big, toolCalls: [] },
    { role: 'user', text: 'second' },
    { role: 'assistant', text: '', toolCalls: [{ id: 'a', name: 'read_note', input: {} }] },
    { role: 'tool', results: [{ id: 'a', content: big, isError: false }] },
    { role: 'assistant', text: 'done', toolCalls: [] },
    { role: 'user', text: 'third' },
  ];
  assert.equal(recentMessages(msgs).length, msgs.length);
  const cut = recentMessages(msgs, 250);
  assert.equal(cut[0].role, 'user');
  assert.equal((cut[0] as { text: string }).text, 'second');
  assert.equal(recentMessages(msgs, 1).length, 1);
});

test('note paths become vault paths wherever the vault was', () => {
  assert.equal(relPath('C:\\Elsewhere\\Pathfinder\\Dolmir\\03\\Anima.md', ROOT, 'Dolmir'), '03/Anima.md');
  assert.equal(relPath('Dolmir/03/Anima.md', ROOT, 'Dolmir'), '03/Anima.md');
  assert.equal(relPath('C:\\Other\\notes.md', ROOT, 'Dolmir').endsWith('Other/notes.md'), true);
});
