import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { WorldforgeConfig } from './config';
import { HttpError, Vault } from './vault';
import type { DesktopStatus, VaultInfo } from '../shared/types';
import { mountArms } from './arms';
import { mountAssistant } from './assistant';
import { mountGuests } from './guests';
import { mountTable } from './table';
import type { Suggestions } from '../shared/suggestions';
import { mountHistory } from './history';
import { mountPublish } from './publish';
import { DATA_DIR } from './assistant-providers';
import { createHash } from 'node:crypto';

/**
 * The Worldforge API for one vault. With staticDir (the built editor, from `vite build`)
 * it also serves the editor itself, as the desktop app does.
 */
/** What the desktop app tells the editor about quick updates (see desktop/updates.ts). */
export interface DesktopHooks {
  status(): DesktopStatus;
  /** Start the app again, on the newest build. */
  restart(): void;
  /** Open a page (#/...) in a floating window. */
  openWindow(hash: string): void;
  /** Keep a window (by its id) above other programs, or stop. False if there is no such window. */
  setOnTop(win: number, on: boolean): boolean;
  /** Show a folder in the computer's file manager. */
  openFolder(dir: string): void;
}

export function createApp(config: WorldforgeConfig, opts: { staticDir?: string; watch?: boolean; desktop?: DesktopHooks; siteKit?: () => Promise<string>; history?: boolean; guests?: { file?: string; host?: string } } = {}): Express & { guests?: ReturnType<typeof mountGuests> } {
  const vault = new Vault(config.vault, { publish: config.site, watch: opts.watch });
  const app: Express & { guests?: ReturnType<typeof mountGuests> } = express();

  // The API can read and write your vault, so it only answers local requests:
  // the Host check blocks DNS rebinding, and the custom header on writes forces
  // a CORS preflight (which we never approve) for any cross-site page.
  const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
  app.use((req, res, next) => {
    if (!LOCAL_HOST_RE.test(req.headers.host ?? '')) return void res.status(403).send('Forbidden host');
    // The assistant's MCP address for Codex is protected by a secret per-message token instead.
    const keyed = req.path.startsWith('/api/assistant/mcp/');
    if (req.method !== 'GET' && req.method !== 'HEAD' && !keyed && req.get('X-Worldforge') !== '1') {
      return void res.status(403).send('Missing X-Worldforge header');
    }
    next();
  });

  const text = express.text({ type: () => true, limit: '20mb' });
  const pathParam = (req: Request) => (typeof req.query.path === 'string' ? req.query.path : '');

  app.get('/api/info', async (_req, res) => {
    const info: VaultInfo = { name: vault.name, root: vault.root, templatesFolder: await vault.templatesFolder(), players: config.site.players, ...((_req as Request & { guest?: true }).guest ? { remote: true } : {}) };
    res.json(info);
  });

  // Only in the desktop app: whether a newer build is staged, and a restart onto it.
  app.get('/api/desktop', (_req, res) => {
    if (!opts.desktop) return void res.status(404).send('Not the desktop app');
    res.json(opts.desktop.status());
  });
  app.post('/api/desktop/restart', (_req, res) => {
    if (!opts.desktop) return void res.status(404).send('Not the desktop app');
    res.status(204).end();
    setTimeout(() => opts.desktop!.restart(), 100);
  });

  app.post('/api/desktop/window', (req, res) => {
    if (!opts.desktop) return void res.status(404).send('Not the desktop app');
    const hash = typeof req.query.hash === 'string' ? req.query.hash : '';
    if (!hash.startsWith('#/')) return void res.status(400).send('Expected a page address (#/...)');
    opts.desktop.openWindow(hash);
    res.status(204).end();
  });
  app.post('/api/desktop/on-top', (req, res) => {
    if (!opts.desktop) return void res.status(404).send('Not the desktop app');
    const ok = opts.desktop.setOnTop(Number(req.query.win), req.query.on === '1');
    res.status(ok ? 204 : 404).end();
  });

  app.get('/api/index', async (_req, res) => {
    res.json(await vault.index());
  });

  // Live updates: tells the editor when vault files change, whoever changed them
  // (Obsidian, git, another Worldforge window), so it can refresh without a reload.
  app.get('/api/events', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    const send = (paths: string[]) => res.write(`data: ${JSON.stringify({ paths })}\n\n`);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    vault.events.on('change', send);
    // Fights and planner boards, for every open window.
    const sendTable = (state: unknown) => res.write(`event: table\ndata: ${JSON.stringify(state)}\n\n`);
    vault.events.on('table', sendTable);
    req.on('close', () => {
      clearInterval(ping);
      vault.events.off('change', send);
      vault.events.off('table', sendTable);
    });
  });

  app.get('/api/note', async (req, res) => {
    res.type('text/plain; charset=utf-8').send(await vault.read(pathParam(req)));
  });

  app.put('/api/note', text, async (req, res) => {
    await vault.write(pathParam(req), typeof req.body === 'string' ? req.body : '');
    res.status(204).end();
  });

  app.post('/api/note', text, async (req, res) => {
    await vault.create(pathParam(req), typeof req.body === 'string' ? req.body : '');
    res.status(201).end();
  });

  // Whiteboards (.canvas files): ?base= is the time of change the board was read with.
  app.get('/api/board', async (req, res) => {
    res.json(await vault.readBoard(pathParam(req)));
  });
  app.put('/api/board', express.text({ type: () => true, limit: '20mb' }), async (req, res) => {
    res.json({ mtime: await vault.writeBoard(pathParam(req), typeof req.body === 'string' ? req.body : '', Number(req.query.base) || 0) });
  });

  // Eye toggles: { path, state: 'hidden' | 'shown' | null } for a folder or note.
  app.put('/api/visibility', express.json({ limit: '10kb' }), async (req, res) => {
    const { path: rel, state } = (req.body ?? {}) as { path?: unknown; state?: unknown };
    if (typeof rel !== 'string' || !rel) throw new HttpError(400, 'Missing path');
    if (state !== 'hidden' && state !== 'shown' && state !== null) throw new HttpError(400, 'state must be "hidden", "shown" or null');
    await vault.setVisibility(rel, state);
    res.status(204).end();
  });

  // Upload an image: raw bytes in the body, ?name=<file name>&note=<note it's for>.
  app.post('/api/upload', express.raw({ type: () => true, limit: '25mb' }), async (req, res) => {
    const name = typeof req.query.name === 'string' ? req.query.name : '';
    const note = typeof req.query.note === 'string' && req.query.note ? req.query.note : null;
    const saved = await vault.upload(name, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), note);
    res.status(201).json({ path: saved });
  });

  // Cover image for a category or subfolder tile: { slugPath, image: <vault path> | null }.
  app.put('/api/category-image', express.json({ limit: '10kb' }), async (req, res) => {
    const { slugPath, image } = (req.body ?? {}) as { slugPath?: unknown; image?: unknown };
    if (typeof slugPath !== 'string' || (image !== null && typeof image !== 'string')) throw new HttpError(400, 'Expected { slugPath, image }');
    await vault.setCategoryImage(slugPath, image);
    res.status(204).end();
  });

  app.get('/api/search', async (req, res) => {
    res.json(await vault.search(String(req.query.q ?? '').slice(0, 200)));
  });

  app.get('/api/health', async (_req, res) => {
    res.json(await vault.health());
  });

  // One-click fixes from the health page.
  app.post('/api/link-mention', express.json({ limit: '10kb' }), async (req, res) => {
    const { path: note, phrase, target } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof note !== 'string' || typeof phrase !== 'string' || typeof target !== 'string' || !phrase.trim()) throw new HttpError(400, 'Expected { path, phrase, target }');
    res.json({ linked: await vault.linkMention(note, phrase, target) });
  });

  app.post('/api/link-bracket', express.json({ limit: '10kb' }), async (req, res) => {
    const { path: note, text: name } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof note !== 'string' || typeof name !== 'string' || !name.trim()) throw new HttpError(400, 'Expected { path, text }');
    res.json({ linked: await vault.linkBracket(note, name) });
  });

  app.put('/api/ignore-mentions', express.json({ limit: '10kb' }), async (req, res) => {
    const { path: target, ignore } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof target !== 'string' || typeof ignore !== 'boolean') throw new HttpError(400, 'Expected { path, ignore }');
    await vault.ignoreMentions(target, ignore);
    res.status(204).end();
  });

  // Find and replace: what it would change, doing it to the chosen notes, and taking it back.
  const replaceOptions = (body: unknown) => {
    const b = (body ?? {}) as Record<string, unknown>;
    if (typeof b.find !== 'string' || typeof b.replace !== 'string' || !b.find.trim() || b.find.length > 500 || b.replace.length > 5000) throw new HttpError(400, 'Expected { find, replace }');
    return { find: b.find, replace: b.replace, matchCase: b.matchCase === true, wholeWord: b.wholeWord === true, links: b.links === true };
  };
  app.post('/api/replace/preview', express.json({ limit: '20kb' }), async (req, res) => {
    res.json(await vault.findReplace(replaceOptions(req.body)));
  });
  app.post('/api/replace', express.json({ limit: '5mb' }), async (req, res) => {
    const notes = (req.body as { notes?: unknown } | undefined)?.notes;
    if (!Array.isArray(notes) || !notes.every((n) => typeof n?.path === 'string' && typeof n?.mtime === 'number')) throw new HttpError(400, 'Expected { notes: [{ path, mtime }] }');
    res.json(await vault.replaceAll(replaceOptions(req.body), notes));
  });
  app.post('/api/replace/undo', async (_req, res) => {
    res.json(await vault.undoReplace());
  });

  // Rename or move a note, attachment or folder, updating links: { from, to }.
  app.post('/api/rename', express.json({ limit: '10kb' }), async (req, res) => {
    const { from, to } = (req.body ?? {}) as { from?: unknown; to?: unknown };
    if (typeof from !== 'string' || typeof to !== 'string' || !from.trim() || !to.trim()) throw new HttpError(400, 'Expected { from, to }');
    res.json(await vault.rename(from.trim(), to.trim()));
  });

  // Copy a note, board, coat of arms or other file, beside it: { path } → { path }.
  app.post('/api/duplicate', express.json({ limit: '10kb' }), async (req, res) => {
    const { path: target } = (req.body ?? {}) as { path?: unknown };
    if (typeof target !== 'string' || !target.trim()) throw new HttpError(400, 'Expected { path }');
    res.status(201).json(await vault.duplicate(target.trim()));
  });

  // Delete = move to the vault's .trash folder: { path } → { path, trashed, files }. Undo with restore.
  app.post('/api/delete', express.json({ limit: '10kb' }), async (req, res) => {
    const { path: target } = (req.body ?? {}) as { path?: unknown };
    if (typeof target !== 'string' || !target.trim()) throw new HttpError(400, 'Expected { path }');
    res.json(await vault.trash(target.trim()));
  });

  app.post('/api/restore', express.json({ limit: '10kb' }), async (req, res) => {
    const { trashed, path: target } = (req.body ?? {}) as { trashed?: unknown; path?: unknown };
    if (typeof trashed !== 'string' || typeof target !== 'string' || !target.trim()) throw new HttpError(400, 'Expected { trashed, path }');
    res.json(await vault.restore(trashed, target.trim()));
  });

  mountArms(app, vault);
  mountAssistant(app, vault);
  const table = mountTable(app, vault);
  const own = createHash('sha1').update(vault.root.toLowerCase()).digest('hex').slice(0, 12);
  if (opts.history !== false) mountHistory(app, vault, path.join(DATA_DIR, 'history', own));
  if (opts.siteKit) mountPublish(app, vault, config.site, path.join(DATA_DIR, 'publish', own), opts.siteKit, opts.desktop?.openFolder);
  if (opts.siteKit && opts.guests) {
    const list = (v: unknown): Suggestions => ({ list: Array.isArray((v as Suggestions | null)?.list) ? (v as Suggestions).list : [] });
    app.guests = mountGuests(app, vault, config.site, {
      file: opts.guests.file ?? path.join(DATA_DIR, 'guests', `${own}.json`),
      host: opts.guests.host,
      kit: opts.siteKit,
      readSuggestions: async () => list(await table.read('suggestions')),
      updateSuggestions: (change) => table.update('suggestions', (old) => change(list(old))),
    });
  }

  app.get('/api/file', (req, res, next) => {
    const abs = vault.resolve(pathParam(req));
    if (!fs.existsSync(abs)) throw new HttpError(404, 'File not found');
    // An SVG or HTML file opened directly must not run script against this origin.
    // (Only for those types: a sandbox would also block the browser's PDF viewer.)
    if (/\.(svg|html?|xhtml|xml)$/i.test(abs)) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(abs, { dotfiles: 'deny' }, (err) => err && next(err));
  });

  if (opts.staticDir) {
    const index = path.join(opts.staticDir, 'index.html');
    app.use(express.static(opts.staticDir, { index: 'index.html' }));
    // The editor routes with #hashes, so any other page address is the editor too.
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(index));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).send(err instanceof Error ? err.message : 'Server error');
  });

  return app;
}

/**
 * Start the API on 127.0.0.1. With fallback, a busy port gives way to a free one.
 * Resolves with the port it listens on.
 */
export function startServer(config: WorldforgeConfig, opts: { staticDir?: string; fallback?: boolean; watch?: boolean; desktop?: DesktopHooks; siteKit?: () => Promise<string> } = {}): Promise<{ port: number; close: () => void }> {
  // Guests are only let in once the GM has turned that on (guests.ts).
  const app = createApp(config, { guests: { host: process.env.WORLDFORGE_GUEST_HOST }, ...opts });
  const listen = (port: number) =>
    new Promise<{ port: number; close: () => void }>((resolve, reject) => {
      const server = app.listen(port, '127.0.0.1');
      server.once('listening', () => {
        void app.guests?.start();
        resolve({ port: (server.address() as AddressInfo).port, close: () => (void app.guests?.close(), server.close()) });
      });
      server.once('error', reject);
    });
  return listen(config.port).catch((e: NodeJS.ErrnoException) => {
    if (opts.fallback && e.code === 'EADDRINUSE') return listen(0);
    throw e;
  });
}
