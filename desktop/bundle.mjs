// Bundles the desktop app's main process (Electron + the Worldforge server) and its small
// loader (which picks the newest build: see desktop/updates.ts). Every build is numbered with
// its build time, written to desktop/build/build.json for `npm run desktop:update`.
import { build } from 'esbuild';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { makeKit } from '../publish/kit.mjs';

const require = createRequire(import.meta.url);
const info = { build: Date.now(), electron: require('electron/package.json').version.split('.')[0] };

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  // Electron is provided at run time. better-sqlite3 is only the fallback for older Node:
  // Electron's Node has SQLite built in.
  external: ['electron', 'better-sqlite3'],
  define: { __WF_BUILD__: String(info.build) },
  logLevel: 'info',
};

await build({ ...common, entryPoints: ['desktop/main.ts'], outfile: 'desktop/build/main.cjs', sourcemap: 'linked' });
await build({ ...common, entryPoints: ['desktop/loader.ts'], outfile: 'desktop/build/loader.cjs' });
// Beside the editor, so a quick update carries the window icon too.
fs.copyFileSync('desktop/resources/icon.ico', 'dist/worldforge.ico');
// What the player site needs, for the app's Publish page.
await makeKit('dist/site-kit');
fs.writeFileSync('desktop/build/build.json', JSON.stringify(info) + '\n');
