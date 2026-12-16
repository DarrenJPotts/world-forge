import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../server/app';
import { configForFolder, readConfigFile } from '../server/config';

test('a vault folder opened without a config gets sensible defaults', () => {
  const c = configForFolder('sample-vault', '/tmp/sites/sample-vault', 4319);
  assert.equal(c.vault, path.resolve('sample-vault'));
  assert.equal(c.port, 4319);
  assert.equal(c.site.title, 'sample-vault');
  assert.equal(c.site.outDir, path.resolve('/tmp/sites/sample-vault'));
  assert.deepEqual(c.site.publishFolders, []);
});

test('a config file is read relative to its folder, ignoring environment overrides', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-config-'));
  const file = path.join(dir, 'my.config.json');
  fs.writeFileSync(file, JSON.stringify({ vault: './vault', port: 5000, site: { title: 'Mine', outDir: './out', players: ['Ana'] } }));
  process.env.WORLDFORGE_VAULT = '/somewhere/else';
  try {
    const c = readConfigFile(file);
    assert.equal(c.vault, path.join(dir, 'vault'));
    assert.equal(c.site.outDir, path.join(dir, 'out'));
    assert.equal(c.site.title, 'Mine');
    assert.deepEqual(c.site.players, ['Ana']);
  } finally {
    delete process.env.WORLDFORGE_VAULT;
  }
});

test('the desktop server serves the editor and the API, and moves off a busy port', async () => {
  const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-dist-'));
  fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><title>Worldforge</title>');
  const config = configForFolder('sample-vault', path.join(staticDir, 'site'), 0);
  const first = await startServer(config, { staticDir, watch: false });
  const second = await startServer({ ...config, port: first.port }, { staticDir, watch: false, fallback: true });
  try {
    assert.notEqual(second.port, first.port);
    const base = `http://127.0.0.1:${first.port}`;
    assert.match(await (await fetch(`${base}/`)).text(), /<title>Worldforge/);
    assert.match(await (await fetch(`${base}/some/page`)).text(), /<title>Worldforge/);
    const info = (await (await fetch(`${base}/api/info`)).json()) as { name: string };
    assert.equal(info.name, 'sample-vault');
    assert.equal((await fetch(`${base}/api/nope`)).status, 404);
    await assert.rejects(startServer({ ...config, port: first.port }, { watch: false }), /EADDRINUSE/);
  } finally {
    first.close();
    second.close();
  }
});
