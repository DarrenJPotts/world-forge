/** The Foundry module against the real server, with a stand-in for Foundry around it. */
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startServer } from '../server/app';
import { configForFolder } from '../server/config';
import type { FoundryStatus } from '../shared/foundry';

const until = async <T>(f: () => Promise<T | false | null | undefined>): Promise<T> => {
  for (let i = 0; i < 100; i++) {
    const v = await f();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Gave up waiting');
};

test('the module pairs with the key, reports the game and carries out commands', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'wf-link-'));
  const vault = path.join(dir, 'vault');
  await fsp.mkdir(vault);
  const server = await startServer({ ...configForFolder(vault, path.join(dir, 'site'), 0) }, { watch: false, dataDir: path.join(dir, 'home') });
  t.after(async () => {
    server.close();
    await fsp.rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.port}`;
  const status = (): Promise<FoundryStatus> => fetch(`${base}/api/foundry`).then((r) => r.json());
  const send = (body: unknown) => fetch(`${base}/api/foundry/send`, { method: 'POST', headers: { 'X-Worldforge': '1' }, body: JSON.stringify(body) });

  // Shut to anyone without the key, and to other sites without the editor's header.
  const { key } = await status();
  assert.ok(key && key.length >= 20);
  assert.equal((await fetch(`${base}/api/foundry-link/state`, { method: 'POST', headers: { 'X-Worldforge-Key': 'guess' }, body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/api/foundry/send`, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}/api/foundry`)).headers.get('access-control-allow-origin'), null);
  assert.equal((await send({ do: 'set', uuid: 'x', hp: 1 })).status, 409);
  const pre = await fetch(`${base}/api/foundry-link/next`, { method: 'OPTIONS', headers: { Origin: 'http://localhost:30000' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-private-network'), 'true');

  // Foundry, as much of it as the module touches.
  const hooks: Record<string, ((...a: unknown[]) => void)[]> = {};
  const on = (name: string, f: () => void) => void (hooks[name] ??= []).push(f);
  const fire = (name: string, ...args: unknown[]) => hooks[name]?.forEach((f) => f(...args));
  const actor = {
    type: 'character', uuid: 'Actor.ada', name: 'Ada Moss', img: 'worlds/w/ada.png', documentName: 'Actor', ownership: { p1: 3 }, items: [], appliedEffects: [],
    system: { hitPoints: { value: 12, max: 14 }, willPoints: { value: 9, max: 11 }, conditions: { str: { value: true }, agl: { value: false } } },
    async update(change: Record<string, number>) {
      for (const [k, v] of Object.entries(change)) if (k === 'system.hitPoints.value') this.system.hitPoints.value = v;
      fire('updateActor', this);
    },
  };
  const journals: { name: string; flags: Record<string, { key: string }>; pages: { text: { content: string } }[]; ownership: { default: number } }[] = [];
  const settings: Record<string, string> = { address: base, key: key! };
  const gm = { id: 'gm', isGM: true };
  const g = globalThis as Record<string, unknown>;
  const collection = <T,>(list: T[]) => list;
  Object.assign(g, {
    Hooks: { on, once: on },
    CONST: { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3, OBSERVER: 2 }, JOURNAL_ENTRY_PAGE_FORMATS: { HTML: 1 } },
    ui: { notifications: { info() {}, warn() {} } },
    canvas: { scene: { name: 'The Marsh' } },
    location: { origin: 'http://localhost:30000' },
    fromUuid: async (u: string) => (u === actor.uuid ? actor : null),
    foundry: { utils: { getRoute: (p: string) => `/${p}`, hasProperty: (o: Record<string, unknown>, p: string) => p.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o) !== undefined } },
    getDocumentClass: (name: string) => ({
      create: async (d: never) => {
        if (name === 'JournalEntry') journals.push(d);
        return { ...(d as object), id: 'new' };
      },
    }),
    game: {
      user: gm, users: Object.assign([gm, { id: 'p1', name: 'Sam', isGM: false, character: actor }], { activeGM: gm }),
      settings: { register() {}, get: (_: string, k: string) => settings[k] },
      world: { id: 'w', title: 'Test World' }, system: { id: 'dragonbane' }, combat: null,
      actors: collection([actor]), journal: collection([]), folders: collection([]), i18n: { localize: (k: string) => ({ 'DoD.conditions.str': 'Exhausted' })[k] ?? k },
    },
  });
  await import(new URL('../foundry/worldforge-link/link.mjs', import.meta.url).href);
  fire('init');
  fire('ready');

  const s = await until(async () => (await status().then((x) => x.connected && x.game && x)) || null);
  assert.equal(s.game!.world, 'Test World');
  assert.deepEqual(s.game!.party.map((a) => [a.name, a.player, a.hp, a.max, a.wp, a.conditions, a.img]), [['Ada Moss', 'Sam', 12, 14, 9, ['Exhausted'], 'http://localhost:30000/worlds/w/ada.png']]);

  // Hit points go in, and the change comes back out.
  assert.equal((await send({ do: 'set', uuid: 'Actor.ada', hp: 7 })).status, 200);
  await until(async () => (await status()).game!.party[0].hp === 7);

  // A recap lands in the journal, where players can read it.
  assert.equal((await send({ do: 'journal', key: 'recap:1', name: 'Session 1', html: '<p>It began.</p>', show: false })).status, 200);
  assert.deepEqual([journals[0].name, journals[0].pages[0].text.content, journals[0].flags['worldforge-link'].key, journals[0].ownership.default], ['Session 1', '<p>It began.</p>', 'recap:1', 2]);

  // What goes wrong in Foundry is told to the game master.
  const bad = await send({ do: 'dance' });
  assert.equal(bad.status, 502);
  assert.match(await bad.text(), /Update it/);

  // From here the module's own waiting must not keep the test running.
  const wait = setTimeout;
  g.setTimeout = (f: () => void, ms: number) => wait(f, ms).unref();
  // A new key shuts the old one out.
  await fetch(`${base}/api/foundry/new-key`, { method: 'POST', headers: { 'X-Worldforge': '1' } });
  assert.equal((await fetch(`${base}/api/foundry-link/state`, { method: 'POST', headers: { 'X-Worldforge-Key': key! }, body: '{}' })).status, 401);

  // Fights and boards are kept in the vault; nothing else can be written this way.
  const put = (name: string) => fetch(`${base}/api/table/${name}`, { method: 'PUT', headers: { 'X-Worldforge': '1' }, body: JSON.stringify({ value: { list: [] }, by: 'me' }) });
  assert.equal((await put('fight')).status, 204);
  assert.deepEqual(await (await fetch(`${base}/api/table/fight`)).json(), { list: [] });
  assert.equal((await put('..%2Fvisibility')).status, 404);
});
