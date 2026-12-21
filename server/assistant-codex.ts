import { spawn, execFile } from 'node:child_process';
import readline from 'node:readline';
import type { StoredProvider } from './assistant-providers';
import type { ToolSpec } from './assistant-tools';

/**
 * The Codex CLI as an assistant provider: it runs on this computer with the user's own
 * ChatGPT sign-in, so no API key is needed.
 *
 * Codex runs in its read-only sandbox, so it cannot change files itself. It gets
 * Worldforge's note tools through a small MCP server (Model Context Protocol over HTTP,
 * served by Worldforge for the length of one message), so every change still goes through
 * the same permission card as with any other provider.
 */

const commandOf = (p: StoredProvider) => p.command || 'codex';

function notFound(p: StoredProvider) {
  return p.command
    ? `Could not run Codex at ${p.command}. Check the path in the provider settings.`
    : 'Codex CLI was not found. Install it (it is part of the Codex app, or “npm i -g @openai/codex”), or set its path in the provider settings.';
}

function run(p: StoredProvider, args: string[], timeout = 60_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(commandOf(p), args, { timeout, windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && (err as NodeJS.ErrnoException).code === 'ENOENT') return reject(new Error(notFound(p)));
      if (err) return reject(new Error(lastError(stderr) || err.message));
      resolve(stdout);
    });
  });
}

/** Codex's own model list (the ones it shows in its picker), plus "default". */
export async function codexModels(p: StoredProvider): Promise<string[]> {
  const out = await run(p, ['debug', 'models']);
  const data = JSON.parse(out) as { models?: { slug: string; visibility?: string }[] };
  const slugs = (data.models ?? []).filter((m) => m.visibility !== 'hide').map((m) => m.slug);
  return ['default', ...slugs];
}

/** Whether Codex is installed and signed in, in words for the settings dialog. */
export async function codexStatus(p: StoredProvider): Promise<{ ok: boolean; text: string }> {
  try {
    const version = (await run(p, ['--version'])).trim();
    // "codex login status" prints to stderr on some versions, so look at both.
    const status = await new Promise<string>((resolve) =>
      execFile(commandOf(p), ['login', 'status'], { timeout: 30_000, windowsHide: true }, (err, stdout, stderr) => resolve(`${stdout}${stderr}`.trim() || (err?.message ?? ''))),
    );
    const signedIn = /logged in/i.test(status) && !/not logged in/i.test(status);
    return { ok: signedIn, text: signedIn ? `${version}. ${status}.` : `${version}, but not signed in. Run “codex login” in a terminal.` };
  } catch (e) {
    return { ok: false, text: (e as Error).message };
  }
}

/** The last real error line Codex wrote, without its log prefixes and noise. */
export function lastError(stderr: string): string {
  const lines = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/models cache|Reading additional input from stdin/i.test(l));
  const errors = lines.filter((l) => /\bERROR\b|error:/i.test(l));
  const line = (errors.at(-1) ?? lines.at(-1) ?? '').replace(/^\S+Z\s+ERROR\s+\S+:\s*/, '');
  return line.slice(0, 500);
}

// ---------------------------------------------------------------------------
// Running one message

export type CodexEvent =
  | { type: 'thread'; threadId: string }
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; id: string; text: string; isError: boolean }
  | { type: 'usage'; tokens: number }
  | { type: 'error'; message: string };

/**
 * Turns one line of `codex exec --json` output into events for the chat. Calls to
 * Worldforge's own tools are left out: the MCP server reports those itself, with their
 * permission cards.
 */
export function mapCodexLine(line: string): CodexEvent[] {
  let ev: { type?: string; thread_id?: string; item?: Record<string, unknown>; usage?: Record<string, number>; error?: { message?: string }; message?: string };
  try {
    ev = JSON.parse(line);
  } catch {
    return [];
  }
  switch (ev.type) {
    case 'thread.started':
      return ev.thread_id ? [{ type: 'thread', threadId: ev.thread_id }] : [];
    case 'turn.completed': {
      const u = ev.usage ?? {};
      return [{ type: 'usage', tokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0) }];
    }
    case 'turn.failed':
      return [{ type: 'error', message: ev.error?.message ?? 'Codex stopped with an error.' }];
    case 'error':
      return [{ type: 'error', message: ev.message ?? 'Codex reported an error.' }];
    case 'item.started':
    case 'item.completed': {
      const item = ev.item ?? {};
      const id = String(item.id ?? '');
      const done = ev.type === 'item.completed';
      switch (item.type) {
        case 'agent_message':
          return done && typeof item.text === 'string' && item.text.trim() ? [{ type: 'text', text: item.text }] : [];
        case 'command_execution': {
          const input = { command: String(item.command ?? '') };
          if (!done) return [{ type: 'tool', id, name: 'command', input }];
          const output = String(item.aggregated_output ?? '');
          const failed = item.status === 'failed' || (typeof item.exit_code === 'number' && item.exit_code !== 0);
          return [
            { type: 'tool', id, name: 'command', input },
            { type: 'tool_result', id, text: output || (failed ? 'The command was blocked or failed.' : ''), isError: failed },
          ];
        }
        case 'web_search':
          return done ? [{ type: 'tool', id, name: 'web_search', input: { query: String(item.query ?? '') } }, { type: 'tool_result', id, text: '', isError: false }] : [];
        case 'error':
          return done ? [{ type: 'error', message: String(item.message ?? 'Codex reported an error.') }] : [];
        default:
          return []; // reasoning, mcp_tool_call (reported by our MCP server), todo lists…
      }
    }
    default:
      return [];
  }
}

