import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api, noteHref } from '../api';
import { calendarNote, daysIn, formatDay } from '../../shared/calendar';
import { linkValue } from '../../shared/details';
import { setFrontmatterField } from '../../shared/frontmatter';
import { addSpan, addToChronology } from '../../shared/history';
import { yearShown } from '../../shared/interactive';
import { defaultFolder } from '../../shared/layout';
import { applyTemplate, BUILTIN_TEMPLATES, safeFileName } from '../../shared/templates';
import { Chips, NoteOptions } from './DetailsForm';
import { editNote, type TableProps } from './tableParts';

const year = (s: string) => (/^\s*-?\d+\s*$/.test(s) ? Number(s) : null);
const wrongYear = (s: string) => !!s.trim() && year(s) === null;

/** Above the timeline, for the game master: an event, an age or a ruler, without leaving the page. */
export function TimelineTools(props: TableProps) {
  const [open, setOpen] = useState<'event' | 'era' | 'ruler' | null>(null);
  const [done, setDone] = useState<{ text: string; path: string } | null>(null);
  const close = () => setOpen(null);
  const saved = async (text: string, path: string) => {
    setDone({ text, path });
    close();
    await props.onUploaded();
  };
  return (
    <div className="page-tools">
      <button type="button" onClick={() => setOpen('event')}>+ Event</button>
      <button type="button" onClick={() => setOpen('era')}>+ Age</button>
      <button type="button" onClick={() => setOpen('ruler')}>+ Who ruled</button>
      {done && <span className="muted small" role="status">{done.text} <a href={noteHref(done.path)}>Open the note</a></span>}
      {(open === 'event' || open === 'era') && <EventForm {...props} era={open === 'era'} onClose={close} onSaved={saved} />}
      {open === 'ruler' && <RulerForm {...props} onClose={close} onSaved={saved} />}
    </div>
  );
}

function Modal({ title, children, onClose, onSubmit, ready, error }: { title: string; children: ReactNode; onClose: () => void; onSubmit: () => Promise<void>; ready: boolean; error: string }) {
  const [busy, setBusy] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    void onSubmit().finally(() => setBusy(false));
  };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="modal" role="dialog" aria-label={title} onSubmit={submit}>
        <h2>{title}</h2>
        {children}
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={!ready || busy}>Save</button>
        </div>
      </form>
    </div>
  );
}

type FormProps = TableProps & { onClose: () => void; onSaved: (text: string, path: string) => Promise<void> };
const start = () => yearShown()?.toString() ?? '';

