import { editFrontmatter } from './frontmatter';
import { splitFrontmatter } from './markdown';

/** A file's folder, its name and its ending. A drawing's `.excalidraw.md` is all ending. */
function parts(rel: string) {
  const at = rel.lastIndexOf('/') + 1;
  const end = /(?:\.excalidraw)?\.[^.]+$/i.exec(rel.slice(at))?.[0] ?? '';
  return { folder: rel.slice(0, at), name: rel.slice(at, rel.length - end.length), end };
}

const bare = (name: string) => name.replace(/ copy(?: \d+)?$/i, '');

/** Where a copy of a file goes: beside it, as “Name copy”, then “Name copy 2”. No other file has that name, so links to it are clear. */
export function copyPath(files: readonly string[], rel: string): string {
  const { folder, name, end } = parts(rel);
  const taken = new Set(files.map((f) => f.slice(f.lastIndexOf('/') + 1).toLowerCase()));
  for (let i = 1; ; i++) {
    const file = `${bare(name)} copy${i > 1 ? ` ${i}` : ''}${end}`;
    if (!taken.has(file.toLowerCase())) return folder + file;
  }
}

/** A note's text for its copy: its own title, and not the names and the home page that belong to the first. */
export function copyNote(raw: string, from: string, to: string): string {
  const { data } = splitFrontmatter(raw);
  const was = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : parts(from).name;
  const suffix = parts(to).name.slice(bare(parts(from).name).length);
  const now = bare(was) + suffix;
  const drop = ['aliases', 'alias', 'home', 'foundry_sheet'].filter((k) => k in data);
  const text = drop.length || 'title' in data ? editFrontmatter(raw, (doc) => {
    for (const k of drop) doc.delete(k);
    if (typeof data.title === 'string' && data.title.trim()) doc.set('title', now);
  }) : raw;
  // The heading, when it is the title again.
  const { body } = splitFrontmatter(text);
  return text.slice(0, text.length - body.length) + body.replace(/^# +(.+?)(?=[ \t]*\r?$)/m, (all, h: string) => (h === was ? `# ${now}` : all));
}
