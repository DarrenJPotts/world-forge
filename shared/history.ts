/**
 * History as rows and as single years: what happened to each faction, who ruled which place and
 * when, and who was alive. Read from the notes:
 *
 *   rulers: ["[[Orla]] (1180–1204)", "[[Bram]] (1204–)"]     on a place or a faction
 *   held_by: ["[[House Harrow]] (1150–1204)"]                  whose land a place was
 *   born / died, founded / ended                                 on people and factions
 */
import * as YAML from 'yaml';
import { calendarNote, parseDay, type Calendar } from './calendar';
import { editFrontmatter } from './frontmatter';
import type { PageContext, TimelineData, TimelineEvent } from './layout';
import { escapeHtml, parseLinkInner, type Frontmatter } from './markdown';
import { basename } from './resolver';
import { FACTION_TYPE, isArchived, type NoteMeta } from './types';

// ---------------------------------------------------------------------------
// Years and spans, as they are written
// ---------------------------------------------------------------------------

export interface Years {
  from: number | null;
  to: number | null;
}
/** Somebody ruling a place, or holding its land, for a while. */
export interface Span extends Years {
  kind: 'ruled' | 'held';
  /** As it reads. */
  who: string;
  /** Their note. */
  path?: string;
  gm?: true;
}

const num = (s: string | undefined) => (s ? Number(s.replace(/,/g, '')) : null);
const SPAN_RE = /^(.*?)\s*\(\s*(?:(?:from|since)\s+)?(-?\d[\d,]*)?\s*(?:(–|—|-|to|until)\s*(-?\d[\d,]*)?)?\s*\)\s*$/i;

/** "[[Orla]] (1180–1204)": a name and its years. Either year may be left out. */
export function readSpan(line: string): Years & { who: string } {
  const m = SPAN_RE.exec(line);
  if (!m || (!m[2] && !m[4])) return { who: line.trim(), from: null, to: null };
  const single = !m[3] && !/\b(from|since)\b[^()]*\)\s*$/i.test(line);
  return { who: m[1].trim(), from: num(m[2]), to: single ? num(m[2]) : num(m[4]) };
}
export const spanLine = (s: Years & { who: string }) => (s.from === null && s.to === null ? s.who.trim() : `${s.who.trim()} (${s.from ?? ''}${s.from !== null && s.from === s.to ? '' : `–${s.to ?? ''}`})`);
export const readSpans = (v: unknown) => (Array.isArray(v) ? v.flat(2) : v == null || v === '' ? [] : [v]).filter((x) => typeof x === 'string' && x.trim()).map((x) => readSpan(x as string));

/** The year in a detail such as `born:`: a number, or a day by the calendar. */
export function yearIn(v: unknown, cal?: Calendar | null): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  const day = cal ? parseDay(cal, v) : null;
  if (day?.m && Number.isFinite(day.y)) return day.y;
  const all = [...v.replace(/(\d),(?=\d{3})/g, '$1').matchAll(/(?<![\d\p{L}])-?\d+/gu)].map((m) => Number(m[0]));
  if (!all.length) return null;
  // "12 March 1884": the long number is the year.
  const year = all.find((n) => Math.abs(n) >= 100) ?? all[0];
  return /\b(BC|BCE|before)\b/i.test(v) && year > 0 ? -year : year;
}

/** `resolve` finds a note by the name in a link. */
export function spansOf(data: Frontmatter, resolve: (target: string) => string | null): Span[] {
  return (['rulers', 'held_by', 'gm_rulers', 'gm_held_by'] as const).flatMap((key) =>
    readSpans(data[key]).map((s): Span => {
      const link = /\[\[([^\]]+)\]\]/.exec(s.who);
      const inner = link ? parseLinkInner(link[1]) : null;
      const path = resolve(inner?.target ?? s.who);
      return { kind: key.endsWith('held_by') ? 'held' : 'ruled', who: s.who.replace(/\[\[([^\]]+)\]\]/g, () => inner!.label ?? basename(inner!.target)), from: s.from, to: s.to, ...(path ? { path } : {}), ...(key.startsWith('gm_') ? { gm: true as const } : {}) };
    }),
  );
}

