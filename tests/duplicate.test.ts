import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Vault } from '../server/vault';
import { copyNote, copyPath } from '../shared/duplicate';

test('a copy goes beside the first, under a name nothing else has', () => {
  assert.equal(copyPath(['People/Ilsa Varn.md'], 'People/Ilsa Varn.md'), 'People/Ilsa Varn copy.md');
  // Names are what links go by, so one in another folder counts too, whatever its case.
  assert.equal(copyPath(['People/Ilsa.md', 'Old/ILSA COPY.md'], 'People/Ilsa.md'), 'People/Ilsa copy 2.md');
  assert.equal(copyPath(['Ilsa.md', 'Ilsa copy.md'], 'Ilsa copy.md'), 'Ilsa copy 2.md');
  assert.equal(copyPath([], 'Map.excalidraw.md'), 'Map copy.excalidraw.md');
  assert.equal(copyPath([], 'Mr. Harrow.md'), 'Mr. Harrow copy.md');
});

test('a copied note has its own title, and leaves the names links use to the first', () => {
  const raw = '---\r\n# Marrowgate\r\ntype: town\r\naliases: [The Gate]\r\nhome: true\r\n---\r\n# Marrowgate\r\n\r\nA town.\r\n# Marrowgate\r\n';
  assert.equal(copyNote(raw, 'Marrowgate.md', 'Marrowgate copy.md'), '---\r\n# Marrowgate\r\ntype: town\r\n---\r\n# Marrowgate copy\r\n\r\nA town.\r\n# Marrowgate\r\n');
  assert.equal(copyNote('---\ntitle: The Gate\n---\n# The Gate\n', 'Marrowgate copy.md', 'Marrowgate copy 2.md'), '---\ntitle: The Gate copy 2\n---\n# The Gate copy 2\n');
  // Nothing to change: not a character is.
  const plain = "---\ntype:   npc\ntags: [ a,b ]\n---\n# Another heading\n";
  assert.equal(copyNote(plain, 'Orla.md', 'Orla copy.md'), plain);
});

test('duplicating copies any one file, and what is hidden from players stays hidden', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-duplicate-'));
  const vault = new Vault(root, { watch: false });
  try {
    fs.mkdirSync(path.join(root, 'People'));
    fs.writeFileSync(path.join(root, 'People/Orla.md'), '---\npublish: true\n---\n# Orla\nSee [[Harrow]].');
    fs.writeFileSync(path.join(root, 'Harrow.md'), '---\npublish: true\n---\nKnows [[Orla]].');
    const bytes = Buffer.from([0, 255, 13, 10, 200]);
    fs.writeFileSync(path.join(root, 'Shield.png'), bytes);
    await vault.setVisibility('People/Orla.md', 'hidden');

    assert.deepEqual(await vault.duplicate('People/Orla.md'), { path: 'People/Orla copy.md' });
    assert.equal(fs.readFileSync(path.join(root, 'People/Orla copy.md'), 'utf8'), '---\npublish: true\n---\n# Orla copy\nSee [[Harrow]].');
    assert.equal(fs.readFileSync(path.join(root, 'Harrow.md'), 'utf8'), '---\npublish: true\n---\nKnows [[Orla]].');
    const { notes } = await vault.index();
    assert.equal(notes.find((n) => n.path === 'People/Orla copy.md')!.publish, false);
    assert.equal(notes.find((n) => n.path === 'Harrow.md')!.publish, true);

    await vault.duplicate('Shield.png');
    assert.deepEqual(fs.readFileSync(path.join(root, 'Shield copy.png')), bytes);
    assert.deepEqual(await vault.duplicate('People/Orla.md'), { path: 'People/Orla copy 2.md' });

    await assert.rejects(vault.duplicate('People'), /Not found/);
    await assert.rejects(vault.duplicate('Nobody.md'), /Not found/);
    await assert.rejects(vault.duplicate('../outside.md'));
  } finally {
    vault.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
