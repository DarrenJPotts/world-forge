/**
 * Session prep that carries over from the last session: everything is copied
 * except "Where we left off", the Strong Start and scenes ticked as complete.
 */
import { parseSessionName } from './sessions';
import type { NoteMeta } from './types';

/** The box under each scene's heading; ticked scenes stay behind. */
export const SCENE_BOX = '- [ ] Scene complete';

const SCENE_BOX_RE = /^\s*[-*+]\s+\[([ xX])\]\s+(?:scene\s+)?(?:completed?|done)\b/i;
const FRONTMATTER_RE = /^\uFEFF?---\n[\s\S]*?\n---[ \t]*(?:\n|$)/;

const named = (re: RegExp) => (title: string) => re.test(title.replace(/[*_`~]/g, '').replace(/^\s*\d+\s*[.):-]\s*/, '').trim());
const isInfo = named(/^(session info|previously|where we left off)\b/i);
const isStart = named(/^strong start\b/i);
const isScenes = named(/^scenes\b/i);

interface Section {
  level: number;
  title: string;
  /** The heading line; empty for the text before the first heading. */
  heading: string;
  /** Lines up to the next heading of any level. */
  text: string[];
}

/** A note's body as a flat list of headings, each with the text directly under it. */
function sections(body: string): Section[] {
  const out: Section[] = [{ level: 0, title: '', heading: '', text: [] }];
  let fence: string | null = null;
  for (const line of body.split('\n')) {
    const f = /^\s*(```|~~~)/.exec(line);
    if (f && (!fence || fence === f[1])) fence = fence ? null : f[1];
    const h = fence || f ? null : /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) out.push({ level: h[1].length, title: h[2], heading: line, text: [] });
    else out[out.length - 1].text.push(line);
  }
  return out;
}

const join = (list: Section[]) => list.flatMap((s) => (s.level ? [s.heading, ...s.text] : s.text)).join('\n');

/** Where the section starting at `i` ends: the next heading of the same or a higher level. */
function endOf(list: Section[], i: number): number {
  let end = i + 1;
  while (end < list.length && list[end].level > list[i].level) end++;
  return end;
}

const parse = (raw: string) => {
  const text = raw.replace(/\r\n/g, '\n');
  const fm = FRONTMATTER_RE.exec(text)?.[0] ?? '';
  return { fm, list: sections(text.slice(fm.length)) };
};

/** Whether a note is laid out as a session prep (it has a Strong Start). */
export const isPrep = (raw: string) => parse(raw).list.some((s) => s.level > 0 && isStart(s.title));

/** Drops ticked scenes, and gives the others a box to tick. `list` is the Scenes section, its heading first. */
function openScenes(list: Section[]): Section[] {
  const inner = list.slice(1);
  // Scenes sit one step under the places (## City Streets), whatever level they are written at.
  const place = Math.min(...inner.map((s) => s.level));
  const out = [list[0]];
  for (let i = 0; i < inner.length; i++) {
    const s = inner[i];
    const box = s.text.map((l) => SCENE_BOX_RE.exec(l)).find(Boolean);
    if (box && box[1] !== ' ') {
      i = endOf(inner, i) - 1;
      continue;
    }
    let up = i - 1;
    while (up >= 0 && inner[up].level >= s.level) up--;
    const scene =
      s.level === place
        ? endOf(inner, i) === i + 1 && s.text.some((l) => l.trim()) // a place with text and no scenes of its own
        : inner[up].level === place;
    if (!scene || box) out.push(s);
    else out.push({ ...s, text: [SCENE_BOX, '', ...s.text.slice(s.text.findIndex((l) => l.trim()) < 0 ? s.text.length : s.text.findIndex((l) => l.trim()))] });
  }
  return out;
}

/** A new prep from the last one. `fresh` is the filled-in template: its properties, Session Info and Strong Start are used. */
export function carryOver(previous: string, fresh: string): string {
  const next = parse(fresh);
  const { list } = parse(previous);
  const blank = (is: (t: string) => boolean) => {
    const i = next.list.findIndex((s) => s.level > 0 && is(s.title));
    return i < 0 ? [] : next.list.slice(i, endOf(next.list, i));
  };
  const out: Section[] = [];
  let info = false;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.level && (isInfo(s.title) || isStart(s.title) || isScenes(s.title))) {
      const end = endOf(list, i);
      if (isScenes(s.title)) out.push(...openScenes(list.slice(i, end)));
      else {
        // Keep the heading as it was written, with the template's empty text under it.
        const from = blank(isInfo(s.title) ? isInfo : isStart);
        out.push({ ...s, text: from[0]?.text ?? [''] });
        if (isInfo(s.title)) info = true;
      }
      i = end - 1;
    } else out.push(s);
  }
  if (!info) out.unshift(...blank(isInfo));
  return `${next.fm.trimEnd()}\n\n${join(out).trim()}\n`;
}

const isNotes = named(/^session notes?\b/i);

/** Adds lines jotted at the table to the note's Session Notes, one bullet each, making that section if it has none. */
export function addSessionNotes(raw: string, jotted: string): string {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const bullets = jotted.split(/\r?\n/).filter((l) => l.trim()).map((l) => (/^\s*([-*+]|\d+[.)])\s/.test(l) ? l.trimEnd() : `- ${l.trim()}`));
  if (!bullets.length) return raw;
  const { fm, list } = parse(raw);
  let i = list.findIndex((s) => s.level > 0 && isNotes(s.title));
  if (i < 0) {
    if (list.length === 1 && !list[0].text.join('').trim()) list[0].text = [];
    else list[list.length - 1].text = [...list[list.length - 1].text.join('\n').trimEnd().split('\n'), ''];
    i = list.push({ level: 1, title: 'Session Notes', heading: '# Session Notes', text: [''] }) - 1;
  }
  // Under the heading itself, before any smaller headings in it. An empty bullet waiting there is used up.
  const old = list[i].text.join('\n').replace(/\n[-*+][ \t]*\s*$/, '\n').trimEnd();
  const last = i === list.length - 1;
  list[i].text = [...(old ? old.split('\n') : ['']), ...(old && !/^\s*[-*+]\s/.test(old.split('\n').pop()!) ? [''] : []), ...bullets, ...(last ? [] : [''])];
  return (fm + join(list) + (last ? '\n' : '')).replace(/\n/g, eol);
}

/** The session number in a note's path, innermost name first ("Session 26 - New Roads/0. Prep.md" is 26). */
export function sessionNumber(path: string): number | null {
  for (const part of path.split('/').reverse()) {
    const n = parseSessionName(part)?.number ?? /\bsession\s*#?\s*(\d+)/i.exec(part)?.[1];
    if (n !== undefined) return Number(n);
  }
  return null;
}

/** Notes that could be the last session's prep, likeliest first: the latest session before `before`, prep notes first. */
export function prepCandidates(notes: NoteMeta[], before: number | null): string[] {
  return notes
    .filter((n) => !n.drawing)
    .map((n) => ({ path: n.path, number: sessionNumber(n.path), prep: /prep/i.test(n.path.split('/').pop()!) }))
    .filter((n): n is { path: string; number: number; prep: boolean } => n.number !== null && (before === null || n.number < before))
    .sort((a, b) => b.number - a.number || Number(b.prep) - Number(a.prep) || a.path.localeCompare(b.path, undefined, { numeric: true }))
    .map((n) => n.path);
}
