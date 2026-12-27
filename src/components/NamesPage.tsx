import { useState } from 'react';
import { makeHref } from '../api';
import { NAME_KINDS, type NameKind } from '../../shared/names';
import { NamePicker } from './makers/NamePicker';
import type { TableProps } from './tableParts';

/** Names when one is needed at once: pick one to copy it, or to start its note. */
export function NamesPage({ notes, onNew }: TableProps) {
  const [kind, setKind] = useState<NameKind>('people');
  const [kept, setKept] = useState<{ name: string; kind: NameKind }[]>([]);
  const keep = (name: string) => {
    void navigator.clipboard?.writeText(name);
    setKept((k) => [{ name, kind }, ...k.filter((x) => x.name !== name)].slice(0, 12));
  };
  return (
    <div className="tb-page">
      <header className="tb-head"><h1>Names</h1><a className="button" href={makeHref('culture')}>Cultures</a></header>
      <p className="muted">Pick a name to copy it. Give a culture a few names of its own, and new ones sound like them.</p>
      <div className="segmented" role="group" aria-label="Names of">{(Object.keys(NAME_KINDS) as NameKind[]).map((k) => <button key={k} type="button" className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>{NAME_KINDS[k]}</button>)}</div>
      <NamePicker notes={notes} kind={kind} count={24} onPick={keep} pickLabel="Copy this name" />
      {kept.length > 0 && (
        <section className="mk-section">
          <h2>Picked</h2>
          <ul className="nm-kept">
            {kept.map((k) => (
              <li key={k.name}>{k.name}{k.kind !== 'families' && <button type="button" className="tb-link" onClick={() => onNew({ title: k.name, type: k.kind === 'people' ? 'character' : 'settlement' })}>Make a note</button>}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
