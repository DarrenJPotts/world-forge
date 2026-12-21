import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codexArgs, handleMcpMessage, lastError, mapCodexLine } from '../server/assistant-codex';
import { TOOLS, WRITE_TOOLS } from '../server/assistant-tools';

test('Codex JSON lines become chat events; its calls to our tools are left to the MCP server', () => {
  assert.deepEqual(mapCodexLine('{"type":"thread.started","thread_id":"t-1"}'), [{ type: 'thread', threadId: 't-1' }]);
  assert.deepEqual(mapCodexLine('{"type":"item.completed","item":{"id":"i0","type":"agent_message","text":"Hello"}}'), [{ type: 'text', text: 'Hello' }]);
  assert.deepEqual(mapCodexLine('{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":90,"output_tokens":20}}'), [{ type: 'usage', tokens: 120 }]);
  assert.deepEqual(mapCodexLine('{"type":"turn.failed","error":{"message":"quota"}}'), [{ type: 'error', message: 'quota' }]);
  assert.deepEqual(mapCodexLine('{"type":"item.completed","item":{"id":"i1","type":"mcp_tool_call","server":"worldforge","tool":"read_note"}}'), []);
  assert.deepEqual(mapCodexLine('{"type":"item.completed","item":{"id":"i2","type":"reasoning","text":"…"}}'), []);
  assert.deepEqual(mapCodexLine('not json'), []);
});

test('shell commands Codex tries show as tool rows, failed when blocked', () => {
  const started = mapCodexLine('{"type":"item.started","item":{"id":"c1","type":"command_execution","command":"rg dragon","status":"in_progress"}}');
  assert.deepEqual(started, [{ type: 'tool', id: 'c1', name: 'command', input: { command: 'rg dragon' } }]);
  const done = mapCodexLine('{"type":"item.completed","item":{"id":"c1","type":"command_execution","command":"rg dragon","aggregated_output":"","exit_code":1,"status":"failed"}}');
  assert.equal(done[1].type, 'tool_result');
  assert.equal((done[1] as { isError: boolean }).isError, true);
});

test('the Codex command line is read-only, ignores the user config and points at our MCP server', () => {
  const first = codexArgs({ model: 'default', cwd: 'C:/vault', mcpUrl: 'http://127.0.0.1:4317/api/assistant/mcp/abc' });
  assert.deepEqual(first.slice(0, 2), ['exec', '--json']);
  assert.ok(first.includes('--ignore-user-config'));
  assert.ok(first.includes('sandbox_mode="read-only"'));
  assert.ok(first.includes('mcp_servers.worldforge.url="http://127.0.0.1:4317/api/assistant/mcp/abc"'));
  assert.ok(first.includes('mcp_servers.worldforge.default_tools_approval_mode="approve"'));
  assert.deepEqual(first.slice(first.indexOf('-C'), first.indexOf('-C') + 2), ['-C', 'C:/vault']);
  assert.ok(!first.includes('-m'), 'default model leaves -m out');
  assert.equal(first.at(-1), '-');

  const next = codexArgs({ model: 'gpt-6-sol', cwd: 'C:/vault', mcpUrl: 'http://x', threadId: 't-1' });
  assert.deepEqual(next.slice(0, 2), ['exec', 'resume']);
  assert.ok(!next.includes('-C'), 'resume keeps the thread’s folder');
  assert.deepEqual(next.slice(-4), ['-m', 'gpt-6-sol', 't-1', '-']);
});

test('pasted pictures go to Codex as one --image= each, before the thread id and the prompt', () => {
  const args = codexArgs({ model: 'm', cwd: 'C:/vault', mcpUrl: 'http://x', threadId: 't-1', images: ['C:/a b/1.png', 'C:/2.jpg'] });
  assert.deepEqual(args.slice(-4), ['--image=C:/a b/1.png', '--image=C:/2.jpg', 't-1', '-']);
});

test('the MCP server lists tools, runs calls and ignores notifications', async () => {
  const readOnly = TOOLS.filter((t) => !WRITE_TOOLS.has(t.name));
  const calls: [string, unknown][] = [];
  const call = async (name: string, args: unknown) => (calls.push([name, args]), { content: `ran ${name}`, isError: false });

  const init = (await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, readOnly, call)) as { result: { protocolVersion: string; capabilities: object } };
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.deepEqual(init.result.capabilities, { tools: {} });
  assert.equal(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, readOnly, call), null);

  const list = (await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, readOnly, call)) as { result: { tools: { name: string; inputSchema: object }[] } };
  assert.deepEqual(list.result.tools.map((t) => t.name), ['list_notes', 'search_vault', 'read_note']);
  assert.equal((list.result.tools[2].inputSchema as { required: string[] }).required[0], 'path');

  const ran = (await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_note', arguments: { path: 'a.md' } } }, readOnly, call)) as { result: { content: { text: string }[]; isError: boolean } };
  assert.deepEqual(ran.result, { content: [{ type: 'text', text: 'ran read_note' }], isError: false });
  assert.deepEqual(calls, [['read_note', { path: 'a.md' }]]);

  // In plan mode the writing tools are not offered, and calling one anyway does nothing.
  const blocked = (await handleMcpMessage({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'edit_note', arguments: {} } }, readOnly, call)) as { result: { isError: boolean } };
  assert.equal(blocked.result.isError, true);
  assert.equal(calls.length, 1);

  const unknown = (await handleMcpMessage({ jsonrpc: '2.0', id: 5, method: 'resources/list' }, readOnly, call)) as { error: { code: number } };
  assert.equal(unknown.error.code, -32601);
});

test('Codex errors are reduced to the line that matters', () => {
  const stderr = 'Reading additional input from stdin...\n2026-12-16T08:44:01Z ERROR codex_models_manager::manager: failed to load models cache: EOF\n2026-12-16T08:44:02Z ERROR codex_core::auth: Not logged in\n';
  assert.equal(lastError(stderr), 'Not logged in');
});
