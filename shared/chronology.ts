/**
 * Chronology notes: a whole history written in one note, the way many vaults
 * keep it, turned into timeline eras and events.
 *
 *   # Age of Lanterns              ← era (a heading above the year headings)
 *   *Duration: 1,627 years*      ← era description
 *   ## Year 590                  ← date for the events below (ranges: "Year 590 – 1,627")
 *   **The First Long Night**     ← event (bold line or list item)
 *   Darkness descends upon…      ← its description
 *
 * A note counts as a chronology with three or more year headings, or with
 * `timeline: chronology` in its frontmatter.
 */
import { slugify } from './markdown';

export interface ChronologyEra {
  title: string;
  start: number;
  end: number;
  text: string | null;
  anchor: string;
}

export interface ChronologyEvent {
  title: string;
  year: number;
  endYear: number | null;
  date: string;
  text: string | null;
  anchor: string;
  /** What it links to, as written. */
  links?: string[];
}

export interface Chronology {
  eras: ChronologyEra[];
  events: ChronologyEvent[];
}

const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const num = (s: string) => Number(s.replace(/[,\s]/g, ''));
const YEAR_RE = /^(?:year|yr\.?|y\.?)?\s*(-?\d[\d,]*)(?:\s*(?:–|—|-|to)\s*(-?\d[\d,]*))?\s*(?:[A-Z]{1,4}\.?)?$/i;
const clean = (s: string) =>
  s
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/!?\[\[([^\]]+)\]\]/g, (_m, t: string) => t.split('/').pop()!.split('#')[0])
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .trim();

function yearOf(heading: string): { year: number; end: number | null; date: string } | null {
  const text = clean(heading);
  const m = YEAR_RE.exec(text);
  if (!m) return null;
  // A bare number heading counts only with the word "Year" or a range, to avoid "## 3 Rules".
  if (!/^(year|yr|y\b)/i.test(text) && !m[2] && !/^-?\d{3,}/.test(text.replace(/,/g, ''))) return null;
  const year = num(m[1]);
  const end = m[2] ? num(m[2]) : null;
  return Number.isFinite(year) ? { year, end: end != null && Number.isFinite(end) ? end : null, date: text.replace(/^(year|yr\.?|y\.?)\s*/i, '') } : null;
}

export function parseChronology(body: string, opts: { force?: boolean } = {}): Chronology | null {
  const lines = body.split(/\r?\n/);
  const headings: { i: number; level: number; text: string; anchor: string; year: ReturnType<typeof yearOf> }[] = [];
  const used = new Map<string, number>();
  let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) return;
    const h = HEADING_RE.exec(line);
    if (!h) return;
    const text = clean(h[2]);
    let anchor = slugify(text) || 'section';
    const n = used.get(anchor) ?? 0;
    used.set(anchor, n + 1);
    if (n) anchor += `-${n}`;
    headings.push({ i, level: h[1].length, text, anchor, year: yearOf(h[2]) });
  });

  const yearHeadings = headings.filter((h) => h.year);
  if (yearHeadings.length < (opts.force ? 1 : 3)) return null;
  // The level most year headings use; headings above it are eras.
  const counts = new Map<number, number>();
  for (const h of yearHeadings) counts.set(h.level, (counts.get(h.level) ?? 0) + 1);
  const yearLevel = [...counts].sort((a, b) => b[1] - a[1])[0][0];

  const eras: (ChronologyEra & { years: number[] })[] = [];
  const events: ChronologyEvent[] = [];
  let era: (typeof eras)[number] | null = null;

  for (let k = 0; k < headings.length; k++) {
    const h = headings[k];
    const nextLine = headings[k + 1]?.i ?? lines.length;
    const section = lines.slice(h.i + 1, nextLine);
    if (h.level < yearLevel && !h.year) {
      const text = section.map((l) => clean(l)).filter(Boolean).filter((l) => !/^-{3,}$/.test(l)).join(' ') || null;
      era = { title: h.text, start: Infinity, end: -Infinity, text, anchor: h.anchor, years: [] };
      eras.push(era);
      continue;
    }
    if (h.level !== yearLevel || !h.year) continue;
    const { year, end, date } = h.year;
    era?.years.push(year, end ?? year);

    // Events: bold-only lines or list items; following plain lines describe them.
    const found: { title: string; text: string[]; links?: string[] }[] = [];
    for (const raw of section) {
      const line = raw.trim();
      if (!line || /^-{3,}$/.test(line)) continue;
      const bold = /^(?:[-*+]\s+)?(?:[O○●•◦]\s+)?\*\*(.+?)\*\*\s*$/.exec(line);
      const item = /^[-*+]\s+(.+)$/.exec(line);
      if (bold) found.push({ title: clean(bold[1]).replace(/^[O○●•◦]\s+/, ''), text: [] });
      else if (item && !/^\*[^*]/.test(line)) found.push({ title: clean(item[1]), text: [] });
      else if (found.length) found[found.length - 1].text.push(clean(line));
      else if (!/^\*.*\*$/.test(line)) found.push({ title: clean(line), text: [] });
      const links = [...line.matchAll(/(?<!!)\[\[([^\]|#]+)/g)].map((m) => m[1].trim());
      if (links.length && found.length) (found[found.length - 1].links ??= []).push(...links);
    }
    for (const f of found) {
      if (!f.title) continue;
      events.push({ title: f.title, year, endYear: end, date, text: f.text.filter(Boolean).join(' ') || null, anchor: h.anchor, ...(f.links ? { links: f.links } : {}) });
    }
  }

  return {
    eras: eras
      .filter((e) => e.years.length)
      .map(({ years, ...e }) => ({ ...e, start: Math.min(...years), end: Math.max(...years) })),
    events,
  };
}
