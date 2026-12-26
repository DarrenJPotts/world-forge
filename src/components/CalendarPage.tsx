import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react';
import { api, noteHref } from '../api';
import { addEntry, calendarNote, dayFrom, dayNumber, daysIn, formatDay, itemsBetween, moonOn, moveOn, PHASES, removeEntry, weekday, writeCalendar, type Calendar, type DayItem, type FullDay } from '../../shared/calendar';
import { itemHref, moonIcon, renderMonth } from '../../shared/calendarView';
import { setFrontmatterField } from '../../shared/frontmatter';
import type { NoteMeta } from '../../shared/types';
import { editNote, type TableProps } from './tableParts';

const START = '---\ntype: calendar\n---\n';

/** The world's calendar: the day it is, what falls when, and what to remember. */
export function CalendarPage(props: TableProps) {
  const note = useMemo(() => calendarNote(props.notes), [props.notes]);
  const [setup, setSetup] = useState(false);
  if (!note || setup) return <Setup {...props} note={note} onClose={() => setSetup(false)} />;
  return <Month {...props} note={note} onSetup={() => setSetup(true)} />;
}

const longDay = (cal: Calendar, n: number) => [cal.weekdays[weekday(cal, n)], formatDay(cal, dayFrom(cal, n))].filter(Boolean).join(', ');

function Moons({ cal, n }: { cal: Calendar; n: number }) {
  return (
    <>
      {cal.moons.map((m) => (
        <span key={m.name} className="cal-moon">
          <i dangerouslySetInnerHTML={{ __html: moonIcon(m, n) }} /> {cal.moons.length > 1 ? `${m.name}: ${PHASES[moonOn(m, n).phase].toLowerCase()}` : PHASES[moonOn(m, n).phase]}
        </span>
      ))}
    </>
  );
}

function Items({ items, cal, ctx, onRemove, dates }: { items: DayItem[]; cal: Calendar; ctx: TableProps['ctx']; onRemove?: (i: DayItem) => void; dates?: boolean }) {
  return (
    <ul className="cal-items">
      {items.map((i, k) => {
        const href = itemHref(i, { ...ctx, notes: [] });
        return (
          <li key={k} className={i.kind}>
            <span>
              {href ? <a href={href}>{i.name}</a> : i.name}
              {i.gm && <span className="df-gm" title="Players don’t see this">GM</span>}
              {dates && <small className="muted">{formatDay(cal, i.day, { year: i.day.y !== cal.today?.y })}</small>}
            </span>
            {onRemove && i.entry && <button type="button" className="quiet" aria-label={`Remove ${i.name}`} title="Remove from the calendar" onClick={() => onRemove(i)}>×</button>}
          </li>
        );
      })}
    </ul>
  );
}

