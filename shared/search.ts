/** Looking something up at the table: names first, then what the notes say. */

export interface SearchDoc {
  path: string;
  title: string;
  aliases: string[];
  /** The note's text without its frontmatter. */
  body: string;
}

export interface SearchHit {
  path: string;
  title: string;
  /** Where in the note the words are; null when the name matched. */
  snippet: string | null;
  /** The words as the note has them, to scroll to. */
  found: string | null;
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** A line as it reads on the page, near enough: links by their names, no markdown symbols. */
export const plainText = (s: string) =>
  s.replace(/%%.*?%%/g, '').replace(/!\[\[[^\]]*\]\]/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^\s*(?:[-*+>]\s+|#{1,6}\s+|\d+[.)]\s+)+(?:\[[ xX]\]\s*)?/, '').replace(/[*_`~=]{1,3}(?=\S)|(?<=\S)[*_`~=]{1,3}/g, '').trim();

export function searchNotes(docs: SearchDoc[], query: string, limit = 30): SearchHit[] {
  const q = fold(query.trim());
  if (q.length < 2) return [];
  const words = q.split(/\s+/);
  const hits: (SearchHit & { score: number })[] = [];
  for (const d of docs) {
    const names = [d.title, ...d.aliases].map(fold);
    const name = Math.max(...names.map((n) => (n === q ? 100 : n.startsWith(q) ? 80 : n.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(q)) || (words.length > 1 && words.every((w) => n.includes(w))) ? 60 : n.includes(q) ? 45 : 0)));
    if (name) {
      hits.push({ path: d.path, title: d.title, snippet: null, found: null, score: name });
      continue;
    }
    const text = fold(d.body);
    if (!words.every((w) => text.includes(w))) continue;
    // The line that has it all, or failing that the line with the first word.
    const lines = d.body.split(/\r?\n/).map(plainText);
    const at = lines.findIndex((l) => fold(l).includes(q));
    const line = at >= 0 ? at : lines.findIndex((l) => fold(l).includes(words[0]));
    if (line < 0) continue;
    const shown = lines[line];
    const from = Math.max(0, fold(shown).indexOf(at >= 0 ? q : words[0]));
    const start = from > 50 ? shown.lastIndexOf(' ', from - 30) + 1 : 0;
    const cut = shown.slice(start, start + 150);
    hits.push({
      path: d.path,
      title: d.title,
      snippet: `${start ? '… ' : ''}${cut}${start + 150 < shown.length ? ' …' : ''}`,
      found: shown.slice(from, from + (at >= 0 ? q : words[0]).length),
      score: (at >= 0 ? 30 : 10) + Math.min(9, text.split(words[0]).length - 1),
    });
  }
  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit).map(({ score: _s, ...h }) => h);
}
