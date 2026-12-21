/**
 * The in-app assistant: an AI model working inside the vault through Worldforge's own
 * tools (list, search, read, edit, write and rename notes), with any provider: OpenAI,
 * Anthropic, Google Gemini, OpenRouter, a local Ollama or LM Studio, or any other
 * OpenAI-compatible service. These pieces are shared by the server and the editor.
 */

export type AssistantMode = 'default' | 'acceptEdits' | 'plan';
export const ASSISTANT_MODES: { id: AssistantMode; label: string; hint: string }[] = [
  { id: 'default', label: 'Ask before edits', hint: 'The assistant reads freely and asks before changing a note.' },
  { id: 'acceptEdits', label: 'Auto-accept edits', hint: 'Changes to notes go through without asking.' },
  { id: 'plan', label: 'Plan only', hint: 'The assistant looks around and proposes a plan, without changing anything.' },
];

/**
 * How Worldforge talks to a provider: the OpenAI Chat Completions protocol (most services),
 * Anthropic's API, or the Codex CLI on this computer (signed in with ChatGPT).
 */
export type ProviderKind = 'openai' | 'anthropic' | 'codex';

export interface ProviderPreset {
  id: string;
  name: string;
  kind: ProviderKind;
  baseURL: string;
  /** Environment variable that can hold the key instead of the settings file. */
  envKey?: string;
  needsKey: boolean;
  models: string[];
  note?: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: 'codex', name: 'Codex CLI (ChatGPT sign-in)', kind: 'codex', baseURL: '', needsKey: false, models: ['default'], note: 'Uses the Codex CLI on this computer and your ChatGPT plan, no API key. Install Codex and run “codex login” once. “default” uses Codex’s own choice of model.' },
  { id: 'openai', name: 'OpenAI (ChatGPT models)', kind: 'openai', baseURL: 'https://api.openai.com/v1', envKey: 'OPENAI_API_KEY', needsKey: true, models: ['gpt-5', 'gpt-5-mini', 'gpt-4.1'], note: 'Needs an API key from platform.openai.com. A ChatGPT subscription is separate and does not include API use.' },
  { id: 'anthropic', name: 'Anthropic (Claude)', kind: 'anthropic', baseURL: 'https://api.anthropic.com', envKey: 'ANTHROPIC_API_KEY', needsKey: true, models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], note: 'Needs an API key from console.anthropic.com.' },
  { id: 'gemini', name: 'Google Gemini', kind: 'openai', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/', envKey: 'GEMINI_API_KEY', needsKey: true, models: ['gemini-2.5-pro', 'gemini-2.5-flash'], note: 'Needs an API key from aistudio.google.com.' },
  { id: 'openrouter', name: 'OpenRouter (many models)', kind: 'openai', baseURL: 'https://openrouter.ai/api/v1', envKey: 'OPENROUTER_API_KEY', needsKey: true, models: [], note: 'One key for models from many companies. Use “Load models” to list them.' },
  { id: 'ollama', name: 'Ollama (on this computer)', kind: 'openai', baseURL: 'http://localhost:11434/v1', needsKey: false, models: [], note: 'Free and private. Pick a model that supports tools, such as qwen3 or llama3.1.' },
  { id: 'lmstudio', name: 'LM Studio (on this computer)', kind: 'openai', baseURL: 'http://localhost:1234/v1', needsKey: false, models: [] },
  { id: 'custom', name: 'Other OpenAI-compatible service', kind: 'openai', baseURL: '', needsKey: true, models: [], note: 'Groq, Mistral, DeepSeek, xAI, Together and most others offer an OpenAI-compatible address.' },
];

/** A provider as the editor sees it (the key itself never leaves the server). */
export interface ProviderInfo {
  id: string;
  name: string;
  kind: ProviderKind;
  baseURL: string;
  models: string[];
  /** Where its key comes from. */
  key: 'saved' | 'env' | 'none';
  envKey?: string;
  /** Codex CLI: path to the program (empty: find codex on PATH). */
  command?: string;
}

/** What the editor sends to add or change a provider. apiKey: leave out to keep it, '' to remove it. */
export interface ProviderInput {
  id?: string;
  name: string;
  kind: ProviderKind;
  baseURL: string;
  models: string[];
  apiKey?: string;
  envKey?: string;
  command?: string;
}