/** When somebody lived, or a faction or town stood. */
export function lifeYears(data: Frontmatter, cal?: Calendar | null): Years | undefined {
  const first = (...keys: string[]) => keys.map((k) => yearIn(data[k], cal)).find((y) => y !== null) ?? null;
  const from = first('born', 'birth', 'founded', 'built', 'established');
  const to = first('died', 'death', 'ended', 'dissolved', 'destroyed', 'fell', 'disbanded');
  return from === null && to === null ? undefined : { from, to };
}

/** Writes down who ruled (or held) a place, in order of years. */
export const addSpan = (raw: string, key: 'rulers' | 'held_by', span: Years & { who: string }) =>
  setSpans(raw, key, (old) => [...old, span].sort((a, b) => (a.from ?? a.to ?? Infinity) - (b.from ?? b.to ?? Infinity)));
export function setSpans(raw: string, key: string, change: (old: (Years & { who: string })[]) => (Years & { who: string })[]): string {
  return editFrontmatter(raw, (doc) => {
    const next = change(readSpans((doc.toJSON() as Frontmatter)?.[key])).filter((s) => s.who.trim() || s.from !== null || s.to !== null);
    if (!next.length) return void doc.delete(key);
    const list = doc.createNode(next.map(spanLine)) as YAML.YAMLSeq;
    list.flow = false;
    doc.set(key, list);
  });
}

// ---------------------------------------------------------------------------
// A row for each faction, and for each place somebody ruled
// ---------------------------------------------------------------------------

export interface Lane {
  note: NoteMeta;
  events: TimelineEvent[];
  spans: Span[];
}

/** The same colour for a faction everywhere: its own `color:`, or one worked out from its name. */
export function colourOf(n: Pick<NoteMeta, 'title' | 'color'> | string): string {
  if (typeof n !== 'string' && n.color) return n.color;
  const name = typeof n === 'string' ? n : n.title;
  return `hsl(${[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)} 38% 40%)`;
}

