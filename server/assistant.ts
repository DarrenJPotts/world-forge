import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import express, { type Express } from 'express';
import { IMAGE_TYPES, MAX_IMAGES, applyEvent, contextBlock, type AssistantEvent, type AssistantMode, type AssistantRequest, type ChatItem, type ProviderInput } from '../shared/assistant';
import { DATA_DIR, deleteProvider, fetchModels, getProvider, listProviders, providerError, recentMessages, runTurn, saveProvider, type MessageImage, type NeutralMessage } from './assistant-providers';
import { TOOLS, ToolError, WRITE_TOOLS, prepareWrite, runReadTool, validateInput, type ToolSpec } from './assistant-tools';
import { codexStatus, handleMcpMessage, runCodex } from './assistant-codex';
import { readClaudian } from './assistant-claudian';
import { SYSTEMS } from '../shared/rules';
import { vaultSystem } from './table';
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
Paths are relative to the vault, like "03 - Characters/Ilsa Varn.md". Look things up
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
- Handouts are notes drawn as the thing itself, for the players to hold: type: handout, with
  style (letter, book, journal, wanted, newspaper, decree, telegram or note) and optional
  heading, dateline, signature, seal (red, gold, green, blue, purple, black), seal_text,
  stains: true, edges (clean, torn, burnt), font (print, flowing, hand, quill, scrawl, typed,
  blackletter), script (runes, ogham or elvish, for a text the players must work out), image, and
  reward (wanted posters). The body is only the words on the page, in its writer's voice;
  look that person up first. Put what it means under a "## GM Notes" heading, and leave
  publish: false unless asked.
- Other handout options: folds: true, border: true, envelope: true and to (the name on the envelope),
  size (a3, a4, a5, a6, us-letter, square; long text runs on to more pages, and a line with only
  \\page starts one), landscape: true, and effects: a list like "blood, water" (blood, ink, water,
  wax, prints, mould, crumpled, faded, nail).
- Quests are type: quest with status (Rumour, Active, On hold, Completed, Failed), quest_giver,
  location, reward, and their steps as "- [ ]" tick boxes.
- Prepared fights are type: encounter with publish: false and a foes list: "[[Creature]] x3"
  takes its numbers from that note. They can also have an objective,
  waves: a list like "Round 3 | [[Creature]] x2", and clocks: a list like "The gate holds | 0/4".
- Player characters have player: Name. House rules are type: rule, and go before the book's.
- A table whose first heading is a die (| d6 | Result |) can be rolled on, and so can dice in the text.
- New notes should follow a template from the vault's templates folder when one fits.

