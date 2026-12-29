import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, makeHref, noteHref } from '../../api';
import { blankTable, dieOf, insertBlock, isDialog, moveBlock, newBlock, readBlocks, removeBlock, withTableRows, writeBlocks, type Block, type BlockOf, type NewBlock } from '../../../shared/blocks';
import { parseFoe, questsByState } from '../../../shared/campaign';
import { rollDice, rowFor } from '../../../shared/dice';
import { noteGroups, type Group } from '../../../shared/groups';
import { loreKind } from '../../../shared/lore';
import { fresh, SCENE_LABELS, type Maker } from '../../../shared/makers';
import { linkFor } from '../../../shared/resolver';
import { readTable } from '../../../shared/tables';
import { isArchived, type NoteMeta } from '../../../shared/types';
import { StartFight } from '../FightPage';
import type { TableProps } from '../tableParts';
import { numbersLine } from './CreatureMaker';
import { Area, Order, useKept } from './fields';
import { MAKER_NAMES, makeNote, notesOf } from './kinds';

/** What can be put in from the vault, and what it is called in the prep. */
const FROM_VAULT: { kind: Maker; name: string; about: string }[] = [
  { kind: 'encounter', name: 'Fight', about: 'Prepared under Encounters' },
  { kind: 'creature', name: 'Creature', about: 'With its numbers' },
  { kind: 'person', name: 'Person', about: 'Someone they meet' },
  { kind: 'place', name: 'Place', about: 'Somewhere they go' },
  { kind: 'item', name: 'Item', about: 'Loot, or something they are after' },
  { kind: 'handout', name: 'Handout', about: 'A letter, a poster, a page' },
  { kind: 'table', name: 'Roll on', about: 'A table you keep' },
  { kind: 'quest', name: 'Quest', about: 'With how far they are' },
];
const kindOf = (n: NoteMeta): Maker | null => (n.heroicPath ? 'path' : FROM_VAULT.some((v) => v.kind === n.type) ? (n.type as Maker) : loreKind(n.type));
const nameFor = (n: NoteMeta) => FROM_VAULT.find((v) => v.kind === kindOf(n))?.name ?? '';

interface Choice {
  name: string;
  about: string;
  make?: () => NewBlock;
  kind?: Maker;
  note?: NoteMeta;
}
const subheading = (level: number): NewBlock => ({ kind: 'heading', level, text: '' });
const writing = (level?: number): Group<Choice>[] => [
  ['Write', [
    { name: 'Text', about: 'Plain writing', make: () => ({ kind: 'text', text: '' }) },
    { name: 'Read aloud', about: 'Boxed text for the players', make: () => ({ kind: 'read', open: '[!example] Read aloud', text: '' }) },
    { name: 'Dialog', about: 'What an NPC says', make: () => ({ kind: 'read', open: '[!dialog]', text: '' }) },
    ...(level ? [{ name: 'Subheading', about: 'Day 1, Upstairs', make: () => subheading(level) }] : []),
    { name: 'Secret', about: 'Players never see it', make: () => ({ kind: 'secret', open: 'secret', text: '' }) },
  ]],
  ['Lists and tables', [
    { name: 'Checklist', about: 'Things to tick off', make: () => ({ kind: 'tasks', items: [{ done: false, text: '' }] }) },
    { name: 'Table', about: 'Rows and columns', make: () => blankTable(false) },
    { name: 'Table to roll on', about: 'A d6, or as many as you need', make: () => blankTable(true) },
  ]],
  ['Parts of a scene', SCENE_LABELS.map((l): Choice => ({ name: l, about: { Notables: 'Who is here', Checks: 'What to roll, and for what', Events: 'What happens, and when', Loot: 'What there is to find' }[l] ?? 'What happens then', make: () => ({ kind: 'label', label: l, text: '- ' }) }))],
];