const words = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Which events touch which faction: linked either way, about one of its people, or naming it outright. */
export function lanesOf(data: TimelineData, ctx: Pick<PageContext, 'notes' | 'relations' | 'lookup'>, player: boolean): { factions: Lane[]; lands: Lane[]; rest: TimelineEvent[] } {
  const notes = (ctx.notes ?? []).filter((n) => !n.drawing && !isArchived(n.path));
  const byPath = new Map(notes.map((n) => [n.path, n]));
  const links = (n: NoteMeta | undefined) => (n ? [...(player ? n.publicLinks : n.links), ...(ctx.relations?.get(n.path) ?? []).map((r) => r.path)] : []);
  const spans = (n: NoteMeta) => (n.spans ?? []).filter((s) => !(player && s.gm));
  const used = new Set<TimelineEvent>();
  // What each event points to, worked out once.
  const events = data.events.map((e) => ({ e, to: new Set(e.links ? e.links.flatMap((t) => ctx.lookup(t)?.path ?? []) : e.anchor ? [] : links(byPath.get(e.path))), text: `${e.title} ${e.text ?? ''}` }));
  const factions = notes.filter((n) => FACTION_TYPE.test(n.type ?? '')).map((note): Lane => {
    const own = new Set([note.path, ...(ctx.relations?.get(note.path) ?? []).filter((r) => r.kind === 'member' || r.kind === 'leader').map((r) => r.path)]);
    const back = new Set(player ? note.publicLinks : note.links);
    // "The third Harrow lord" is about House Harrow.
    const names = [note.title, ...note.aliases].flatMap((t) => [t, t.replace(/^(?:the\s+)?(?:noble\s+)?(?:house|clan|family)\s+(?:of\s+)?/i, '')]).filter((t) => t.length > 3).map(words);
    const named = names.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.join('|')})(?![\\p{L}\\p{N}])`, 'u') : null;
    const mine = events.filter(({ e, to, text }) => (!e.anchor && (e.path === note.path || back.has(e.path))) || [...to].some((p) => own.has(p)) || !!named?.test(text)).map((x) => x.e);
    mine.forEach((e) => used.add(e));
    return { note, events: mine, spans: spans(note) };
  });
  const title = (a: Lane, b: Lane) => a.note.title.localeCompare(b.note.title);
  return {
    factions: factions.filter((l) => l.events.length || dated(l.spans)).sort(title),
    lands: notes.filter((n) => !FACTION_TYPE.test(n.type ?? '') && dated(spans(n))).map((note) => ({ note, events: [], spans: spans(note) })).sort(title),
    rest: data.events.filter((e) => !used.has(e)),
  };
}
const dated = (s: Span[]) => s.some((x) => x.from !== null || x.to !== null);

/** The first and last year anything is known of, and the present by the calendar. */
export function yearRange(data: TimelineData, notes: NoteMeta[], player: boolean): { min: number; max: number; now: number } | null {
  const all = [...data.events.flatMap((e) => [e.year, e.endYear]), ...data.eras.flatMap((e) => [e.start, e.end]), ...notes.flatMap((n) => [...(n.spans ?? []).filter((s) => !(player && s.gm)), ...(n.life ? [n.life] : [])].flatMap((s) => [s.from, s.to]))].filter((y): y is number => y !== null && Number.isFinite(y));
  if (!all.length) return null;
  const today = calendarNote(notes)?.calendar.today?.y;
  const max = Math.max(...all, ...(today !== undefined ? [today] : []));
  return { min: Math.min(...all), max, now: today ?? max };
}

/**
 * Where each year goes on a row, in pixels. Years with much in them get more room than an even
 * scale would give, or a thousand quiet years would squeeze one busy lifetime into a line.
 */
export function yearScale(years: number[]): { width: number; at: (y: number) => number } {
  const all = [...new Set(years)].sort((a, b) => a - b);
  const width = Math.min(9000, Math.max(760, all.length * 92));
  const [min, max] = [all[0], all[all.length - 1]];
  const at = (y: number) => {
    if (y <= min || all.length < 2) return 0;
    if (y >= max) return width;
    const i = all.findLastIndex((v) => v <= y);
    const rank = (i + (y - all[i]) / (all[i + 1] - all[i])) / (all.length - 1);
    return Math.round(width * (0.2 * ((y - min) / (max - min)) + 0.8 * rank));
  };
  return { width, at };
}

export const yearText = (y: number) => (y < 0 ? `−${-y}` : String(y));
export const spanText = (s: Years) => (s.from !== null && s.to !== null ? (s.from === s.to ? yearText(s.from) : `${yearText(s.from)} – ${yearText(s.to)}`) : s.from !== null ? `from ${yearText(s.from)}` : s.to !== null ? `until ${yearText(s.to)}` : '');

const H = 28;
/** Puts labels into as few lines as they need to not cover each other. */
function packed<T extends { x: number; w: number }>(items: T[]): { items: (T & { line: number })[]; lines: number } {
  const ends: number[] = [];
  const out = [...items].sort((a, b) => a.x - b.x).map((it) => {
    let line = ends.findIndex((e) => e <= it.x);
    if (line < 0) line = ends.push(0) - 1;
    ends[line] = it.x + it.w + 6;
    return { ...it, line };
  });
  return { items: out, lines: Math.max(1, ends.length) };
}

const hrefTo = (ctx: PageContext, e: { path: string; anchor?: string }) => {
  const h = ctx.noteHref(e.path);
  return h && e.anchor && !h.startsWith('#') ? `${h}#${e.anchor}` : h;
};
const whoHtml = (s: Span, ctx: PageContext) => {
  const h = s.path ? ctx.noteHref(s.path) : null;
  return h ? `<a href="${escapeHtml(h)}">${escapeHtml(s.who)}</a>` : escapeHtml(s.who);
};
const gmTag = (s: { gm?: true }) => (s.gm ? ' <span class="wa-gm-tag">GM</span>' : '');

