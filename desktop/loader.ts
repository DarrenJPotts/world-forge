// The desktop app's entry point. It runs the newest Worldforge build it has: one staged by
// `npm run desktop:update` in ~/.worldforge/app (see updates.ts), or the one built into the app.

import path from 'node:path';
import { isNewer, readStaged } from './updates';

declare const __WF_BUILD__: number;

export interface RunningApp {
  /** The folder holding this build's dist/ (the editor). */
  dir: string;
  /** This build's number. */
  build: number;
  /** True when running a staged update rather than the copy built into the app. */
  staged: boolean;
  /** A staged build that failed to load, so it is not offered again. */
  failed?: number;
}

// This file is <app>/desktop/build/loader.cjs; the built-in editor is <app>/dist.
const builtIn: RunningApp = { dir: path.resolve(__dirname, '..', '..'), build: __WF_BUILD__, staged: false };
const builtInMain = path.join(__dirname, 'main.cjs');
const g = globalThis as { __wfApp?: RunningApp };

const staged = readStaged();
if (isNewer(staged, builtIn.build)) {
  g.__wfApp = { dir: staged.dir, build: staged.build, staged: true };
  try {
    require(path.join(staged.dir, 'main.cjs'));
  } catch (e) {
    // A broken update must not stop the app from opening.
    console.error('Worldforge: the staged update failed to load, using the built-in copy.', e);
    g.__wfApp = { ...builtIn, failed: staged.build };
    require(builtInMain);
  }
} else {
  g.__wfApp = builtIn;
  require(builtInMain);
}
