/**
 * Vault health: broken links, empty notes, orphans, duplicate names and
 * unlinked mentions, plus the fix for an unlinked mention. Pure functions;
 * the server feeds them the notes' text.
 */
import { extractWikilinks, splitFrontmatter } from './markdown';
import { basename, type Resolver } from './resolver';

export interface HealthNote {
  path: string;
  title: string;
  aliases: string[];
  body: string;
  /** Hub notes (home, indexes) don't count as orphans or as empty. */
  hub?: boolean;
}

export interface HealthReport {
  stats: { notes: number; links: number; broken: number; empty: number; orphans: number; duplicates: number; mentions: number; brackets: number };
  broken: { target: string; from: string[] }[];
  empty: { path: string; words: number; inbound: number }[];
  orphans: string[];
  duplicates: { name: string; paths: string[] }[];
  /** "[Name]" written where a link was probably meant; `to` is the note of that name, if any. */
  brackets: { path: string; names: { text: string; to: string | null; context: string }[] }[];
  mentions: { path: string; title: string; total: number; notes: { path: string; phrase: string; context: string }[] }[];
}

const stripMd = (s: string) => s.replace(/\.md$/i, '');
const FENCE_RE = /^\s*(```+|~~~+)/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A note's own writing: without headings or %% comments %% (a fresh template's empty sections are not content). */
export function proseOf(body: string): string {
  return body.replace(/%%[\s\S]*?%%/g, ' ').replace(/^\s*#{1,6}\s.*$/gm, ' ');
}

/** Words of real content: no frontmatter, links count as one word each, markup ignored. */
export function wordCount(body: string): number {
  return body
    .replace(/!?\[\[[^\]]*\]\]/g, ' x ')
    .replace(/[#*_>`|~-]/g, ' ')
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/**
 * Splits a body into the parts where a plain mention could be linked: not in
 * code, frontmatter, headings, existing links, URLs or HTML tags.
 * Returns [text, linkable] pairs that join back into the original body.
 */
export function linkableSegments(body: string): [string, boolean][] {
  const out: [string, boolean][] = [];
  const lines = body.split(/(\r?\n)/);
  let fence: string | null = null;
  for (const part of lines) {
    if (part === '\n' || part === '\r\n') {
      out.push([part, false]);
      continue;
    }
    const f = FENCE_RE.exec(part);
    if (fence || f) {
      if (fence && f && f[1][0] === fence[0]) fence = null;
      else if (!fence && f) fence = f[1];
      out.push([part, false]);
      continue;
    }
    if (/^\s*#{1,6}\s/.test(part) || /^\s*:::/.test(part)) {
      out.push([part, false]);
      continue;
    }
    const re = /(!?\[\[[^\]]*\]\]|`[^`]*`|\[[^\]]*\]\([^)]*\)|https?:\/\/\S+|<[^>]+>|%%[^%]*%%)/g;
    let last = 0;
    for (const m of part.matchAll(re)) {
      if (m.index! > last) out.push([part.slice(last, m.index), true]);
      out.push([m[0], false]);
      last = m.index! + m[0].length;
    }
    if (last < part.length) out.push([part.slice(last), true]);
  }
  return out;
}

/** Text in single brackets that isn't a Markdown link, a task box, a footnote, a callout or a die roll. */
const BRACKET_RE = /(?<![\]\[!\\])\[([^\[\]\n!^][^\[\]\n]*)\](?![\[(:\]])/g;
const isName = (s: string) => /^\p{Lu}[\p{L}\p{N}\s'’.,&-]*\p{L}/u.test(s) && s.length <= 60;

function bracketNames(body: string): { text: string; context: string }[] {
  const out = new Map<string, string>();
  for (const line of linkableLines(body))
    for (const m of line.matchAll(BRACKET_RE)) {
      const text = m[1].trim();
      if (isName(text) && !out.has(text)) out.set(text, line.slice(Math.max(0, m.index! - 50), m.index! + m[0].length + 50).replace(/\0/g, ' ').replace(/\s+/g, ' ').trim());
    }
  return [...out].map(([text, context]) => ({ text, context }));
}

/** The body's lines, with what can't be linked blanked out. */
const linkableLines = (body: string) => linkableSegments(body).map(([t, ok]) => (ok || /^\r?\n$/.test(t) ? t : '\0'.repeat(t.length))).join('').split(/\r?\n/);

/** Turns every "[text]" in a note into a link to `target`. */
export function bracketToLink(raw: string, text: string, target: string): string {
  const fm = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw)?.[0] ?? '';
  let line = '';
  return (
    fm +
    linkableSegments(raw.slice(fm.length))
      .map(([t, ok]) => {
        if (/^\r?\n$/.test(t)) line = '';
        const pipe = /^\s*\|/.test(line + t) ? '\\|' : '|';
        line += t;
        if (!ok) return t;
        return t.replace(BRACKET_RE, (all, inner: string) => (inner.trim() !== text ? all : target.toLowerCase() === text.toLowerCase() ? `[[${text}]]` : `[[${target}${pipe}${text}]]`));
      })
      .join('')
  );
}

/** A matcher for a phrase as a whole word. Capitalised names match case-sensitively. */
function phraseRe(phrase: string, flags = ''): RegExp {
  const ci = phrase === phrase.toLowerCase() ? 'i' : '';
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(phrase)}(?![\\p{L}\\p{N}])`, 'u' + ci + flags);
}

