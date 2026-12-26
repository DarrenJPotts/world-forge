/**
 * Builds the player site from the command line: `npm run site:build`.
 *
 * Player editions: `npm run site:build -- --player Ilsa` (or `--players` for every player in
 * the config, plus the shared site) builds a copy into <outDir>-ilsa.
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config';
import { Vault } from '../server/vault';
import { slugify } from '../shared/markdown';
import { makeKit } from './kit.mjs';
import { buildSite, writeSite } from './site';

const config = loadConfig();

/** Which editions to build, from the command line. */
function editions(): (string | null)[] {
  const args = process.argv.slice(2);
  const named: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--player' && args[i + 1]) named.push(args[++i]);
    else if (args[i].startsWith('--player=')) named.push(args[i].slice(9));
  }
  if (args.includes('--players')) {
    if (!config.site.players.length) throw new Error('No players in the config: add "players": ["Name", …] under "site".');
    return [null, ...config.site.players];
  }
  return named.length ? named : [null];
}

async function main() {
  const vault = new Vault(config.vault, { watch: false, publish: config.site });
  const kit = await fsp.mkdtemp(path.join(os.tmpdir(), 'worldforge-kit-'));
  try {
    await makeKit(kit);
    for (const edition of editions()) {
      const outDir = edition ? `${config.site.outDir}-${slugify(edition) || 'player'}` : config.site.outDir;
      const site = await buildSite(vault, config.site, kit, edition);
      await writeSite(site, outDir, vault.root);
      console.log(`${edition ? `[${edition}] ` : ''}Published to ${outDir}: ${site.summary}`);
    }
  } finally {
    await fsp.rm(kit, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
