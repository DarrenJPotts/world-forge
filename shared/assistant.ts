/**
 * The in-app assistant: Claude Code (through the Agent SDK) working inside the vault,
 * the way the Claudian plugin does in Obsidian. These are the pieces shared by the
 * server and the editor: the stream protocol, and pure helpers that are easy to test.
 */

export type AssistantMode = 'default' | 'acceptEdits' | 'plan';
export const ASSISTANT_MODES: { id: AssistantMode; label: string; hint: string }[] = [
  { id: 'default', label: 'Ask before edits', hint: 'Claude reads freely and asks before changing a note or running a command.' },
  { id: 'acceptEdits', label: 'Auto-accept edits', hint: 'Edits to notes in the vault go through without asking. Commands still ask.' },
  { id: 'plan', label: 'Plan only', hint: 'Claude looks around and proposes a plan, without changing anything.' },
];

export const ASSISTANT_MODELS: { id: string; label: string }[] = [
  { id: '', label: 'Default model' },
  { id: 'opus', label: 'Opus' },
  { id: 'sonnet', label: 'Sonnet' },
  { id: 'haiku', label: 'Haiku' },
];

export interface AssistantRequest {
  prompt: string;
  sessionId?: string | null;
  model?: string;
  mode?: AssistantMode;
  /** The note open in the editor, and the text selected in it. */
  notePath?: string | null;
  selection?: string | null;
  /** Vault paths the user picked with @. */
  mentions?: string[];
}

/** One line of the newline-delimited JSON stream the server sends back. */
export type AssistantEvent =
  | { type: 'run'; runId: string }
  | { type: 'session'; sessionId: string; model: string }
  | { type: 'text_delta'; text: string }
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; id: string; text: string; isError: boolean }
  | { type: 'changed'; path: string }
  | { type: 'permission'; id: string; tool: string; input: Record<string, unknown>; canAlways: boolean; reason?: string }
  | { type: 'permission_closed'; id: string; allowed: boolean }
  | { type: 'result'; ok: boolean; costUsd: number | null; durationMs: number; error?: string }
  | { type: 'error'; message: string };

/** What the chat panel shows, built from the events above (or from a saved session). */
export type ChatItem =
  | { kind: 'user'; text: string }
  | { kind: 'text'; text: string; streaming?: boolean }
  | { kind: 'tool'; id: string; name: string; input: Record<string, unknown>; result?: string; isError?: boolean }
  | { kind: 'permission'; id: string; tool: string; input: Record<string, unknown>; canAlways: boolean; reason?: string; status: 'pending' | 'allowed' | 'denied' }
  | { kind: 'result'; ok: boolean; costUsd: number | null; durationMs: number; error?: string }
  | { kind: 'error'; text: string };

export function applyEvent(items: ChatItem[], ev: AssistantEvent): ChatItem[] {
  const last = items[items.length - 1];
  switch (ev.type) {
    case 'text_delta':
      if (last?.kind === 'text' && last.streaming) return [...items.slice(0, -1), { ...last, text: last.text + ev.text }];
      return [...items, { kind: 'text', text: ev.text, streaming: true }];
    case 'text':
      if (last?.kind === 'text' && last.streaming) return [...items.slice(0, -1), { kind: 'text', text: ev.text }];
      return [...items, { kind: 'text', text: ev.text }];
    case 'tool':
      return [...items, { kind: 'tool', id: ev.id, name: ev.name, input: ev.input }];
    case 'tool_result':
      return items.map((it) => (it.kind === 'tool' && it.id === ev.id ? { ...it, result: ev.text, isError: ev.isError } : it));
    case 'permission':
      return [...items, { kind: 'permission', id: ev.id, tool: ev.tool, input: ev.input, canAlways: ev.canAlways, reason: ev.reason, status: 'pending' }];
    case 'permission_closed':
      return items.map((it) => (it.kind === 'permission' && it.id === ev.id ? { ...it, status: ev.allowed ? 'allowed' : 'denied' } : it));
    case 'result':
      return [...items.map((it) => (it.kind === 'text' && it.streaming ? { ...it, streaming: false } : it)), { kind: 'result', ok: ev.ok, costUsd: ev.costUsd, durationMs: ev.durationMs, error: ev.error }];
    case 'error':
      return [...items, { kind: 'error', text: ev.message }];
    default:
      return items;
  }
}

const CONTEXT_OPEN = '<worldforge-context>';
const CONTEXT_RE = /\s*<worldforge-context>[\s\S]*?(?:<\/worldforge-context>|$)\s*/g; // also a cut-off one (session titles)

/**
 * The prompt sent to Claude: the user's words first (so saved sessions are titled by
 * them), then what the editor knows: the open note, the selection and @-mentioned notes.
 */
export function buildPrompt(req: Pick<AssistantRequest, 'prompt' | 'notePath' | 'selection' | 'mentions'>): string {
  const lines: string[] = [];
  if (req.notePath) lines.push(`The user has this note open in Worldforge: ${req.notePath}`);
  const selection = req.selection?.trim();
  if (selection) {
    lines.push(`They selected this text in it (when they say "this" or "the selection", they mean it; edit it in place in that note):`);
    lines.push('"""', selection.length > 8000 ? `${selection.slice(0, 8000)}\n[…]` : selection, '"""');
  }
  const mentions = [...new Set(req.mentions ?? [])];
  if (mentions.length) lines.push(`Notes they referenced with @ (read them): ${mentions.join(', ')}`);
  if (!lines.length) return req.prompt;
  return `${req.prompt}\n\n${CONTEXT_OPEN}\n${lines.join('\n')}\n</worldforge-context>`;
}

