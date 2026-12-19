// Quick updates for the desktop app. `npm run desktop:update` stages a new build (the bundled
// server and the built editor) in ~/.worldforge/app/<build>/ and points current.json at it.
// The app's small loader runs the newest build it can, so updates need a restart, not a reinstall.
// A build needs the same Electron major version as the installed app; a new Electron still
// means a full install, and the loader falls back to the built-in copy until then.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Same rule as the server's DATA_DIR (kept here so the loader stays tiny). */
const DATA_DIR = process.env.WORLDFORGE_HOME ? path.resolve(process.env.WORLDFORGE_HOME) : path.join(os.homedir(), '.worldforge');
export const UPDATES_DIR = path.join(DATA_DIR, 'app');

export interface StagedBuild {
  /** When it was built (ms): newer builds have bigger numbers. */
  build: number;
  /** The Electron major version it was built against. */
  electron: string;
  /** Its folder, holding main.cjs and dist/. */
  dir: string;
}

/** The staged build current.json points at, if it is complete. */
export function readStaged(updatesDir = UPDATES_DIR): StagedBuild | null {
  try {
    const cur = JSON.parse(fs.readFileSync(path.join(updatesDir, 'current.json'), 'utf8')) as { build?: unknown; electron?: unknown; folder?: unknown };
    if (typeof cur.build !== 'number' || typeof cur.electron !== 'string' || typeof cur.folder !== 'string') return null;
    // Only a plain folder name inside the updates folder.
    if (!/^[\w.-]+$/.test(cur.folder)) return null;
    const dir = path.join(updatesDir, cur.folder);
    if (!fs.existsSync(path.join(dir, 'main.cjs')) || !fs.existsSync(path.join(dir, 'dist', 'index.html'))) return null;
    return { build: cur.build, electron: cur.electron, dir };
  } catch {
    return null;
  }
}

/** Whether a staged build should run instead of a build numbered `than`, on this Electron. */
export function isNewer(staged: StagedBuild | null, than: number, electron = process.versions.electron ?? ''): staged is StagedBuild {
  return !!staged && staged.build > than && staged.electron === electron.split('.')[0];
}
