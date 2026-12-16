import path from 'node:path';
import { randomUUID } from 'node:crypto';
import express, { type Express, type Response } from 'express';
import { getSessionMessages, listSessions, query, type PermissionResult, type PermissionUpdate } from '@anthropic-ai/claude-agent-sdk';
import { buildPrompt, historyItems, resultText, userText, writtenPath, type AssistantEvent, type AssistantMode, type AssistantRequest } from '../shared/assistant';
import { HttpError } from './vault';

/**
 * The assistant panel's server half. Each message runs Claude Code (the Agent SDK) with
 * the vault as its working folder and streams what happens back as JSON lines. Claude
 * asks before it changes anything (unless the user picks "Auto-accept edits"), and it
 * can never write outside the vault or into .obsidian, whatever the user approves.
 */

const SYSTEM_APPEND = `
You are working inside a worldbuilding vault in Worldforge, an editor for Obsidian-style
Markdown vaults that also publishes a player wiki. The user is usually a game master.

- Notes are Markdown with YAML frontmatter. Link to other notes with [[Note title]] or
  [[Note title|shown text]], using the exact title of a note that exists; search the vault
  before you invent names, and prefer extending an existing note over making a duplicate.
- Useful frontmatter: type (character, location, faction, item, map, session…), tags,
  image, aliases, gm: true (the whole note stays private), year/date/era (the timeline),
  parents, children, spouse, siblings, allies, enemies, mentor, faction, members, leader
  (relationships, as lists of [[links]]), reveal_to: [Player] (show a private note to one player).
- GM-only text never reaches players: blocks between ":::secret Title" and ":::" lines,
  ":::secret for=Name Title" blocks (only that player sees them), %%comments%%, and keys
  starting with gm_ or secret_. Keep spoilers in those when you write player-facing notes.
- Session notes can hold a "## Player recap" section; that section goes on the player site.
- New notes follow the templates in the vault's templates folder when one fits.
- Never touch the .obsidian folder or files outside the vault.
- Answer in plain prose. When you change notes, say which ones and what you changed.
`.trim();

interface Decision {
  allow: boolean;
  always?: boolean;
  message?: string;
}

interface Run {
  abort: AbortController;
  pending: Map<string, (d: Decision) => void>;
}

const runs = new Map<string, Run>();
const ALWAYS_ASK = new Set(['Bash', 'ExitPlanMode']);

function inside(root: string, file: string): boolean {
  const abs = path.resolve(root, file);
  return abs === root || abs.startsWith(root + path.sep);
}