function Month(props: TableProps & { note: NoteMeta & { calendar: Calendar }; onSetup: () => void }) {
  const { note, notes, ctx } = props;
  const cal = note.calendar;
  const today = cal.today ?? { y: 1, m: 1, d: 1 };
  const now = dayNumber(cal, today);
  const [at, setAt] = useState<{ y: number; m: number }>(today);
  const [picked, setPicked] = useState(now);
  const [passed, setPassed] = useState<{ to: number; items: DayItem[] } | null>(null);
  const [days, setDays] = useState('');
  // Follow the current day when it moves on, here or in another window.
  useEffect(() => {
    setAt({ y: today.y, m: today.m });
    setPicked(now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);

  const edit = (change: (raw: string) => string) => editNote(note.path, change).then(props.onUploaded, (e) => props.onError(`Could not change the calendar: ${(e as Error).message}`));
  const move = (by: number) => {
    if (!by) return;
    setPassed(by > 0 ? { to: now + by, items: itemsBetween(cal, notes, now + 1, now + by) } : null);
    void edit((raw) => moveOn(raw, by));
  };
  const step = (by: number) => {
    const m = at.m + by;
    setAt(m < 1 ? { y: at.y - 1, m: cal.months.length } : m > cal.months.length ? { y: at.y + 1, m: 1 } : { ...at, m });
  };
  const html = useMemo(() => renderMonth(cal, at.y, at.m, { ...ctx, notes }, { player: false, picked }), [cal, at, ctx, notes, picked]);
  const onClick = (e: MouseEvent) => {
    const el = e.target as HTMLElement;
    const cell = el.closest<HTMLElement>('td[data-day]');
    if (cell && !el.closest('a')) setPicked(Number(cell.dataset.day));
  };
  const here = itemsBetween(cal, notes, picked, picked);
  const year = cal.months.reduce((n, m) => n + m.days, 0);
  const coming = useMemo(() => itemsBetween(cal, notes, now + 1, now + year).slice(0, 6), [cal, notes, now, year]);

  return (
    <div className="tb-page tb-calendar">
      <header className="tb-head">
        <h1>{longDay(cal, now)}</h1>
        <span className="cal-moons"><Moons cal={cal} n={now} /></span>
        <span className="cal-actions">
          <button type="button" className="primary" onClick={() => move(1)}>Next day</button>
          <form onSubmit={(e) => (e.preventDefault(), move(Math.round(Number(days)) || 0), setDays(''))}>
            <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} placeholder="days" aria-label="Days to move on by" />
            <button type="submit" disabled={!Math.round(Number(days))}>Move on</button>
          </form>
        </span>
        <a href={noteHref(note.path)}>Open its article</a>
        <button type="button" onClick={props.onSetup}>Change months and moons</button>
      </header>
      {passed && passed.to === now && (
        <div className="notice cal-passed" role="status">
          {passed.items.length ? <><strong>On the way here:</strong><Items items={passed.items} cal={cal} ctx={ctx} dates /></> : 'Nothing on the calendar came up on the way.'}
          <button type="button" className="link-button" onClick={() => setPassed(null)}>Dismiss</button>
        </div>
      )}
      <div className="cal-layout">
        <div>
          <div className="cal-nav">
            <button type="button" onClick={() => step(-1)} aria-label="Month before">‹</button>
            <select value={at.m} aria-label="Month" onChange={(e) => setAt({ ...at, m: Number(e.target.value) })}>{cal.months.map((m, i) => <option key={i} value={i + 1}>{m.name}</option>)}</select>
            <input type="number" value={at.y} aria-label="Year" onChange={(e) => Number.isFinite(e.target.valueAsNumber) && setAt({ ...at, y: Math.round(e.target.valueAsNumber) })} />
            <button type="button" onClick={() => step(1)} aria-label="Next month">›</button>
            {(at.y !== today.y || at.m !== today.m || picked !== now) && <button type="button" onClick={() => (setAt(today), setPicked(now))}>Today</button>}
          </div>
          <div onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
        </div>
        <aside>
          <section>
            <h2>{longDay(cal, picked)}</h2>
            <p className="cal-moons"><Moons cal={cal} n={picked} /></p>
            {here.length ? <Items items={here} cal={cal} ctx={ctx} onRemove={(i) => void edit((raw) => removeEntry(raw, i.entry!))} /> : <p className="muted">Nothing on this day.</p>}
            <AddToDay key={picked} {...props} cal={cal} day={dayFrom(cal, picked)} onEntry={(name, yearly, gm) => void edit((raw) => addEntry(raw, cal, { name, day: dayFrom(cal, picked), yearly, gm }))} />
            {picked !== now && <button type="button" onClick={() => move(picked - now)}>Make this today</button>}
          </section>
          <section>
            <h2>Coming up</h2>
            {coming.length ? <Items items={coming} cal={cal} ctx={ctx} dates /> : <p className="muted">Nothing in the year ahead.</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}

/** Puts something on a day: words of your own, or a note, which then gets that date. */
function AddToDay(props: TableProps & { cal: Calendar; day: FullDay; onEntry: (name: string, yearly: boolean, gm: boolean) => void }) {
  const [name, setName] = useState('');
  const [yearly, setYearly] = useState(false);
  const [gm, setGm] = useState(true);
  const options = useMemo(() => props.notes.filter((n) => !n.drawing && !n.calendar), [props.notes]);
  const note = options.find((n) => n.title.toLowerCase() === name.trim().toLowerCase());
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (note) {
      const session = note.type === 'session' || note.type === 'session-prep' || /(^|\/)session\s*\d/i.test(note.path);
      try {
        await editNote(note.path, (raw) => {
          const dated = setFrontmatterField(raw, session ? 'world_date' : 'date', formatDay(props.cal, props.day));
          return session ? dated : setFrontmatterField(dated, 'year', props.day.y);
        });
        await props.onUploaded();
      } catch (err) {
        props.onError(`Could not date ${note.title}: ${(err as Error).message}`);
      }
    } else props.onEntry(name.trim(), yearly, gm);
    setName('');
  };
  return (
    <form className="cal-add" onSubmit={(e) => void add(e)}>
      <input list="cal-notes" value={name} onChange={(e) => setName(e.target.value)} placeholder="Add an event, reminder or note…" aria-label="Add to this day" />
      <datalist id="cal-notes">{options.map((n) => <option key={n.path} value={n.title} />)}</datalist>
      {note ? (
        <p className="muted">Gives “{note.title}” this date.</p>
      ) : (
        <div>
          <label><input type="checkbox" checked={yearly} onChange={(e) => (setYearly(e.target.checked), setGm(!e.target.checked))} /> Every year</label>
          <label><input type="checkbox" checked={gm} onChange={(e) => setGm(e.target.checked)} /> Only for me</label>
        </div>
      )}
      <button type="submit" disabled={!name.trim()}>Add</button>
    </form>
  );
}

const PRESETS = {
  even: { name: 'Twelve months of thirty days', months: ['Midwinter', 'Thaw', 'Seedtime', 'Bloom', 'Greening', 'Highsun', 'Haymonth', 'Harvest', 'Leaffall', 'Mists', 'Firstfrost', 'Longnight'].map((n) => `${n}: 30`), weekdays: 'Moonday, Fireday, Waterday, Windday, Earthday, Marketday, Restday', leap: '' },
  ours: { name: 'Like our own', months: ['January: 31', 'February: 28', 'March: 31', 'April: 30', 'May: 31', 'June: 30', 'July: 31', 'August: 31', 'September: 30', 'October: 31', 'November: 30', 'December: 31'], weekdays: 'Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday', leap: '4' },
};

/** Makes the calendar, or changes its months, week and moons. */
function Setup(props: TableProps & { note: (NoteMeta & { calendar: Calendar }) | null; onClose: () => void }) {
  const cal = props.note?.calendar;
  // A new calendar starts at the latest year the world's notes speak of.
  const latest = useMemo(() => props.notes.reduce((y, n) => Math.max(y, n.type === 'session' ? 0 : n.endYear ?? n.year ?? 0, ...(n.chronology?.events.map((e) => e.endYear ?? e.year) ?? [])), 0) || 1, [props.notes]);
  const [months, setMonths] = useState(cal ? cal.months.map((m) => `${m.name}: ${m.days}`).join('\n') : PRESETS.even.months.join('\n'));
  const [weekdays, setWeekdays] = useState(cal ? cal.weekdays.join(', ') : PRESETS.even.weekdays);
  const [era, setEra] = useState(cal?.era ?? '');
  const [leap, setLeap] = useState(cal?.leap ? String(cal.leap.every) : '');
  const [leapMonth, setLeapMonth] = useState(cal?.leap?.month ?? 2);
  const [today, setDay] = useState<FullDay>(cal?.today ?? { y: latest, m: 1, d: 1 });
  const [todayIs, setTodayIs] = useState(cal?.today ? cal.weekdays[weekday(cal, dayNumber(cal, cal.today))] ?? '' : '');
  const [moons, setMoons] = useState<{ name: string; cycle: string; new: string }[]>(cal ? cal.moons.map((m) => ({ name: m.name, cycle: String(m.cycle), new: formatDay(cal, dayFrom(cal, m.anchor)) })) : [{ name: 'The Moon', cycle: '28', new: '' }]);
  const [busy, setBusy] = useState(false);
  const list = months.split('\n').map((l) => /^\s*(.+?)\s*(?:[:,]\s*(\d+)|\s(\d+))?\s*$/.exec(l)).flatMap((m) => (m ? [{ name: m[1], days: Math.max(1, Number(m[2] ?? m[3] ?? 30)) }] : []));
  const week = weekdays.split(',').map((w) => w.trim()).filter(Boolean);
  const twice = list.find((m, i) => list.findIndex((x) => x.name.toLowerCase() === m.name.toLowerCase()) !== i);
  const year = list.reduce((n, m) => n + m.days, 0);
  const month = Math.min(today.m, list.length || 1);
  const shape: Calendar | null = list.length ? { months: list, weekdays: week, startsOn: 0, era, leap: Number(leap) > 0 ? { every: Number(leap), month: Math.min(leapMonth, list.length) } : null, moons: [], entries: [], today: null } : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!shape || twice) return;
    setBusy(true);
    const write = (raw: string) =>
      writeCalendar(raw, {
        months: list,
        weekdays: week,
        era: era.trim(),
        leapEvery: shape.leap?.every ?? null,
        leapMonth: shape.leap?.month ?? 1,
        today: { ...today, m: month },
        todayIs: week.includes(todayIs) ? todayIs : null,
        moons: moons.filter((m) => m.name.trim() && Number(m.cycle) > 1).map((m) => ({ name: m.name.trim(), cycle: Number(m.cycle), new: m.new.trim() || formatDay(shape, { y: today.y, m: 1, d: 1 }) })),
      });
    try {
      if (props.note) await editNote(props.note.path, write);
      else {
        const taken = new Set(props.notes.map((n) => n.path.toLowerCase()));
        let path = 'Calendar.md';
        for (let i = 2; taken.has(path.toLowerCase()); i++) path = `Calendar ${i}.md`;
        await api.create(path, write(START));
      }
      await props.onUploaded();
      props.onClose();
    } catch (err) {
      props.onError(`Could not save the calendar: ${(err as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <div className="tb-page cal-setup">
      <header className="tb-head"><h1>{props.note ? 'Change the calendar' : 'Make your world’s calendar'}</h1></header>
      {!props.note && <p className="muted">Months, weekdays and moons of your own, and the day it is now. It is saved as a note called “Calendar”. Notes with a date then show on their day.</p>}
      <form onSubmit={(e) => void save(e)}>
        {!props.note && (
          <div className="cal-presets">
            Start from
            {Object.values(PRESETS).map((p) => <button key={p.name} type="button" onClick={() => (setMonths(p.months.join('\n')), setWeekdays(p.weekdays), setLeap(p.leap), setLeapMonth(2))}>{p.name}</button>)}
          </div>
        )}
        <label className="cal-months">
          Months, one on each line, with their days
          <textarea rows={Math.min(16, Math.max(8, list.length + 1))} value={months} onChange={(e) => setMonths(e.target.value)} spellCheck={false} />
          <small className="muted">{list.length} months, {year} days{twice ? '' : '.'}{twice && <span className="form-error">. “{twice.name}” is there twice; each needs its own name.</span>}</small>
        </label>
        <div className="cal-fields">
          <label>Weekdays, with commas between<input value={weekdays} onChange={(e) => setWeekdays(e.target.value)} /></label>
          <fieldset>
            <legend>Today</legend>
            <input type="number" value={today.d} min={1} max={shape ? daysIn(shape, today.y, month) : undefined} aria-label="Day" onChange={(e) => setDay({ ...today, d: Math.max(1, e.target.valueAsNumber || 1) })} />
            <select value={month} aria-label="Month" onChange={(e) => setDay({ ...today, m: Number(e.target.value) })}>{list.map((m, i) => <option key={i} value={i + 1}>{m.name}</option>)}</select>
            <input type="number" value={today.y} aria-label="Year" onChange={(e) => setDay({ ...today, y: e.target.valueAsNumber || 0 })} />
            <input value={era} aria-label="Written after the year" placeholder="AE, DR…" onChange={(e) => setEra(e.target.value)} />
            {week.length > 0 && <select value={week.includes(todayIs) ? todayIs : ''} aria-label="Weekday today" onChange={(e) => setTodayIs(e.target.value)}><option value="">Any weekday</option>{week.map((w, i) => <option key={i}>{w}</option>)}</select>}
          </fieldset>
          <fieldset>
            <legend>Moons</legend>
            {moons.map((m, i) => {
              const set = (c: Partial<typeof m>) => setMoons(moons.map((x, k) => (k === i ? { ...x, ...c } : x)));
              return (
                <div key={i}>
                  <input value={m.name} aria-label="Name of the moon" onChange={(e) => set({ name: e.target.value })} />
                  <span>new every</span>
                  <input inputMode="decimal" value={m.cycle} aria-label={`Days in the cycle of ${m.name}`} onChange={(e) => set({ cycle: e.target.value })} />
                  <span>days, from</span>
                  <input value={m.new} aria-label={`A new moon of ${m.name}`} placeholder={shape ? formatDay(shape, { y: today.y, m: 1, d: 1 }) : ''} onChange={(e) => set({ new: e.target.value })} />
                  <button type="button" className="quiet" aria-label={`Remove ${m.name}`} onClick={() => setMoons(moons.filter((_, k) => k !== i))}>×</button>
                </div>
              );
            })}
            <button type="button" onClick={() => setMoons([...moons, { name: '', cycle: '28', new: '' }])}>+ Add a moon</button>
          </fieldset>
          <fieldset>
            <legend>Leap years</legend>
            <span>A day more every</span>
            <input inputMode="numeric" value={leap} placeholder="none" aria-label="Years between leap years" onChange={(e) => setLeap(e.target.value.replace(/\D/g, ''))} />
            <span>years, in</span>
            <select value={Math.min(leapMonth, list.length || 1)} aria-label="Month of the leap day" onChange={(e) => setLeapMonth(Number(e.target.value))}>{list.map((m, i) => <option key={i} value={i + 1}>{m.name}</option>)}</select>
          </fieldset>
        </div>
        <div className="tb-actions">
          <button type="submit" className="primary" disabled={busy || !shape || !!twice}>{props.note ? 'Save' : 'Make the calendar'}</button>
          {props.note && <button type="button" onClick={props.onClose}>Cancel</button>}
        </div>
      </form>
    </div>
  );
}

/** Today's date on the session screen, with a button for when the night is over. */
export function WorldDate(props: TableProps) {
  const note = useMemo(() => calendarNote(props.notes), [props.notes]);
  const cal = note?.calendar;
  if (!note || !cal?.today) return null;
  const n = dayNumber(cal, cal.today);
  const items = itemsBetween(cal, props.notes, n, n).filter((i) => i.kind !== 'session');
  return (
    <span className="cal-today">
      <a href="#/calendar" title="Open the calendar">{longDay(cal, n)}</a>
      <Moons cal={cal} n={n} />
      {items.length > 0 && <em title={items.map((i) => i.name).join('\n')}>{items.map((i) => i.name).join(', ')}</em>}
      <button type="button" onClick={() => void editNote(note.path, (raw) => moveOn(raw, 1)).then(props.onUploaded, (e) => props.onError(`Could not change the day: ${(e as Error).message}`))}>Next day</button>
    </span>
  );
}
