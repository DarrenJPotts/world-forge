/** A month of the world's calendar as HTML: for the editor's Calendar page, the calendar's own article and the player site. */
import { dayFrom, dayNumber, daysIn, formatDay, itemsBetween, moonOn, PHASES, weekday, type Calendar, type DayItem, type FullDay, type Moon } from './calendar';
import { escapeHtml } from './markdown';
import type { NoteMeta } from './types';

export interface CalendarContext {
  notes: NoteMeta[];
  noteHref(path: string): string | null;
  lookup(target: string): NoteMeta | null;
}

/** Its phase as a small drawing. */
export function moonIcon(moon: Moon, n: number): string {
  const { phase } = moonOn(moon, n);
  const lit = ['', 'M8 1.500a6.500 6.500 0 0 1 0 13a9 9 0 0 0 0-13', 'M8 1.500a6.500 6.500 0 0 1 0 13z', 'M8 1.500a6.500 6.500 0 0 1 0 13a9 9 0 0 1 0-13', 'M8 1.500a6.500 6.500 0 1 1 0 13a6.500 6.500 0 1 1 0-13', 'M8 1.500a6.500 6.500 0 0 0 0 13a9 9 0 0 0 0-13', 'M8 1.500a6.500 6.500 0 0 0 0 13z', 'M8 1.500a6.500 6.500 0 0 0 0 13a9 9 0 0 1 0-13'][phase];
  return `<svg class="wa-moon" viewBox="0 0 16 16"${moon.color ? ` style="color:${moon.color}"` : ''} role="img" aria-label="${escapeHtml(`${moon.name}: ${PHASES[phase]}`)}"><title>${escapeHtml(`${moon.name}: ${PHASES[phase]}`)}</title><circle cx="8" cy="8" r="6.500"/>${lit ? `<path d="${lit}"/>` : ''}</svg>`.replace(/\.500/g, '.5');
}

export function itemHref(i: DayItem, ctx: CalendarContext): string | null {
  if (i.path) return ctx.noteHref(i.path);
  const n = i.link ? ctx.lookup(i.link) : null;
  return n ? ctx.noteHref(n.path) : null;
}

export function renderMonth(cal: Calendar, y: number, m: number, ctx: CalendarContext, opts: { player: boolean; picked?: number | null; /** GM entries too, on a page without buttons. */ all?: boolean }): string {
  const first = dayNumber(cal, { y, m, d: 1 });
  const days = daysIn(cal, y, m);
  const cols = cal.weekdays.length || 7;
  const lead = cal.weekdays.length ? weekday(cal, first) : 0;
  const today = cal.today ? dayNumber(cal, cal.today) : null;
  const byDay = new Map<number, DayItem[]>();
  for (const i of itemsBetween(cal, ctx.notes, first, first + days - 1, { player: opts.player && !opts.all })) {
    if (opts.player && i.path && !ctx.noteHref(i.path)) continue;
    byDay.set(i.n, [...(byDay.get(i.n) ?? []), i]);
  }
  const cell = (n: number) => {
    const items = byDay.get(n) ?? [];
    const moons = cal.moons.filter((x) => moonOn(x, n).turns).map((x) => moonIcon(x, n)).join('');
    const cls = [n === today ? 'today' : '', items.some((i) => i.kind === 'holiday') ? 'holiday' : '', n === opts.picked ? 'picked' : ''].filter(Boolean).join(' ');
    const label = formatDay(cal, dayFrom(cal, n));
    return `<td${cls ? ` class="${cls}"` : ''} data-day="${n}"${n === today ? ' aria-current="date"' : ''}><div class="wa-cal-num">${
      opts.player ? `<span>${n - first + 1}</span>` : `<button type="button" aria-label="${escapeHtml(label)}" aria-pressed="${n === opts.picked}">${n - first + 1}</button>`
    }${moons}</div>${items
      .map((i) => {
        const href = itemHref(i, ctx);
        const inner = `${escapeHtml(i.name)}${i.gm ? ' <span class="wa-gm-tag">GM</span>' : ''}`;
        return href ? `<a class="wa-cal-item ${i.kind}" href="${escapeHtml(href)}">${inner}</a>` : `<span class="wa-cal-item ${i.kind}">${inner}</span>`;
      })
      .join('')}</td>`;
  };
  const cells = [...Array.from({ length: lead }, () => '<td class="out"></td>'), ...Array.from({ length: days }, (_, i) => cell(first + i))];
  while (cells.length % cols) cells.push('<td class="out"></td>');
  const rows = Array.from({ length: cells.length / cols }, (_, r) => `<tr>${cells.slice(r * cols, (r + 1) * cols).join('')}</tr>`).join('');
  const head = cal.weekdays.length ? `<thead><tr>${cal.weekdays.map((w) => `<th scope="col">${escapeHtml(w)}</th>`).join('')}</tr></thead>` : '';
  return `<div class="wa-cal-scroll"><table class="wa-cal-month" style="--days:${cols}" aria-label="${escapeHtml(formatDay(cal, { y, m, d: null }))}">${head}<tbody>${rows}</tbody></table></div>`;
}

/** The whole of the current year, a month at a time (the arrows are wired up in interactive.ts), and what falls every year. */
export function renderCalendar(cal: Calendar, ctx: CalendarContext, opts: { player: boolean }): string {
  const at: FullDay = cal.today ?? { y: 1, m: 1, d: 1 };
  const months = cal.months
    .map((_, i) => `<section${i + 1 === at.m ? '' : ' hidden'}><h2>${escapeHtml(formatDay(cal, { y: at.y, m: i + 1, d: null }))}</h2>${renderMonth(cal, at.y, i + 1, ctx, { player: true, all: !opts.player })}</section>`)
    .join('');
  const n = dayNumber(cal, at);
  const now = cal.today
    ? `<p class="wa-cal-now"><strong>${escapeHtml([cal.weekdays[weekday(cal, n)], formatDay(cal, cal.today)].filter(Boolean).join(', '))}</strong>${cal.moons.map((x) => `<span>${moonIcon(x, n)} ${escapeHtml(cal.moons.length > 1 ? `${x.name}: ${PHASES[moonOn(x, n).phase].toLowerCase()}` : PHASES[moonOn(x, n).phase])}</span>`).join('')}</p>`
    : '';
  const days = cal.entries.filter((e) => e.y === null && !(opts.player && e.gm)).sort((a, b) => a.m - b.m || a.d - b.d);
  const holidays = days.length
    ? `<h2 class="wa-section-title">Holy days and festivals</h2><ul class="wa-cal-holidays">${days
        .map((e) => {
          const note = e.link ? ctx.lookup(e.link) : null;
          const href = note ? ctx.noteHref(note.path) : null;
          return `<li><span>${escapeHtml(formatDay(cal, { y: NaN, m: e.m, d: e.d }))}</span> ${href ? `<a href="${escapeHtml(href)}">${escapeHtml(e.name)}</a>` : escapeHtml(e.name)}${e.gm ? ' <span class="wa-gm-tag">GM</span>' : ''}</li>`;
        })
        .join('')}</ul>`
    : '';
  return `<div class="wa-cal" data-calendar>${now}<div class="wa-cal-nav"><button type="button" data-step="-1" aria-label="Month before">‹</button><button type="button" data-step="1" aria-label="Next month">›</button></div>${months}</div>${holidays}`;
}
