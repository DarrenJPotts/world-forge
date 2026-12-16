/**
 * Renaming and moving notes, attachments and folders without breaking links,
 * the way Obsidian does. Pure functions; server/vault.ts does the file work.
 */
import { parseLinkInner } from './markdown';
import { basename, type Resolver } from './resolver';

const lower = (s: string) => s.toLowerCase();
const stripMd = (s: string) => s.replace(/\.md$/i, '');
const FENCE_RE = /^\s*(```+|~~~+)/;

/** Old path → new path for every file affected by renaming `from` to `to` (a file or a folder). */
export function planRename(files: string[], from: string, to: string): Map<string, string> {
  const map = new Map<string, string>();
  const f = from.replace(/\/+$/, '');
  const t = to.replace(/\/+$/, '');
  for (const file of files) {
    if (file === f) map.set(file, t);
    else if (lower(file).startsWith(lower(f) + '/')) map.set(file, t + file.slice(f.length));
  }
  return map;
}

/**
 * The text a link should use to reach `newPath`, keeping the style of the old link:
 * - a bare name stays a bare name (if that name stays unique), otherwise becomes a path;
 * - a path link gets the new path, keeping any extra leading folders it had
 *   (links written from a parent vault, like "My Vault/People/Ann");
 * - a ".md" or file extension is kept if it was written.
 */
export function newLinkTarget(oldTarget: string, oldPath: string, newPath: string, nameCount: (name: string) => number): string {
  const isNote = /\.md$/i.test(newPath);
  const hadExt = isNote ? /\.md$/i.test(oldTarget) : true;
  const fmt = (p: string) => (isNote && !hadExt ? stripMd(p) : p);
  const oldT = oldTarget.trim().replace(/\\/g, '/');
  if (!oldT.includes('/')) {
    const name = basename(newPath);
    const key = lower(isNote ? stripMd(name) : name);
    if (nameCount(key) <= 1) return fmt(name);
    return fmt(newPath);
  }
  const oldFull = lower(fmt(oldPath));
  const t = lower(oldT);
  if (t.endsWith(oldFull) && (t.length === oldFull.length || t[t.length - oldFull.length - 1] === '/')) {
    return oldT.slice(0, oldT.length - oldFull.length) + fmt(newPath);
  }
  return fmt(newPath);
}

/**
 * Rewrites every [[wikilink]] and ![[embed]] in `raw` (frontmatter included,
 * code excluded) that resolves to a renamed file. Returns the new text and the
 * number of links changed.
 */
export function rewriteLinks(
  raw: string,
  resolver: Resolver,
  renames: Map<string, string>,
  nameCount: (name: string) => number,
): { text: string; changed: number } {
  let changed = 0;
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  let fence: string | null = null;
  const lines = raw.split(/\r?\n/).map((line) => {
    const f = FENCE_RE.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
      return line;
    }
    if (f) {
      fence = f[1];
      return line;
    }
    // Leave `inline code` alone: split on backtick spans and only touch the rest.
    return line
      .split(/(`[^`]*`)/)
      .map((part) =>
        part.startsWith('`')
          ? part
          : part.replace(/(!?)\[\[([^[\]\n]+?)\]\]/g, (whole, bang: string, inner: string) => {
              const { target, label } = parseLinkInner(inner);
              if (!target) return whole;
              const hit = resolver.note(target) ?? resolver.file(target);
              const next = hit ? renames.get(hit) : undefined;
              if (!hit || !next) return whole;
              const newTarget = newLinkTarget(target, hit, next, nameCount);
              if (newTarget === target) return whole;
              changed++;
              // Replace only the target part, keeping #heading, |label and escaped pipes (in tables).
              const idx = inner.indexOf(target);
              // A link without a label shows its target, so a renamed note would change the
              // wording of the sentence; keep the old wording as the label instead.
              const shown = (t: string) => basename(stripMd(t)).toLowerCase();
              const pipe = /^\s*\|/.test(line) ? '\\|' : '|';
              const keep = !bang && !label && /\.md$/i.test(next) && shown(target) !== shown(newTarget) ? `${pipe}${basename(stripMd(target))}` : '';
              return `${bang}[[${inner.slice(0, idx)}${newTarget}${inner.slice(idx + target.length)}${keep}]]`;
            }),
      )
      .join('');
  });
  return { text: lines.join(eol), changed };
}

/** Counts of lower-cased note names (without .md) and file names after the rename. */
export function nameCounter(files: string[], renames: Map<string, string>): (name: string) => number {
  const counts = new Map<string, number>();
  for (const f of files) {
    const p = renames.get(f) ?? f;
    const name = lower(basename(p));
    const key = name.endsWith('.md') ? name.slice(0, -3) : name;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return (name) => counts.get(name) ?? 0;
}

/** Applies renames to a list of vault paths (e.g. visibility overrides), case-insensitively by prefix. */
export function renamePaths(paths: string[], from: string, to: string): string[] {
  const f = lower(from.replace(/\/+$/, ''));
  return paths.map((p) => {
    const l = lower(p);
    if (l === f) return to;
    if (l.startsWith(f + '/')) return to + p.slice(f.length);
    return p;
  });
}
