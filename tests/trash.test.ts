import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Vault } from '../server/vault';

function makeVault() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-trash-'));
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  write('People/Ann.md', 'Ann lives in [[Thornhaven]].');
  write('People/Bran.md', 'Bran');
  write('Places/Thornhaven.md', 'A port. See [[Ann]].');
  write('Places/harbour.png', 'png');
  return { root, vault: new Vault(root, { watch: false }), write };
}

test('deleting a note moves it to .trash, out of the index, and restore brings it back', async () => {
  const { root, vault } = makeVault();
  try {
    const r = await vault.trash('People/Ann.md');
    assert.deepEqual(r, { path: 'People/Ann.md', trashed: '.trash/People/Ann.md', files: 1 });
    assert.ok(!fs.existsSync(path.join(root, 'People/Ann.md')));
    assert.equal(fs.readFileSync(path.join(root, '.trash/People/Ann.md'), 'utf8'), 'Ann lives in [[Thornhaven]].');
    assert.ok(!(await vault.index()).notes.some((n) => n.path === 'People/Ann.md'));
    // Links to it are left alone (they show as missing).
    assert.equal(fs.readFileSync(path.join(root, 'Places/Thornhaven.md'), 'utf8'), 'A port. See [[Ann]].');

    await vault.restore(r.trashed, r.path);
    assert.ok(fs.existsSync(path.join(root, 'People/Ann.md')));
    assert.ok(!fs.existsSync(path.join(root, '.trash/People')), 'empty trash folders are tidied');
    assert.ok((await vault.index()).notes.some((n) => n.path === 'People/Ann.md'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('deleting a folder takes everything inside, and a second delete of the same name is kept too', async () => {
  const { root, vault, write } = makeVault();
  try {
    const r = await vault.trash('Places');
    assert.equal(r.files, 2);
    assert.equal(r.trashed, '.trash/Places');
    assert.ok(!fs.existsSync(path.join(root, 'Places')));
    assert.ok(fs.existsSync(path.join(root, '.trash/Places/harbour.png')));

    write('Places/Thornhaven.md', 'A new port.');
    const again = await vault.trash('Places/Thornhaven.md');
    assert.equal(again.trashed, '.trash/Places/Thornhaven 2.md');
    assert.equal(fs.readFileSync(path.join(root, '.trash/Places/Thornhaven.md'), 'utf8'), 'A port. See [[Ann]].');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('trash and restore refuse paths they must not touch', async () => {
  const { root, vault } = makeVault();
  try {
    await assert.rejects(vault.trash('Nope.md'), /Not found/);
    await assert.rejects(vault.trash('../outside.md'), /outside the vault/);
    await assert.rejects(vault.trash('.trash/x.md'), /ignored folder/);
    await assert.rejects(vault.trash('.worldforge/visibility.json'), /settings/);
    await assert.rejects(vault.restore('People/Bran.md', 'People/Bran2.md'), /trash/);
    await assert.rejects(vault.restore('.trash/../People/Bran.md', 'X.md'), /trash/);
    const r = await vault.trash('People/Bran.md');
    fs.writeFileSync(path.join(root, 'People/Bran.md'), 'a new Bran');
    await assert.rejects(vault.restore(r.trashed, r.path), /already exists/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