/** The list that "+" and "/" open. Type to narrow it down, or to find a note by its name. */
function AddMenu(props: TableProps & { level?: number; onPick: (b: NewBlock) => void; onClose: () => void }) {
  const { notes } = props;
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Maker | null>(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const q = query.trim().toLowerCase();
  const has = (n: NoteMeta) => n.title.toLowerCase().includes(q) || n.aliases.some((a) => a.toLowerCase().includes(q));
  const asChoice = (n: NoteMeta): Choice => ({ name: n.title, about: kindOf(n) ? MAKER_NAMES[kindOf(n)!].one : n.type ?? 'Note', note: n });
  const start = (list: NoteMeta[]) => [...list.filter((n) => n.title.toLowerCase().startsWith(q)), ...list.filter((n) => !n.title.toLowerCase().startsWith(q))];
  const groups = useMemo((): [string, Choice[]][] => {
    if (kind) {
      const all = notesOf(kind, notes);
      const exact = all.some((n) => n.title.toLowerCase() === q);
      const list: Group<NoteMeta>[] = q ? [['', start(all.filter(has)).slice(0, 40)]] : kind === 'quest' ? questsByState(notes).map((g) => [g.name, g.quests]) : noteGroups(all);
      const choices = list.map(([name, l]): Group<Choice> => [list.length > 1 ? name : '', l.map((n) => ({ name: n.title, about: n.dead ? 'Dead' : '', note: n }))]);
      return [...choices, ['', [...(q && !exact ? [{ name: `Make “${query.trim()}”`, about: `A new ${MAKER_NAMES[kind].one.toLowerCase()}`, kind }] : [])]] as Group<Choice>].filter(([, l]) => l.length);
    }
    const fits = (c: Choice) => !q || c.name.toLowerCase().includes(q);
    const found = q.length > 1 ? start(notes.filter((n) => !n.drawing && n.type !== 'session' && !isArchived(n.path) && has(n))).slice(0, 8).map(asChoice) : [];
    return ([...writing(props.level).map(([name, l]) => [name, l.filter(fits)]), ['From your vault', FROM_VAULT.map((v): Choice => ({ name: v.name, about: v.about, kind: v.kind })).filter(fits)], ['Notes', found]] as [string, Choice[]][]).filter(([, l]) => l.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, q, notes, props.level]);
  const flat = groups.flatMap(([, l]) => l);
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  useEffect(() => {
    box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [active, groups]);
  const pick = async (c: Choice | undefined) => {
    if (!c || busy) return;
    if (c.make) return props.onPick(c.make());
    if (c.note) return props.onPick({ kind: 'link', label: nameFor(c.note), target: linkFor(c.note.path, notes).slice(2, -2) });
    if (!kind) return setKind(c.kind!), setQuery(''), setActive(0);
    setBusy(true);
    try {
      const path = await makeNote(kind, query, notes);
      props.onPick({ kind: 'link', label: FROM_VAULT.find((v) => v.kind === kind)!.name, target: linkFor(path, [...notes, { path }]).slice(2, -2) });
      await props.onUploaded();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  let n = -1;
  return (
    <div className="bk-menu" ref={box} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && props.onClose()}>
      <input
        autoFocus
        value={query}
        role="combobox"
        aria-expanded
        aria-controls={id}
        aria-activedescendant={flat.length ? `${id}-${active}` : undefined}
        aria-label={kind ? `Which ${MAKER_NAMES[kind].one.toLowerCase()}` : 'What to add'}
        placeholder={kind ? `Find one, or name a new ${MAKER_NAMES[kind].one.toLowerCase()}` : 'Add a table, a fight, or any note by name'}
        onChange={(e) => (setQuery(e.target.value), setActive(0), setError(''))}
        onKeyDown={(e) => {
          if (e.key === 'Escape') props.onClose();
          else if (e.key === 'Backspace' && !query && kind) (setKind(null), setActive(0));
          else if (e.key === 'Enter') void pick(flat[active]);
          else if (flat.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : flat.length - 1)) % flat.length);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
      <div id={id} role="listbox" aria-label="What to add">
        {groups.map(([name, list], g) => (
          <Fragment key={g}>
            {name && <h4>{name}</h4>}
            {list.map((c) => {
              const i = ++n;
              return (
                <button key={`${c.name}-${c.note?.path ?? ''}`} id={`${id}-${i}`} type="button" role="option" tabIndex={-1} aria-selected={i === active} disabled={busy} onMouseDown={(e) => e.preventDefault()} onMouseMove={() => setActive(i)} onClick={() => void pick(c)}>
                  {c.name} <small>{c.about}</small>
                </button>
              );
            })}
          </Fragment>
        ))}
        {!flat.length && <p className="muted small">{kind && !q ? `No ${MAKER_NAMES[kind].many.toLowerCase()} yet. Type a name to make one.` : 'Nothing by that name'}</p>}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}

type Props = TableProps & {
  label: string;
  text: string;
  /** The size of the subheadings inside it; none where a heading would start a scene or a section. */
  level?: number;
  onChange: (text: string, undoable?: string) => void;
  /** Puts a quest's scenes in the prep. */
  onQuest: (n: NoteMeta) => void;
  /** More buttons beside "+ Add". */
  children?: ReactNode;
};

/** Text as blocks that can be added, moved and taken out. */
export function Blocks(props: Props) {
  const { text, onChange, level } = props;
  const [blocks, setBlocks] = useKept(useMemo(() => readBlocks(text), [text]), (a, b) => writeBlocks(a) === writeBlocks(b));
  const [menu, setMenu] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  // Typed into before it is a block of the list.
  const [first] = useState(() => newBlock({ kind: 'text', text: '' }));
  const [wanted, setWanted] = useState<number | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const list = blocks.length ? blocks : [first];
  const set = (next: Block[], undoable?: string) => (setBlocks(next), onChange(writeBlocks(next), undoable));
  const change = (b: Block) => set(list.map((x) => (x.id === b.id ? b : x)));
  // Where typing goes on, in what was just added.
  useEffect(() => {
    if (wanted === null) return;
    const at = el.current?.querySelector<HTMLElement>(`[data-block="${wanted}"] :is(.bk-body textarea, .bk-body input:not([type=checkbox]))`);
    at?.focus();
    if (at instanceof HTMLTextAreaElement) at.setSelectionRange(at.value.length, at.value.length);
    setWanted(null);
  }, [wanted]);
  const add = (at: number, b: NewBlock) => {
    const made = newBlock(b);
    set(insertBlock(blocks.length ? list : [], blocks.length ? at : 0, made));
    setMenu(null);
    setWanted(made.id);
  };
  // Enter in a subheading goes on to the text under it.
  const below = (i: number) => (list[i + 1]?.kind === 'text' ? setWanted(list[i + 1].id) : add(i + 1, { kind: 'text', text: '' }));
  const slash = (b: Block, i: number, put: (text: string) => Block) => (before: string, after: string) => {
    const next = list.map((x) => (x.id === b.id ? put(before.replace(/\n+$/, '')) : x));
    // What was under the "/" goes on under the new block.
    set(after.trim() ? insertBlock(next, i + 1, newBlock({ kind: 'text', text: after })) : next);
    setMenu(i + 1);
  };
  const at = (i: number) => menu === i && <AddMenu {...props} level={level} onPick={(b) => add(i, b)} onClose={() => (setMenu(null), i > 0 && setWanted(list[i - 1]?.id ?? null))} />;
  return (
    <div className="bk" ref={el}>
      {at(0)}
      {list.map((b, i) => (
        <Fragment key={b.id}>
          <div
            className={`bk-row bk-${b.kind}${drag === b.id ? ' dragged' : ''}${over === i ? ' over' : ''}${over === list.length && i === list.length - 1 ? ' over-end' : ''}`}
            data-block={b.id}
            onDragOver={(e) => {
              if (drag === null) return;
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              setOver(e.clientY > r.top + r.height / 2 ? i + 1 : i);
            }}
            onDrop={(e) => {
              if (drag === null) return;
              e.preventDefault();
              if (over !== null) set(moveBlock(list, drag, over), 'Moved it.');
              setDrag(null);
              setOver(null);
            }}
          >
            <span className="bk-grip">
              <button type="button" className="quiet" title="Add something below" aria-label={`Add something below ${what(b)}`} onClick={() => setMenu(i + 1)}>+</button>
              {list.length > 1 && <span draggable title="Drag to move" aria-hidden="true" onDragStart={(e) => (e.dataTransfer.setData('text/plain', ''), (e.dataTransfer.effectAllowed = 'move'), setDrag(b.id))} onDragEnd={() => (setDrag(null), setOver(null))}>⠿</span>}
            </span>
            <div className="bk-body"><Body {...props} block={b} only={!blocks.length} onBlock={change} onEnter={() => below(i)} slash={(put) => slash(b, i, put)} /></div>
            {blocks.length > 0 && <Order what={what(b)} first={i === 0} last={i === list.length - 1} onMove={(by) => set(moveBlock(list, b.id, by < 0 ? i - 1 : i + 2), 'Moved it.')} onRemove={() => set(removeBlock(list, b.id), `Removed ${what(b)}.`)} />}
          </div>
          {at(i + 1)}
        </Fragment>
      ))}
      <div className="mk-adds">
        <button type="button" aria-label={`Add to ${props.label}`} onClick={() => setMenu(list.length)}>+ Add</button>
        {!!level && <button type="button" aria-label={`Add a subheading to ${props.label}`} onClick={() => add(list.length, subheading(level))}>+ Subheading</button>}
        {props.children}
      </div>
    </div>
  );
}

const what = (b: Block) => (b.kind === 'link' ? b.target.split('|').pop()!.split('/').pop()! : b.kind === 'label' ? b.label.replace(/:$/, '') : { text: 'the text', heading: b.kind === 'heading' && b.text.trim() ? b.text : 'the subheading', read: isDialog(b) ? 'the dialog' : 'the boxed text', tasks: 'the checklist', table: 'the table', secret: 'the secret' }[b.kind]);

function Body(props: Props & { block: Block; only: boolean; onBlock: (b: Block) => void; onEnter: () => void; slash: (put: (text: string) => Block) => (before: string, after: string) => void }) {
  const { block: b, onBlock } = props;
  const put = (text: string) => fresh(b as BlockOf<'text'>, { text }) as Block;
  switch (b.kind) {
    case 'text':
      return <Area label={props.label} hideLabel value={b.text} rows={1} onChange={(t) => onBlock(put(t))} onSlash={props.slash(put)} placeholder="Write, or type / to add a table, a fight or anything else" />;
    case 'heading':
      return <input className="bk-heading" value={b.text} aria-label="Subheading" placeholder="Subheading" onChange={(e) => onBlock(fresh(b, { text: e.target.value }))} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), props.onEnter())} />;
    case 'read': {
      const [, mark, title] = /^(\[!\w+\][+-]?)\s*(.*)$/.exec(b.open) ?? [];
      const says = isDialog(b);
      return (
        <div className={says ? 'bk-box says' : 'bk-box'}>
          {mark ? <input value={title} aria-label={says ? 'Who is speaking' : 'Title of the box'} placeholder={says ? 'Who is speaking' : 'Read aloud'} onChange={(e) => onBlock(fresh(b, { open: `${mark} ${e.target.value}` }))} /> : null}
          <Area label={title || (says ? 'Dialog' : 'Quote')} hideLabel value={b.text} rows={2} onChange={(t) => onBlock(put(t))} placeholder={says ? 'What they say' : 'What you read to them'} />
        </div>
      );
    }
    case 'secret': {
      const who = /for\s*=\s*"?([^"]+)"?/i.exec(b.open)?.[1];
      return <div className="bk-box gm"><small>{who ? `Only for ${who}` : 'Players never see this'}</small><Area label="Secret" hideLabel value={b.text} rows={2} onChange={(t) => onBlock(put(t))} placeholder="What is really going on" /></div>;
    }
    case 'label':
      return (
        <>
          <input className="bk-label" value={b.label} aria-label="What this is" onChange={(e) => onBlock(fresh(b, { label: e.target.value }))} />
          <Area label={b.label} hideLabel value={b.text} rows={1} onChange={(t) => onBlock(put(t))} onSlash={props.slash(put)} placeholder="- " />
        </>
      );
    case 'tasks':
      return <Checklist block={b} onBlock={onBlock} />;
    case 'table':
      return <Grid block={b} onBlock={onBlock} />;
    case 'link':
      return <Card {...props} block={b} />;
  }
}