/** Every faction's history side by side, then who ruled each place. Empty when there is nothing to tell apart. */
export function renderRows(data: TimelineData, ctx: PageContext, player: boolean): string {
  const { factions, lands, rest } = lanesOf(data, ctx, player);
  const range = yearRange(data, ctx.notes ?? [], player);
  if (!range || !(factions.length || lands.length)) return '';
  const spans = [...factions, ...lands].flatMap((l) => l.spans);
  const scale = yearScale([range.min, range.max, range.now, ...data.events.flatMap((e) => [e.year, ...(e.endYear !== null ? [e.endYear] : [])]), ...data.eras.map((e) => e.start), ...spans.flatMap((s) => [s.from, s.to].filter((y): y is number => y !== null))]);
  const room = scale.width + 190;
  const wide = (label: string) => Math.min(190, 20 + label.length * 7);

  const bars = (lane: Lane) =>
    packed(lane.spans.filter((s) => s.from !== null || s.to !== null).map((s) => {
      const x = scale.at(s.from ?? range.min);
      return { x, w: Math.max(64, scale.at(s.to ?? range.max) - x), s };
    }));
  const row = (name: string, lane: Pick<Lane, 'events' | 'spans'> & { note?: NoteMeta }) => {
    const b = bars(lane as Lane);
    const has = lane.spans.length ? b.lines : 0;
    const ev = packed(lane.events.map((e) => ({ x: scale.at(e.year), w: Math.max(wide(e.title), e.endYear !== null ? scale.at(e.endYear) - scale.at(e.year) : 0), e })));
    const lines = has + (lane.events.length ? ev.lines : 0);
    const byPath = new Map((ctx.notes ?? []).map((n) => [n.path, n]));
    return `<div class="wa-lane"><div class="wa-lane-name">${name}</div><div class="wa-lane-track" style="width:${room}px;height:${Math.max(1, lines) * H + 10}px">${b.items
      .map(({ x, w, line, s }) => `<span class="wa-lane-span" style="left:${x}px;width:${w}px;top:${line * H + 6}px;background:${escapeHtml(colourOf((s.path && byPath.get(s.path)) || s.who))}" title="${escapeHtml(`${s.who}, ${spanText(s)}`)}"><em>${whoHtml(s, ctx)}</em></span>`)
      .join('')}${ev.items
      .map(({ x, w, line, e }) => {
        const href = hrefTo(ctx, e);
        const about = `${e.date ?? yearText(e.year)}: ${e.title}`;
        return `<a class="wa-lane-ev${e.endYear !== null ? ' long' : ''}" ${href ? `href="${escapeHtml(href)}"` : ''} style="left:${x}px;width:${w}px;top:${(line + has) * H + 6}px" title="${escapeHtml(about)}"><em>${escapeHtml(e.title)}</em></a>`;
      })
      .join('')}</div></div>`;
  };
  // Years written along the top, where there is room for them.
  let last = -99;
  const marks = [...new Set([range.min, ...data.eras.map((e) => e.start), ...data.events.map((e) => e.year), range.max])].sort((a, b) => a - b).flatMap((y) => {
    const x = scale.at(y);
    if (x - last < 64) return [];
    last = x;
    return [`<span style="left:${x}px">${escapeHtml(yearText(y))}</span>`];
  });
  const eras = data.eras.map((e, i) => {
    const x = scale.at(e.start);
    const end = e.end ?? data.eras[i + 1]?.start ?? range.max;
    return `<b class="band-${i % 4}" style="left:${x}px;width:${Math.max(4, (i === data.eras.length - 1 ? room : scale.at(end)) - x)}px" title="${escapeHtml(e.title)}"><em>${escapeHtml(e.title)}</em></b>`;
  });
  const named = (l: Lane) => {
    const h = ctx.noteHref(l.note.path);
    return `<i style="background:${escapeHtml(colourOf(l.note))}"></i>${h ? `<a href="${escapeHtml(h)}">${escapeHtml(l.note.title)}</a>` : escapeHtml(l.note.title)}`;
  };
  const head = (t: string) => `<div class="wa-lane-head"><span>${escapeHtml(t)}</span></div>`;
  return `<div class="wa-lanes" tabindex="0" role="group" aria-label="History in rows"><div style="width:${room + 180}px"><div class="wa-lane wa-lane-top"><div class="wa-lane-name"></div><div class="wa-lane-track" style="width:${room}px">${eras.join('')}${marks.join('')}</div></div>${
    factions.length ? head('Factions') + factions.map((l) => row(named(l), l)).join('') : ''
  }${lands.length ? head('Who ruled') + lands.map((l) => row(named(l), l)).join('') : ''}${rest.length ? head('Everything else') + row('', { events: rest, spans: [] }) : ''}</div></div>`;
}

