import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import express, { type Express } from 'express';
import { applyEvent, contextBlock, type AssistantEvent, type AssistantMode, type AssistantRequest, type ChatItem, type ProviderInput } from '../shared/assistant';
import { DATA_DIR, deleteProvider, fetchModels, getProvider, listProviders, providerError, runTurn, saveProvider, type NeutralMessage } from './assistant-providers';
import { TOOLS, ToolError, WRITE_TOOLS, prepareWrite, runReadTool, validateInput } from './assistant-tools';
import { HttpError, type Vault } from './vault';

/**
 * The assistant panel's server half: an agent loop over Worldforge's note tools with
 * whichever AI provider the user picks. Each message streams back as JSON lines. Changes
 * to notes wait for the user's yes unless they chose "Auto-accept edits".
 */

const SYSTEM = `
You are the assistant inside Worldforge, an editor for a worldbuilding vault of
Obsidian-style Markdown notes that also publishes a wiki for the players. The user is
usually a game master running a tabletop campaign.

Work with the tools: list_notes and search_vault to find things, read_note to read,
edit_note to change part of a note, write_note to create one, rename_note to move one.
Paths are relative to the vault, like "03 - Characters/Anima Vossel.md". Look things up
before you answer questions about the world, and never present facts the notes don't hold
without saying they are new ideas.

Writing notes:
- Notes are Markdown with YAML frontmatter. Link to other notes with [[Note title]] or
  [[Note title|shown text]], using the exact title of a note that exists. Prefer extending
  an existing note over making a duplicate.
- Useful frontmatter: type (character, location, faction, item, map, session…), tags,
  image, aliases, gm: true (the whole note stays private), year/date/era (the timeline),
  parents, children, spouse, siblings, allies, enemies, mentor, faction, members, leader
  (relationships, as lists of [[links]]), reveal_to: [Player] (show a private note to one player).
- GM-only text never reaches players: blocks between ":::secret Title" and ":::" lines,
  ":::secret for=Name Title" blocks (only that player sees them), %%comments%%, and keys
  starting with gm_ or secret_. Keep spoilers in those when you write player-facing notes.
- Session notes can hold a "## Player recap" section; that section goes on the player site.
- New notes should follow a template from the vault's templates folder when one fits.

Answer in plain prose, briefly. When you change notes, say which ones and what changed.
`.trim();

const PLAN = `
Plan-only mode: you can look at notes but not change them. Investigate, then answer with
a clear, numbered plan of the changes you would make (which notes, what to add or change).
`.trim();

const MAX_STEPS = 40;

interface Decision {
  allow: boolean;
  message?: string;
}

interface Run {
  abort: AbortController;
  pending: Map<string, (d: Decision) => void>;
}

interface Chat {
  id: string;
  title: string;
  created: number;
  updated: number;
  providerId: string;
  model: string;
  messages: NeutralMessage[];
  items: ChatItem[];
}

const runs = new Map<string, Run>();

