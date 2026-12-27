import { useMemo, useState } from 'react';
import { NAME_KINDS, NAME_STYLES, suggestNames, type MadeName, type NameBook, type NameKind } from '../../../shared/names';
import type { NoteMeta } from '../../../shared/types';

type Book = Pick<NameBook, NameKind> & { words?: NameBook['words'] };

/** Everything names can be made from: the world's own cultures and languages, then the built-in styles. */
export function nameSources(notes: NoteMeta[]): { id: string; name: string; own: boolean; book: Book }[] {
  const byPath = new Map(notes.map((n) => [n.path, n]));
  const own = notes.flatMap((n) => {
    if (!/^(culture|species|language)$/.test(n.type ?? '')) return [];
    const words = [...(n.names?.words ?? []), ...(n.ties ?? []).filter((t) => t.kind === 'speaks').flatMap((t) => byPath.get(t.path)?.names?.words ?? [])];
    const book = { people: n.names?.people ?? [], families: n.names?.families ?? [], places: n.names?.places ?? [], words };
    return Object.values(book).some((l) => l.length) ? [{ id: n.path, name: n.title, own: true, book }] : [];
  });
  return [...own.sort((a, b) => a.name.localeCompare(b.name)), ...NAME_STYLES.map((s) => ({ id: s.id, name: s.name, own: false, book: s }))];
}

const KEY = 'wf.names.from';

/** New names to choose from. `from`: the culture they should suit, when it is known. */
export function NamePicker(props: { notes: NoteMeta[]; kind: NameKind; from?: string | null; count?: number; onPick: (name: string) => void; pickLabel?: string }) {
  const { notes, kind } = props;
  const sources = useMemo(() => nameSources(notes).filter((s) => s.book[kind].length || s.book.words?.length), [notes, kind]);
  const [picked, setPicked] = useState(() => localStorage.getItem(KEY) ?? '');
  const [turn, setTurn] = useState(0);
  const source = sources.find((s) => s.id === (props.from && !picked.startsWith('!') ? props.from : picked.replace(/^!/, ''))) ?? sources[0];
  const names = useMemo<MadeName[]>(() => (source ? suggestNames(source.book, kind, props.count ?? 8, Math.random, notes.map((n) => n.title)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source?.id, JSON.stringify(source?.own ? source.book : ''), kind, turn, props.count]);
  const own = sources.filter((s) => s.own);
  return (
    <div className="nm-picker">
      <label className="mk-line">
        <span>Names like those of</span>
        <select value={source?.id ?? ''} onChange={(e) => (setPicked(`!${e.target.value}`), localStorage.setItem(KEY, e.target.value))}>
          {own.length > 0 && <optgroup label="Your world">{own.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>}
          <optgroup label="Ready-made">{sources.filter((s) => !s.own).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
        </select>
      </label>
      <button type="button" onClick={() => setTurn((t) => t + 1)}>More names</button>
      <ul className="nm-names" aria-label={NAME_KINDS[kind]}>
        {names.map((n) => (
          <li key={n.name}><button type="button" title={props.pickLabel} onClick={() => props.onPick(n.name)}>{n.name}{n.meaning && <small>{n.meaning}</small>}</button></li>
        ))}
        {!names.length && <li className="muted">There isn’t enough here to make names from. Add a few examples to its note.</li>}
      </ul>
    </div>
  );
}
