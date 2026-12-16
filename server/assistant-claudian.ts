// Bring chats from the Claudian Obsidian plugin into Worldforge's assistant history.
//
// Claudian keeps only a list of its chats (.claudian/sessions/*.meta.json at the Obsidian
// vault root). The messages live in each tool's own history:
//   - Codex chats: Codex's history database, ~/.codex/thread_history_*.sqlite.
//   - Claude chats: Claude Code transcripts, ~/.claude/projects/<folder>/<session>.jsonl.
//     Claude Code deletes these after 30 days by default, so older ones are often gone.
// Everything here only reads those files.

import { existsSync, readdirSync, promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChatItem } from '../shared/assistant';
import type { NeutralMessage } from './assistant-providers';

export interface ClaudianMeta {
  id: string;
  providerId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  model: string;
  /** Codex thread id, or Claude Code session id. */
  sessionId: string;
  /** Codex: the rollout file Claudian recorded. */
  sessionFile?: string;
  currentNote?: string;
}

export interface ImportedChat {
  messages: NeutralMessage[];
  items: ChatItem[];
}

const MAX_RESULT = 2000;
const clip = (s: string) => (s.length > MAX_RESULT ? `${s.slice(0, MAX_RESULT)}…` : s);

/** The folder holding .claudian: the vault itself or a folder above it (Obsidian's vault root). */
export function findClaudianRoot(vaultRoot: string): string | null {
  let dir = path.resolve(vaultRoot);
  for (let i = 0; i < 4; i++) {
    if (existsSync(path.join(dir, '.claudian', 'sessions'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : 0);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Read one Claudian meta file's fields, whatever version of Claudian wrote it. */
export function parseMeta(raw: Record<string, unknown>): ClaudianMeta | null {
  const id = str(raw.id);
  if (!/^[\w-]{4,50}$/.test(id)) return null;
  let state: Record<string, unknown> = {};
  try {
    state = typeof raw.providerState === 'string' ? JSON.parse(raw.providerState) : ((raw.providerState as Record<string, unknown>) ?? {});
  } catch {
    // Leave it empty.
  }
  const providerId = str(raw.providerId) || 'claude';
  const sessionId = str(state.threadId) || str(state.providerSessionId) || str(raw.sessionId);
  return {
    id,
    providerId,
    title: str(raw.title).trim() || 'Claudian chat',
    createdAt: num(raw.createdAt),
    updatedAt: num(raw.lastResponseAt) || num(raw.updatedAt) || num(raw.createdAt),
    // "openai-codex/gpt-6.1-sol" → "gpt-6.1-sol"
    model: str(raw.selectedModel).replace(/^[\w-]+\//, '') || providerId,
    sessionId,
    sessionFile: str(state.sessionFilePath) || undefined,
    currentNote: str(raw.currentNote) || undefined,
  };
}

export async function listClaudian(claudianRoot: string): Promise<ClaudianMeta[]> {
  const dir = path.join(claudianRoot, '.claudian', 'sessions');
  const names = (await fsp.readdir(dir)).filter((n) => n.endsWith('.meta.json'));
  const metas = await Promise.all(
    names.map(async (n) => {
      try {
        return parseMeta(JSON.parse(await fsp.readFile(path.join(dir, n), 'utf8')));
      } catch {
        return null;
      }
    }),
  );
  return metas.filter((m): m is ClaudianMeta => !!m).sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Whether a chat belongs to this vault: Claudian can sit above several vaults (one Obsidian
 * vault holding many campaign folders), and remembers the note that was open.
 */
export function inVault(meta: ClaudianMeta, vaultRel: string): boolean {
  if (!vaultRel || !meta.currentNote) return true;
  const note = meta.currentNote.replace(/\\/g, '/').toLowerCase();
  return note.startsWith(vaultRel.replace(/\\/g, '/').toLowerCase() + '/');
}

/** Claudian appends the open note and the selection to what the user typed. */
export function cleanUserText(text: string): string {
  return text.replace(/\n\[(Current note|Editor selection from|Selected text from|Context files?)[^\]]*?(:\n[\s\S]*)?\]\s*$/, '').trim();
}

/** A vault-relative path, if p is inside the folder Claudian ran in. */
export function relPath(p: string, claudianRoot: string, vaultRel: string): string {
  const prefix = vaultRel ? vaultRel.replace(/\\/g, '/') + '/' : '';
  if (path.isAbsolute(p) && prefix) {
    // Wherever the vault was when Claudian ran, the part after the vault's folder name.
    const abs = p.replace(/\\/g, '/');
    const at = abs.toLowerCase().lastIndexOf('/' + prefix.toLowerCase());
    if (at >= 0) return abs.slice(at + 1 + prefix.length);
  }
  const rel = (path.isAbsolute(p) ? path.relative(claudianRoot, p) : p).replace(/\\/g, '/');
  return prefix && rel.toLowerCase().startsWith(prefix.toLowerCase()) ? rel.slice(prefix.length) : rel;
}

type Json = Record<string, unknown>;

/** Turn Codex history items (in order) into Worldforge chat messages and display rows. */
export function codexItemsToChat(rows: Json[], claudianRoot: string, vaultRel: string): ImportedChat {
  const messages: NeutralMessage[] = [];
  const items: ChatItem[] = [];
  let lastUser = '';
  const addAssistant = (text: string) => {
    const last = messages[messages.length - 1];
    if (last?.role === 'assistant') last.text = last.text ? `${last.text}\n\n${text}` : text;
    else messages.push({ role: 'assistant', text, toolCalls: [] });
    items.push({ kind: 'text', text });
  };
  const tool = (id: string, name: string, input: Json, result?: string, isError?: boolean) =>
    items.push({ kind: 'tool', id, name, input, result: result === undefined ? undefined : clip(result), isError });

  for (const it of rows) {
    const id = str(it.id) || String(items.length);
    switch (it.type) {
      case 'userMessage': {
        const parts = Array.isArray(it.content) ? (it.content as Json[]) : [];
        const text = cleanUserText(parts.map((p) => (p.type === 'text' ? str(p.text) : p.type === 'image' || p.type === 'localImage' ? '[image]' : '')).join('\n'));
        // Codex stores what Claudian sent and what the user typed (spacing can differ); keep one.
        const same = text.replace(/\s+/g, ' ');
        if (!text || same === lastUser) break;
        lastUser = same;
        messages.push({ role: 'user', text });
        items.push({ kind: 'user', text });
        break;
      }
      case 'agentMessage': {
        const text = str(it.text).trim();
        if (text) addAssistant(text);
        break;
      }
      case 'commandExecution': {
        const actions = Array.isArray(it.commandActions) ? (it.commandActions as Json[]) : [];
        const output = str(it.aggregatedOutput);
        const failed = typeof it.exitCode === 'number' && it.exitCode !== 0;
        if (actions.length && actions.every((a) => a.type === 'read' && str(a.path))) {
          actions.forEach((a, i) => tool(`${id}-${i}`, 'read_note', { path: relPath(str(a.path), claudianRoot, vaultRel) }, i === actions.length - 1 ? output : '', failed));
        } else {
          const cmd = (str(actions[0]?.command) || str(it.command)).replace(/\s+/g, ' ').trim();
          tool(id, 'command', { command: cmd.length > 200 ? `${cmd.slice(0, 200)}…` : cmd }, output, failed);
        }
        break;
      }
      case 'fileChange': {
        const changes = Array.isArray(it.changes) ? (it.changes as Json[]) : [];
        changes.forEach((c, i) => {
          const kind = str((c.kind as Json)?.type) || str(c.kind);
          tool(`${id}-${i}`, kind === 'add' ? 'write_note' : 'edit_note', { path: relPath(str(c.path), claudianRoot, vaultRel) }, str(c.diff), it.status === 'failed');
        });
        break;
      }
      case 'mcpToolCall': {
        const result = it.result as Json | null;
        const content = Array.isArray(result?.content) ? (result!.content as Json[]).map((c) => str(c.text)).join('\n') : '';
        const err = it.error as Json | null;
        tool(id, `${str(it.server)}: ${str(it.tool)}`, (it.arguments as Json) ?? {}, err ? str(err.message) || 'Failed' : content, !!err);
        break;
      }
      case 'webSearch':
        tool(id, 'web_search', { query: str(it.query) });
        break;
      default:
      // Reasoning, image views and the like are left out.
    }
  }
  return { messages, items };
}

/** The newest Codex history database in CODEX_HOME (~/.codex). */
function codexHistoryDb(): string | null {
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  let best: { file: string; n: number } | null = null;
  try {
    for (const f of readdirSync(home)) {
      const m = f.match(/^thread_history_(\d+)\.sqlite$/);
      if (m && (!best || Number(m[1]) > best.n)) best = { file: path.join(home, f), n: Number(m[1]) };
    }
  } catch {
    return null;
  }
  return best?.file ?? null;
}

type Db = { prepare: (sql: string) => { all: (...args: unknown[]) => unknown[] }; close: () => void };

/** Opens Codex's history read-only. null if there is none or it can't be read. */
async function openCodexHistory(): Promise<{ db: Db | null; error?: string }> {
  const file = codexHistoryDb();
  if (!file) return { db: null, error: 'Codex’s history was not found on this computer.' };
  // Node's own SQLite where there is one (Node 22.13+, the desktop app's Electron), else better-sqlite3.
  try {
    const { DatabaseSync } = (await import(/* @vite-ignore */ 'node:' + 'sqlite')) as { DatabaseSync: new (f: string, o: object) => Db };
    return { db: new DatabaseSync(file, { readOnly: true }) };
  } catch {
    // Not in this Node.
  }
  try {
    const { default: Database } = await import('better-sqlite3');
    return { db: new Database(file, { readonly: true, fileMustExist: true }) as unknown as Db };
  } catch (e) {
    return { db: null, error: `Could not read Codex’s history: ${(e as Error).message}` };
  }
}

/** Codex's own record of a chat, from a rollout file (older Codex versions). */
async function codexRollout(file: string): Promise<Json[] | null> {
  let text: string;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch {
    return null;
  }
  const out: Json[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const ev = JSON.parse(line) as Json;
      const p = ev.payload as Json | undefined;
      if (ev.type !== 'event_msg' || !p) continue;
      if (p.type === 'user_message') out.push({ type: 'userMessage', content: [{ type: 'text', text: str(p.message) }] });
      else if (p.type === 'agent_message') out.push({ type: 'agentMessage', text: str(p.message) });
    } catch {
      // Skip a bad line.
    }
  }
  return out;
}

/** Claude Code's transcript of a chat, if it still exists. */
async function claudeTranscript(sessionId: string): Promise<string | null> {
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  let dirs: string[] = [];
  try {
    dirs = await fsp.readdir(projects);
  } catch {
    return null;
  }
  for (const d of dirs) {
    const f = path.join(projects, d, `${sessionId}.jsonl`);
    if (existsSync(f)) return f;
  }
  return null;
}

/** Turn a Claude Code transcript into chat messages and display rows. */
export function claudeLinesToChat(text: string, claudianRoot: string, vaultRel: string): ImportedChat {
  const messages: NeutralMessage[] = [];
  const items: ChatItem[] = [];
  const pending = new Map<string, Extract<ChatItem, { kind: 'tool' }>>();
  const names: Record<string, string> = { Read: 'read_note', Edit: 'edit_note', MultiEdit: 'edit_note', Write: 'write_note', Grep: 'search_vault', Glob: 'list_notes', Bash: 'command', WebSearch: 'web_search' };
  for (const line of text.split('\n')) {
    let ev: Json;
    try {
      ev = JSON.parse(line) as Json;
    } catch {
      continue;
    }
    if (ev.isSidechain || ev.isMeta) continue;
    const msg = ev.message as Json | undefined;
    if (!msg) continue;
    const content = typeof msg.content === 'string' ? [{ type: 'text', text: msg.content }] : Array.isArray(msg.content) ? (msg.content as Json[]) : [];
    if (ev.type === 'user') {
      for (const c of content) {
        if (c.type === 'tool_result') {
          const t = pending.get(str(c.tool_use_id));
          const body = typeof c.content === 'string' ? c.content : Array.isArray(c.content) ? (c.content as Json[]).map((x) => str(x.text)).join('\n') : '';
          if (t) Object.assign(t, { result: clip(body), isError: !!c.is_error });
        } else if (c.type === 'text') {
          const t = cleanUserText(str(c.text));
          if (t && !t.startsWith('<')) {
            messages.push({ role: 'user', text: t });
            items.push({ kind: 'user', text: t });
          }
        }
      }
    } else if (ev.type === 'assistant') {
      for (const c of content) {
        if (c.type === 'text' && str(c.text).trim()) {
          const t = str(c.text).trim();
          const last = messages[messages.length - 1];
          if (last?.role === 'assistant') last.text = `${last.text}\n\n${t}`;
          else messages.push({ role: 'assistant', text: t, toolCalls: [] });
          items.push({ kind: 'text', text: t });
        } else if (c.type === 'tool_use') {
          const input = { ...((c.input as Json) ?? {}) };
          if (typeof input.file_path === 'string') input.path = relPath(input.file_path, claudianRoot, vaultRel);
          if (typeof input.pattern === 'string' && !input.query) input.query = input.pattern;
          const row: Extract<ChatItem, { kind: 'tool' }> = { kind: 'tool', id: str(c.id), name: names[str(c.name)] ?? str(c.name), input };
          pending.set(row.id, row);
          items.push(row);
        }
      }
    }
  }
  return { messages, items };
}

export interface ClaudianScan {
  root: string | null;
  /** Chats for this vault whose messages can still be read. */
  available: number;
  /** Chats whose messages are gone, by tool. */
  missing: Record<string, number>;
  error?: string;
}

/**
 * Read every Claudian chat for this vault. Calls onChat for each one whose messages can be
 * found, and returns what it found.
 */
export async function readClaudian(vaultRoot: string, onChat?: (meta: ClaudianMeta, chat: ImportedChat) => Promise<void>): Promise<ClaudianScan> {
  const root = findClaudianRoot(vaultRoot);
  const scan: ClaudianScan = { root, available: 0, missing: {} };
  if (!root) return scan;
  const vaultRel = path.relative(root, vaultRoot);
  const metas = (await listClaudian(root)).filter((m) => inVault(m, vaultRel));
  let codex: { db: Db | null; error?: string } | null = null;
  try {
    for (const meta of metas) {
      let chat: ImportedChat | null = null;
      if (meta.providerId === 'codex' && meta.sessionId) {
        codex ??= await openCodexHistory();
        let rows: Json[] | null = null;
        if (codex.db) {
          const found = codex.db.prepare('SELECT item_json FROM thread_items WHERE thread_id = ? ORDER BY rollout_ordinal').all(meta.sessionId) as { item_json: string }[];
          if (found.length) rows = found.map((r) => JSON.parse(r.item_json) as Json);
        }
        if (!rows && meta.sessionFile) rows = await codexRollout(meta.sessionFile);
        if (rows) chat = codexItemsToChat(rows, root, vaultRel);
      } else if (meta.providerId === 'claude' && meta.sessionId) {
        const file = await claudeTranscript(meta.sessionId);
        if (file) chat = claudeLinesToChat(await fsp.readFile(file, 'utf8'), root, vaultRel);
      }
      if (chat && chat.items.length) {
        scan.available++;
        await onChat?.(meta, chat);
      } else scan.missing[meta.providerId] = (scan.missing[meta.providerId] ?? 0) + 1;
    }
  } finally {
    codex?.db?.close();
  }
  if (codex?.error && scan.missing.codex) scan.error = codex.error;
  return scan;
}