export function mountAssistant(app: Express, vault: Vault) {
  const json = express.json({ limit: '1mb' });
  // Chats are kept per vault, next to the provider settings, outside the vault itself.
  const chatDir = path.join(DATA_DIR, 'chats', createHash('sha1').update(vault.root.toLowerCase()).digest('hex').slice(0, 12));
  const chatFile = (id: string) => {
    if (!/^[\w-]{6,64}$/.test(id)) throw new HttpError(400, 'Bad chat id');
    return path.join(chatDir, `${id}.json`);
  };
  const loadChat = async (id: string): Promise<Chat | null> => {
    try {
      return JSON.parse(await fsp.readFile(chatFile(id), 'utf8')) as Chat;
    } catch {
      return null;
    }
  };
  const saveChat = async (chat: Chat) => {
    await fsp.mkdir(chatDir, { recursive: true });
    await fsp.writeFile(chatFile(chat.id), JSON.stringify(chat), 'utf8');
  };

  app.get('/api/assistant/providers', async (_req, res) => {
    res.json(await listProviders());
  });

  app.put('/api/assistant/providers', json, async (req, res) => {
    const body = (req.body ?? {}) as ProviderInput;
    if (typeof body.name !== 'string' || typeof body.baseURL !== 'string' || !Array.isArray(body.models)) throw new HttpError(400, 'Expected { name, kind, baseURL, models }');
    try {
      res.json(await saveProvider(body));
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
  });

  app.delete('/api/assistant/providers/:id', async (req, res) => {
    await deleteProvider(req.params.id);
    res.status(204).end();
  });

  app.get('/api/assistant/providers/:id/models', async (req, res) => {
    const p = await getProvider(req.params.id);
    if (!p) throw new HttpError(404, 'No such provider');
    try {
      res.json(await fetchModels(p));
    } catch (e) {
      throw new HttpError(502, providerError(e, p));
    }
  });

  app.get('/api/assistant/chats', async (_req, res) => {
    let names: string[] = [];
    try {
      names = (await fsp.readdir(chatDir)).filter((n) => n.endsWith('.json'));
    } catch {
      // No chats yet.
    }
    const chats = (await Promise.all(names.map((n) => loadChat(n.slice(0, -5))))).filter((c): c is Chat => !!c);
    chats.sort((a, b) => b.updated - a.updated);
    res.json(chats.slice(0, 60).map((c) => ({ id: c.id, title: c.title, updated: c.updated, model: c.model })));
  });

  app.get('/api/assistant/chats/:id', async (req, res) => {
    const chat = await loadChat(req.params.id);
    if (!chat) throw new HttpError(404, 'Chat not found');
    res.json({ id: chat.id, items: chat.items, providerId: chat.providerId, model: chat.model });
  });

  app.delete('/api/assistant/chats/:id', async (req, res) => {
    await fsp.rm(chatFile(req.params.id), { force: true });
    res.status(204).end();
  });

  app.post('/api/assistant/chat', json, async (req, res) => {
    const body = (req.body ?? {}) as AssistantRequest;
    if (typeof body.prompt !== 'string' || !body.prompt.trim()) throw new HttpError(400, 'Missing prompt');
    if (typeof body.model !== 'string' || !body.model.trim()) throw new HttpError(400, 'Pick a model first');
    const provider = typeof body.providerId === 'string' ? await getProvider(body.providerId) : undefined;
    if (!provider) throw new HttpError(400, 'Pick a provider first (the gear button in the assistant panel)');
    const model = body.model.trim();
    const mode: AssistantMode = body.mode === 'acceptEdits' || body.mode === 'plan' ? body.mode : 'default';
    const str = (v: unknown) => (typeof v === 'string' ? v : null);
    const mentions = (Array.isArray(body.mentions) ? body.mentions : []).filter((p): p is string => typeof p === 'string');

    const now = Date.now();
    const chat: Chat = (body.chatId ? await loadChat(body.chatId) : null) ?? {
      id: randomUUID(),
      title: body.prompt.trim().replace(/\s+/g, ' ').slice(0, 100),
      created: now,
      updated: now,
      providerId: provider.id,
      model,
      messages: [],
      items: [],
    };
    chat.providerId = provider.id;
    chat.model = model;
    const context = contextBlock({ notePath: str(body.notePath), selection: str(body.selection), mentions });
    chat.messages.push({ role: 'user', text: context ? `${body.prompt.trim()}\n\n${context}` : body.prompt.trim() });
    chat.items.push({ kind: 'user', text: body.prompt.trim() });

    const runId = randomUUID();
    const run: Run = { abort: new AbortController(), pending: new Map() };
    runs.set(runId, run);

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.flushHeaders();
    let open = true;
    const send = (ev: AssistantEvent) => {
      if (ev.type !== 'run' && ev.type !== 'chat' && ev.type !== 'text_delta' && ev.type !== 'changed') chat.items = applyEvent(chat.items, ev);
      if (open) res.write(JSON.stringify(ev) + '\n');
    };
    // Closing the panel or reloading the page stops the run.
    res.on('close', () => {
      open = false;
      run.abort.abort();
    });
    send({ type: 'run', runId });
    send({ type: 'chat', chatId: chat.id, model });

    const tools = mode === 'plan' ? TOOLS.filter((t) => !WRITE_TOOLS.has(t.name)) : TOOLS;
    const system = mode === 'plan' ? `${SYSTEM}\n\n${PLAN}` : SYSTEM;
    const started = Date.now();
    let tokens = 0;

    const ask = (tool: string, input: Record<string, unknown>, before: string | null): Promise<Decision> => {
      const id = randomUUID();
      const decision = new Promise<Decision>((resolve) => {
        run.pending.set(id, resolve);
        run.abort.signal.addEventListener('abort', () => resolve({ allow: false, message: 'Stopped by the user.' }), { once: true });
      });
      send({ type: 'permission', id, tool, input, before });
      return decision.then((d) => {
        run.pending.delete(id);
        send({ type: 'permission_closed', id, allowed: d.allow });
        return d;
      });
    };

    try {
      let finished = false;
      for (let step = 0; step < MAX_STEPS && !finished; step++) {
        const turn = await runTurn(provider, model, system, chat.messages, tools, (d) => send({ type: 'text_delta', text: d }), run.abort.signal);
        tokens += turn.tokens;
        if (turn.text.trim()) send({ type: 'text', text: turn.text });
        chat.messages.push({ role: 'assistant', text: turn.text, toolCalls: turn.toolCalls, ...(turn.raw ? { raw: { providerId: provider.id, model, content: turn.raw } } : {}) });

        if (turn.stop === 'refusal') throw new Error('The model declined this request.');
        if (turn.stop === 'length') throw new Error('The reply was cut off because it got too long. Ask for something smaller.');
        if (turn.stop !== 'tool') {
          finished = true;
          break;
        }

        const results: { id: string; content: string; isError: boolean }[] = [];
        for (const call of turn.toolCalls) {
          const shown = (call.input && typeof call.input === 'object' ? call.input : {}) as Record<string, unknown>;
          send({ type: 'tool', id: call.id, name: call.name, input: shown });
          let content: string;
          let isError = false;
          try {
            if (call.invalid !== undefined) throw new ToolError(`The tool input was not valid JSON: ${call.invalid.slice(0, 500)}`);
            const input = validateInput(call.name, call.input);
            if (WRITE_TOOLS.has(call.name)) {
              if (mode === 'plan') throw new ToolError('Plan-only mode: describe the change instead of making it.');
              const prepared = await prepareWrite(vault, call.name, input);
              if (mode !== 'acceptEdits') {
                const d = await ask(call.name, input, prepared.before);
                if (!d.allow) throw new ToolError(d.message ? `The user said no: ${d.message}` : 'The user said no to this change. Ask what they would like instead.');
              }
              const done = await prepared.run();
              content = done.text;
              for (const p of done.changed) send({ type: 'changed', path: p });
            } else {
              content = await runReadTool(vault, call.name, input);
            }
          } catch (e) {
            if (run.abort.signal.aborted) throw e;
            isError = true;
            content = e instanceof Error ? e.message : String(e);
          }
          send({ type: 'tool_result', id: call.id, text: content.length > 4000 ? `${content.slice(0, 4000)}…` : content, isError });
          results.push({ id: call.id, content, isError });
        }
        chat.messages.push({ role: 'tool', results });
      }
      if (!finished) throw new Error(`Stopped after ${MAX_STEPS} steps. Say “continue” to let it go on.`);
      send({ type: 'result', ok: true, durationMs: Date.now() - started, tokens: tokens || undefined });
    } catch (e) {
      const message = run.abort.signal.aborted ? 'Stopped.' : providerError(e, provider);
      // A turn that ended mid-tool leaves calls without results; answer them so the chat can continue.
      const last = chat.messages[chat.messages.length - 1];
      if (last?.role === 'assistant' && last.toolCalls.length) chat.messages.push({ role: 'tool', results: last.toolCalls.map((c) => ({ id: c.id, content: message, isError: true })) });
      send({ type: 'error', message });
      send({ type: 'result', ok: false, durationMs: Date.now() - started, tokens: tokens || undefined, error: 'see above' });
    } finally {
      runs.delete(runId);
      chat.items = chat.items.map((it) => (it.kind === 'permission' && it.status === 'pending' ? { ...it, status: 'denied' } : it));
      chat.updated = Date.now();
      await saveChat(chat).catch((e) => console.error('Could not save the chat:', e));
      if (open) res.end();
    }
  });

  // The user's answer to a permission card: { runId, id, allow, message? }.
  app.post('/api/assistant/permission', json, (req, res) => {
    const { runId, id, allow, message } = (req.body ?? {}) as Record<string, unknown>;
    const resolve = typeof runId === 'string' && typeof id === 'string' ? runs.get(runId)?.pending.get(id) : undefined;
    if (!resolve) throw new HttpError(404, 'That request is no longer waiting');
    resolve({ allow: allow === true, message: typeof message === 'string' && message.trim() ? message.trim() : undefined });
    res.status(204).end();
  });

  app.post('/api/assistant/stop', json, (req, res) => {
    const runId = (req.body ?? {}).runId;
    if (typeof runId === 'string') runs.get(runId)?.abort.abort();
    res.status(204).end();
  });
}
