import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { DANGERS, GOINGS } from '../../../shared/journey';
import { chosen, inWords, legBody, legFields, setLegField, withLegBody, type LegField } from '../../../shared/legs';
import type { NoteMeta } from '../../../shared/types';
import type { TableProps } from '../tableParts';
import { Blocks } from './Blocks';
import { Area } from './fields';

const TRAVELLING = ['On foot', 'Riding', 'By cart', 'By boat'];

type Props = TableProps & {
  label: string;
  /** The leg, as it is written in the prep. */
  text: string;
  /** The size of its subheadings. */
  level?: number;
  /** Changes the leg as it is written by then. */
  onChange: (change: (text: string) => string, undoable?: string) => void;
  onQuest: (n: NoteMeta) => void;
  /** Buttons for the journey. */
  tools?: ReactNode;
  /** Fields that are set somewhere else on the page. */
  without?: string[];
};

/** A journey leg: a scene like any other, with fields for the travel above it. */
export function LegScene({ text, onChange, tools, without, ...rest }: Props) {
  const fields = useMemo(() => legFields(text), [text]).filter((f) => !without?.includes(f.name));
  const body = useMemo(() => legBody(text), [text]);
  return (
    <>
      <div className="lg-fields" role="group" aria-label={`Travel: ${rest.label}`}>
        {fields.map((f) => <Field key={f.name} field={f} onSet={(v) => onChange((t) => setLegField(t, f.name, v))} />)}
      </div>
      {tools && <div className="mk-adds lg-tools">{tools}</div>}
      <Blocks {...rest} text={body} onChange={(b, undoable) => onChange((t) => withLegBody(t, b), undoable)} />
    </>
  );
}

function Field({ field: { name, value, hint }, onSet }: { field: LegField; onSet: (value: string) => void }) {
  // The spaces being typed are not kept in the note.
  const [typed, setTyped] = useState(value);
  useEffect(() => setTyped((t) => (t.trim() === value.trim() ? t : value)), [value]);
  const type = (v: string) => (setTyped(v), onSet(v));
  const list = name === 'Going' ? GOINGS : name === 'Danger' ? DANGERS : null;
  if (list) {
    const now = chosen<{ id: string; name: string }>(list, value);
    return (
      <label className="mk-line">
        <span>{name}</span>
        <select value={now?.id ?? ''} onChange={(e) => { const x = list.find((o) => o.id === e.target.value); if (x) onSet(inWords(x)); }}>
          {!now && <option value="">{value || 'Choose…'}</option>}
          {list.map((o) => <option key={o.id} value={o.id}>{o.name}: {o.about}</option>)}
        </select>
      </label>
    );
  }
  if (name === 'Length' || name === 'Travelling')
    return (
      <label className="mk-line">
        <span>{name}</span>
        <input value={typed} placeholder={name === 'Length' ? '60 km, 3 days' : hint} list={name === 'Travelling' ? 'lg-travelling' : undefined} onChange={(e) => type(e.target.value)} />
        {name === 'Travelling' && <datalist id="lg-travelling">{TRAVELLING.map((t) => <option key={t} value={t} />)}</datalist>}
      </label>
    );
  return <div className="lg-wide"><Area label={name} value={typed} placeholder={hint} onChange={type} /></div>;
}