/** Phrases that would make poor link suggestions on their own. */
function usablePhrase(p: string): boolean {
  const t = p.trim();
  return t.length >= 4 && /[\p{L}]/u.test(t) && !/^\d/.test(t) && /\p{Lu}/u.test(t[0]);
}

export function buildHealth(notes: HealthNote[], resolver: Resolver, opts: { ignoreMentions?: string[] } = {}): HealthReport {
  const inbound = new Map<string, Set<string>>(notes.map((n) => [n.path, new Set()]));
  const brokenMap = new Map<string, Set<string>>();
  const linkedFrom = new Map<string, Set<string>>();
  let links = 0;

  for (const n of notes) {
    const set = new Set<string>();
    for (const l of extractWikilinks(n.body)) {
      if (!l.target) continue;
      links++;
      const hit = resolver.note(l.target) ?? resolver.file(l.target);
      if (!hit) {
        // A link to a folder opens the folder's page.
        if (resolver.folder(l.target)) continue;
        const key = l.target.trim();
        if (!brokenMap.has(key)) brokenMap.set(key, new Set());
        brokenMap.get(key)!.add(n.path);
        continue;
      }
      if (hit !== n.path && inbound.has(hit)) inbound.get(hit)!.add(n.path);
      set.add(hit);
    }
    linkedFrom.set(n.path, set);
  }

  const broken = [...brokenMap]
    .map(([target, from]) => ({ target, from: [...from].sort() }))
    .sort((a, b) => b.from.length - a.from.length || a.target.localeCompare(b.target));

  const empty = notes
    .filter((n) => !n.hub)
    .map((n) => ({ path: n.path, words: wordCount(proseOf(splitFrontmatter(n.body).body)), inbound: inbound.get(n.path)!.size }))
    .filter((e) => e.words < 25)
    .sort((a, b) => b.inbound - a.inbound || a.words - b.words || a.path.localeCompare(b.path));

  const orphans = notes
    .filter((n) => !n.hub && inbound.get(n.path)!.size === 0)
    .map((n) => n.path)
    .sort();

  const byName = new Map<string, string[]>();
  for (const n of notes) {
    const name = stripMd(basename(n.path)).toLowerCase();
    byName.set(name, [...(byName.get(name) ?? []), n.path]);
  }
  const duplicates = [...byName]
    .filter(([, paths]) => paths.length > 1)
    .map(([, paths]) => ({ name: stripMd(basename(paths[0])), paths: paths.sort() }))
    .sort((a, b) => b.paths.length - a.paths.length || a.name.localeCompare(b.name));

  // Unlinked mentions: a note's title or alias in another note's plain text, where
  // that note never links to it. One suggestion per (note, target).
  const ignore = new Set((opts.ignoreMentions ?? []).map((s) => s.toLowerCase()));
  const phrases: { phrase: string; target: string }[] = [];
  for (const n of notes) {
    if (ignore.has(n.path.toLowerCase())) continue;
    for (const p of new Set([n.title, ...n.aliases])) if (usablePhrase(p)) phrases.push({ phrase: p, target: n.path });
  }
  phrases.sort((a, b) => b.phrase.length - a.phrase.length);
  const byTarget = new Map<string, { path: string; phrase: string; context: string }[]>();
  for (const n of notes) {
    const { body } = splitFrontmatter(n.body);
    const segs = linkableSegments(body);
    const plain = segs.map(([t, ok]) => (ok ? t : ' '.repeat(t.length))).join('');
    const already = linkedFrom.get(n.path)!;
    const found = new Set<string>();
    const taken: [number, number][] = [];
    for (const { phrase, target } of phrases) {
      if (target === n.path || already.has(target) || found.has(target)) continue;
      const m = phraseRe(phrase).exec(plain);
      if (!m) continue;
      const start = m.index;
      const end = start + m[0].length;
      // A longer name already claimed this text ("The Wold Pass" before "The Wold").
      if (taken.some(([a, b]) => start < b && end > a)) continue;
      taken.push([start, end]);
      found.add(target);
      const ctx = plain.slice(Math.max(0, start - 60), Math.min(plain.length, end + 60)).replace(/\s+/g, ' ').trim();
      if (!byTarget.has(target)) byTarget.set(target, []);
      byTarget.get(target)!.push({ path: n.path, phrase: m[0], context: ctx });
    }
  }
  const titleOf = new Map(notes.map((n) => [n.path, n.title]));
  const mentions = [...byTarget]
    .map(([path, list]) => ({ path, title: titleOf.get(path) ?? stripMd(basename(path)), total: list.length, notes: list.sort((a, b) => a.path.localeCompare(b.path)) }))
    .sort((a, b) => b.total - a.total || a.title.localeCompare(b.title));

  const brackets = notes
    .map((n) => ({ path: n.path, names: bracketNames(splitFrontmatter(n.body).body).map((b) => ({ ...b, to: resolver.note(b.text) })) }))
    .filter((b) => b.names.length)
    .sort((a, b) => b.names.length - a.names.length || a.path.localeCompare(b.path));

  return {
    stats: {
      notes: notes.length,
      links,
      broken: broken.reduce((s, b) => s + b.from.length, 0),
      empty: empty.length,
      orphans: orphans.length,
      duplicates: duplicates.length,
      mentions: mentions.reduce((s, m) => s + m.total, 0),
      brackets: brackets.reduce((s, b) => s + b.names.length, 0),
    },
    broken,
    empty,
    orphans,
    duplicates,
    mentions,
    brackets,
  };
}

