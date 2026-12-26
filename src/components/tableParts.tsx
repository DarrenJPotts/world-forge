import { useState, type ReactNode } from 'react';
import { api, noteHref } from '../api';
import { partyOf } from '../../shared/campaign';
import { sameName, type FoundryActor } from '../../shared/foundry';
import type { NoteMeta } from '../../shared/types';
import type { PageContext } from '../../shared/layout';
import { foundry, useShared } from '../table';

/** What every table page gets from the app. */
export interface TableProps {
  notes: NoteMeta[];
  ctx: PageContext;
  onNew: (o: { title?: string; type?: string; folder?: string }) => void;
  onError: (message: string) => void;
}

export interface Member {
  name: string;
  note: NoteMeta | null;
  /** Their sheet in Foundry, while it is connected. */
  live: FoundryActor | null;
  img: string | null;
}

/** The party: characters from the notes, joined by name with the players' characters in Foundry. */
export function useParty(notes: NoteMeta[], ctx: PageContext): Member[] {
  const { game } = useShared(foundry);
  const fromNotes = partyOf(notes);
  const left = [...(game?.party ?? [])];
  const members = fromNotes.map((note): Member => {
    const i = left.findIndex((a) => [note.title, ...note.aliases].some((n) => sameName(n, a.name)));
    const live = i < 0 ? null : left.splice(i, 1)[0];
    return { name: note.title, note, live, img: ctx.fileUrl(note.image) ?? live?.img ?? null };
  });
  return [...members, ...left.map((live) => ({ name: live.name, note: null, live, img: live.img }))];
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
  const party = useParty(notes, ctx);
  if (!party.length)
    return <p className="muted">{empty ?? <>No party yet. Add <code>player: Name</code> to each player character’s note.</>}</p>;
  return (
    <ul className="tb-party">
      {party.map((m) => (
        <li key={m.note?.path ?? m.live!.uuid}>
          <Face name={m.name} img={m.img} />
          <div>
            {m.note ? <a href={noteHref(m.note.path)}>{m.name}</a> : <span>{m.name}</span>}
            <small className="muted">{[m.note?.player ?? m.live?.player, m.live ? [m.live.kin, m.live.profession].filter(Boolean).join(' ') : null].filter(Boolean).join(' · ') || (m.live ? '' : m.note?.summary ?? '')}</small>
            {m.live && m.live.hp !== null && (
              <span className="tb-bars">
                <Bar label="HP" value={m.live.hp} max={m.live.max} kind="hp" />
                {m.live.wp != null && <Bar label="WP" value={m.live.wp} max={m.live.wpMax ?? null} kind="wp" />}
              </span>
            )}
            {!!m.live?.conditions.length && <span className="tb-conds">{m.live.conditions.map((c) => <span key={c}>{c}</span>)}</span>}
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
