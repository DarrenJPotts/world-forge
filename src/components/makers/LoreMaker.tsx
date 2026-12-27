import { useContext, useId, useMemo, useState } from 'react';
import { makeHref, noteHref } from '../../api';
import { linkTypes, linkValue, shownValue } from '../../../shared/details';
import { setFrontmatterField } from '../../../shared/frontmatter';
import { iconFor } from '../../../shared/icons';
import { readSpans, setSpans } from '../../../shared/history';
import { someIdeas, type IdeaKind } from '../../../shared/ideas';
import { knowsLine, LORE_FORMS, LORE_TYPES, listRows, listText, loreKind, readKnows, type Knows, type LoreField, type LoreKind } from '../../../shared/lore';
import { addPart, fresh, gmParts, headTitle, newId, promptOf, type Part, type PartOf } from '../../../shared/makers';
import type { Frontmatter } from '../../../shared/markdown';
import { NAME_KINDS, NAME_STYLES, readNameBook, setNames, setWords, type NameKind } from '../../../shared/names';
import { imageTarget } from '../../../shared/render';
import { typeSingular, type NoteMeta } from '../../../shared/types';
import { Chips, NoteOptions, Picture, Typed } from '../DetailsForm';
import { Face, type TableProps } from '../tableParts';
import { Area, changePart, Detail, Names, Order, SectionHead, TextSection, useKept } from './fields';
import { NamePicker } from './NamePicker';
import type { Making } from './useMaker';

type FormProps = TableProps & { path: string; making: Making; data: Frontmatter };
const GM_HEAD = /^(gm|dm)\b/i;
const texts = (v: unknown) => (Array.isArray(v) ? v.flat(2) : v == null || v === '' ? [] : [v]).map(String);

/** A detail that names several notes. */
function ManyDetail({ field, data, making }: { field: LoreField; data: Frontmatter; making: Making }) {
  const notes = useContext(Names);
  const id = useId();
  const byName = (v: string) => notes.find((n) => n.title === shownValue(v));
  return (
    <div className="mk-line">
      <span>{field.label}</span>
      <Chips values={texts(data[field.key])} label={field.label} list={id} make={(t) => linkValue(t, notes)} hrefOf={(v) => (byName(v) ? noteHref(byName(v)!.path) : null)} onSave={(v) => making.details((raw) => setFrontmatterField(raw, field.key, v))} placeholder="Add a name…" />
      <NoteOptions id={id} notes={notes} types={linkTypes(field.key) ?? []} />
    </div>
  );
}

/** A detail with a button that suggests something to start from. */
function Field({ field, data, making, type }: { field: LoreField; data: Frontmatter; making: Making; type: string }) {
  if (field.many) return <ManyDetail field={field} data={data} making={making} />;
  const detail = <Detail name={field.key} label={field.label} long={field.long} type={type} data={data} onSet={making.setField} placeholder={field.hint} />;
  if (!field.idea) return detail;
  const now = shownValue(data[field.key]);
  return (
    <div className={`mk-idea${field.long ? ' wide' : ''}`}>
      {detail}
      <button type="button" className="tb-link" onClick={() => making.details((raw) => setFrontmatterField(raw, field.key, someIdeas(field.idea!, 1, [now])[0]), now ? `Replaced “${field.label}”.` : undefined)}>{now ? 'Another idea' : 'Suggest'}</button>
    </div>
  );
}

/** Whom they know, and how. */
function Acquaintances({ data, making }: { data: Frontmatter; making: Making }) {
  const notes = useContext(Names);
  const id = useId();
  const [list, setList] = useKept(readKnows(data), (a, b) => JSON.stringify(a.filter((k) => k.who.trim())) === JSON.stringify(b));
  const set = (next: Knows[], undoable?: string) => {
    setList(next);
    const lines = next.filter((k) => k.who.trim()).map(knowsLine);
    making.details((raw) => setFrontmatterField(raw, 'relations', lines.length ? lines : null), undoable);
  };
  return (
    <section className="mk-section">
      <h2>Who they know</h2>
      {list.map((k, i) => (
        <div key={i} className="lr-knows">
          <Typed label="Who" value={shownValue(k.who)} list={`${id}-who`} placeholder="Name" onSave={(who) => set(list.map((x, n) => (n === i ? { ...x, who: linkValue(who, notes) } : x)))} />
          <Typed label="How they know them" value={k.how} list={`${id}-how`} placeholder="Rival, old friend, owes them money…" onSave={(how) => set(list.map((x, n) => (n === i ? { ...x, how } : x)))} />
          <button type="button" className="tb-link" onClick={() => set(list.map((x, n) => (n === i ? { ...x, how: someIdeas('bond', 1, [x.how])[0] } : x)))}>Suggest</button>
          <button type="button" className="quiet" aria-label={`Remove ${shownValue(k.who) || 'this'}`} title="Remove" onClick={() => set(list.filter((_, n) => n !== i), k.who ? `Removed ${shownValue(k.who)}.` : undefined)}>×</button>
        </div>
      ))}
      <NoteOptions id={`${id}-who`} notes={notes} types={['character', 'organization']} />
      <datalist id={`${id}-how`}>{someIdeas('bond', 99).map((b) => <option key={b} value={b} />)}</datalist>
      <button type="button" className="mk-add" onClick={() => setList([...list, { who: '', how: '' }])}>+ Someone</button>
    </section>
  );
}

