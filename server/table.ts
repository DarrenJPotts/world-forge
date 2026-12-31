/**
 * What is on the table: fights, planner boards, the session's jottings, pinned notes and which game's rules to use, kept in the vault (.worldforge/table/*.json)
 * so every window shows the same thing.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import express, { type Express } from 'express';
import { systemOf, type SystemId } from '../shared/rules';
import { HttpError, type Vault } from './vault';

const STATES = new Set(['fight', 'planner', 'pins', 'session', 'screen', 'known', 'guide', 'suggestions', 'rules', 'journeys']);

/** Notes keep their place on boards, in fights and among the pins when they are renamed or moved. */
export function renameIn(value: unknown, renames: Map<string, string>, from: string, to: string): unknown {
  if (typeof value === 'string') return renames.get(value) ?? (value === from ? to : value.startsWith(`${from}/`) ? to + value.slice(from.length) : value);
  if (Array.isArray(value)) return value.map((v) => renameIn(v, renames, from, to));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'text' || k === 'name' ? v : renameIn(v, renames, from, to)]));
  return value;
}

/** Which game's rules the vault goes by, as chosen on the Rules page. */
export async function vaultSystem(vault: Vault): Promise<SystemId> {
  const raw = await fsp.readFile(path.join(vault.root, '.worldforge', 'table', 'rules.json'), 'utf8').catch(() => 'null');
  try {
    return systemOf((JSON.parse(raw) as { system?: unknown } | null)?.system);
  } catch {
    return systemOf(null);
  }
}

export function mountTable(app: Express, vault: Vault) {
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
  const inTurn = <T>(name: string, work: () => Promise<T>): Promise<T> => {
    const job = (writing.get(name) ?? Promise.resolve()).catch(() => undefined).then(work);
    writing.set(name, job);
    return job;
  };
  const write = async (name: string, value: unknown) => {
    const file = fileOf(name);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(`${file}.tmp`, JSON.stringify(value, null, 1), 'utf8');
    await fsp.rename(`${file}.tmp`, file);
  };
  app.put('/api/table/:name', express.json({ limit: '2mb', type: () => true }), async (req, res) => {
    const name = String(req.params.name);
    fileOf(name);
    // Players add to these while the GM reads them, so they are only changed one at a time (guests.ts).
    if (name === 'suggestions') throw new HttpError(405, 'Suggestions are changed one by one');
    const { value, by } = (req.body ?? {}) as { value?: unknown; by?: unknown };
    if (!value || typeof value !== 'object') throw new HttpError(400, 'Expected { value, by }');
    await inTurn(name, () => write(name, value));
    vault.events.emit('table', { name, value, by: typeof by === 'string' ? by : '' });
    res.status(204).end();
  });

  vault.events.on('renamed', ({ renames, from, to }: { renames: Map<string, string>; from: string; to: string }) => {
    // The choice of rules is a word of ours, not a note's.
    for (const name of STATES) if (name !== 'rules')
      void inTurn(name, async () => {
        const raw = await fsp.readFile(fileOf(name), 'utf8').catch(() => null);
        if (!raw) return;
        const value = renameIn(JSON.parse(raw), renames, from, to);
        if (JSON.stringify(value) === JSON.stringify(JSON.parse(raw))) return;
        await write(name, value);
        vault.events.emit('table', { name, value, by: '' });
      }).catch(() => undefined);
  });

  const read = async (name: string): Promise<unknown> => JSON.parse(await fsp.readFile(fileOf(name), 'utf8').catch(() => 'null'));
  return {
    read,
    /** Changes one of them from here, in turn with everyone else. */
    update: (name: string, change: (old: unknown) => object) =>
      inTurn(name, async () => {
        const value = change(await read(name));
        await write(name, value);
        vault.events.emit('table', { name, value, by: '' });
      }),
  };
}