/** The user's own words from a prompt made by buildPrompt. */
export function userText(prompt: string): string {
  return prompt.replace(CONTEXT_RE, '').trim();
}

type Block = { type?: string; text?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: unknown; is_error?: boolean };

/** The text of a tool result's content (a string, or a list of text and image blocks). */
export function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((b: Block) => (b?.type === 'text' ? b.text ?? '' : b?.type === 'image' ? '[image]' : '')).join('\n');
  return '';
}

/** Rebuilds the chat from a saved Claude Code session's messages. */
export function historyItems(messages: { type: string; message: unknown; parent_tool_use_id?: string | null }[]): ChatItem[] {
  let items: ChatItem[] = [];
  for (const m of messages) {
    if (m.parent_tool_use_id) continue; // a subagent's own steps
    const msg = m.message as { content?: unknown } | null;
    const content = msg?.content;
    if (m.type === 'user') {
      if (typeof content === 'string') {
        const text = userText(content);
        if (text) items.push({ kind: 'user', text });
        continue;
      }
      if (!Array.isArray(content)) continue;
      const texts: string[] = [];
      for (const b of content as Block[]) {
        if (b.type === 'tool_result' && b.tool_use_id) {
          items = applyEvent(items, { type: 'tool_result', id: b.tool_use_id, text: resultText(b.content), isError: !!b.is_error });
        } else if (b.type === 'text' && b.text) texts.push(b.text);
      }
      const text = userText(texts.join('\n'));
      // Claude Code adds its own bookkeeping turns (command output, caveats); keep the user's words.
      if (text && !text.startsWith('<') && !text.startsWith('Caveat:')) items.push({ kind: 'user', text });
    } else if (m.type === 'assistant' && Array.isArray(content)) {
      for (const b of content as Block[]) {
        if (b.type === 'text' && b.text?.trim()) items.push({ kind: 'text', text: b.text });
        else if (b.type === 'tool_use' && b.id && b.name) items.push({ kind: 'tool', id: b.id, name: b.name, input: (b.input as Record<string, unknown>) ?? {} });
      }
    }
  }
  return items;
}

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

/** The file a tool writes to, if it is one that changes files. */
export function writtenPath(tool: string, input: Record<string, unknown>): string | null {
  if (!WRITE_TOOLS.has(tool)) return null;
  const p = input.file_path ?? input.notebook_path;
  return typeof p === 'string' ? p : null;
}

/** One line describing a tool call, for the chat. */
export function describeTool(name: string, input: Record<string, unknown>, root = ''): string {
  const rel = (p: unknown) => {
    if (typeof p !== 'string') return '';
    const norm = p.replace(/\\/g, '/');
    const base = root.replace(/\\/g, '/').replace(/\/$/, '');
    return base && norm.toLowerCase().startsWith(base.toLowerCase() + '/') ? norm.slice(base.length + 1) : norm;
  };
  switch (name) {
    case 'Read':
      return `Read ${rel(input.file_path)}`;
    case 'Write':
      return `Wrote ${rel(input.file_path)}`;
    case 'Edit':
    case 'MultiEdit':
      return `Edited ${rel(input.file_path)}`;
    case 'Glob':
      return `Listed ${String(input.pattern ?? '')}`;
    case 'Grep':
      return `Searched for “${String(input.pattern ?? '')}”`;
    case 'Bash':
      return `Ran ${String(input.command ?? '')}`;
    case 'WebSearch':
      return `Searched the web for “${String(input.query ?? '')}”`;
    case 'WebFetch':
      return `Opened ${String(input.url ?? '')}`;
    case 'TodoWrite':
      return 'Updated its to-do list';
    case 'Task':
    case 'Agent':
      return `Sent a helper: ${String(input.description ?? '')}`;
    case 'ExitPlanMode':
      return 'Proposed a plan';
    default:
      return name;
  }
}

export type DiffPart = { op: 'same' | 'add' | 'del'; text: string };

/** A word-level diff of an edit, for the permission card. Large edits fall back to old-then-new. */
export function wordDiff(a: string, b: string): DiffPart[] {
  const split = (s: string) => s.match(/\s+|[^\s]+/g) ?? [];
  const x = split(a);
  const y = split(b);
  if (x.length * y.length > 4_000_000) return [{ op: 'del', text: a }, { op: 'add', text: b }].filter((p) => p.text) as DiffPart[];
  // Longest common subsequence, then walk it.
  const n = x.length;
  const m = y.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (op: DiffPart['op'], text: string) => {
    const last = out[out.length - 1];
    if (last && last.op === op) last.text += text;
    else out.push({ op, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) push('same', x[i++]), j++;
    else if (dp[i + 1][j] >= dp[i][j + 1]) push('del', x[i++]);
    else push('add', y[j++]);
  }
  while (i < n) push('del', x[i++]);
  while (j < m) push('add', y[j++]);
  return out;
}
