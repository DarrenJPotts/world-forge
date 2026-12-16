// Worldforge's API for the browser editor (npm run dev / npm run server).
import { loadConfig } from './config';
import { startServer } from './app';

const config = loadConfig();
startServer(config).then(
  ({ port }) => {
    console.log(`Worldforge API on http://127.0.0.1:${port}`);
    console.log(`Vault: ${config.vault}`);
  },
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
