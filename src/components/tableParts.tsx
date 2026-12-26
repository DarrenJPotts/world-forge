import { useState, type ReactNode } from 'react';
import { api, noteHref } from '../api';
import { partyOf } from '../../shared/campaign';
import type { NoteMeta } from '../../shared/types';
import type { PageContext } from '../../shared/layout';

/** What every table page gets from the app. */
export interface TableProps {
  notes: NoteMeta[];
  ctx: PageContext;
  onNew: (o: { title?: string; type?: string; folder?: string }) => void;
  onError: (message: string) => void;
}

export function Face({ name, img }: { name: string; img: string | null }) {
  const [broken, setBroken] = useState(false);
  return img && !broken ? <img className="tb-face" src={img} alt="" onError={() => setBroken(true)} /> : <span className="tb-face" aria-hidden="true">{name.charAt(0)}</span>;
}

export function Bar({ label, value, max, kind }: { label: string; value: number; max: number | null; kind: 'hp' | 'wp' }) {
  const part = max ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <span className={`tb-bar ${kind}${part <= 0.34 ? ' low' : ''}`} title={`${label} ${value}${max ? ` of ${max}` : ''}`}>
      <span style={{ width: `${part * 100}%` }} />
      <b>{label} {value}{max ? `/${max}` : ''}</b>
    </span>
  );
}

export function PartyList({ notes, ctx, empty }: { notes: NoteMeta[]; ctx: PageContext; empty?: ReactNode }) {
  const party = partyOf(notes);
  if (!party.length)
    return <p className="muted">{empty ?? <>No party yet. Add <code>player: Name</code> to each player character’s note.</>}</p>;
  return (
    <ul className="tb-party">
      {party.map((n) => (
        <li key={n.path}>
          <Face name={n.title} img={ctx.fileUrl(n.image)} />
          <div>
            <a href={noteHref(n.path)}>{n.title}</a>
            <small className="muted">{n.player || n.summary}</small>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Changes a note's text on disk; the open editor picks it up through live refresh. */
export async function editNote(path: string, edit: (raw: string) => string) {
  const raw = await api.read(path);
  const next = edit(raw);
  if (next !== raw) await api.save(path, next);
}
