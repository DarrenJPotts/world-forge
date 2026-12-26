// Worldforge's API for the browser editor (npm run dev / npm run server).
import { loadConfig } from './config';
import { startServer } from './app';
import { DATA_DIR } from './assistant-providers';
import { makeKit } from '../publish/kit.mjs';
import path from 'node:path';

const config = loadConfig();
// The player site's styles and scripts, made afresh once each time the server starts.
let kit: Promise<string> | null = null;
const siteKit = () => (kit ??= makeKit(path.join(DATA_DIR, 'site-kit')));
startServer(config, { siteKit }).then(
  ({ port }) => {
    console.log(`Worldforge API on http://127.0.0.1:${port}`);
    console.log(`Vault: ${config.vault}`);
  },
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
