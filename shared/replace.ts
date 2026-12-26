/** Find and replace in a note's text, without breaking its links or its properties. */
import { splitFrontmatter } from './markdown';

export interface ReplaceOptions {
  find: string;
  replace: string;
  matchCase?: boolean;
  wholeWord?: boolean;
  /** Also where links point to. Off, a link keeps working and only its shown words change. */
  links?: boolean;
}

export interface Replaced {
  text: string;
  count: number;
  /** Matches left alone: where a link points, or the name of a property. */
  kept: number;
  /** The first line with a match, as it was. */
  sample: string;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FM = /^\uFEFF?---\r?\n([\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** Without "match case", the new words take the capitals of the old: "The mill" becomes "The forge". */
function likeOld(old: string, find: string, to: string): string {
  const letters = old.replace(/[^\p{L}]/gu, '');
  if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase() && find !== find.toUpperCase()) return to.toUpperCase();
  const first = old.charAt(0);
  if (first !== first.toLowerCase() && find.charAt(0) === find.charAt(0).toLowerCase()) return to.charAt(0).toUpperCase() + to.slice(1);
  return to;
}

/** The stretches of text that must stay as they are. */
function guarded(raw: string, links: boolean): [number, number][] {
  const out: [number, number][] = [];
  const add = (re: RegExp, part: (m: RegExpExecArray) => [number, number], within = raw, offset = 0) => {
    for (let m = re.exec(within); m; m = re.exec(within)) {
      const [a, b] = part(m);
      out.push([offset + a, offset + b]);
    }
  };
  if (!links) {
    // [[here|not here]], ![[picture.png]] and [words](here).
    add(/\[\[([^[\]\n|]*?)(?=\\?\||\]\])/g, (m) => [m.index + 2, m.index + 2 + m[1].length]);
    add(/\]\(([^)\n]*)\)/g, (m) => [m.index + 2, m.index + 2 + m[1].length]);
  }
  const fm = FM.exec(raw);
  if (fm) add(/^[ \t]*(?:- )?[\w -]+:(?=\s|$)/gm, (m) => [m.index, m.index + m[0].length], fm[0]);
  return out;
}

export function replaceIn(raw: string, o: ReplaceOptions): Replaced {
  const none = { text: raw, count: 0, kept: 0, sample: '' };
  if (!o.find) return none;
  const source = o.wholeWord ? `(?<![\\p{L}\\p{N}_])${esc(o.find)}(?![\\p{L}\\p{N}_])` : esc(o.find);
  const re = new RegExp(source, o.matchCase ? 'gu' : 'giu');
  if (raw.search(re) < 0) return none;
  const keep = guarded(raw, !!o.links);
  let count = 0;
  let kept = 0;
  let sample = '';
  const text = raw.replace(re, (old: string, at: number) => {
    if (keep.some(([a, b]) => at < b && at + old.length > a)) {
      kept++;
      return old;
    }
    if (!count++) sample = raw.slice(raw.lastIndexOf('\n', at) + 1).split(/\r?\n/, 1)[0].trim().slice(0, 200);
    return o.matchCase ? o.replace : likeOld(old, o.find, o.replace);
  });
  // Words that would spoil the properties (a colon, say) are kept out of them.
  if (count && splitFrontmatter(text).error && !splitFrontmatter(raw).error) {
    const head = FM.exec(raw)![0];
    const body = replaceIn(raw.slice(head.length), o);
    return { ...body, text: head + body.text, kept: count + kept - body.count };
  }
  return { text, count, kept, sample };
}
