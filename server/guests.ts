/**
 * Letting others in: a second door to Worldforge, for the GM's phone and the players. It is shut
 * until the GM opens it (Let others in, in the sidebar), and only ever answers people who gave a code.
 *
 *  - The GM's code opens the editor, but only for reading and writing notes. Deleting, replacing,
 *    publishing, the assistant and these settings stay on the computer Worldforge runs on.
 *  - A player's code opens their own edition of the world, exactly as the player site would show it,
 *    with their journal and a way to suggest changes. What they send is made safe (playerText.ts).
 *
 * It speaks plain http, so it is meant for a home network. Addresses outside it are turned away
 * unless the GM allows them, and even then only for players.
 */
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { buildSite, MARKER } from '../publish/site';
import { samePlayer } from '../shared/markdown';
import type { GuestState } from '../shared/types';
import type { Suggestion, Suggestions } from '../shared/suggestions';
import type { SiteConfig } from './config';
import { GUEST_CSS, GUEST_JS, LOGIN_HTML, meHtml } from './guestPages';
import { addEntry, changeEntry, isJournalOf, isShared, newJournal, ownEntries, safeLine, safeText, setShared } from './playerText';
import { HttpError, type Vault } from './vault';

type Who = { gm: true } | { player: string };
interface Session {
  hash: string;
  who: Who;
  at: number;
}
interface Saved {
  on: boolean;
  port: number;
  /** Players may come from outside the home network. */
  outside: boolean;
  gm: string | null;
  players: { name: string; code: string; journal?: string }[];
  sessions: Session[];
}

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const newCode = () => Array.from({ length: 3 }, () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-');
const bare = (code: unknown) => (typeof code === 'string' ? code.slice(0, 100).toLowerCase().replace(/[^a-z0-9]/g, '') : '');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));
const DAY = 86_400_000;

/** Whether an address is on this computer or the home network. */
export function isHome(address: string | undefined): boolean {
  const a = (address ?? '').replace(/^::ffff:/i, '');
  if (a === '::1' || /^(fe[89ab]|f[cd])/i.test(a)) return true;
  const p = a.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return p[0] === 10 || p[0] === 127 || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 169 && p[1] === 254);
}

/** The computer's own addresses on the network. */
const addresses = () =>
  Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).filter((i) => i.family === 'IPv4' && !i.internal && isHome(i.address) && !i.address.startsWith('169.254.')).map((i) => ({ name, address: i.address })))
    // Real network cards before the ones virtual machines make.
    .sort((a, b) => Number(/virtual|vethernet|wsl|docker|vmware/i.test(a.name)) - Number(/virtual|vethernet|wsl|docker|vmware/i.test(b.name)))
    .map((i) => i.address);

/** What the GM may do from another device. */
const GM_ROUTES: [method: RegExp, path: RegExp][] = [
  [/^(GET|HEAD)$/, /^\/api\/(info|index|events|note|board|search|health|file|arms|history|history\/version|table\/[a-z]+)$/],
  [/^PUT$/, /^\/api\/(note|board|visibility|table\/[a-z]+)$/],
  [/^POST$/, /^\/api\/(note|upload|suggestions\/[\w-]+)$/],
  // Everything else that isn't the API. Express doesn't mind capitals, so neither may this.
  [/^(GET|HEAD)$/, /^\/(?!\/|api(\/|$))/i],
];
/** No way round to hidden folders, or to a file under another of its names. */
const plainPath = (v: unknown) => v === undefined || (typeof v === 'string' && !v.split(/[\\/]/).some((p) => p.startsWith('.') || /[:\0]|~\d|[. ]$/.test(p)));
export const gmMay = (method: string, url: string, query: Record<string, unknown>) => GM_ROUTES.some(([m, p]) => m.test(method) && p.test(url)) && plainPath(query.path) && plainPath(query.note);

export interface GuestOptions {
  /** Where the settings are kept: never in the vault, as they hold the codes. */
  file: string;
  kit: () => Promise<string>;
  /** Which addresses to answer on (all of them, unless a test says otherwise). */
  host?: string;
  updateSuggestions: (change: (old: Suggestions) => Suggestions) => Promise<void>;
  readSuggestions: () => Promise<Suggestions>;
}