function Checklist({ block, onBlock }: { block: BlockOf<'tasks'>; onBlock: (b: Block) => void }) {
  const el = useRef<HTMLUListElement>(null);
  const [go, setGo] = useState<number | null>(null);
  useEffect(() => {
    if (go !== null) el.current?.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])')[go]?.focus();
    setGo(null);
  }, [go]);
  const set = (items: BlockOf<'tasks'>['items']) => onBlock(fresh(block, { items }));
  return (
    <ul className="bk-tasks" ref={el}>
      {block.items.map((t, i) => (
        <li key={i} className={t.done ? 'done' : ''}>
          <input type="checkbox" checked={t.done} aria-label={`${t.text || 'This'} is done`} onChange={(e) => set(block.items.map((x, n) => (n === i ? { ...x, done: e.target.checked } : x)))} />
          <input
            value={t.text}
            aria-label={`Item ${i + 1}`}
            placeholder="Something to do or find"
            onChange={(e) => set(block.items.map((x, n) => (n === i ? { ...x, text: e.target.value } : x)))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (set([...block.items.slice(0, i + 1), { done: false, text: '' }, ...block.items.slice(i + 1)]), setGo(i + 1));
              else if (e.key === 'Backspace' && !t.text && block.items.length > 1) (set(block.items.filter((_, n) => n !== i)), setGo(Math.max(0, i - 1)));
              else return;
              e.preventDefault();
            }}
          />
        </li>
      ))}
    </ul>
  );
}

