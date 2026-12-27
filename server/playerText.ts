/**
 * What players write. It ends up in the vault, where Worldforge draws raw HTML and Obsidian's plugins
 * run code blocks, so anything that could be more than words is taken out before it is kept: HTML,
 * code, templates, embeds, hidden blocks and links that open programs. Bold, italics, lists, web
 * links and [[links]] to articles stay.
 */
import { createHash } from 'node:crypto';
import { setFrontmatterField } from '../shared/frontmatter';
import { isSecretHeading, splitFrontmatter } from '../shared/markdown';

export function safeText(input: unknown, max = 20_000): string {
  if (typeof input !== 'string') return '';
  let t = input.normalize('NFC').slice(0, max).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u0085\u2028\u2029\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');
  t = t
    .replace(/</g, '‹')
    .replace(/`/g, '’')
    .replace(/~{3,}/g, '~~')
    .replace(/%{2,}/g, '%')
    .replace(/:{3,}/g, ':')
    .replace(/\{\{+/g, '{')
    .replace(/!(?=\[)/g, '')
    // Links with anything but a web address behind them, and definitions of such links.
    .replace(/\](\s*)\((?!\s*https?:\/\/)/gi, '] $1(')
    .replace(/\]:/g, '] :')
    .replace(/\b(?!https?:\/\/)([a-z][a-z0-9+.-]*):\/\//gi, '$1: ');
  return t
    .split('\n')
    .map((line) =>
      line
        .replace(/\t/g, '  ')
        .replace(/^ {2,}/, '  ')
        // Headings would start a new entry, and a line of dashes a heading or a header of the note.
        .replace(/^\s*#{1,6}\s+(.*?)\s*#*\s*$/, '**$1**')
        .replace(/^\s*(?:-{2,}|={1,}|(?:[-*_] ?){3,})\s*$/, '—')
        .trimEnd(),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
export const safeLine = (input: unknown, max = 120) => safeText(typeof input === 'string' ? input.replace(/\s+/g, ' ').replace(/^[#>\-*+\s]+/, '') : '', max).replace(/[[\]]/g, '').trim();

export interface Entry {
  /** Changes when the entry does, so that an old page can't overwrite a newer one. */
  id: string;
  title: string;
  when: string;
  text: string;
}

const quote = (s: string) => JSON.stringify(s);
/** A player's journal: theirs and the GM's to read, until they share it. */
export const newJournal = (player: string, character: string | null) =>
  `---\ntype: journal\ntitle: ${quote(`${player}’s journal`)}\nwritten_by: ${quote(player)}\n${character ? `character: ${quote(`[[${character}]]`)}\n` : ''}publish: false\nreveal_to: [${quote(player)}]\n---\n`;

function pieces(raw: string): { head: string; entries: string[] } {
  const parts = raw.replace(/\r\n/g, '\n').split(/^(?=## )/m);
  return parts[0].startsWith('## ') ? { head: '', entries: parts } : { head: parts[0], entries: parts.slice(1) };
}
const idOf = (piece: string, i: number) => `${i}-${createHash('sha1').update(piece.trim()).digest('hex').slice(0, 12)}`;

export const readEntries = (raw: string): Entry[] =>
  pieces(raw).entries.map((p, i) => {
    const m = /^## (.*)\n+(?:\*([^*\n]+)\*\n+)?([\s\S]*)$/.exec(`${p.trimEnd()}\n\n`)!;
    return { id: idOf(p, i), title: m[1].trim(), when: m[2] ?? '', text: m[3].trim() };
  });

const written = (e: Omit<Entry, 'id'>) => `## ${e.title}\n${e.when ? `*${e.when}*\n` : ''}\n${e.text}\n`;
const join = (raw: string, head: string, entries: string[]) => {
  const text = [head.trimEnd(), ...entries.map((e) => e.trimEnd())].filter(Boolean).join('\n\n') + '\n';
  return raw.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;
};
export function addEntry(raw: string, e: Omit<Entry, 'id'>): string {
  const { head, entries } = pieces(raw);
  return join(raw, head, [...entries, written(e)]);
}
/** Changes one entry, or with null takes it out. Null when it isn't there as it was any more. */
export function changeEntry(raw: string, id: string, e: { title: string; text: string } | null): string | null {
  const { head, entries } = pieces(raw);
  const i = entries.findIndex((p, n) => idOf(p, n) === id);
  if (i < 0) return null;
  const when = readEntries(raw)[i].when;
  entries.splice(i, 1, ...(e ? [written({ ...e, when })] : []));
  return join(raw, head, entries);
}
/** What the player is shown. The GM may have put something of their own in: players can't write any of these marks. */
export const ownEntries = (raw: string) => readEntries(raw).filter((e) => !isSecretHeading(e.title) && !/[<`]|%%|:::|^\s*#{1,6}\s/m.test(`${e.title}\n${e.text}`));
export function isJournalOf(raw: string, player: string): boolean {
  const { data } = splitFrontmatter(raw);
  return data.type === 'journal' && data.written_by === player;
}
export const isShared = (raw: string) => splitFrontmatter(raw).data.publish === true;
export const setShared = (raw: string, on: boolean) => setFrontmatterField(raw, 'publish', on);