export function mountAssistant(app: Express, vaultRoot: string) {
  const root = path.resolve(vaultRoot);
  const json = express.json({ limit: '1mb' });

  app.post('/api/assistant/chat', json, async (req, res) => {
    const body = (req.body ?? {}) as AssistantRequest;
    if (typeof body.prompt !== 'string' || !body.prompt.trim()) throw new HttpError(400, 'Missing prompt');
    const mode: AssistantMode = body.mode === 'acceptEdits' || body.mode === 'plan' ? body.mode : 'default';
    const mentions = (Array.isArray(body.mentions) ? body.mentions : []).filter((p): p is string => typeof p === 'string' && inside(root, p));
    const notePath = typeof body.notePath === 'string' && inside(root, body.notePath) ? body.notePath : null;

    const runId = randomUUID();
    const run: Run = { abort: new AbortController(), pending: new Map() };
    runs.set(runId, run);

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    let open = true;
    const send = (ev: AssistantEvent) => {
      if (open) res.write(JSON.stringify(ev) + '\n');
    };
    // Closing the panel or reloading the page stops the run.
    res.on('close', () => {
      open = false;
      run.abort.abort();
    });
    send({ type: 'run', runId });

    let resultSent = false;
    let lastText = '';
    const toolInputs = new Map<string, { name: string; input: Record<string, unknown> }>();

    const canUseTool = async (
      toolName: string,
      input: Record<string, unknown>,
      opts: { signal: AbortSignal; suggestions?: PermissionUpdate[]; decisionReason?: string },
    ): Promise<PermissionResult> => {
      const target = writtenPath(toolName, input);
      if (target) {
        const abs = path.resolve(root, target);
        if (!inside(root, abs)) return { behavior: 'deny', message: 'Worldforge only lets you change files inside the vault.' };
        if (path.relative(root, abs).split(path.sep)[0] === '.obsidian') return { behavior: 'deny', message: 'Leave the .obsidian folder alone.' };
      }
      const id = randomUUID();
      const decision = new Promise<Decision>((resolve) => {
        run.pending.set(id, resolve);
        const onAbort = () => resolve({ allow: false, message: 'Stopped by the user.' });
        opts.signal.addEventListener('abort', onAbort, { once: true });
        run.abort.signal.addEventListener('abort', onAbort, { once: true });
      });
      send({ type: 'permission', id, tool: toolName, input, canAlways: !ALWAYS_ASK.has(toolName) && !!opts.suggestions?.length, reason: opts.decisionReason });
      const d = await decision;
      run.pending.delete(id);
      send({ type: 'permission_closed', id, allowed: d.allow });
      if (!d.allow) return { behavior: 'deny', message: d.message || 'The user said no. Ask what they want instead.', interrupt: run.abort.signal.aborted };
      return d.always && opts.suggestions?.length ? { behavior: 'allow', updatedInput: input, updatedPermissions: opts.suggestions } : { behavior: 'allow', updatedInput: input };
    };

    try {
      const q = query({
        prompt: buildPrompt({ prompt: body.prompt, notePath, selection: typeof body.selection === 'string' ? body.selection : null, mentions }),
        options: {
          cwd: root,
          model: typeof body.model === 'string' && body.model ? body.model : undefined,
          permissionMode: mode,
          resume: typeof body.sessionId === 'string' && body.sessionId ? body.sessionId : undefined,
          includePartialMessages: true,
          systemPrompt: { type: 'preset', preset: 'claude_code', append: SYSTEM_APPEND },
          // The vault's own CLAUDE.md and .claude/commands apply; personal allow-rules do not,
          // so nothing is approved behind the panel's back.
          settingSources: ['project'],
          disallowedTools: ['AskUserQuestion'],
          abortController: run.abort,
          canUseTool,
        },
      });

      for await (const msg of q) {
        if (msg.type === 'system' && msg.subtype === 'init') {
          send({ type: 'session', sessionId: msg.session_id, model: msg.model });
        } else if (msg.type === 'stream_event') {
          if (msg.parent_tool_use_id) continue;
          const ev = msg.event as { type: string; delta?: { type: string; text?: string } };
          if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) send({ type: 'text_delta', text: ev.delta.text });
        } else if (msg.type === 'assistant') {
          if (msg.parent_tool_use_id) continue;
          if (msg.error) {
            // Sign-in, billing and similar failures arrive as a stand-in assistant message.
            const said = msg.message.content.map((b) => (b.type === 'text' ? b.text : '')).join(' ').trim();
            lastText = said;
            send({ type: 'error', message: friendlyError(new Error(said || msg.error.replace(/_/g, ' '))) });
            continue;
          }
          for (const block of msg.message.content) {
            if (block.type === 'text' && block.text.trim()) {
              lastText = block.text;
              send({ type: 'text', text: block.text });
            }
            else if (block.type === 'tool_use') {
              const input = (block.input ?? {}) as Record<string, unknown>;
              toolInputs.set(block.id, { name: block.name, input });
              send({ type: 'tool', id: block.id, name: block.name, input });
            }
          }
        } else if (msg.type === 'user') {
          if (msg.parent_tool_use_id) continue;
          const content = msg.message.content;
          if (!Array.isArray(content)) continue;
          for (const block of content) {
            if (block.type !== 'tool_result') continue;
            const isError = !!block.is_error;
            send({ type: 'tool_result', id: block.tool_use_id, text: resultText(block.content).slice(0, 4000), isError });
            const call = toolInputs.get(block.tool_use_id);
            const file = call && !isError ? writtenPath(call.name, call.input) : null;
            if (file) send({ type: 'changed', path: path.relative(root, path.resolve(root, file)).replace(/\\/g, '/') });
          }
        } else if (msg.type === 'result') {
          const ok = msg.subtype === 'success' && !msg.is_error;
          resultSent = true;
          const error = ok ? undefined : msg.subtype === 'success' ? msg.result : msg.subtype.replace(/_/g, ' ');
          send({
            type: 'result',
            ok,
            costUsd: typeof msg.total_cost_usd === 'number' ? msg.total_cost_usd : null,
            durationMs: msg.duration_ms,
            // Claude Code also says what went wrong as text; don't repeat it.
            error: error && error.trim() === lastText.trim() ? 'see above' : error,
          });
        }
      }
    } catch (e) {
      if (!run.abort.signal.aborted && !resultSent) send({ type: 'error', message: friendlyError(e) });
    } finally {
      runs.delete(runId);
      if (open) res.end();
    }
  });

  // The user's answer to a permission card: { runId, id, allow, always? }.
  app.post('/api/assistant/permission', json, (req, res) => {
    const { runId, id, allow, always, message } = (req.body ?? {}) as Record<string, unknown>;
    const resolve = typeof runId === 'string' && typeof id === 'string' ? runs.get(runId)?.pending.get(id) : undefined;
    if (!resolve) throw new HttpError(404, 'That request is no longer waiting');
    resolve({ allow: allow === true, always: always === true, message: typeof message === 'string' ? message.trim() : undefined });
    res.status(204).end();
  });

  app.post('/api/assistant/stop', json, (req, res) => {
    const runId = (req.body ?? {}).runId;
    if (typeof runId === 'string') runs.get(runId)?.abort.abort();
    res.status(204).end();
  });

  app.get('/api/assistant/sessions', async (_req, res) => {
    const list = await listSessions({ dir: root, limit: 40 });
    res.json(
      list.map((s) => ({
        id: s.sessionId,
        title: userText(s.customTitle || s.summary || s.firstPrompt || 'Conversation').replace(/\s+/g, ' ').slice(0, 120),
        updated: s.lastModified,
      })),
    );
  });

  app.get('/api/assistant/sessions/:id', async (req, res) => {
    const id = req.params.id;
    if (!/^[\w-]{8,}$/.test(id)) throw new HttpError(400, 'Bad session id');
    res.json(historyItems(await getSessionMessages(id, { dir: root })));
  });
}

function friendlyError(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (/not found|ENOENT|spawn/i.test(text) && /claude|binary|executable/i.test(text)) {
    return `Claude Code could not start (${text}). Install it and sign in once with “claude” in a terminal.`;
  }
  if (/auth|login|api key|401/i.test(text)) return `Claude Code is not signed in. Run “claude auth login” in a terminal, then try again. (${text})`;
  return text;
}
