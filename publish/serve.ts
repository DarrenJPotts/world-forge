import express from 'express';
import fs from 'node:fs';
import { loadConfig } from '../server/config';

const { site } = loadConfig();
if (!fs.existsSync(site.outDir)) {
  console.error(`No site at ${site.outDir}. Run "npm run site:build" first.`);
  process.exit(1);
}

const port = Number(process.env.SITE_PORT || 4318);
express()
  .use(express.static(site.outDir, { extensions: ['html'], dotfiles: 'ignore' }))
  .listen(port, '127.0.0.1', () => console.log(`Player site preview: http://127.0.0.1:${port}`));
