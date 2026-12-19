import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isNewer, readStaged } from '../desktop/updates';

function stage(dir: string, current: unknown, files = true) {
  fs.mkdirSync(dir, { recursive: true });
  if (files) {
    fs.mkdirSync(path.join(dir, '200', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(dir, '200', 'main.cjs'), '');
    fs.writeFileSync(path.join(dir, '200', 'dist', 'index.html'), '');
  }
  fs.writeFileSync(path.join(dir, 'current.json'), JSON.stringify(current));
}

test('a staged build is used only when it is complete, newer and for the same Electron', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-updates-'));
  try {
    assert.equal(readStaged(dir), null);
    stage(dir, { build: 200, electron: '41', folder: '200' });
    const staged = readStaged(dir);
    assert.deepEqual(staged, { build: 200, electron: '41', dir: path.join(dir, '200') });
    assert.equal(isNewer(staged, 100, '41.7.1'), true);
    assert.equal(isNewer(staged, 200, '41.7.1'), false); // the installer's own copy is as new
    assert.equal(isNewer(staged, 100, '42.0.0'), false); // built for another Electron
    // A folder outside the updates folder, or a half-copied build, is ignored.
    stage(dir, { build: 200, electron: '41', folder: '../200' }, false);
    assert.equal(readStaged(dir), null);
    fs.rmSync(path.join(dir, '200', 'dist', 'index.html'));
    stage(dir, { build: 200, electron: '41', folder: '200' }, false);
    assert.equal(readStaged(dir), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