/** A picture pasted into the assistant's chat box. */
export interface AssistantImage {
  mediaType: string;
  /** The picture, base64-encoded. */
  data: string;
}

/** The picture types every provider accepts. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
/** At most this many pictures in one message. */
export const MAX_IMAGES = 6;

export interface AssistantRequest {
  prompt: string;
  /** Pictures pasted into the message. */
  images?: AssistantImage[];
  chatId?: string | null;
  providerId: string;
  model: string;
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
  | { type: 'chat'; chatId: string; model: string }
  | { type: 'text_delta'; text: string }
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; id: string; text: string; isError: boolean }
  | { type: 'changed'; path: string }
  | { type: 'permission'; id: string; tool: string; input: Record<string, unknown>; before?: string | null }
  | { type: 'permission_closed'; id: string; allowed: boolean }
  /** The reply ended while this change was still waiting: it can still be allowed. */
  | { type: 'permission_waiting'; id: string }
  | { type: 'result'; ok: boolean; durationMs: number; tokens?: number; error?: string }
  | { type: 'error'; message: string };

/** What the chat panel shows, built from the events above (and saved with the chat). */
export type ChatItem =
  | { kind: 'user'; text: string; images?: string[] }
  | { kind: 'text'; text: string; streaming?: boolean }
  | { kind: 'tool'; id: string; name: string; input: Record<string, unknown>; result?: string; isError?: boolean }
  | { kind: 'permission'; id: string; tool: string; input: Record<string, unknown>; before?: string | null; status: 'pending' | 'allowed' | 'denied'; waiting?: boolean; outcome?: string }
  | { kind: 'result'; ok: boolean; durationMs: number; tokens?: number; error?: string }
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
      return [...items, { kind: 'permission', id: ev.id, tool: ev.tool, input: ev.input, before: ev.before, status: 'pending' }];
    case 'permission_closed':
      return items.map((it) => (it.kind === 'permission' && it.id === ev.id ? { ...it, status: ev.allowed ? 'allowed' : 'denied' } : it));
    case 'permission_waiting':
      return items.map((it) => (it.kind === 'permission' && it.id === ev.id ? { ...it, waiting: true } : it));
    case 'result':
      return [...items.map((it) => (it.kind === 'text' && it.streaming ? { ...it, streaming: false } : it)), { kind: 'result', ok: ev.ok, durationMs: ev.durationMs, tokens: ev.tokens, error: ev.error }];
    case 'error':
      return [...items, { kind: 'error', text: ev.message }];
    default:
      return items;
  }
}

/** The editor's context for one message: the open note, the selection and @-mentioned notes. */
export function contextBlock(req: Pick<AssistantRequest, 'notePath' | 'selection' | 'mentions'>): string {
  const lines: string[] = [];
  if (req.notePath) lines.push(`The user has this note open: ${req.notePath}`);
  const selection = req.selection?.trim();
  if (selection) {
    lines.push('They selected this text in it (when they say "this" or "the selection", they mean it; change it in place in that note):');
    lines.push('"""', selection.length > 8000 ? `${selection.slice(0, 8000)}\n[…]` : selection, '"""');
  }
  const mentions = [...new Set(req.mentions ?? [])];
  if (mentions.length) lines.push(`Notes they referenced with @ (read them): ${mentions.join(', ')}`);
  return lines.length ? `<editor-context>\n${lines.join('\n')}\n</editor-context>` : '';
}

/** One line describing a tool call, for the chat. */
export function describeTool(name: string, input: Record<string, unknown>): string {
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  switch (name) {
    case 'list_notes':
      return input.folder ? `Listed notes in ${s(input.folder)}` : input.query ? `Looked for notes named “${s(input.query)}”` : 'Listed the notes';
    case 'search_vault':
      return `Searched for “${s(input.query)}”`;
    case 'read_note':
      return `Read ${s(input.path)}`;
    case 'edit_note':
      return `Edited ${s(input.path)}`;
    case 'write_note':
      return `Wrote ${s(input.path)}`;
    case 'rename_note':
      return `Moved ${s(input.from)} to ${s(input.to)}`;
    case 'command':
      return `Ran ${s(input.command)}`;
    case 'web_search':
      return `Searched the web for “${s(input.query)}”`;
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