function EventForm({ notes, era, onClose, onSaved }: FormProps & { era: boolean }) {
  const id = useId();
  const cal = useMemo(() => calendarNote(notes)?.calendar ?? null, [notes]);
  const written = useMemo(() => notes.filter((n) => n.chronology), [notes]);
  const [title, setTitle] = useState('');
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState('');
  const [month, setMonth] = useState(0);
  const [day, setDay] = useState(0);
  const [text, setText] = useState('');
  const [who, setWho] = useState<string[]>([]);
  const [where, setWhere] = useState('');
  // Where the last one went is where the next one probably goes.
  const [into, setInto] = useState(() => (era ? '' : written.find((n) => n.path === localStorage.getItem('wf.history.into'))?.path ?? ''));
  const [error, setError] = useState('');
  const y = year(from);
  const until = year(to);
  const ready = !!title.trim() && y !== null && !wrongYear(to) && (until === null || until >= y);

  const save = async () => {
    try {
      const name = title.trim();
      if (into) {
        const named = [...who, ...(where.trim() ? [linkValue(where, notes)] : [])];
        const about = [text.trim(), named.length ? `(${named.join(', ')})` : ''].filter(Boolean).join(' ');
        await editNote(into, (raw) => addToChronology(raw, { title: name, year: y!, endYear: until, text: about }));
        localStorage.setItem('wf.history.into', into);
        return await onSaved(`Added “${name}”.`, into);
      }
      const t = BUILTIN_TEMPLATES.find((x) => x.id === (era ? 'era' : 'event'))!;
      const file = safeFileName(name);
      if (!file) return setError('That name can’t be used for a note.');
      let raw = applyTemplate(t.content, name);
      raw = setFrontmatterField(raw, 'year', y!);
      if (until !== null) raw = setFrontmatterField(raw, 'end', until);
      if (cal && month && !era) raw = setFrontmatterField(raw, 'date', formatDay(cal, { y: y!, m: month, d: day ? Math.min(day, daysIn(cal, y!, month)) : null }));
      if (text.trim()) raw = setFrontmatterField(raw, 'summary', text.trim());
      if (who.length) raw = setFrontmatterField(raw, 'participants', who);
      if (where.trim()) raw = setFrontmatterField(raw, 'location', linkValue(where, notes));
      const folder = defaultFolder(era ? 'era' : 'event', t.folder, notes);
      const path = `${folder ? `${folder}/` : ''}${file}.md`;
      await api.create(path, raw);
      if (!era) localStorage.removeItem('wf.history.into');
      await onSaved(`Added “${name}”.`, path);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Modal title={era ? 'Add an age' : 'Add an event'} onClose={onClose} onSubmit={save} ready={ready} error={error || (wrongYear(from) || wrongYear(to) ? 'Write years as numbers.' : until !== null && y !== null && until < y ? 'It ends before it begins.' : '')}>
      <label>{era ? 'What the age is called' : 'What happened'}<input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={era ? 'The Long Peace' : 'The siege of Thornwick'} /></label>
      <div className="form-row">
        <label>Year<input inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Until (if it lasted)<input inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {cal && !era && !into && (
        <div className="form-row">
          <label>Month<select value={month} onChange={(e) => setMonth(Number(e.target.value))}><option value={0}>Not known</option>{cal.months.map((m, i) => <option key={i} value={i + 1}>{m.name}</option>)}</select></label>
          <label>Day<select value={day} disabled={!month} onChange={(e) => setDay(Number(e.target.value))}><option value={0}>Not known</option>{month > 0 && Array.from({ length: daysIn(cal, y ?? 1, month) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
        </div>
      )}
      <label>{era ? 'What it was like' : 'More about it (optional)'}<textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} /></label>
      {!era && (
        <>
          <div className="field"><span>Who was part of it</span><Chips values={who} label="Who was part of it" list={`${id}-who`} make={(t) => linkValue(t, notes)} onSave={setWho} placeholder="Factions and people" /></div>
          <NoteOptions id={`${id}-who`} notes={notes} types={['organization', 'faction', 'character']} />
          <label>Where<input value={where} list={`${id}-where`} onChange={(e) => setWhere(e.target.value)} /></label>
          <NoteOptions id={`${id}-where`} notes={notes} types={['settlement', 'location', 'building']} />
          {written.length > 0 && (
            <label>Write it in<select value={into} onChange={(e) => setInto(e.target.value)}><option value="">A note of its own</option>{written.map((n) => <option key={n.path} value={n.path}>{n.title}</option>)}</select></label>
          )}
        </>
      )}
    </Modal>
  );
}

function RulerForm({ notes, onClose, onSaved }: FormProps) {
  const id = useId();
  const [place, setPlace] = useState('');
  const [who, setWho] = useState('');
  const [kind, setKind] = useState<'rulers' | 'held_by'>('rulers');
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState('');
  const [error, setError] = useState('');
  const [a, b] = [year(from), year(to)];
  const ready = !!place.trim() && !!who.trim() && !wrongYear(from) && !wrongYear(to) && (a !== null || b !== null) && !(a !== null && b !== null && b < a);
  const save = async () => {
    const want = place.trim().toLowerCase();
    const note = notes.find((n) => !n.drawing && (n.title.toLowerCase() === want || n.aliases.some((x) => x.toLowerCase() === want)));
    if (!note) return setError(`There is no note called “${place.trim()}”.`);
    try {
      await editNote(note.path, (raw) => addSpan(raw, kind, { who: linkValue(who, notes), from: a, to: b }));
      await onSaved(`Written in ${note.title}.`, note.path);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Modal title="Who ruled, and when" onClose={onClose} onSubmit={save} ready={ready} error={error || (wrongYear(from) || wrongYear(to) ? 'Write years as numbers.' : a !== null && b !== null && b < a ? 'It ends before it begins.' : '')}>
      <label>Place or faction<input autoFocus value={place} list={`${id}-place`} onChange={(e) => (setPlace(e.target.value), setError(''))} /></label>
      <NoteOptions id={`${id}-place`} notes={notes} types={['settlement', 'location', 'organization', 'faction']} />
      <div className="form-row">
        <label>Who<input value={who} list={`${id}-who`} onChange={(e) => setWho(e.target.value)} /></label>
        <label>What they did<select value={kind} onChange={(e) => setKind(e.target.value as 'rulers')}><option value="rulers">Ruled it</option><option value="held_by">Held the land</option></select></label>
      </div>
      <NoteOptions id={`${id}-who`} notes={notes} types={kind === 'rulers' ? ['character', 'organization'] : ['organization', 'faction', 'character']} />
      <div className="form-row">
        <label>From the year<input inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Not known" /></label>
        <label>Until<input inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Still does" /></label>
      </div>
    </Modal>
  );
}