export interface CodexRun {
  provider: StoredProvider;
  model: string;
  cwd: string;
  prompt: string;
  /** Continue this Codex thread, if the chat already has one. */
  threadId?: string;
  /** Pictures pasted into the message: their files. */
  images?: string[];
  /** Where Worldforge's MCP server for this message answers. */
  mcpUrl: string;
  signal: AbortSignal;
  onEvent: (ev: CodexEvent) => void;
}

/** The command line for one message. Exported for the tests. */
export function codexArgs(r: Pick<CodexRun, 'model' | 'cwd' | 'threadId' | 'mcpUrl' | 'images'>): string[] {
  const args = ['exec'];
  if (r.threadId) args.push('resume');
  args.push(
    '--json',
    '--skip-git-repo-check',
    // The user's own Codex config can add MCP servers and tools that reach outside the
    // vault; leave it out so Codex has only what Worldforge gives it. Sign-in still works.
    '--ignore-user-config',
    '-c', 'sandbox_mode="read-only"',
    '-c', 'approval_policy="never"',
    '-c', `mcp_servers.worldforge.url=${JSON.stringify(r.mcpUrl)}`,
    // Worldforge asks the user before any change itself, so Codex need not ask again.
    '-c', 'mcp_servers.worldforge.default_tools_approval_mode="approve"',
    // A tool call can wait on the user's yes or no, so give it time.
    '-c', 'mcp_servers.worldforge.tool_timeout_sec=3600',
  );
  if (!r.threadId) args.push('-C', r.cwd);
  if (r.model && r.model !== 'default') args.push('-m', r.model);
  // One --image=… per picture: the spaced form would take the next arguments as pictures too.
  for (const file of r.images ?? []) args.push(`--image=${file}`);
  if (r.threadId) args.push(r.threadId);
  args.push('-'); // the prompt comes on stdin, so it can be any length
  return args;
}

/** Runs one message through Codex; resolves when Codex exits. */
export function runCodex(r: CodexRun): Promise<{ ok: boolean }> {
  return new Promise((resolve) => {
    let ok = true;
    let sawError = false;
    let stderr = '';
    const child = spawn(commandOf(r.provider), codexArgs(r), { cwd: r.cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const kill = () => {
      if (child.exitCode !== null || !child.pid) return;
      // Codex starts helpers of its own; on Windows only taskkill /T takes them down too.
      if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => undefined);
      else child.kill('SIGTERM');
    };
    r.signal.addEventListener('abort', kill, { once: true });
    child.on('error', (e) => {
      ok = false;
      sawError = true;
      r.onEvent({ type: 'error', message: (e as NodeJS.ErrnoException).code === 'ENOENT' ? notFound(r.provider) : e.message });
    });
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-20_000)));
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      for (const ev of mapCodexLine(line)) {
        if (ev.type === 'error') {
          ok = false;
          sawError = true;
        }
        r.onEvent(ev);
      }
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(r.prompt);
    child.on('close', (code) => {
      r.signal.removeEventListener('abort', kill);
      if (code !== 0 && !r.signal.aborted) {
        ok = false;
        if (!sawError) r.onEvent({ type: 'error', message: friendlyCodexError(lastError(stderr)) || `Codex stopped (exit code ${code}).` });
      }
      resolve({ ok: ok && !r.signal.aborted });
    });
  });
}

function friendlyCodexError(message: string): string {
  if (/not logged in|login|unauthori[sz]ed|401/i.test(message)) return `Codex is not signed in. Run “codex login” in a terminal, then try again. (${message})`;
  return message;
}

// ---------------------------------------------------------------------------
// The MCP server Codex talks to (JSON-RPC over HTTP, answered with plain JSON)

interface JsonRpc {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

/** Answers one MCP message; null for notifications, which get no answer. */
export async function handleMcpMessage(
  msg: JsonRpc,
  tools: ToolSpec[],
  call: (name: string, args: unknown) => Promise<{ content: string; isError: boolean }>,
): Promise<object | null> {
  if (msg.id === undefined || msg.id === null) return null;
  const reply = (result: object) => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
  switch (msg.method) {
    case 'initialize':
      return reply({
        protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'worldforge', version: '1.0.0' },
        instructions: 'Tools for the notes in this Worldforge vault. They are the only way to read or change notes.',
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.parameters })) });
    case 'tools/call': {
      const name = typeof msg.params?.name === 'string' ? msg.params.name : '';
      if (!tools.some((t) => t.name === name)) return reply({ content: [{ type: 'text', text: `There is no tool called ${name} here.` }], isError: true });
      const { content, isError } = await call(name, msg.params?.arguments ?? {});
      return reply({ content: [{ type: 'text', text: content }], isError });
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}