const YEARS = [['rulers', 'ruled it'], ['held_by', 'held the land']] as const;

/** Who ruled a place, and when: kept in its details, and shown on the timeline. */
function Reigns({ data, making }: { data: Frontmatter; making: Making }) {
  const notes = useContext(Names);
  const id = useId();
  const written = YEARS.flatMap(([key]) => readSpans(data[key]).map((s) => ({ key: key as string, ...s })));
  const [list, setList] = useKept(written, (a, b) => JSON.stringify(a.filter((r) => r.who.trim())) === JSON.stringify(b));
  const set = (next: typeof written, undoable?: string) => {
    setList(next);
    making.details((raw) => YEARS.reduce((r, [key]) => (data[key] === undefined && !next.some((x) => x.key === key && x.who.trim()) ? r : setSpans(r, key, () => next.filter((x) => x.key === key && x.who.trim()))), raw), undoable);
  };
  const put = (i: number, change: Partial<(typeof written)[number]>) => set(list.map((x, n) => (n === i ? { ...x, ...change } : x)));
  const year = (t: string) => (/^\s*-?\d+\s*$/.test(t) ? Number(t) : null);
  return (
    <section className="mk-section">
      <h2>Who ruled, and when</h2>
      {list.map((r, i) => (
        <div key={i} className="lr-reign">
          <Typed label="Who" value={shownValue(r.who)} list={id} placeholder="A person or a faction" onSave={(who) => put(i, { who: linkValue(who, notes) })} />
          <select aria-label="What they did" value={r.key} onChange={(e) => put(i, { key: e.target.value })}>{YEARS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
          <Typed label="From the year" numeric value={r.from?.toString() ?? ''} placeholder="From" onSave={(t) => put(i, { from: year(t) })} />
          <Typed label="Until the year" numeric value={r.to?.toString() ?? ''} placeholder="Until" onSave={(t) => put(i, { to: year(t) })} />
          <button type="button" className="quiet" aria-label={`Remove ${shownValue(r.who) || 'this'}`} title="Remove" onClick={() => set(list.filter((_, n) => n !== i), r.who ? `Removed ${shownValue(r.who)}.` : undefined)}>×</button>
        </div>
      ))}
      <NoteOptions id={id} notes={notes} types={['character', 'organization', 'faction']} />
      <button type="button" className="mk-add" onClick={() => setList([...list, { key: 'rulers', who: '', from: null, to: null }])}>+ Ruler</button>
    </section>
  );
}

/** A section written as a list, one box for each line. */
function RowsSection({ part, making, gm, one, idea }: { part: PartOf<'text'>; making: Making; gm: boolean; one: string; idea?: IdeaKind }) {
  // The list is written without the space at the end of a line, which is where the next word starts.
  const [rows, setRows] = useKept(listRows(part.text) ?? [], (x, y) => x.length === y.length && x.every((r, i) => r.trim() === y[i].trim()));
  const set = (next: string[], undoable?: string) => {
    setRows(next);
    changePart<PartOf<'text'>>(making.edit, part.id, (p) => fresh(p, { text: listText(next) }), undoable);
  };
  const swap = (i: number, by: number) => {
    const next = [...rows];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    set(next);
  };
  return (
    <section className="mk-section">
      <SectionHead part={part} edit={making.edit} gm={gm} />
      {rows.map((r, i) => (
        <div key={i} className="lr-row">
          <Area label={`${one} ${i + 1}`} hideLabel rows={1} value={r} onChange={(v) => set(rows.map((x, n) => (n === i ? v.replace(/\n/g, ' ') : x)))} />
          <Order what={`this ${one}`} first={i === 0} last={i === rows.length - 1} onMove={(by) => swap(i, by)} onRemove={() => set(rows.filter((_, n) => n !== i), `Removed a ${one}.`)} />
        </div>
      ))}
      <div className="mk-adds">
        <button type="button" onClick={() => set([...rows, ''])}>+ {one[0].toUpperCase() + one.slice(1)}</button>
        {idea && <button type="button" onClick={() => set([...rows.filter((r) => r.trim()), ...someIdeas(idea, 1, rows)])}>Suggest one</button>}
      </div>
    </section>
  );
}

const NAME_HINTS: Record<NameKind, string> = { people: 'Orla, Bram, Isbet…', families: 'Harrow, Penhallow…', places: 'Thornwick, Marrowgate…' };
const NAMES_HEAD = /^names$/i;
const WORDS_HEAD = /^(words?|vocabulary|lexicon)$/i;

/** Example names, and new ones made from them. */
function NamesSection({ part, making, path, gm }: { part: PartOf<'text'>; making: Making; path: string; gm: boolean }) {
  const notes = useContext(Names);
  const [kind, setKind] = useState<NameKind>('people');
  const [spare, setSpare] = useState(false);
  const book = readNameBook(`## Names\n\n${part.text}`);
  const set = (k: NameKind, names: string[]) =>
    changePart<PartOf<'text'>>(making.edit, part.id, (p) => fresh(p, { text: setNames(`## Names\n\n${promptOf(p.text) ? '' : p.text}`, k, names).replace(/^## Names\n+/, '') }));
  // What is typed here counts at once, before it is saved and read back.
  const now = useMemo(() => notes.map((n) => (n.path === path ? { ...n, names: { people: [], families: [], places: [], ...book, words: n.names?.words ?? [] } } : n)), [notes, path, JSON.stringify(book)]); // eslint-disable-line react-hooks/exhaustive-deps
  const kinds = Object.keys(NAME_KINDS) as NameKind[];
  return (
    <section className="mk-section">
      <SectionHead part={part} edit={making.edit} gm={gm} />
      <p className="muted small">A handful of each is enough. New names are made to sound like them.</p>
      {kinds.map((k) => <NameList key={k} label={NAME_KINDS[k]} hint={NAME_HINTS[k]} names={book?.[k] ?? []} onSave={(n) => set(k, n)} />)}
      <div className="mk-adds">
        <select value="" aria-label="Fill in example names" onChange={(e) => {
          const s = NAME_STYLES.find((x) => x.id === e.target.value);
          if (s) making.edit((ps) => ps.map((p) => (p.id === part.id ? fresh(p as PartOf<'text'>, { text: kinds.reduce((t, k) => setNames(t, k, s[k]), `## Names\n\n${promptOf((p as PartOf<'text'>).text) ? '' : (p as PartOf<'text'>).text}`).replace(/^## Names\n+/, '') }) : p)), 'Filled in example names.');
        }}>
          <option value="">Start from ready-made names…</option>
          {NAME_STYLES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button type="button" aria-expanded={spare} onClick={() => setSpare(!spare)}>{spare ? 'Hide new names' : 'Try new names'}</button>
      </div>
      {spare && (
        <div className="nm-try">
          <div className="segmented" role="group" aria-label="Names of">{kinds.map((k) => <button key={k} type="button" className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>{NAME_KINDS[k]}</button>)}</div>
          <NamePicker notes={now} kind={kind} from={path} pickLabel="Keep this one as an example" onPick={(n) => set(kind, [...(book?.[kind] ?? []), n])} />
        </div>
      )}
    </section>
  );
}

function NameList({ label, hint, names, onSave }: { label: string; hint: string; names: string[]; onSave: (names: string[]) => void }) {
  return (
    <div className="mk-line lr-names">
      <span>{label}</span>
      <Typed long label={label} value={names.join(', ')} placeholder={hint} onSave={(t) => onSave(t.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean))} />
    </div>
  );
}

/** A language's words, and place names made of them. */
function WordsSection({ part, making, path, gm }: { part: PartOf<'text'>; making: Making; path: string; gm: boolean }) {
  const notes = useContext(Names);
  const read = readNameBook(`## Words\n\n${part.text}`)?.words ?? [];
  const [words, setWordList] = useKept(read, (a, b) => JSON.stringify(a.filter(([w]) => w.trim())) === JSON.stringify(b));
  const set = (next: [string, string][], undoable?: string) => {
    setWordList(next);
    changePart<PartOf<'text'>>(making.edit, part.id, (p) => fresh(p, { text: setWords(promptOf(p.text) ? '' : p.text, next) }), undoable);
  };
  const now = useMemo(() => notes.map((n) => (n.path === path ? { ...n, names: { people: [], families: [], places: [], ...n.names, words: read } } : n)), [notes, path, JSON.stringify(read)]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="mk-section">
      <SectionHead part={part} edit={making.edit} gm={gm} />
      {words.map(([w, m], i) => (
        <div key={i} className="lr-word">
          <input value={w} aria-label="Word" placeholder="var" onChange={(e) => set(words.map((x, n) => (n === i ? [e.target.value.replace(/\|/g, ''), x[1]] : x)))} />
          <input value={m} aria-label={`What ${w || 'it'} means`} placeholder="red" onChange={(e) => set(words.map((x, n) => (n === i ? [x[0], e.target.value.replace(/\|/g, '')] : x)))} />
          <button type="button" className="quiet" aria-label={`Remove ${w || 'this word'}`} title="Remove" onClick={() => set(words.filter((_, n) => n !== i), `Removed ${w || 'a word'}.`)}>×</button>
        </div>
      ))}
      <button type="button" className="mk-add" onClick={() => setWordList([...words, ['', '']])}>+ Word</button>
      {read.length > 1 && (
        <div className="nm-try">
          <p className="muted small">Place names made of these words. Pick one to copy it.</p>
          <NamePicker notes={now} kind="places" from={path} pickLabel="Copy this name" onPick={(n) => void navigator.clipboard?.writeText(n)} />
        </div>
      )}
    </section>
  );
}

export function LoreForm(props: FormProps & { kind: LoreKind }) {
  const { making, data, ctx, kind } = props;
  const { parts, edit, setField } = making;
  const type = typeof data.type === 'string' && LORE_FORMS[data.type.trim().toLowerCase()] ? data.type.trim().toLowerCase() : LORE_TYPES[kind][0];
  const form = LORE_FORMS[type];
  const gm = gmParts(parts);
  const image = imageTarget(data.image);
  // What stands over the sections, which may be under the note's own name as a heading.
  const written = (p: PartOf<'text'>) => p.text.replace(/%%[\s\S]*?%%/g, '').trim();
  const tops = parts.filter((p): p is PartOf<'text'> => p.kind === 'text' && (p.head === null || /^#\s/.test(p.head)) && !!written(p)).slice(0, 1);
  const titleOf = (p: Part) => ('head' in p && p.head !== null ? headTitle(p.head) : '');
  const bare = (s: string) => s.replace(/^(gm|dm)\s*[:-]\s*/i, '').toLowerCase();
  const about = (p: Part) => form.sections.find((s) => bare(s.title) === bare(titleOf(p)));
  const missing = [...form.sections, ...(kind === 'culture' || kind === 'species' ? [{ title: 'Names', hint: '' }] : kind === 'language' ? [{ title: 'Words', hint: '' }] : [])].filter((s) => !parts.some((p) => bare(titleOf(p)) === bare(s.title)));
  // Sections keep the order the form lists them in.
  const add = (title: string) => {
    const at = form.sections.findIndex((s) => s.title === title);
    const later = form.sections.slice(at + 1).map((s) => bare(s.title));
    edit((ps) => addPart(ps, { id: newId(), kind: 'text', head: `## ${title}`, text: '' }, at < 0 ? /^(history|(gm|dm)\s*(notes|$))/i : new RegExp(`^(${[...later, '(gm|dm) notes'].join('|')})`, 'i')));
  };
  const empty = [...form.fields, ...form.gm].filter((f) => f.idea && !shownValue(data[f.key]).trim());
  const lists = form.sections.filter((s) => s.rows && s.idea);
  const listPart = (title: string) => parts.find((p): p is PartOf<'text'> => p.kind === 'text' && p.head !== null && bare(titleOf(p)) === bare(title));
  const emptyLists = lists.filter((s) => !(listPart(s.title) && (listRows(listPart(s.title)!.text)?.some((r) => r.trim()) ?? true)));
  const fill = () => {
    making.all(
      (raw) => empty.reduce((r, f) => setFrontmatterField(r, f.key, someIdeas(f.idea!)[0]), raw),
      (ps) => emptyLists.reduce((list, s) => {
        const text = listText(someIdeas(s.idea!, 3));
        const old = listPart(s.title);
        return old ? list.map((p) => (p.id === old.id ? fresh(p as PartOf<'text'>, { text }) : p)) : addPart(list, { id: newId(), kind: 'text', head: `## ${s.title}`, text }, /^(history|(gm|dm)\s*(notes|$))/i);
      }, ps),
      'Filled in what was empty.',
    );
  };
  return (
    <>
      <div className="mk-item-top">
        <Picture label="Picture" value={data.image} url={image ? ctx.fileUrl(image) : null} crest={iconFor(type)} onSet={(v) => setField('image', v)} notePath={props.path} files={props.files} onUploaded={props.onUploaded} />
        <div className="mk-details">
          {LORE_TYPES[kind].length > 1 && (
            <label className="mk-line"><span>Kind</span><select value={type} onChange={(e) => setField('type', e.target.value)}>{LORE_TYPES[kind].map((t) => <option key={t} value={t}>{typeSingular(t)}</option>)}</select></label>
          )}
          {form.fields.map((f) => <Field key={f.key} field={f} data={data} making={making} type={type} />)}
        </div>
      </div>
      {(empty.length > 0 || emptyLists.length > 0) && (kind === 'person' || kind === 'place') && (
        <p className="lr-fill"><button type="button" onClick={fill}>Fill in what’s empty</button> <span className="muted small">Something to start from in each empty box. What you wrote stays.</span></p>
      )}
      {form.gm.length > 0 && (
        <section className="mk-section lr-gm">
          <h2>Only you know <span className="df-gm" title="Players never see this">GM</span></h2>
          <div className="mk-details">{form.gm.map((f) => <Field key={f.key} field={f} data={data} making={making} type={type} />)}</div>
        </section>
      )}
      {kind === 'person' && <Acquaintances data={data} making={making} />}
      {kind === 'place' && <Reigns data={data} making={making} />}
      {tops.map((t) => <section key={t.id} className="mk-section"><Area label="At the top of the page" rows={3} value={t.text} onChange={(text) => changePart<PartOf<'text'>>(edit, t.id, (p) => fresh(p, { text }))} /></section>)}
      {parts.map((p) => {
        if (p.kind !== 'text' || p.head === null || tops.includes(p) || (/^#\s/.test(p.head) && !written(p))) return null;
        const title = titleOf(p);
        const known = about(p);
        const hidden = gm.has(p.id);
        if (NAMES_HEAD.test(title) && kind !== 'person') return <NamesSection key={p.id} part={p} making={making} path={props.path} gm={hidden} />;
        if (WORDS_HEAD.test(title) && kind === 'language') return <WordsSection key={p.id} part={p} making={making} path={props.path} gm={hidden} />;
        if (known?.rows && listRows(p.text)) return <RowsSection key={p.id} part={p} making={making} gm={hidden} one={known.rows} idea={known.idea} />;
        return <TextSection key={p.id} part={p} edit={edit} gm={hidden} />;
      })}
      <div className="mk-adds">
        {missing.map((s) => <button key={s.title} type="button" title={s.hint} onClick={() => add(s.title)}>+ {s.title.replace(GM_HEAD, '').replace(/^\W+/, '')}</button>)}
        {!parts.some((p) => /^(gm|dm) notes/i.test(titleOf(p))) && <button type="button" title="Only you see this section" onClick={() => edit((ps) => [...ps, { id: newId(), kind: 'text', head: '## GM Notes', text: '' }])}>+ GM Notes</button>}
        <button type="button" onClick={() => edit((ps) => addPart(ps, { id: newId(), kind: 'text', head: '## Notes', text: '' }, GM_HEAD))}>+ Section</button>
      </div>
    </>
  );
}

/** One in the list of people, places or the rest. */
export function LoreCard({ note, notes, href, ctx }: { note: NoteMeta; notes: NoteMeta[]; href: string } & Pick<TableProps, 'ctx'>) {
  const title = (kind: string) => note.ties?.filter((t) => t.kind === kind).map((t) => notes.find((n) => n.path === t.path)?.title).filter(Boolean).join(', ');
  const here = (kinds: string[]) => notes.filter((n) => n.type === 'character' && n.ties?.some((t) => t.path === note.path && kinds.includes(t.kind))).length;
  const kind = loreKind(note.type);
  const count = kind === 'person' ? 0 : here(kind === 'place' ? ['lives'] : ['culture', 'faith', 'species', 'speaks']);
  const facts = kind === 'person' ? [title('lives'), title('culture'), note.dead ? 'Dead' : ''] : [note.type === LORE_TYPES[kind!][0] ? '' : typeSingular(note.type), title('within'), count ? `${count} ${count === 1 ? 'person' : 'people'}` : ''];
  return (
    <>
      <Face name={note.title} img={ctx.fileUrl(note.image)} />
      <div>
        <a href={href}>{note.title}</a>
        <small>{facts.filter(Boolean).join(' · ')}</small>
        {note.summary && <p>{note.summary}</p>}
      </div>
    </>
  );
}

export const loreHref = (n: NoteMeta) => (loreKind(n.type) ? makeHref(loreKind(n.type)!, n.path) : noteHref(n.path));
