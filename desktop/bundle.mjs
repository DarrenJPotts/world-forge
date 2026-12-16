// Bundles the desktop app's main process (Electron + the Worldforge server) into one file.
import { build } from 'esbuild';

await build({
  entryPoints: ['desktop/main.ts'],
  outfile: 'desktop/build/main.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: 'linked',
  // Electron is provided at run time. better-sqlite3 is only the fallback for older Node:
  // Electron's Node has SQLite built in.
  external: ['electron', 'better-sqlite3'],
  logLevel: 'info',
});
