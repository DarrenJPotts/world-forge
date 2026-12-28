import { useMemo, useState } from 'react';
import { rollDice, rowFor } from '../../../shared/dice';
import { someIdeas, type IdeaKind } from '../../../shared/ideas';
import { fresh, gmParts, newId, type Part, type PartOf } from '../../../shared/makers';
import type { Frontmatter } from '../../../shared/markdown';
import { dieFor, FROM_WORLD, fromWorld, isPlain, numbered, readTable, withRows, writeTable, type RollTable, type TableRow, type WorldSource } from '../../../shared/tables';
import type { TableProps } from '../tableParts';
import { Area, Detail, Line, Order, TextSection, useKept } from './fields';
import type { Making } from './useMaker';
import type { Group } from '../../../shared/groups';
import { Options } from '../Options';

const IDEAS: Group<[IdeaKind, string]>[] = [
  ['People', [['want', 'What people want'], ['secret', 'Secrets'], ['work', 'Trades']]],
  ['Around town', [['rumour', 'Rumours'], ['shop', 'Shops'], ['custom', 'Customs']]],
  ['On the road', [['trouble', 'Troubles'], ['loot', 'Loot']]],
];
const swap = (list: TableRow[], i: number, by: number) => list.map((r, n) => (n === i ? list[i + by] : n === i + by ? list[i] : r));
type P = PartOf<'text'>;
const cellsOf = (t: RollTable) => JSON.stringify([t.die, t.head, ...t.rows.flatMap((r) => [r.roll, r.text])].map((c) => c.trim()));
const sameTable = (a: RollTable, b: RollTable) => cellsOf(a) === cellsOf(b);
const EMPTY: RollTable = { die: 'd6', head: 'Result', rows: [] };

export function TableForm(props: TableProps & { path: string; making: Making; data: Frontmatter }) {
  const { making, data, notes } = props;
  const { parts, edit, setField } = making;
  const gm = gmParts(parts);
  const at = parts.find((p): p is P => p.kind === 'text' && !!readTable(p.text));
  const written = useMemo(() => (at ? readTable(at.text)! : EMPTY), [at]);
  // Cells are written without the space at their end, which is where the next word starts.
  const [table, setTable] = useKept(written, sameTable);
  const [rolled, setRolled] = useState<{ total: number; row: number } | null>(null);
  const set = (next: RollTable, undoable?: string) => {
    setRolled(null);
    setTable(next);
    edit((ps) => {
      if (at) return ps.map((p) => (p.id === at.id ? fresh(p as P, { text: writeTable((p as P).text, next) }) : p));
      const intro = ps.find((p): p is P => p.kind === 'text' && p.head === null);
      return intro ? ps.map((p) => (p.id === intro.id ? fresh(intro, { text: writeTable(intro.text, next).trim() }) : p)) : [{ id: newId(), kind: 'text', head: null, text: writeTable('', next).trim() } as Part, ...ps];
    }, undoable);
  };
  const rows = (next: TableRow[], undoable?: string) => set(withRows(table, next), undoable);
  const add = (texts: string[]) => {
    const known = new Set(table.rows.map((r) => r.text));
    const news = texts.filter((t) => !known.has(t));
    if (news.length) rows([...table.rows.filter((r) => r.text.trim()), ...news.map((text) => ({ roll: '', text }))].slice(0, 100), `Added ${news.length} ${news.length === 1 ? 'row' : 'rows'}.`);
  };
  const plain = isPlain(table);
  const roll = () => {
    const total = rollDice(table.die)?.total ?? 0;
    setRolled({ total, row: rowFor(total, table.rows.map((r) => r.roll)) });
  };
  return (
    <>
      <div className="mk-details">
        <Line label="What the table gives" value={table.head} onChange={(head) => set({ ...table, head })} placeholder="Rumour, loot, weather…" />
        <Line label="Die" value={table.die} className="short" onChange={(die) => set({ ...table, die })} />
        <Detail name="summary" label="When to roll on it" long type="table" data={data} onSet={setField} placeholder="When the party asks around at the inn" />
      </div>
      <div className="mk-adds mk-go">
        <button type="button" className="primary" disabled={!table.rows.length} onClick={roll}>Roll {table.die}</button>
        <span role="status">{rolled && <><b>{rolled.total}</b>{rolled.row < 0 ? ': no row for that number' : ''}</>}</span>
      </div>
      <div className="mk-rolls">
        {table.rows.map((r, i) => (
          <div key={i} className={`lr-roll${rolled?.row === i ? ' hit' : ''}`}>
            <input className="mk-roll" value={r.roll} aria-label={`Rolls for row ${i + 1}`} onChange={(e) => set({ ...table, rows: table.rows.map((x, n) => (n === i ? { ...x, roll: e.target.value } : x)) })} />
            <Area label={`Row ${i + 1}`} hideLabel rows={1} value={r.text} onChange={(text) => set({ ...table, rows: table.rows.map((x, n) => (n === i ? { ...x, text } : x)) })} />
            <Order what="this row" first={i === 0} last={i === table.rows.length - 1} onMove={(by) => (plain ? rows(swap(table.rows, i, by)) : set({ ...table, rows: swap(table.rows, i, by) }))} onRemove={() => rows(table.rows.filter((_, n) => n !== i), 'Removed a row.')} />
          </div>
        ))}
        <button type="button" className="mk-add" onClick={() => rows([...table.rows, { roll: '', text: '' }])}>+ Row</button>
      </div>
      <div className="mk-adds">
        <select value="" aria-label="Add from your world" onChange={(e) => e.target.value && add(fromWorld(e.target.value as WorldSource, notes))}>
          <option value="">Add from your world…</option>
          {(Object.keys(FROM_WORLD) as WorldSource[]).map((k) => {
            const n = fromWorld(k, notes).length;
            return <option key={k} value={k} disabled={!n}>{FROM_WORLD[k]} ({n})</option>;
          })}
        </select>
        <select value="" aria-label="Add ideas" onChange={(e) => e.target.value && add(someIdeas(e.target.value as IdeaKind, 6, table.rows.map((r) => r.text)))}>
          <option value="">Add six ideas…</option>
          <Options groups={IDEAS} of={([value, name]) => ({ value, name })} />
        </select>
        {!plain && table.rows.length > 0 && table.rows.length <= 100 && <button type="button" title="Shares the numbers out evenly over the rows" onClick={() => set({ ...table, die: `d${dieFor(table.rows.length)}`, rows: numbered(table.rows) }, 'Numbered the rows again.')}>Number the rows again</button>}
      </div>
      {parts.map((p) => (p.kind === 'text' && p.head !== null && p.id !== at?.id && !(/^#\s/.test(p.head) && !p.text.trim()) ? <TextSection key={p.id} part={p} edit={edit} gm={gm.has(p.id)} /> : null))}
      <div className="mk-adds">
        <button type="button" onClick={() => edit((ps) => [...ps, { id: newId(), kind: 'text', head: '## GM Notes', text: '' }])}>+ GM Notes</button>
      </div>
    </>
  );
}
