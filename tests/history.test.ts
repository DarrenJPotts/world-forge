import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Vault } from '../server/vault';
import { History, thin } from '../server/history';
import { diffCount, diffLines } from '../shared/diff';

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-history-'));
  const root = path.join(base, 'vault');
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  write('People/Ann.md', 'one');
  write('Places/Marsh.md', 'See [[Ann]].');
  write('Places/map.png', 'picture');
  write('.worldforge/visibility.json', '{"hidden":[],"shown":[]}');
  const vault = new Vault(root, { watch: false });
  const history = new History(vault, path.join(base, 'history'));
  vault.keep = (rel, next, by) => history.keep(rel, next, by);
  return { base, root, vault, history, write, read: (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8') };
}

test('typing keeps where it started, not every save; other changes are always kept', async () => {
  const { base, vault, history, write } = setup();
  try {
    await vault.write('People/Ann.md', 'one t');
    await vault.write('People/Ann.md', 'one two');
    assert.equal((await history.versions('People/Ann.md')).length, 1);
    await vault.write('People/Ann.md', 'by the assistant', 'assistant');
    write('People/Ann.md', 'typed in another program');
    await vault.write('People/Ann.md', 'typed here again');
    const versions = await history.versions('People/Ann.md');
    const texts = await Promise.all(versions.map((v) => history.version('People/Ann.md', v.hash)));
    assert.deepEqual(texts, ['typed in another program', 'one two', 'one']);
    assert.equal(versions[1].before, 'assistant');
    await assert.rejects(history.version('People/Ann.md', 'f'.repeat(64)), /No such version/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('versions follow a renamed note, and notes whose links it changed keep one', async () => {
  const { base, vault, history } = setup();
  try {
    await vault.write('People/Ann.md', 'two');
    let moved: Promise<void> | undefined;
    vault.events.on('renamed', ({ renames }) => (moved = history.moved(renames)));
    await vault.rename('People/Ann.md', 'People/Anya.md');
    await moved;
    const [v] = await history.versions('People/Anya.md');
    assert.equal(await history.version('People/Anya.md', v.hash), 'one');
    const [m] = await history.versions('Places/Marsh.md');
    assert.equal(m.before, 'rename');
    assert.equal(await history.version('Places/Marsh.md', m.hash), 'See [[Ann]].');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a daily copy shows what changed since, and puts notes and pictures back', async () => {
  const { base, root, vault, history, read } = setup();
  try {
    const b = await history.backUp(Date.parse('2024-05-30T10:00'));
    assert.deepEqual([b.day, b.files, b.skipped], ['2024-05-30', 4, 0]);
    await history.daily(Date.parse('2024-05-30T18:00'));
    assert.equal((await history.backups()).length, 1);
    assert.deepEqual(await history.changes('2024-05-30'), []);
    await vault.write('People/Ann.md', 'ruined');
    fs.rmSync(path.join(root, 'Places/map.png'));
    fs.writeFileSync(path.join(root, 'New.md'), 'new');
    vault.changed();
    assert.deepEqual((await history.changes('2024-05-30')).map((c) => [c.path, c.state]).sort(), [['People/Ann.md', 'changed'], ['Places/map.png', 'gone']]);
    await history.restore('2024-05-30', ['People/Ann.md', 'Places/map.png']);
    assert.equal(read('People/Ann.md'), 'one');
    assert.equal(read('Places/map.png'), 'picture');
    assert.equal(read('New.md'), 'new');
    assert.ok((await history.versions('People/Ann.md')).length);
    await assert.rejects(history.restore('2024-05-30', ['../outside.md']), /Not in that copy/);
    await assert.rejects(history.changes('../../x'), /Not a day/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('old copies are cleared out, but what is still kept can be read', async () => {
  const { base, vault, history } = setup();
  try {
    const start = Date.parse('2024-01-01T12:00');
    for (let i = 0; i < 40; i++) {
      fs.writeFileSync(path.join(vault.root, 'People/Ann.md'), `day ${i}`);
      vault.changed();
      await history.backUp(start + i * 86_400_000);
    }
    const days = (await history.backups()).map((b) => b.day);
    assert.equal(days[0], '2024-02-09');
    assert.ok(days.length >= 17 && days.length <= 19, String(days.length));
    assert.equal(await history.backupText(days[days.length - 1], 'People/Ann.md'), `day ${(Date.parse(`${days[days.length - 1]}T12:00`) - start) / 86_400_000}`);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('versions older than a month are thinned to one a day', () => {
  const now = Date.parse('2024-06-30T12:00');
  const at = (s: string) => ({ at: Date.parse(s), kept: Date.parse(s) });
  assert.deepEqual(thin([at('2024-05-01T10:00'), at('2024-05-01T12:00'), at('2024-06-29T10:00'), at('2024-06-29T11:00')], now).length, 3);
});

test('a comparison picks out the words that changed and folds away the rest', () => {
  const before = ['a', 'b', 'c', 'd', 'The old mill stands by the river.', 'e'].join('\n');
  const rows = diffLines(before, before.replace('old', 'burnt'), 1);
  assert.deepEqual(rows.map((r) => (r.kind === 'gap' ? r.lines : r.kind)), [3, 'same', 'removed', 'added', 'same']);
  const added = rows[3];
  assert.ok(added.kind === 'added' && added.parts.some((p) => p.changed && p.text === 'burnt'));
  assert.deepEqual(diffCount(before, before.replace('old', 'burnt')), { added: 1, removed: 1 });
  assert.deepEqual(diffLines('x\r\ny', 'x\ny').filter((r) => r.kind !== 'gap' && r.kind !== 'same'), []);
});