/**
 * Links the first plain mention of `phrase` in a note to `target` (the text a
 * link should use, e.g. "Marrowgate" or "Places/Marrowgate"). Returns null if there
 * is no plain mention left.
 */
export function linkFirstMention(raw: string, phrase: string, target: string): string | null {
  const fm = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
  const head = fm ? fm[0] : '';
  const segs = linkableSegments(raw.slice(head.length));
  const re = phraseRe(phrase);
  for (let i = 0; i < segs.length; i++) {
    const [text, ok] = segs[i];
    if (!ok) continue;
    const m = re.exec(text);
    if (!m) continue;
    const shown = m[0];
    // Inside a table row the label's pipe must be escaped.
    const before = segs.slice(0, i).map(([t]) => t).join('') + text.slice(0, m.index);
    const lineStart = before.slice(before.lastIndexOf('\n') + 1);
    const pipe = /^\s*\|/.test(lineStart) ? '\\|' : '|';
    const link = basename(target).toLowerCase() === shown.toLowerCase() && !target.includes('/') ? `[[${shown}]]` : `[[${target}${pipe}${shown}]]`;
    segs[i] = [text.slice(0, m.index) + link + text.slice(m.index + shown.length), false];
    return head + segs.map(([t]) => t).join('');
  }
  return null;
}