export function mountGuests(app: Express, vault: Vault, site: SiteConfig, opts: GuestOptions) {
  let saved: Saved = { on: false, port: 4330, outside: false, gm: null, players: [], sessions: [] };
  let server: http.Server | null = null;
  let problem: string | null = null;
  const loaded = fsp.readFile(opts.file, 'utf8').then((t) => void (saved = { ...saved, ...(JSON.parse(t) as Saved) }), () => undefined);

  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const job = queue.then(work, work);
    queue = job.catch(() => undefined);
    return job;
  };
  const save = async () => {
    await fsp.mkdir(path.dirname(opts.file), { recursive: true });
    await fsp.writeFile(`${opts.file}.tmp`, JSON.stringify(saved, null, 1), { encoding: 'utf8', mode: 0o600 });
    await fsp.rename(`${opts.file}.tmp`, opts.file);
  };
  /** Signs somebody out everywhere, open pages included. */
  const signOut = (gone: (w: Who) => boolean) => {
    saved.sessions = saved.sessions.filter((s) => !gone(s.who));
    server?.closeAllConnections();
  };

  // --- The door itself -----------------------------------------------------------------------------

  const close = async () => {
    const s = server;
    server = null;
    if (!s) return;
    s.closeAllConnections();
    await new Promise<void>((done) => s.close(() => done()));
  };
  const open = async () => {
    await close();
    problem = null;
    if (!saved.on) return;
    const s = http.createServer({ requestTimeout: 60_000, headersTimeout: 15_000 }, guest);
    s.maxConnections = 200;
    await new Promise<void>((done) => {
      s.once('listening', () => ((server = s), done()));
      s.once('error', (e: NodeJS.ErrnoException) => {
        problem = e.code === 'EADDRINUSE' ? `Port ${saved.port} is in use by another program. Choose another one.` : e.message;
        done();
      });
      s.listen(saved.port, opts.host ?? '0.0.0.0');
    });
  };

  /** Wrong codes, by address and all together. */
  const wrong = new Map<string, { n: number; until: number }>();
  const tries = (key: string, limit: number) => {
    const w = wrong.get(key);
    return !!w && w.until > Date.now() && w.n >= limit;
  };
  const missed = (key: string) => {
    const w = wrong.get(key);
    if (wrong.size > 5000) wrong.clear();
    wrong.set(key, w && w.until > Date.now() ? { n: w.n + 1, until: w.until } : { n: 1, until: Date.now() + 10 * 60_000 });
  };

  const guest = express();
  guest.disable('x-powered-by');
  guest.use((req, res, next) => {
    const home = isHome(req.socket.remoteAddress);
    if (!home && !saved.outside) return void req.socket.destroy();
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin' });
    // Only pages from here may send anything.
    if (!/^(GET|HEAD)$/.test(req.method) && req.get('origin') !== `http://${req.headers.host}`) return void res.status(403).send('Forbidden');
    next();
  });
  const STRICT = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
  guest.get('/guest.css', (_req, res) => void res.type('css').send(GUEST_CSS));
  guest.get('/guest.js', (_req, res) => void res.type('js').send(GUEST_JS));
  guest.get('/login', (_req, res) => void res.set('Content-Security-Policy', STRICT).type('html').send(LOGIN_HTML));
  guest.post('/login', express.json({ limit: '1kb' }), async (req, res) => {
    const from = req.socket.remoteAddress ?? '';
    if (tries(from, 8) || tries('*', 200)) return void res.status(429).send('Too many wrong codes. Wait ten minutes and try again.');
    const code = bare((req.body as { code?: unknown } | undefined)?.code);
    let who: Who | null = null;
    // Every code is compared, so that how long it takes says nothing.
    for (const p of saved.players) if (same(code, bare(p.code))) who = { player: p.name };
    if (saved.gm && same(code, bare(saved.gm))) who = { gm: true };
    if (!code || !who || ('gm' in who && !isHome(from))) {
      missed(from);
      missed('*');
      return void res.status(403).send('That code isn’t right.');
    }
    const token = randomBytes(32).toString('base64url');
    const days = 'gm' in who ? 30 : 120;
    await inTurn(async () => {
      saved.sessions = [...saved.sessions.filter((s) => s.at > Date.now()), { hash: sha(token), who: who!, at: Date.now() + days * DAY }].slice(-100);
      await save();
    });
    res.cookie('wf_guest', token, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: days * DAY });
    res.json({ to: '/' });
  });

  const whoIs = (req: Request): { who: Who; hash: string } | null => {
    const token = /(?:^|;\s*)wf_guest=([\w-]{20,100})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    if (!token) return null;
    const hash = sha(token);
    const s = saved.sessions.find((x) => x.hash === hash && x.at > Date.now());
    return s && (!('gm' in s.who) || isHome(req.socket.remoteAddress)) ? { who: s.who, hash } : null;
  };
  guest.use((req, res, next) => {
    const me = whoIs(req);
    if (!me) return void (req.method === 'GET' && !req.path.startsWith('/api/') && !req.path.startsWith('/me/') ? res.redirect('/login') : res.status(401).send('Enter your code again.'));
    res.locals.who = me.who;
    res.locals.hash = me.hash;
    next();
  });
  guest.post('/logout', async (_req, res) => {
    await inTurn(async () => {
      saved.sessions = saved.sessions.filter((s) => s.hash !== res.locals.hash);
      await save();
    });
    res.clearCookie('wf_guest', { path: '/' }).json({ to: '/login' });
  });

  // The GM: on to the editor, for what is allowed from afar.
  guest.use((req, res, next) => {
    if (!('gm' in (res.locals.who as Who))) return next();
    if (!gmMay(req.method, req.path, req.query)) return void res.status(403).send('This can only be done on the computer Worldforge runs on.');
    // The editor only answers its own computer. This door has already checked who is asking, and from where.
    req.headers.host = '127.0.0.1';
    (req as Request & { guest?: true }).guest = true;
    // What the editor doesn't know ends here: the pages below are the players'.
    app(req, res, (e?: unknown) => (e ? next(e) : void res.status(404).send('Not found')));
  });

  // --- Players ---------------------------------------------------------------------------------------

  const me = (res: Response) => {
    const p = saved.players.find((x) => x.name === (res.locals.who as { player: string }).player);
    if (!p) throw new HttpError(401, 'Enter your code again.');
    return p;
  };
  /** Each player's edition, made again when the vault has changed. */
  const editions = new Map<string, { index: unknown; made: ReturnType<typeof buildSite> }>();
  const edition = async (name: string) => {
    const index = await vault.index();
    const kept = editions.get(name);
    if (kept?.index === index) return kept.made;
    const made = buildSite(vault, { ...site, password: undefined }, await opts.kit(), name).catch((e: Error) => {
      // What went wrong may name a note: for the GM's log, not for the player.
      throw new Error(`Could not make ${name}’s edition: ${e.message}`);
    });
    editions.set(name, { index, made });
    made.catch(() => editions.delete(name));
    return made;
  };
  const characterOf = async (name: string) => (await vault.index()).notes.find((n) => n.player && samePlayer(n.player, name) && (n.type === 'character' || n.party))?.title ?? null;
  const readJournal = async (p: Saved['players'][number]) => {
    const raw = p.journal ? await vault.read(p.journal).catch(() => null) : null;
    // Another note may have taken its place since.
    return raw !== null && isJournalOf(raw, p.name) ? raw : null;
  };
  const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  const writeJournal = (name: string, change: (raw: string) => string) =>
    inTurn(async () => {
      const p = saved.players.find((x) => x.name === name)!;
      const old = await readJournal(p);
      if (old !== null) {
        const next = change(old);
        if (next.length > 2_000_000) throw new HttpError(413, 'The journal is full.');
        return vault.write(p.journal!, next, 'player');
      }
      const text = change(newJournal(name, await characterOf(name)));
      const stem = name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Player';
      for (let i = 1; ; i++) {
        const rel = `Player journals/${stem}${i > 1 ? ` ${i}` : ''}.md`;
        try {
          await vault.create(rel, text);
          p.journal = rel;
          return save();
        } catch (e) {
          if (!(e instanceof HttpError && e.status === 409) || i > 50) throw e;
        }
      }
    });
  // It is found again after the GM renames or moves it.
  vault.events.on('renamed', ({ renames }: { renames: Map<string, string> }) => {
    void inTurn(async () => {
      const moved = saved.players.filter((p) => p.journal && renames.has(p.journal));
      if (!moved.length) return;
      for (const p of moved) p.journal = renames.get(p.journal!);
      await save();
    }).catch(() => undefined);
  });

  const json = express.json({ limit: '100kb' });
  /** How much each player has sent in the last minute. */
  const sent = new Map<string, number[]>();
  const calm = (name: string) => {
    const now = Date.now();
    const list = [...(sent.get(name) ?? []).filter((t) => t > now - 60_000), now];
    sent.set(name, list);
    if (list.length > 30) throw new HttpError(429, 'That was a lot at once. Wait a minute.');
  };

  guest.get('/me', (_req, res) => void res.set('Content-Security-Policy', STRICT).type('html').send(meHtml(site.title, me(res).name)));
  guest.get('/me/state', async (_req, res) => {
    const p = me(res);
    const raw = await readJournal(p);
    const { list } = await opts.readSuggestions();
    res.json({
      entries: raw ? ownEntries(raw) : [],
      shared: raw ? isShared(raw) : false,
      suggestions: list.filter((s) => s.by === p.name).map(({ title, text, at, state }) => ({ title, text, at, state })).reverse(),
    });
  });
  guest.post('/me/journal', json, async (req, res) => {
    const p = me(res);
    calm(p.name);
    const b = (req.body ?? {}) as { id?: unknown; title?: unknown; text?: unknown; remove?: unknown };
    const text = safeText(b.text);
    const title = safeLine(b.title) || today();
    if (!text && b.remove !== true) throw new HttpError(400, 'Write something first.');
    await writeJournal(p.name, (raw) => {
      if (b.id === undefined) return addEntry(raw, { title, when: today(), text });
      const next = changeEntry(raw, String(b.id), b.remove === true ? null : { title, text });
      if (next === null) throw new HttpError(409, 'That entry was changed somewhere else. Open this page again to see it.');
      return next;
    });
    res.json({});
  });
  guest.post('/me/share', json, async (req, res) => {
    const p = me(res);
    calm(p.name);
    await writeJournal(p.name, (raw) => setShared(raw, (req.body as { on?: unknown } | undefined)?.on === true));
    res.json({});
  });
  guest.post('/me/suggest', json, async (req, res) => {
    const p = me(res);
    calm(p.name);
    const b = (req.body ?? {}) as { page?: unknown; text?: unknown };
    const text = safeText(b.text, 5000);
    if (!text) throw new HttpError(400, 'Write something first.');
    // Only pages in their own edition: anything else is a suggestion for the world as a whole.
    const { hrefs } = await edition(p.name);
    const about = [...hrefs].find(([, href]) => href === b.page)?.[0] ?? null;
    const title = about ? (await vault.index()).notes.find((n) => n.path === about)?.title ?? '' : '';
    await opts.updateSuggestions(({ list }) => {
      if (list.filter((s) => s.by === p.name && s.state === 'new').length >= 50) throw new HttpError(429, 'The GM hasn’t read your last fifty yet.');
      const s: Suggestion = { id: randomUUID(), by: p.name, path: about, title, text, at: Date.now(), state: 'new' };
      return { list: [...list, s].slice(-500) };
    });
    res.json({});
  });
  guest.get(/.*/, async (req, res, next) => {
    const p = me(res);
    const { files } = await edition(p.name);
    let name: string;
    try {
      name = decodeURIComponent(req.path.slice(1)) || 'index.html';
    } catch {
      name = '';
    }
    const file = name === MARKER ? undefined : files.get(name);
    if (file === undefined) return void res.status(404).type('html').send(withTools(String(files.get('404.html') ?? 'Not found')));
    if (typeof file !== 'string') {
      if (/\.(svg|html?|xhtml|xml)$/i.test(name)) res.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
      res.set('Cache-Control', 'private, no-cache');
      return void res.sendFile(file.copy, { dotfiles: 'allow', cacheControl: false }, (e) => e && !res.headersSent && next(e));
    }
    if (name.endsWith('.html')) return void res.type('html').send(withTools(file));
    res.type(path.extname(name) || 'txt').send(file);
  });
  guest.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof HttpError ? err.status : ((err as { status?: number })?.status ?? 500);
    if (status >= 500) console.error(err);
    if (res.headersSent) return void res.end();
    // Nothing about the computer or the vault in what players are told.
    res.status(status).type('txt').send(err instanceof HttpError && status < 500 ? err.message : 'Something went wrong.');
  });

  // --- The GM's settings, on this computer only ----------------------------------------------------------

  const state = async (): Promise<GuestState> => {
    const names = [...site.players, ...(await vault.index()).notes.flatMap((n) => (n.player ? [n.player] : []))];
    return {
      on: saved.on,
      open: !!server,
      problem,
      port: saved.port,
      outside: saved.outside,
      addresses: addresses(),
      gm: saved.gm,
      players: saved.players.map((p) => ({ name: p.name, code: p.code, journal: p.journal ?? null, devices: saved.sessions.filter((s) => 'player' in s.who && s.who.player === p.name && s.at > Date.now()).length })),
      devices: saved.sessions.filter((s) => 'gm' in s.who && s.at > Date.now()).length,
      known: names.filter((n, i) => names.findIndex((m) => samePlayer(m, n)) === i && !saved.players.some((p) => samePlayer(p.name, n))),
    };
  };
  const small = express.json({ limit: '10kb' });
  app.get('/api/guests', async (_req, res) => {
    await loaded;
    res.json(await state());
  });
  app.put('/api/guests', small, async (req, res) => {
    await loaded;
    const b = (req.body ?? {}) as Partial<Record<'on' | 'port' | 'outside', unknown>>;
    if (b.port !== undefined && !(Number.isInteger(b.port) && (b.port as number) >= 1024 && (b.port as number) <= 65535)) throw new HttpError(400, 'A port is a number from 1024 to 65535.');
    await inTurn(async () => {
      if (typeof b.on === 'boolean') saved.on = b.on;
      if (typeof b.port === 'number') saved.port = b.port;
      if (typeof b.outside === 'boolean') saved.outside = b.outside;
      await save();
      await open();
    });
    res.json(await state());
  });
  /** A new code (the old one, and every device that used it, stops working), or with `remove`, none. */
  app.post('/api/guests/code', small, async (req, res) => {
    await loaded;
    const b = (req.body ?? {}) as { gm?: unknown; player?: unknown; remove?: unknown };
    await inTurn(async () => {
      if (b.gm === true) {
        saved.gm = b.remove === true ? null : newCode();
        signOut((w) => 'gm' in w);
      } else {
        const name = safeLine(b.player, 40);
        if (!name) throw new HttpError(400, 'Whose code?');
        const p = saved.players.find((x) => samePlayer(x.name, name));
        if (b.remove === true) saved.players = saved.players.filter((x) => x !== p);
        else if (p) p.code = newCode();
        else saved.players.push({ name, code: newCode() });
        if (p) {
          signOut((w) => 'player' in w && w.player === p.name);
          editions.delete(p.name);
        }
      }
      await save();
    });
    res.json(await state());
  });
  app.post('/api/suggestions/:id', small, async (req, res) => {
    const to = (req.body as { state?: unknown } | undefined)?.state;
    if (to !== 'new' && to !== 'taken' && to !== 'declined') throw new HttpError(400, 'Expected { state }');
    await opts.updateSuggestions(({ list }) => ({ list: list.map((s) => (s.id === req.params.id ? { ...s, state: to } : s)) }));
    res.status(204).end();
  });

  return {
    start: async () => {
      await loaded;
      await inTurn(open);
    },
    close,
    port: () => (server?.address() as { port: number } | null)?.port ?? null,
  };
}

/** A page of the player's edition, with their journal and suggestions within reach. */
const withTools = (html: string) => html.replace('</head>', '<link rel="stylesheet" href="/guest.css">\n</head>').replace(/<\/body>(?![\s\S]*<\/body>)/, '<script src="/guest.js"></script>\n</body>');
