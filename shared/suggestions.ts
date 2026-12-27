/** Changes players suggest, and putting one into its note. */
import { isSecretHeading } from './markdown';

export interface Suggestion {
  id: string;
  /** The player. */
  by: string;
  /** The note it is about; none for the world as a whole. */
  path: string | null;
  title: string;
  text: string;
  at: number;
  state: 'new' | 'taken' | 'declined';
}
export interface Suggestions {
  list: Suggestion[];
}

const HEAD = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
function headings(raw: string): { line: number; level: number; text: string }[] {
  let fence = '';
  const lines = raw.split(/\r?\n/);
  const start = lines[0] === '---' ? Math.max(0, lines.indexOf('---', 1)) : 0;
  return lines.flatMap((l, line) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(l)?.[1];
    if (f && (!fence || f.startsWith(fence))) fence = fence ? '' : f;
    const m = !fence && line >= start ? HEAD.exec(l) : null;
    return m ? [{ line, level: m[1].length, text: m[2] }] : [];
  });
}

/** The sections of a note players can read. */
export const openSections = (raw: string) => headings(raw).filter((h) => !isSecretHeading(h.text)).map((h) => h.text);

/** Puts text at the end of a section, or with none given, before the first section that is the GM's alone. */
export function addToSection(raw: string, section: string | null, text: string): string {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  const all = headings(raw);
  const i = section === null ? -1 : all.findIndex((h) => h.text === section);
  const next = i >= 0 ? all.slice(i + 1)[0] : all.find((h) => isSecretHeading(h.text));
  let at = next ? next.line : lines.length;
  while (at > 0 && !lines[at - 1].trim()) at--;
  const rest = lines.slice(at);
  while (rest.length && !rest[0].trim()) rest.shift();
  return [...lines.slice(0, at), '', ...text.trim().split(/\r?\n/), '', ...rest].join(eol).replace(/^(?:\r?\n)+/, '');
}
