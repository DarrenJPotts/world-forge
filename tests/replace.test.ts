import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { replaceIn } from '../shared/replace';
import { Vault } from '../server/vault';

const go = (raw: string, find: string, replace: string, o = {}) => replaceIn(raw, { find, replace, ...o });

test('replacing keeps capitals unless told to match them', () => {
  assert.equal(go('The mill, a MILL and the Mill', 'mill', 'forge').text, 'The forge, a FORGE and the Forge');
  assert.equal(go('the mill, the Mill', 'mill', 'forge', { matchCase: true }).text, 'the forge, the Mill');
  assert.equal(go('Ilsa went', 'Ilsa', 'mira').text, 'mira went');
  assert.equal(go('cost $1 (x.y)', '(x.y)', '$&$1').text, 'cost $1 $&$1');
});

test('whole words, with accents and apostrophes', () => {
  const r = go('Orla, Orlan, Orlaé and Orla’s', 'Orla', 'Mira', { wholeWord: true });
  assert.deepEqual([r.text, r.count], ['Mira, Orlan, Orlaé and Mira’s', 2]);
});

test('links keep pointing where they did', () => {
  const raw = 'Orla met [[Orla]], [[People/Orla|old Orla]], [Orla](Orla.md) and ![[Orla.png|200]]';
  const r = go(raw, 'Orla', 'Mira');
  assert.equal(r.text, 'Mira met [[Orla]], [[People/Orla|old Mira]], [Mira](Orla.md) and ![[Orla.png|200]]');
  assert.deepEqual([r.count, r.kept], [3, 4]);
  assert.ok(!go(raw, 'Orla', 'Mira', { links: true }).text.includes('Orla'));
});

test('property names stay, and properties are never spoiled', () => {
  assert.equal(go('---\nleader: the leader\n---\nA leader\n', 'leader', 'boss').text, '---\nleader: the boss\n---\nA boss\n');
  const r = go('---\nsummary: A town\n---\nA town\n', 'town', 'city: large');
  assert.deepEqual([r.text, r.count, r.kept], ['---\nsummary: A town\n---\nA city: large\n', 1, 1]);
});

test('across a vault: looks first, skips what was edited since, and can be undone', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-replace-'));
  const file = (n: string) => path.join(root, n);
  for (const [n, t] of [['A.md', 'Harrow town'], ['B.md', 'Near Harrow'], ['C.md', 'Nothing'], ['D.md', '[[Harrow]]']]) fs.writeFileSync(file(n), t);
  const vault = new Vault(root, { watch: false });
  try {
    const o = { find: 'Harrow', replace: 'Marrow' };
    const hits = await vault.findReplace(o);
    assert.deepEqual(hits.map((h) => [h.path, h.count, h.kept]), [['A.md', 1, 0], ['B.md', 1, 0], ['D.md', 0, 1]]);
    assert.equal(fs.readFileSync(file('A.md'), 'utf8'), 'Harrow town');
    fs.writeFileSync(file('B.md'), 'Edited near Harrow');
    fs.utimesSync(file('B.md'), new Date(), new Date(Date.now() + 5000));
    assert.deepEqual(await vault.replaceAll(o, [...hits, { path: '../outside.md', mtime: 0 }]), { changed: ['A.md'], skipped: ['B.md', '../outside.md'] });
    assert.equal(fs.readFileSync(file('A.md'), 'utf8'), 'Marrow town');
    assert.equal(fs.readFileSync(file('B.md'), 'utf8'), 'Edited near Harrow');
    assert.deepEqual(await vault.undoReplace(), { changed: ['A.md'], skipped: [] });
    assert.equal(fs.readFileSync(file('A.md'), 'utf8'), 'Harrow town');
  } finally {
    vault.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
