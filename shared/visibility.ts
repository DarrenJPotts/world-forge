/**
 * Player visibility for folders and notes.
 *
 * The eye toggles in the editor store overrides in the vault, in
 * `.worldforge/visibility.json` (Obsidian ignores dot-folders):
 *
 *   { "hidden": ["04 - NPCs/The Order/BBEG"], "shown": ["Maps/World.md"] }
 *
 * The most specific rule wins:
 *   1. `gm: true` notes, drawings and templates are never shown (checked elsewhere).
 *   2. The note's own toggle.
 *   3. The nearest folder toggle: hidden hides everything inside; shown works
 *      like a publish folder (notes inside are shown unless `publish: false`).
 *   4. The site config: excludeFolders, then `publish:` / home / publishFolders.
 */

export type Override = 'hidden' | 'shown';

export interface VisibilityFile {
  hidden: string[];
  shown: string[];
}

export interface VisibilityRules {
  /** Lower-cased vault paths (folders without a trailing slash) → override. */
  overrides: Record<string, Override>;
  /** Lower-cased folder prefixes ending in "/". */
  publishPrefixes: string[];
  excludePrefixes: string[];
}

/** What the editor needs to draw folder states (sent with the index). */
export interface VisibilityInfo {
  hidden: string[];
  shown: string[];
  publishFolders: string[];
  excludeFolders: string[];
}

const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');

export const folderPrefixes = (folders: string[] = []) => folders.map((f) => norm(f).toLowerCase()).filter(Boolean).map((f) => f + '/');

export function rulesFrom(info: VisibilityInfo): VisibilityRules {
  const overrides: Record<string, Override> = {};
  for (const p of info.hidden) overrides[norm(p).toLowerCase()] = 'hidden';
  for (const p of info.shown) overrides[norm(p).toLowerCase()] = 'shown';
  return { overrides, publishPrefixes: folderPrefixes(info.publishFolders), excludePrefixes: folderPrefixes(info.excludeFolders) };
}

/** The nearest folder override above `path` (not counting `path` itself). */
function inherited(path: string, rules: VisibilityRules): { state: Override; from: string } | null {
  const parts = norm(path).toLowerCase().split('/');
  for (let i = parts.length - 1; i > 0; i--) {
    const folder = parts.slice(0, i).join('/');
    const o = rules.overrides[folder];
    if (o) return { state: o, from: folder };
  }
  return null;
}

export interface NoteFlags {
  /** `publish:` from frontmatter: true, false, or not set. */
  publish: boolean | null;
  home: boolean;
}

/** Whether players see a note. Set `ignoreOwn` to get what it would be without its own toggle. */
export function noteVisible(path: string, flags: NoteFlags, rules: VisibilityRules, ignoreOwn = false): boolean {
  const lower = norm(path).toLowerCase();
  const own = ignoreOwn ? undefined : rules.overrides[lower];
  if (own) return own === 'shown';
  const up = inherited(lower, rules);
  if (up) return up.state === 'shown' && (flags.home || flags.publish !== false);
  if (rules.excludePrefixes.some((p) => lower.startsWith(p))) return false;
  return flags.publish === true || flags.home || (flags.publish !== false && rules.publishPrefixes.some((p) => lower.startsWith(p)));
}

/**
 * A folder's state: 'shown' (its notes are published unless they opt out),
 * 'hidden' (nothing inside is published) or 'default' (only notes marked
 * `publish: true` are published).
 */
export type FolderState = 'shown' | 'hidden' | 'default';

export function folderState(path: string, rules: VisibilityRules, ignoreOwn = false): { state: FolderState; own: boolean; from: string | null } {
  const lower = norm(path).toLowerCase();
  const own = ignoreOwn ? undefined : rules.overrides[lower];
  if (own) return { state: own, own: true, from: lower };
  const up = inherited(lower, rules);
  if (up) return { state: up.state, own: false, from: up.from };
  const prefix = lower + '/';
  const ex = rules.excludePrefixes.find((p) => prefix.startsWith(p));
  if (ex) return { state: 'hidden', own: false, from: 'config' };
  const pub = rules.publishPrefixes.find((p) => prefix.startsWith(p));
  if (pub) return { state: 'shown', own: false, from: 'config' };
  return { state: 'default', own: false, from: null };
}

/**
 * Applies a toggle. `state: null` clears it. An override equal to what the
 * folder or note would get anyway is dropped, so the file stays small.
 */
export function setOverride(file: VisibilityFile, path: string, state: Override | null, inheritedState: FolderState): VisibilityFile {
  const p = norm(path);
  const key = p.toLowerCase();
  const keep = (list: string[]) => list.filter((x) => norm(x).toLowerCase() !== key);
  const next: VisibilityFile = { hidden: keep(file.hidden), shown: keep(file.shown) };
  if (state && state !== inheritedState) (state === 'shown' ? next.shown : next.hidden).push(p);
  next.hidden.sort((a, b) => a.localeCompare(b));
  next.shown.sort((a, b) => a.localeCompare(b));
  return next;
}
