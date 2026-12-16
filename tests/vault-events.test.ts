import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Vault, watchedChange } from '../server/vault';

test('changes inside ignored folders are not reported', () => {
  assert.equal(watchedChange('People/Ann.md'), true);
  assert.equal(watchedChange('.worldforge/visibility.json'), true);
  assert.equal(watchedChange('.obsidian/workspace.json'), false);
  assert.equal(watchedChange('Sub\\.git\\index'), false);
  assert.equal(watchedChange(''), false);
});

test('the vault reports files changed by other programs, once per burst', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-events-'));
  fs.mkdirSync(path.join(root, 'People'));
  fs.mkdirSync(path.join(root, '.obsidian'));
  fs.writeFileSync(path.join(root, 'People', 'Ann.md'), 'Ann');
  const vault = new Vault(root);
  const events: string[][] = [];
  vault.events.on('change', (paths: string[]) => events.push(paths));
  try {
    await new Promise((r) => setTimeout(r, 100));
    fs.writeFileSync(path.join(root, '.obsidian', 'workspace.json'), '{}');
    fs.writeFileSync(path.join(root, 'People', 'Ann.md'), 'Ann, a smuggler.');
    fs.appendFileSync(path.join(root, 'People', 'Ann.md'), ' From Thornhaven.');
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(events.length, 1, `one event for the burst, got ${JSON.stringify(events)}`);
    // Windows also reports the folder whose contents changed.
    assert.ok(events[0].includes('People/Ann.md'));
    assert.ok(!events[0].some((p) => p.startsWith('.obsidian')));
  } finally {
    vault.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
