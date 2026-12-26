/**
 * What is on the table: fights and planner boards, kept in the vault (.worldforge/table/*.json)
 * so every window shows the same thing.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import express, { type Express } from 'express';
import { HttpError, type Vault } from './vault';

const STATES = new Set(['fight', 'planner']);

export function mountTable(app: Express, vault: Vault): void {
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
  app.put('/api/table/:name', express.json({ limit: '2mb', type: () => true }), async (req, res) => {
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
}
