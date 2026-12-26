/**
 * What is on the table: fights, planner boards, and the link to a running Foundry game.
 *
 * Fights and boards are kept in the vault (.worldforge/table/*.json), so every window shows the
 * same thing. The Foundry side is live only: the Worldforge Link module (foundry/worldforge-link)
 * runs in the game master's Foundry tab, tells us about the party and the fight, and carries out
 * what we send it. It proves itself with a key that is made here and pasted into the module once.
 */
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import express, { type Express, type Response } from 'express';
import type { FoundryCommand, FoundryGame, FoundryResult, FoundryStatus } from '../shared/foundry';
import { DATA_DIR } from './assistant-providers';
import { HttpError, type Vault } from './vault';

const STATES = new Set(['fight', 'planner']);
/** How long a request from the module waits for something to do. */
const WAIT = 20_000;
/** The module asks again right after each answer, so a longer silence means it is gone. */
const GONE = WAIT + 8_000;
const RESULT_WAIT = 45_000;

const jsonBody = (limit: string) => express.json({ limit, type: () => true });

export function mountTable(app: Express, vault: Vault, opts: { dataDir?: string } = {}): void {
  // ---- Fights and boards --------------------------------------------------
  const fileOf = (name: unknown) => {
    if (typeof name !== 'string' || !STATES.has(name)) throw new HttpError(404, 'No such table state');
    return path.join(vault.root, '.worldforge', 'table', `${name}.json`);
  };
  // One write at a time for each file, in the order they came.
  const writing = new Map<string, Promise<unknown>>();

  app.get('/api/table/:name', async (req, res) => {
    try {
      res.type('json').send(await fsp.readFile(fileOf(req.params.name), 'utf8'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      res.json(null);
    }
  });
  app.put('/api/table/:name', jsonBody('2mb'), async (req, res) => {
    const name = String(req.params.name);
    const file = fileOf(name);
    const { value, by } = (req.body ?? {}) as { value?: unknown; by?: unknown };
    if (!value || typeof value !== 'object') throw new HttpError(400, 'Expected { value, by }');
    const job = (writing.get(name) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(`${file}.tmp`, JSON.stringify(value, null, 1), 'utf8');
      await fsp.rename(`${file}.tmp`, file);
    });
    writing.set(name, job);
    await job;
    vault.events.emit('table', { name, value, by: typeof by === 'string' ? by : '' });
    res.status(204).end();
  });

  // ---- Foundry ------------------------------------------------------------
  const keyFile = path.join(opts.dataDir ?? DATA_DIR, 'foundry.json');
  let key: Promise<string> | null = null;
  const readKey = () =>
    (key ??= fsp
      .readFile(keyFile, 'utf8')
      .then((t) => (JSON.parse(t) as { key?: string }).key ?? '')
      .catch(() => '')
      .then(async (k) => (/^[\w-]{20,}$/.test(k) ? k : newKey())));
  const newKey = async () => {
    const k = crypto.randomBytes(24).toString('base64url');
    await fsp.mkdir(path.dirname(keyFile), { recursive: true });
    await fsp.writeFile(keyFile, JSON.stringify({ key: k }), 'utf8');
    return k;
  };

  let game: FoundryGame | null = null;
  let seen = 0;
  const queue: FoundryCommand[] = [];
  let waiting: { res: Response; timer: NodeJS.Timeout } | null = null;
  const results = new Map<string, { resolve: (r: FoundryResult) => void; timer: NodeJS.Timeout }>();

  const connected = () => Date.now() - seen < GONE;
  const status = async (): Promise<FoundryStatus> => ({ connected: connected(), key: await readKey(), game: connected() ? game : null });
  const announce = () => vault.events.emit('table', { name: 'foundry', value: { connected: connected(), game: connected() ? game : null }, by: '' });
  let was = false;
  const watch = setInterval(() => {
    if (connected() === was) return;
    was = connected();
    announce();
  }, 2000);
  watch.unref();

  const handOut = () => {
    if (!waiting || !queue.length) return;
    clearTimeout(waiting.timer);
    const { res } = waiting;
    waiting = null;
    res.json({ commands: queue.splice(0) });
  };

  // For the editor.
  app.get('/api/foundry', async (_req, res) => void res.json(await status()));
  app.post('/api/foundry/new-key', async (_req, res) => {
    key = newKey();
    await key;
    seen = 0;
    // The tab that is waiting used the old key.
    if (waiting) {
      clearTimeout(waiting.timer);
      waiting.res.json({ commands: [] });
      waiting = null;
    }
    res.json(await status());
  });
  /** Does something in Foundry, and answers with how it went. */
  app.post('/api/foundry/send', jsonBody('40mb'), async (req, res) => {
    const body = req.body as Partial<FoundryCommand> | null;
    if (!body || typeof body.do !== 'string') throw new HttpError(400, 'Expected a command');
    if (!connected()) throw new HttpError(409, 'Foundry isn’t connected. Open your world in Foundry as the game master, with the Worldforge Link module on.');
    const command = { ...body, id: crypto.randomUUID() } as FoundryCommand;
    const result = await new Promise<FoundryResult>((resolve) => {
      const timer = setTimeout(() => {
        results.delete(command.id);
        resolve({ id: command.id, error: 'Foundry took too long to answer.' });
      }, RESULT_WAIT);
      results.set(command.id, { resolve, timer });
      queue.push(command);
      handOut();
    });
    if (result.error) throw new HttpError(502, result.error);
    res.json(result);
  });

  // For the module. It runs on Foundry's own web address, so these answer other origins,
  // but only with the key.
  const link = express.Router();
  link.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', req.get('Origin') ?? '*');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Worldforge-Key');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      return void res.status(204).end();
    }
    readKey().then((k) => {
      const given = Buffer.from(req.get('X-Worldforge-Key') ?? '');
      const want = Buffer.from(k);
      if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return void res.status(401).send('Wrong key');
      next();
    }, next);
  });
  /** Waits for commands. */
  link.get('/next', (req, res) => {
    const back = !connected();
    seen = Date.now();
    // After being away, old commands are no longer wanted.
    if (back) queue.length = 0;
    // Only one tab carries out commands: the newest to ask.
    if (waiting) {
      clearTimeout(waiting.timer);
      waiting.res.json({ commands: [] });
    }
    const timer = setTimeout(() => {
      if (waiting?.res === res) waiting = null;
      res.json({ commands: [] });
    }, WAIT);
    waiting = { res, timer };
    req.on('close', () => {
      clearTimeout(timer);
      if (waiting?.res === res) waiting = null;
    });
    handOut();
  });
  link.post('/state', jsonBody('4mb'), (req, res) => {
    game = req.body as FoundryGame;
    seen = Date.now();
    was = true;
    announce();
    res.status(204).end();
  });
  link.post('/done', jsonBody('1mb'), (req, res) => {
    const result = req.body as FoundryResult;
    const w = results.get(result?.id);
    if (w) {
      clearTimeout(w.timer);
      results.delete(result.id);
      w.resolve(result);
    }
    res.status(204).end();
  });
  app.use(LINK_PATH, link);
}

/** The module's addresses, let through without the editor's own header (they need the key). */
export const LINK_PATH = '/api/foundry-link';