// ---------------------------------------------------------------------------
// One year
// ---------------------------------------------------------------------------

const when = (s: Years) => `data-from="${s.from ?? ''}" data-to="${s.to ?? ''}"`;

/**
 * Everything with years, for the slider to show and hide (shared/interactive.ts). `now` is where
 * it starts.
 */
export function renderYear(data: TimelineData, ctx: PageContext, player: boolean): string {
  const notes = (ctx.notes ?? []).filter((n) => !n.drawing && !isArchived(n.path) && ctx.noteHref(n.path));
  const range = yearRange(data, notes, player);
  if (!range || range.min === range.max) return '';
  const link = (n: NoteMeta) => `<a href="${escapeHtml(ctx.noteHref(n.path)!)}">${escapeHtml(n.title)}</a>`;
  const rules = notes.flatMap((n) => (n.spans ?? []).filter((s) => !(player && s.gm) && (s.from !== null || s.to !== null)).map((s) => ({ n, s }))).sort((a, b) => a.n.title.localeCompare(b.n.title) || (a.s.kind === b.s.kind ? 0 : a.s.kind === 'ruled' ? -1 : 1));
  // Those whose end nobody wrote down don't live for ever.
  const people = notes.filter((n) => n.type === 'character' && n.life?.from != null).sort((a, b) => a.life!.from! - b.life!.from!);
  const stood = notes.filter((n) => n.type !== 'character' && n.life).sort((a, b) => a.title.localeCompare(b.title));
  const events = data.events.filter((e) => ctx.noteHref(e.path));
  const section = (title: string, cls: string, items: string[]) => (items.length ? `<section class="${cls}"><h2>${title}</h2><ul>${items.join('')}</ul><p class="wa-year-none" hidden>Nothing written.</p></section>` : '');
  return `<div class="wa-year" data-year data-min="${range.min}" data-max="${range.max}" data-now="${range.now}">
<div class="wa-year-pick"><button type="button" data-step="-1" title="The last change before this">‹</button><label>Year <input type="number" min="${range.min}" max="${range.max}" value="${range.now}"></label><button type="button" data-step="1" title="The next change after this">›</button><input type="range" min="${range.min}" max="${range.max}" value="${range.now}" aria-label="Year"></div>
<div class="wa-year-era">${data.eras.map((e, i) => `<p ${when({ from: e.start, to: e.end ?? (data.eras[i + 1] ? data.eras[i + 1].start - 1 : null) })}>${escapeHtml(e.title)}</p>`).join('')}</div>
<div class="wa-year-cols">${section('Who ruled', 'wa-year-rule', rules.map(({ n, s }) => `<li ${when(s)}>${link(n)} <span>${s.kind === 'held' ? 'held by' : 'ruled by'}</span> ${whoHtml(s, ctx)}${gmTag(s)} <small>${escapeHtml(spanText(s))}</small></li>`))}${section('What happened', 'wa-year-events', events.map((e) => `<li ${when({ from: e.year, to: e.endYear ?? e.year })}><small>${escapeHtml(e.date ?? yearText(e.year))}</small> <a href="${escapeHtml(hrefTo(ctx, e)!)}">${escapeHtml(e.title)}</a></li>`))}${section('Who was alive', 'wa-year-people', people.map((n) => `<li ${when({ from: n.life!.from, to: n.life!.to ?? (n.dead ? n.life!.from! + 90 : null) })} data-born="${n.life!.from}">${link(n)} <small></small></li>`))}${section('What stood', 'wa-year-stood', stood.map((n) => `<li ${when(n.life!)}>${link(n)} <small>${escapeHtml(spanText(n.life!))}</small></li>`))}</div>
</div>`;
}

