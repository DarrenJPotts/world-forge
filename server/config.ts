import fs from 'node:fs';
import path from 'node:path';

export interface SiteConfig {
  title: string;
  outDir: string;
  /** Vault-relative path of the note used as the site's front page. */
  home?: string;
  /** Notes in these folders are published unless they say `publish: false`. */
  publishFolders: string[];
  /** Notes in these folders are never published, whatever their frontmatter says. */
  excludeFolders: string[];
  /** Player names, for `:::secret for=Name`, `reveal_to` and one site edition per player. */
  players: string[];
  /** Encrypt the site with this password (better: the WORLDFORGE_SITE_PASSWORD environment variable). */
  password?: string;
  /** Let search engines index the site. Off by default: campaign sites are usually private. */
  indexable: boolean;
}

export interface WorldforgeConfig {
  vault: string;
  port: number;
  site: SiteConfig;
}

interface RawConfig {
  vault?: string;
  port?: number;
  site?: Partial<SiteConfig>;
}

/**
 * Reads worldforge.config.json from the working directory, or the file named by
 * WORLDFORGE_CONFIG. Relative paths are resolved from the config file's folder.
 * WORLDFORGE_VAULT, WORLDFORGE_PORT and WORLDFORGE_SITE_TITLE override it.
 */
export function loadConfig(): WorldforgeConfig {
  const file = path.resolve(process.env.WORLDFORGE_CONFIG || 'worldforge.config.json');
  const base = path.dirname(file);
  let raw: RawConfig = {};
  if (fs.existsSync(file)) raw = JSON.parse(fs.readFileSync(file, 'utf8')) as RawConfig;
  else if (process.env.WORLDFORGE_CONFIG) throw new Error(`Config file not found: ${file}`);

  const envVault = process.env.WORLDFORGE_VAULT;
  const vault = envVault ? path.resolve(envVault) : path.resolve(base, raw.vault || './sample-vault');
  const site = envVault ? {} : raw.site ?? {};
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

  return {
    vault,
    port: Number(process.env.WORLDFORGE_PORT || raw.port || 4317),
    site: {
      title: process.env.WORLDFORGE_SITE_TITLE || site.title || path.basename(vault),
      outDir: path.resolve(base, raw.site?.outDir || './site'),
      home: site.home,
      publishFolders: list(site.publishFolders),
      excludeFolders: list(site.excludeFolders),
      players: list(site.players),
      password: typeof site.password === 'string' && site.password ? site.password : undefined,
      indexable: site.indexable === true,
    },
  };
}
