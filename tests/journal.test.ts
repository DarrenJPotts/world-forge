import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startServer } from '../server/app';
import { configForFolder } from '../server/config';
import { inlineRoll, journalData, journalFileName, journalId, pageLink } from '../shared/journal';

test('page ids are what Foundry accepts, and the same each time', () => {
  const ids = Array.from({ length: 2000 }, (_, i) => journalId(`Folder/Note ${i}.md`));
  assert.ok(ids.every((id) => /^[A-Za-z0-9]{16}$/.test(id)));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(journalId('A.md'), journalId('A.md'));
  assert.equal(pageLink('A.md', 'The {odd} one'), `@UUID[.${journalId('A.md')}]{The odd one}`);
});

test('dice become rolls Foundry can make', () => {
  assert.equal(inlineRoll('2D6 + 3'), '[[/r 2d6+3]]');
  assert.equal(inlineRoll('d20'), '[[/r 1d20]]');
  assert.equal(inlineRoll('d6-d4'), '[[/r 1d6-1d4]]');
  assert.equal(inlineRoll('d66'), null);
  assert.equal(inlineRoll('alert(1)'), null);
});

test('a journal has a page for each note, and picture pages for handouts', () => {
  const j = journalData('Letters', [{ key: 'A.md', name: 'A', html: '<p>Hi</p>' }, { key: 'B.md', name: 'B', image: 'data:image/webp;base64,AA==' }]);
  assert.deepEqual(j.pages.map((p) => [p.type, p.title.show, p.sort]), [['text', true, 100000], ['image', false, 200000]]);
  assert.equal((j.pages[1] as { src?: string }).src, 'data:image/webp;base64,AA==');
  assert.equal(journalFileName('Session 3: Café & Fire'), 'fvtt-JournalEntry-session-3-cafe-fire.json');
});

test('fights and boards are kept in the vault, and nothing else can be written that way', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'wf-table-'));
  const vault = path.join(dir, 'vault');
  await fsp.mkdir(vault);
  const server = await startServer(configForFolder(vault, path.join(dir, 'site'), 0), { watch: false });
  t.after(async () => {
    server.close();
    await fsp.rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.port}`;
  const put = (name: string, headers: Record<string, string> = { 'X-Worldforge': '1' }) => fetch(`${base}/api/table/${name}`, { method: 'PUT', headers, body: JSON.stringify({ value: { list: [] }, by: 'me' }) });
  assert.equal((await put('fight')).status, 204);
  assert.deepEqual(await (await fetch(`${base}/api/table/fight`)).json(), { list: [] });
  assert.equal((await put('fight', {})).status, 403);
  assert.equal((await put('..%2Fvisibility')).status, 404);
});