// ---------------------------------------------------------------------------
// Adding to a history that is written in one note
// ---------------------------------------------------------------------------

/**
 * Writes an event into a chronology note, under its year: a heading that is there, or a new one
 * in its place and written like the others.
 */
export function addToChronology(raw: string, e: { title: string; year: number; endYear?: number | null; text?: string }): string {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const start = lines[0]?.trim() === '---' ? lines.findIndex((l, i) => i > 0 && l.trim() === '---') + 1 : 0;
  const YEAR = /^(#{1,6})\s+([*_]*)((?:year|yr\.?|y\.?)\s*)?(-?\d[\d,]*)(?:\s*(?:–|—|-|to)\s*(-?\d[\d,]*))?\s*([A-Z]{1,4}\.?)?\s*[*_]*\s*#*\s*$/i;
  let fence = false;
  const heads: { at: number; level: number; year: number | null; end: number | null; word: string; tail: string; commas: boolean }[] = [];
  lines.forEach((l, at) => {
    if (at < start) return;
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    const h = fence ? null : /^(#{1,6})\s+\S/.exec(l);
    if (!h) return;
    const m = YEAR.exec(l);
    heads.push({ at, level: h[1].length, year: m ? num(m[4]) : null, end: m?.[5] ? num(m[5]) : null, word: m?.[3] ?? '', tail: m?.[6] ? ` ${m[6]}` : '', commas: !!m && /\d,\d/.test(l) });
  });
  const levels = heads.filter((h) => h.year !== null).map((h) => h.level);
  const level = [...new Set(levels)].sort((a, b) => levels.filter((x) => x === b).length - levels.filter((x) => x === a).length)[0] ?? 2;
  const years = heads.filter((h) => h.year !== null && h.level === level);
  const endOf = (h: (typeof heads)[number]) => {
    let end = heads.find((x) => x.at > h.at && x.level <= h.level)?.at ?? lines.length;
    while (end > h.at + 1 && (!lines[end - 1].trim() || /^\s*(-{3,}|\*{3,})\s*$/.test(lines[end - 1]))) end--;
    return end;
  };
  const body = [`**${e.title.replace(/\s+/g, ' ').trim()}**`, ...(e.text?.trim() ? [e.text.trim().replace(/\s*\n\s*/g, ' ')] : [])];
  const same = years.find((h) => h.year === e.year && (h.end ?? null) === (e.endYear ?? null));
  if (same) lines.splice(endOf(same), 0, '', ...body);
  else {
    const like = years[0];
    const say = (y: number) => (years.some((h) => h.commas) && Math.abs(y) >= 1000 ? y.toLocaleString('en-US') : String(y));
    const head = `${'#'.repeat(level)} ${like ? like.word : 'Year '}${say(e.year)}${e.endYear != null ? ` – ${say(e.endYear)}` : ''}${like?.tail ?? ''}`;
    const before = [...years].reverse().find((h) => h.year! <= e.year);
    if (before) lines.splice(endOf(before), 0, '', head, '', ...body);
    else if (like) lines.splice(like.at, 0, head, '', ...body, '');
    else {
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      lines.push('', head, '', ...body, '');
    }
  }
  return lines.join(eol);
}