Answer in plain prose, briefly. When you change notes, say which ones and what changed.
`.trim();

const PLAN = `
Plan-only mode: you can look at notes but not change them. Investigate, then answer with
a clear, numbered plan of the changes you would make (which notes, what to add or change).
`.trim();

const CODEX_INTRO = `
You are running inside Worldforge as its notes assistant, not as a coding agent. The
working folder is the user's vault. Use only the tools from the "worldforge" MCP server to
look at and change notes: shell commands and direct file edits are blocked here.
edit_note, write_note and rename_note wait for the user to press Allow, which can take
minutes. If such a call is still running, keep waiting for it (check on it again) rather
than ending your reply or calling it again; the user is reading the change, not stuck.
`.trim();

const MAX_STEPS = 40;

interface Decision {
  allow: boolean;
  message?: string;
}

interface Card {
  tool: string;
  input: Record<string, unknown>;
  before: string | null;
}

interface Run {
  abort: AbortController;
  pending: Map<string, (d: Decision) => void>;
  /** What each permission card asked, so it can still be answered after the reply ends. */
  cards: Map<string, Card>;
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
  /** Codex CLI keeps its own conversation; its thread id per provider. */
  codexThreads?: Record<string, string>;
  /** Brought in from another app (Claudian). */
  source?: string;
  /** Changes the user answered after the reply that asked for them ended; told to the assistant next time. */
  lateNotes?: string[];
}

const runs = new Map<string, Run>();
/**
 * Changes still waiting for the user's answer after the reply that asked for them ended (Codex
 * sometimes stops waiting). Allowing one later still makes the change. Kept for a day.
 */
const lateCards = new Map<string, Card & { chatId: string; at: number }>();
const LATE_MS = 24 * 60 * 60 * 1000;

/** The MCP server Codex uses for one message, by its secret token. */
const mcpRuns = new Map<string, { tools: ToolSpec[]; call: (name: string, args: unknown) => Promise<{ content: string; isError: boolean }> }>();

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
  // Pasted pictures: files named after their chat, so deleting the chat can delete them.
  const imageDir = path.join(chatDir, 'images');
  const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
  const imageUrl = (file: string) => `/api/assistant/images/${file}`;
  /** Each message's pictures, read in for sending; only the latest few, so a long chat doesn't resend them all every time. */
  const withImages = async (messages: NeutralMessage[], keep = 10): Promise<NeutralMessage[]> => {
    let left = keep;
    const out: NeutralMessage[] = [];
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role !== 'user' || !m.images?.length) {
        out.unshift(m);
        continue;
      }
      const images: MessageImage[] = [];
      let dropped = 0;
      for (const img of m.images) {
        const data = left > 0 ? await fsp.readFile(path.join(imageDir, img.file)).then((b) => b.toString('base64'), () => null) : null;
        if (data) {
          images.push({ ...img, data });
          left--;
        } else dropped++;
      }
      const note = dropped ? `(${dropped === 1 ? 'A picture was' : `${dropped} pictures were`} shared here earlier.)` : '';
      out.unshift({ ...m, images, text: [m.text, note].filter(Boolean).join('\n\n') });
    }
    return out;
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

  app.get('/api/assistant/providers/:id/status', async (req, res) => {
    const p = await getProvider(req.params.id);
    if (!p) throw new HttpError(404, 'No such provider');
    res.json(p.kind === 'codex' ? await codexStatus(p) : { ok: true, text: '' });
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
    res.json(chats.slice(0, 200).map((c) => ({ id: c.id, title: c.title, updated: c.updated, model: c.model, source: c.source })));
  });

  app.get('/api/assistant/chats/:id', async (req, res) => {
    const chat = await loadChat(req.params.id);
    if (!chat) throw new HttpError(404, 'Chat not found');
    res.json({ id: chat.id, items: chat.items, providerId: chat.providerId, model: chat.model });
  });

  // Claudian (the Obsidian plugin) chats: what can be imported, and importing them.
  app.get('/api/assistant/import/claudian', async (_req, res) => {
    res.json(await readClaudian(vault.root));
  });

  app.post('/api/assistant/import/claudian', async (_req, res) => {
    let imported = 0;
    let already = 0;
    const scan = await readClaudian(vault.root, async (meta, chat) => {
      const id = `claudian-${meta.id}`;
      // Leave alone a chat already brought in (it may have been continued here since).
      if (await loadChat(id)) return void already++;
      await saveChat({
        id,
        title: meta.title.slice(0, 100),
        created: meta.createdAt,
        updated: meta.updatedAt,
        providerId: '',
        model: meta.model,
        messages: chat.messages,
        items: chat.items,
        source: 'Claudian',
      });
      imported++;
    });
    res.json({ ...scan, imported, already });
  });

  app.get('/api/assistant/images/:file', (req, res) => {
    const file = String(req.params.file);
    if (!/^[\w-]+\.(png|jpg|gif|webp)$/.test(file)) throw new HttpError(400, 'Bad picture name');
    res.sendFile(path.join(imageDir, file), { headers: { 'Cache-Control': 'private, max-age=31536000, immutable' } }, (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  });

  app.delete('/api/assistant/chats/:id', async (req, res) => {
    await fsp.rm(chatFile(req.params.id), { force: true });
    const pics = await fsp.readdir(imageDir).catch(() => [] as string[]);
    await Promise.all(pics.filter((f) => f.startsWith(`${req.params.id}-`)).map((f) => fsp.rm(path.join(imageDir, f), { force: true })));
    res.status(204).end();
  });

  // Pasted pictures make a message much bigger than text alone.
  app.post('/api/assistant/chat', express.json({ limit: '50mb' }), async (req, res) => {
    const body = (req.body ?? {}) as AssistantRequest;
    if (typeof body.prompt !== 'string') throw new HttpError(400, 'Missing prompt');
    const pictures = Array.isArray(body.images) ? body.images : [];
    if (pictures.length > MAX_IMAGES) throw new HttpError(400, `At most ${MAX_IMAGES} pictures in one message`);
    const decoded = pictures.map((img) => {
      if (!img || typeof img.data !== 'string' || !IMAGE_TYPES.includes(img.mediaType)) throw new HttpError(400, 'Pictures must be PNG, JPEG, GIF or WebP');
      const bytes = Buffer.from(img.data, 'base64');
      if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new HttpError(400, 'Each picture must be under 10 MB');
      return { mediaType: img.mediaType, bytes };
    });
    if (!body.prompt.trim() && !decoded.length) throw new HttpError(400, 'Missing prompt');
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
      title: body.prompt.trim().replace(/\s+/g, ' ').slice(0, 100) || 'Picture',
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
    const late = chat.lateNotes?.length ? `(Since your last reply: ${chat.lateNotes.join(' ')})` : '';
    chat.lateNotes = undefined;
    const images: MessageImage[] = [];
    if (decoded.length) await fsp.mkdir(imageDir, { recursive: true });
    for (const d of decoded) {
      const file = `${chat.id}-${randomUUID().slice(0, 8)}.${IMAGE_EXT[d.mediaType]}`;
      await fsp.writeFile(path.join(imageDir, file), d.bytes);
      images.push({ file, mediaType: d.mediaType });
    }
    chat.messages.push({ role: 'user', text: [body.prompt.trim(), context, late].filter(Boolean).join('\n\n'), ...(images.length ? { images } : {}) });
    chat.items.push({ kind: 'user', text: body.prompt.trim(), ...(images.length ? { images: images.map((i) => imageUrl(i.file)) } : {}) });

    const runId = randomUUID();
    const run: Run = { abort: new AbortController(), pending: new Map(), cards: new Map() };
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
    const system = [SYSTEM, SYSTEMS[await vaultSystem(vault)].assistant, ...(mode === 'plan' ? [PLAN] : [])].join('\n\n');
    const started = Date.now();
    let tokens = 0;

    const ask = (tool: string, input: Record<string, unknown>, before: string | null): Promise<Decision> => {
      const id = randomUUID();
      const decision = new Promise<Decision>((resolve) => {
        run.pending.set(id, resolve);
        run.cards.set(id, { tool, input, before });
        run.abort.signal.addEventListener('abort', () => resolve({ allow: false, message: 'Stopped by the user.' }), { once: true });
      });
      send({ type: 'permission', id, tool, input, before });
      return decision.then((d) => {
        run.pending.delete(id);
        send({ type: 'permission_closed', id, allowed: d.allow });
        return d;
      });
    };

    /** Runs one tool call (asking first if it changes a note) and reports it in the chat. */
    const executeTool = async (id: string, name: string, raw: unknown, invalid?: string): Promise<{ content: string; isError: boolean }> => {
      send({ type: 'tool', id, name, input: (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown> });
      let content: string;
      let isError = false;
      try {
        if (invalid !== undefined) throw new ToolError(`The tool input was not valid JSON: ${invalid.slice(0, 500)}`);
        const input = validateInput(name, raw);
        if (WRITE_TOOLS.has(name)) {
          if (mode === 'plan') throw new ToolError('Plan-only mode: describe the change instead of making it.');
          const prepared = await prepareWrite(vault, name, input);
          if (mode !== 'acceptEdits') {
            const d = await ask(name, input, prepared.before);
            if (!d.allow) throw new ToolError(d.message ? `The user said no: ${d.message}` : 'The user said no to this change. Ask what they would like instead.');
          }
          const done = await prepared.run();
          content = done.text;
          for (const p of done.changed) send({ type: 'changed', path: p });
        } else {
          content = await runReadTool(vault, name, input);
        }
      } catch (e) {
        if (run.abort.signal.aborted) throw e;
        isError = true;
        content = e instanceof Error ? e.message : String(e);
      }
      send({ type: 'tool_result', id, text: content.length > 4000 ? `${content.slice(0, 4000)}…` : content, isError });
      return { content, isError };
    };

    /** One message through the Codex CLI, with the note tools served to it over MCP. */
    const codexTurn = async () => {
      const token = randomBytes(24).toString('hex');
      mcpRuns.set(token, { tools, call: (name, args) => executeTool(randomUUID(), name, args) });
      const threads = (chat.codexThreads ??= {});
      const threadId = threads[provider.id];
      const latest = chat.messages[chat.messages.length - 1] as Extract<NeutralMessage, { role: 'user' }>;
      const userText = latest.text;
      let prompt = userText;
      if (!threadId) {
        // A new Codex thread: give it Worldforge's instructions, and any earlier part of
        // this chat (from another provider) as plain text.
        const earlier = recentMessages(chat.messages.slice(0, -1))
          .filter((m): m is Extract<NeutralMessage, { role: 'user' | 'assistant' }> => (m.role === 'user' || m.role === 'assistant') && !!m.text.trim())
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
          .join('\n\n');
        prompt = [CODEX_INTRO, system, earlier && `<earlier-conversation>\n${earlier}\n</earlier-conversation>`, `The user's message:\n${userText}`].filter(Boolean).join('\n\n');
      }
      const texts: string[] = [];
      const shownTools = new Set<string>();
      let failure: string | null = null;
      try {
        const { ok } = await runCodex({
          provider,
          model,
          cwd: vault.root,
          prompt,
          threadId,
          images: (latest.images ?? []).map((i) => path.join(imageDir, i.file)),
          mcpUrl: `http://127.0.0.1:${req.socket.localPort}/api/assistant/mcp/${token}`,
          signal: run.abort.signal,
          onEvent: (ev) => {
            if (ev.type === 'thread') threads[provider.id] = ev.threadId;
            else if (ev.type === 'text') {
              texts.push(ev.text);
              send({ type: 'text', text: ev.text });
            } else if (ev.type === 'tool') {
              if (!shownTools.has(ev.id)) send({ type: 'tool', id: ev.id, name: ev.name, input: ev.input });
              shownTools.add(ev.id);
            } else if (ev.type === 'tool_result') send({ type: 'tool_result', id: ev.id, text: ev.text, isError: ev.isError });
            else if (ev.type === 'usage') tokens += ev.tokens;
            else if (ev.type === 'error') failure = ev.message;
          },
        });
        chat.messages.push({ role: 'assistant', text: texts.join('\n\n'), toolCalls: [] });
        if (!ok && !run.abort.signal.aborted) {
          // A thread Codex can no longer resume would fail every time; start afresh next time.
          if (threadId && threads[provider.id] === threadId) delete threads[provider.id];
          throw new Error(failure ?? 'Codex stopped before finishing.');
        }
      } finally {
        mcpRuns.delete(token);
      }
    };

    try {
      if (provider.kind === 'codex') {
        await codexTurn();
        send({ type: 'result', ok: true, durationMs: Date.now() - started, tokens: tokens || undefined });
        return;
      }
      let finished = false;
      for (let step = 0; step < MAX_STEPS && !finished; step++) {
        const turn = await runTurn(provider, model, system, await withImages(recentMessages(chat.messages)), tools, (d) => send({ type: 'text_delta', text: d }), run.abort.signal);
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
        for (const call of turn.toolCalls) results.push({ id: call.id, ...(await executeTool(call.id, call.name, call.input, call.invalid)) });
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
      // A reply can end (Codex gives up waiting) with a change still waiting for the user. Unless
      // they stopped it, leave the card open: allowing it later still makes the change.
      if (!run.abort.signal.aborted) {
        for (const id of run.pending.keys()) {
          const card = run.cards.get(id);
          if (!card) continue;
          lateCards.set(id, { ...card, chatId: chat.id, at: Date.now() });
          send({ type: 'permission_waiting', id });
        }
      }
      chat.items = chat.items.map((it) => (it.kind === 'permission' && it.status === 'pending' && !lateCards.has(it.id) ? { ...it, status: 'denied' } : it));
      chat.updated = Date.now();
      await saveChat(chat).catch((e) => console.error('Could not save the chat:', e));
      if (open) res.end();
    }
  });

  // The MCP server Codex calls for Worldforge's note tools during one message. The secret
  // token in the address (made per message) stands in for the X-Worldforge header.
  app.post('/api/assistant/mcp/:token', json, async (req, res) => {
    const ctx = mcpRuns.get(req.params.token);
    if (!ctx) return void res.status(404).json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'This Worldforge session has ended.' } });
    const batch = Array.isArray(req.body) ? req.body : [req.body];
    const answers = (await Promise.all(batch.map((m) => handleMcpMessage(m ?? {}, ctx.tools, ctx.call)))).filter(Boolean);
    if (!answers.length) return void res.status(202).end();
    res.json(Array.isArray(req.body) ? answers : answers[0]);
  });
  app.get('/api/assistant/mcp/:token', (_req, res) => void res.status(405).set('Allow', 'POST').end());
  app.delete('/api/assistant/mcp/:token', (_req, res) => void res.status(204).end());

  // The user's answer to a permission card: { runId, id, allow, message? }.
  app.post('/api/assistant/permission', json, async (req, res) => {
    const { runId, id, allow, message, chatId } = (req.body ?? {}) as Record<string, unknown>;
    const resolve = typeof runId === 'string' && typeof id === 'string' ? runs.get(runId)?.pending.get(id) : undefined;
    const note = typeof message === 'string' && message.trim() ? message.trim() : undefined;
    if (resolve) {
      resolve({ allow: allow === true, message: note });
      return void res.status(204).end();
    }
    // A card answered after its reply ended.
    for (const [k, c] of lateCards) if (Date.now() - c.at > LATE_MS) lateCards.delete(k);
    let card = typeof id === 'string' ? lateCards.get(id) : undefined;
    // After Worldforge restarts, the open card is still in the saved chat.
    if (!card && typeof id === 'string' && typeof chatId === 'string') {
      const saved = await loadChat(chatId);
      const it = saved?.items.find((x): x is Extract<ChatItem, { kind: 'permission' }> => x.kind === 'permission' && x.id === id);
      if (saved && it && it.status === 'pending' && it.waiting && WRITE_TOOLS.has(it.tool) && Date.now() - saved.updated < 7 * LATE_MS) {
        try {
          card = { tool: it.tool, input: validateInput(it.tool, it.input), before: it.before ?? null, chatId: saved.id, at: saved.updated };
        } catch {
          card = undefined;
        }
      }
    }
    if (!card) throw new HttpError(404, 'That request is no longer waiting. Ask the assistant again.');
    lateCards.delete(id as string);
    const what = `${card.tool} ${String(card.input.path ?? card.input.from ?? '')}`.trim();
    let status: 'allowed' | 'denied' = 'denied';
    let outcome: string;
    let changed: string[] = [];
    let told: string;
    if (allow === true) {
      try {
        const prepared = await prepareWrite(vault, card.tool, card.input as Record<string, string>);
        // Don't make a change against a note that has moved on since the user saw it.
        if ((prepared.before ?? null) !== (card.before ?? null)) throw new ToolError('The note changed after the assistant asked, so this change was not made. Ask the assistant again.');
        const done = await prepared.run();
        status = 'allowed';
        outcome = done.text;
        changed = done.changed;
        told = `the user allowed your earlier change after your reply ended: ${done.text}`;
      } catch (e) {
        if (!(e instanceof ToolError)) throw e;
        outcome = e.message;
        told = `the user allowed your earlier change (${what}) after your reply ended, but it could not be made: ${e.message}`;
      }
    } else {
      outcome = 'Denied.';
      told = `the user said no to your earlier change (${what})${note ? `: ${note}` : '.'}`;
    }
    const chat = await loadChat(card.chatId);
    if (chat) {
      chat.items = chat.items.map((it) => (it.kind === 'permission' && it.id === id ? { ...it, status, waiting: false, outcome } : it));
      (chat.lateNotes ??= []).push(told.charAt(0).toUpperCase() + told.slice(1));
      chat.updated = Date.now();
      await saveChat(chat);
    }
    res.json({ status, outcome, changed });
  });

  app.post('/api/assistant/stop', json, (req, res) => {
    const runId = (req.body ?? {}).runId;
    if (typeof runId === 'string') runs.get(runId)?.abort.abort();
    res.status(204).end();
  });
}
