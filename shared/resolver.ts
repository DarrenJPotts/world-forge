/**
 * Resolves wikilink targets the way Obsidian does: by vault path, then by
 * file name anywhere in the vault (shortest path wins), then by title/alias.
 *
 * Paths are matched forgivingly, because vaults get moved and nested:
 * - "Old Vault/05 - Locations/Marrowgate" still finds "05 - Locations/Marrowgate.md"
 * - "Side Characters/Nessa" finds "04 - NPCs/Side Characters/Nessa.md"
 */
export interface ResolvableNote {
  path: string;
  title: string;
  aliases: string[];
}

export interface Resolver {
  note(target: string): string | null;
  file(target: string): string | null;
}

const norm = (s: string) => s.trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
const stripMd = (s: string) => s.replace(/\.md$/i, '');
export const basename = (p: string) => p.slice(p.replace(/\\/g, '/').lastIndexOf('/') + 1);

function lookupPath(map: Map<string, string>, keys: string[], k: string): string | undefined {
  const exact = map.get(k);
  if (exact || !k.includes('/')) return exact;
  // Extra leading folders (e.g. a link written in a parent vault): drop them one at a time.
  let rest = k;
  for (let i = rest.indexOf('/'); i >= 0; i = rest.indexOf('/')) {
    rest = rest.slice(i + 1);
    const hit = map.get(rest);
    if (hit) return hit;
  }
  // Missing leading folders: match the end of a path (keys are shortest first).
  const suffix = '/' + k;
  const key = keys.find((p) => p.endsWith(suffix));
  return key ? map.get(key) : undefined;
}

export function createResolver(notes: ResolvableNote[], files: string[]): Resolver {
  const byPath = new Map<string, string>();
  const byName = new Map<string, string>();
  const byAlias = new Map<string, string>();

  const sorted = [...notes].sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path));
  for (const n of sorted) {
    const key = norm(stripMd(n.path));
    byPath.set(key, n.path);
    const name = basename(key);
    if (!byName.has(name)) byName.set(name, n.path);
    for (const a of [n.title, ...n.aliases]) {
      const k = norm(a);
      if (k && !byAlias.has(k)) byAlias.set(k, n.path);
    }
  }
  const pathKeys = [...byPath.keys()];

  const fileByPath = new Map<string, string>();
  const fileByName = new Map<string, string>();
  for (const f of [...files].sort((a, b) => a.length - b.length)) {
    const key = norm(f);
    fileByPath.set(key, f);
    const name = basename(key);
    if (!fileByName.has(name)) fileByName.set(name, f);
  }
  const fileKeys = [...fileByPath.keys()];

  return {
    note(target) {
      const k = norm(stripMd(target));
      if (!k) return null;
      return lookupPath(byPath, pathKeys, k) ?? byName.get(basename(k)) ?? byAlias.get(k) ?? null;
    },
    file(target) {
      const k = norm(target);
      if (!k) return null;
      return lookupPath(fileByPath, fileKeys, k) ?? fileByName.get(basename(k)) ?? null;
    },
  };
}
