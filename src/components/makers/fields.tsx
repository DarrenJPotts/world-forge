import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { choicesFor, linkTypes, linkValue, shownValue } from '../../../shared/details';
import { fresh, headTitle, moved, newAbility, newMark, promptOf, STATS, statOf, withStat, withTitle, type Ability, type Mark, type Part, type PartOf } from '../../../shared/makers';
import type { Frontmatter } from '../../../shared/markdown';
import type { NoteMeta } from '../../../shared/types';
import { NoteOptions, Typed } from '../DetailsForm';

/** The vault's notes, for the names offered while typing. */
export const Names = createContext<NoteMeta[]>([]);

/** What is typed here, which may be unfinished, until the note says something else. */
export function useKept<T>(value: T, same: (a: T, b: T) => boolean): [T, (v: T) => void] {
  const [kept, setKept] = useState(value);
  const now = useRef(kept);
  now.current = kept;
  useEffect(() => {
    if (!same(now.current, value)) setKept(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(value)]);
  return [kept, setKept];
}

/** A box for Markdown that grows with its text. "[[" offers the names of notes. */
export function Area(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; hideLabel?: boolean; rows?: number; autoFocus?: boolean; /** "/" typed on a line of its own: the text above it, and below. */ onSlash?: (before: string, after: string) => void }) {
  const notes = useContext(Names);
  const box = useRef<HTMLTextAreaElement>(null);
  const [typed, setTyped] = useState<{ from: number; to: number; word: string } | null>(null);
  const [pick, setPick] = useState(0);
  // A template's "%% what goes here %%" is a hint until something is written.
  const prompt = promptOf(props.value);
  const hits = useMemo(() => {
    if (!typed) return [];
    const w = typed.word.toLowerCase();
    const rank = (n: NoteMeta) => (n.title.toLowerCase().startsWith(w) ? 0 : 1);
    return notes.filter((n) => !n.drawing && (n.title.toLowerCase().includes(w) || n.aliases.some((a) => a.toLowerCase().includes(w)))).sort((a, b) => rank(a) - rank(b) || a.title.length - b.title.length).slice(0, 7);
  }, [typed, notes]);
  const look = () => {
    const el = box.current!;
    const m = /\[\[([^[\]\n|#]*)$/.exec(el.value.slice(0, el.selectionStart));
    setTyped(m ? { from: el.selectionStart - m[1].length, to: el.selectionStart, word: m[1] } : null);
    setPick(0);
  };
  const put = (n: NoteMeta) => {
    const el = box.current!;
    const link = linkValue(n.title, notes).slice(2);
    const rest = el.value.slice(typed!.to).replace(/^\]\]/, '');
    const at = typed!.from + link.length;
    props.onChange(el.value.slice(0, typed!.from) + link + rest);
    setTyped(null);
    requestAnimationFrame(() => (el.focus(), el.setSelectionRange(at, at)));
  };
  const onKey = (e: KeyboardEvent) => {
    if (!typed || !hits.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
    else if (e.key === 'Enter' || e.key === 'Tab') put(hits[pick]);
    else if (e.key === 'Escape') setTyped(null);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <label className="mk-area">
      {!props.hideLabel && <span>{props.label}</span>}
      <textarea
        ref={box}
        rows={props.rows ?? 2}
        aria-label={props.hideLabel ? props.label : undefined}
        value={prompt === null ? props.value : ''}
        placeholder={prompt || props.placeholder}
        autoFocus={props.autoFocus}
        onChange={(e) => {
          const { value, selectionStart: at } = e.target;
          const from = value.lastIndexOf('\n', at - 1) + 1;
          const end = value.indexOf('\n', at);
          if (props.onSlash && value.slice(from, end < 0 ? undefined : end) === '/' && value.length > props.value.length) return props.onSlash(value.slice(0, from), end < 0 ? '' : value.slice(end + 1));
          props.onChange(value);
          look();
        }}
        onKeyDown={onKey}
        onClick={look}
        onBlur={() => setTyped(null)}
      />
      {hits.length > 0 && (
        <ul className="mk-names" role="listbox">
          {hits.map((n, i) => (
            <li key={n.path} role="option" aria-selected={i === pick} onMouseDown={(e) => (e.preventDefault(), put(n))}>
              {n.title} <small>{n.type}</small>
            </li>
          ))}
        </ul>
      )}
    </label>
  );
}

export function Line(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; choices?: readonly string[]; className?: string }) {
  const id = useId();
  return (
    <label className={`mk-line ${props.className ?? ''}`}>
      <span>{props.label}</span>
      <input value={props.value} placeholder={props.placeholder} list={props.choices?.length ? id : undefined} onChange={(e) => props.onChange(e.target.value)} />
      {!!props.choices?.length && <datalist id={id}>{props.choices.map((c) => <option key={c} value={c} />)}</datalist>}
    </label>
  );
}

/** One of the note's details. Names of other notes are written as links. */
export function Detail(props: { name: string; label: string; data: Frontmatter; type: string; onSet: (key: string, value: string | null) => void; placeholder?: string; long?: boolean; choices?: string[] }) {
  const notes = useContext(Names);
  const id = useId();
  const v = props.data[props.name];
  const types = linkTypes(props.name);
  const choices = props.choices ?? choicesFor(props.name, props.type);
  const list = types || choices.length ? id : undefined;
  return (
    <label className={`mk-line${props.long ? ' wide' : ''}`}>
      <span>{props.label}</span>
      <Typed label={props.label} long={props.long} value={shownValue(v)} list={list} placeholder={props.placeholder} onSave={(t) => props.onSet(props.name, (types ? linkValue(t, notes) : t) || null)} />
      {types ? <NoteOptions id={id} notes={notes} types={types} /> : choices.length > 0 && <datalist id={id}>{choices.map((c) => <option key={c} value={c} />)}</datalist>}
    </label>
  );
}

const USUAL: Partial<Record<(typeof STATS)[number], string[]>> = {
  Activation: ['One action', 'Reaction, once per round', 'Once per round', 'Free action', 'One stretch'],
  Range: ['Touch', '2 metres', '10 metres', '20 metres', 'Within sight'],
  Limit: ['Once per round', 'Once per combat', 'Once per shift', 'Once per session'],
  Duration: ['Until the end of your next turn', 'Until combat ends', 'One stretch', 'One shift'],
};
const STAT_LABELS: Record<string, string> = { Willpower: 'Willpower', Activation: 'How it’s used' };

/** The small buttons that move something up or down, or take it out. */
export function Order(props: { what: string; first: boolean; last: boolean; onMove: (by: number) => void; onRemove: () => void }) {
  return (
    <span className="mk-order">
      <button type="button" className="quiet" disabled={props.first} onClick={() => props.onMove(-1)} aria-label={`Move ${props.what} up`} title="Move up">↑</button>
      <button type="button" className="quiet" disabled={props.last} onClick={() => props.onMove(1)} aria-label={`Move ${props.what} down`} title="Move down">↓</button>
      <button type="button" className="quiet" onClick={props.onRemove} aria-label={`Remove ${props.what}`} title="Remove">×</button>
    </span>
  );
}

/** One ability or power. `kinds`: it may be passive. `hides`: it may be kept from the players. */
export function AbilityCard(props: { ability: Ability; onChange: (a: Ability) => void; order: ReactNode; passive?: boolean; kinds?: boolean; hides?: boolean }) {
  const a = props.ability;
  const [all, setAll] = useState(false);
  const change = (c: Partial<Ability>) => props.onChange(fresh(a, c));
  const passive = props.passive || !!a.passive;
  const used = (s: string) => !!statOf(a, s);
  const first = passive ? [] : ['Willpower', 'Activation', 'Range'];
  const shown = STATS.filter((s) => all || first.includes(s) || used(s));
  // Numbers the form has no box of its own for (Health, Target) keep the name they have.
  const others = a.stats.filter(([l]) => !STATS.some((s) => statOf({ stats: [[l, 'x']] }, s)));
  return (
    <div className={`mk-ability${a.secret ? ' hidden-power' : ''}`}>
      <div className="mk-ability-head">
        <input className="mk-name" value={a.name} onChange={(e) => change({ name: e.target.value.replace(/\*/g, '') })} placeholder={a.passive ? 'Name (may stay empty)' : 'Name'} aria-label="Name" autoFocus={!a.name && !a.src && !a.text} />
        {props.kinds && (
          <select value={/^dedicated/i.test(a.passive) ? 'dedicated' : a.passive ? 'passive' : ''} aria-label="Kind" onChange={(e) => change({ passive: { dedicated: 'Dedicated Passive Buff', passive: 'Passive Buff' }[e.target.value] ?? '' })}>
            <option value="">Ability</option>
            <option value="passive">Passive</option>
            <option value="dedicated">Dedicated passive</option>
          </select>
        )}
        {props.order}
      </div>
      <div className="mk-stats">
        {shown.map((s) => <Line key={s} label={STAT_LABELS[s] ?? s} value={statOf(a, s)} choices={USUAL[s]} className={s === 'Willpower' ? 'short' : ''} onChange={(v) => change({ stats: withStat(a.stats, s, v) })} />)}
        {others.map(([l, v]) => <Line key={l} label={l} value={v} onChange={(x) => change({ stats: withStat(a.stats, l, x) })} />)}
        {shown.length < STATS.length && <button type="button" className="quiet mk-more" onClick={() => setAll(true)}>+ {STATS.filter((s) => !shown.includes(s)).join(', ').toLowerCase()}</button>}
      </div>
      <Area label="What it does" hideLabel value={a.text} onChange={(text) => change({ text })} placeholder="What it does" />
      {props.hides && (
        <label className="mk-check" title="Kept in a hidden block in the note. Players see it once you untick this.">
          <input type="checkbox" checked={!!a.secret} onChange={(e) => change({ secret: e.target.checked ? { for: [] } : null })} />
          Hidden from players{a.secret?.for.length ? `, except ${a.secret.for.join(' and ')}` : ''}
        </label>
      )}
    </div>
  );
}

type Edit = (change: (parts: Part[]) => Part[], undoable?: string) => void;
/** Changes one part, leaving the others. */
export const changePart = <P extends Part>(edit: Edit, id: number, change: (p: P) => P, undoable?: string) => edit((parts) => parts.map((p) => (p.id === id ? change(p as P) : p)), undoable);

/** The abilities of a tier, or the powers of an item. */
export function AbilityList(props: { part: PartOf<'abilities'>; edit: Edit; add: string; kinds?: boolean; hides?: boolean }) {
  const { part, edit } = props;
  type P = PartOf<'abilities'>;
  const passive = part.tier === 'passive';
  const set = (list: (l: Ability[]) => Ability[], undoable?: string) => changePart<P>(edit, part.id, (p) => ({ ...p, list: list(p.list) }), undoable);
  return (
    <>
      {part.pre.text.trim() && !promptOf(part.pre.text) && <Area label="Before the abilities" hideLabel value={part.pre.text} onChange={(text) => changePart<P>(edit, part.id, (p) => ({ ...p, pre: { text } }))} />}
      {part.list.map((a, i) => (
        <AbilityCard
          key={a.id}
          ability={a}
          passive={passive}
          kinds={props.kinds && !passive}
          hides={props.hides}
          onChange={(next) => set((l) => l.map((x) => (x.id === a.id ? next : x)))}
          order={<Order what={a.name || 'this'} first={i === 0} last={i === part.list.length - 1} onMove={(by) => set((l) => moved(l, i, i + by), `Moved ${a.name || 'it'}.`)} onRemove={() => set((l) => l.filter((x) => x.id !== a.id), `Removed ${a.name || 'it'}.`)} />}
        />
      ))}
      <button type="button" className="mk-add" onClick={() => set((l) => [...l, newAbility()])}>+ {props.add}</button>
    </>
  );
}

/** Things to mark off: consequences and trials. */
export function MarkList({ part, edit, add }: { part: PartOf<'marks'>; edit: Edit; add: string }) {
  type P = PartOf<'marks'>;
  const set = (list: (l: Mark[]) => Mark[], undoable?: string) => changePart<P>(edit, part.id, (p) => ({ ...p, list: list(p.list) }), undoable);
  return (
    <>
      <Area label="How they are marked" hideLabel value={part.pre.text} onChange={(text) => changePart<P>(edit, part.id, (p) => ({ ...p, pre: { text } }))} placeholder="When one is marked, and who chooses" />
      {part.list.map((m, i) => {
        const change = (c: Partial<Mark>) => set((l) => l.map((x) => (x.id === m.id ? fresh(m, c) : x)));
        return (
          <div key={m.id} className="mk-ability">
            <div className="mk-ability-head">
              <span className="mk-boxes" role="group" aria-label={`${m.name || 'Mark'}: ${m.done} of ${m.max} marked`}>
                {Array.from({ length: Math.min(m.max, 12) }, (_, n) => (
                  <button key={n} type="button" className={n < m.done ? 'on' : ''} aria-label={n < m.done ? 'Clear this mark' : 'Mark'} aria-pressed={n < m.done} onClick={() => change({ done: n < m.done ? n : n + 1 })} />
                ))}
              </span>
              <input className="mk-name" value={m.name} onChange={(e) => change({ name: e.target.value.replace(/\*/g, '') })} placeholder="Name" aria-label="Name" autoFocus={!m.name && !m.src && !m.text} />
              {!m.box && (
                <select value={m.max} aria-label="How many times it can be marked" title="How many times it can be marked" onChange={(e) => change({ max: Number(e.target.value), done: Math.min(m.done, Number(e.target.value)) })}>
                  {[...new Set([1, 2, 3, 4, 5, 6, m.max])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>×{n}</option>)}
                </select>
              )}
              <Order what={m.name || 'this'} first={i === 0} last={i === part.list.length - 1} onMove={(by) => set((l) => moved(l, i, i + by), `Moved ${m.name || 'it'}.`)} onRemove={() => set((l) => l.filter((x) => x.id !== m.id), `Removed ${m.name || 'it'}.`)} />
            </div>
            <Area label="What happens" hideLabel value={m.text} onChange={(text) => change({ text })} placeholder="What happens" />
          </div>
        );
      })}
      <button type="button" className="mk-add" onClick={() => set((l) => [...l, newMark()])}>+ {add}</button>
    </>
  );
}

/** A section's heading as a box to type in, with what it is for the players. */
export function SectionHead({ part, edit, gm, removable = true, children }: { part: Part & { head: string | null }; edit: Edit; gm: boolean; removable?: boolean; children?: ReactNode }) {
  const title = headTitle(part.head ?? '');
  const [text, setText] = useState(title);
  useEffect(() => setText(title), [title]);
  const keep = () => {
    const t = text.trim();
    if (!t) return setText(title);
    if (t !== title) edit((parts) => parts.map((p) => (p.id === part.id ? (fresh(p as PartOf<'text'>, { head: withTitle(part.head!, t) }) as Part) : p)));
  };
  return (
    <div className="mk-section-head">
      <input value={text} aria-label="Section" size={Math.max(8, text.length)} onChange={(e) => setText(e.target.value)} onBlur={keep} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      {gm && <span className="df-gm" title="Players never see this section">GM</span>}
      {children}
      {removable && <button type="button" className="quiet" aria-label={`Remove ${title}`} title="Remove this section" onClick={() => edit((parts) => parts.filter((p) => p.id !== part.id), `Removed ${title}.`)}>×</button>}
    </div>
  );
}

/** A section that is only text. `bare`: a table follows its heading, so an empty box is left out. */
export function TextSection({ part, edit, gm, bare }: { part: PartOf<'text'>; edit: Edit; gm: boolean; bare?: boolean }) {
  return (
    <section className="mk-section">
      <SectionHead part={part} edit={edit} gm={gm} />
      {!(bare && !part.text.trim()) && <Area label={headTitle(part.head ?? '')} hideLabel rows={3} value={part.text} onChange={(text) => changePart<PartOf<'text'>>(edit, part.id, (p) => fresh(p, { text }))} />}
    </section>
  );
}