function Grid({ block: b, onBlock }: { block: BlockOf<'table'>; onBlock: (b: Block) => void }) {
  const die = dieOf(b);
  const [rolled, setRolled] = useState<{ total: number; row: number } | null>(null);
  const put = (next: Block) => (setRolled(null), onBlock(next));
  const cell = (r: number, c: number, v: string) => put(fresh(b, { rows: b.rows.map((row, n) => (n === r ? b.head.map((_, k) => (k === c ? v : row[k] ?? '')) : row)) }));
  const dropColumn = (c: number) => put(fresh(b, { head: b.head.filter((_, k) => k !== c), rule: b.rule.filter((_, k) => k !== c), rows: b.rows.map((r) => r.filter((_, k) => k !== c)) }));
  const roll = () => {
    const total = rollDice(die!)?.total ?? 0;
    setRolled({ total, row: rowFor(total, b.rows.map((r) => (r[0] ?? '').replace(/\*/g, ''))) });
  };
  return (
    <div className="bk-grid">
      <table>
        <thead>
          <tr>
            {b.head.map((h, c) => (
              <th key={c} className={die && !c ? 'die' : undefined}>
                <input value={h} aria-label={`Heading of column ${c + 1}`} onChange={(e) => put(fresh(b, { head: b.head.map((x, k) => (k === c ? e.target.value : x)) }))} />
                {b.head.length > 1 && !(die && !c) && <button type="button" className="quiet" title="Remove this column" aria-label={`Remove the column ${h || c + 1}`} onClick={() => dropColumn(c)}>×</button>}
              </th>
            ))}
            <th><button type="button" className="quiet" title="Add a column" aria-label="Add a column" onClick={() => put(fresh(b, { head: [...b.head, ''], rule: [...b.head.map((_, k) => b.rule[k] ?? '---'), '---'], rows: b.rows.map((r) => [...b.head.map((_, k) => r[k] ?? ''), '']) }))}>+</button></th>
          </tr>
        </thead>
        <tbody>
          {b.rows.map((r, i) => (
            <tr key={i} className={rolled?.row === i ? 'hit' : undefined}>
              {b.head.map((h, c) => (
                <td key={c}>{die && !c ? <input value={r[c] ?? ''} aria-label={`Rolls for row ${i + 1}`} onChange={(e) => cell(i, c, e.target.value)} /> : <Area label={`${h || `Column ${c + 1}`}, row ${i + 1}`} hideLabel rows={1} value={r[c] ?? ''} onChange={(v) => cell(i, c, v)} />}</td>
              ))}
              <td><button type="button" className="quiet" title="Remove this row" aria-label={`Remove row ${i + 1}`} onClick={() => put(withTableRows(b, b.rows.filter((_, n) => n !== i)))}>×</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mk-adds">
        <button type="button" onClick={() => put(withTableRows(b, [...b.rows, b.head.map(() => '')]))}>+ Row</button>
        {die && b.rows.length > 0 && <button type="button" onClick={roll}>Roll {die}</button>}
        {rolled && <span role="status"><b>{rolled.total}</b>{rolled.row < 0 && ': no row for that number'}</span>}
      </div>
    </div>
  );
}

/** A note of the vault, with what the other makers know about it and what can be done with it. */
function Card(props: Props & { block: BlockOf<'link'>; onBlock: (b: Block) => void }) {
  const { block: b, ctx } = props;
  const [target, shown] = b.target.split('|');
  const note = ctx.lookup(target);
  const kind = note && kindOf(note);
  const [result, setResult] = useState('');
  const about = !note
    ? 'There is no note with this name yet'
    : kind === 'creature'
      ? numbersLine(note)
      : kind === 'encounter'
        ? note.foes?.map((f) => parseFoe(f)).map((f) => (f.count > 1 ? `${f.count} × ${f.name}` : f.name)).join(', ') || 'Nobody in it yet'
        : kind === 'quest' && note.quest?.total
          ? `${note.quest.done} of ${note.quest.total} done${note.quest.next ? `. Next: ${note.quest.next}` : ''}`
          : '';
  const roll = async () => {
    try {
      const table = readTable(await api.read(note!.path));
      const total = table && (rollDice(table.die)?.total ?? 0);
      setResult(!table ? 'It has no table to roll on yet.' : `${total}: ${table.rows[rowFor(total!, table.rows.map((r) => r.roll))]?.text ?? 'no row for that number'}`);
    } catch (e) {
      props.onError(`Could not read it: ${(e as Error).message}`);
    }
  };
  return (
    <div className={`bk-card${note ? '' : ' missing'}`}>
      <input value={b.label} aria-label="What it is here" placeholder="Label" size={Math.max(6, b.label.length)} onChange={(e) => props.onBlock(fresh(b, { label: e.target.value }))} />
      <div>
        {note ? <a href={kind ? makeHref(kind, note.path) : noteHref(note.path)}>{shown || note.title}</a> : <strong>{shown || target}</strong>}
        {about && <small>{about}</small>}
        {note?.summary && <p>{note.summary}</p>}
        {result && <p role="status">{result}</p>}
      </div>
      {note && kind === 'encounter' && !!note.foes?.length && <StartFight note={note} />}
      {note && kind === 'table' && <button type="button" onClick={() => void roll()}>Roll</button>}
      {note && kind === 'quest' && <button type="button" title="Copies the scenes not yet done into this prep" onClick={() => props.onQuest(note)}>Add its scenes</button>}
    </div>
  );
}
