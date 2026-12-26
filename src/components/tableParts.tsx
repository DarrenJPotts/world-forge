import { useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { api, noteHref } from '../api';
import { partyOf } from '../../shared/campaign';
import type { NoteMeta } from '../../shared/types';
import { setFrontmatterField } from '../../shared/frontmatter';
import type { PageContext } from '../../shared/layout';
import { dragsFile, pictureIn, uploadPicture } from '../uploadPicture';

/** What every table page gets from the app. */
export interface TableProps {
  notes: NoteMeta[];
  ctx: PageContext;
  onNew: (o: { title?: string; type?: string; folder?: string }) => void;
  onError: (message: string) => void;
  /** The vault's attachments, and what to do after adding one. */
  files: string[];
  onUploaded: () => Promise<void> | void;
}

/** A colour of its own for each name, so crests can be told apart. */
const hueOf = (name: string) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

/** A portrait, or without one a shield with the name's first letter. */
export function Face({ name, img }: { name: string; img: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (img && broken !== img) return <img className="tb-face" src={img} alt="" onError={() => setBroken(img)} />;
  return (
    <span className="tb-face tb-crest" aria-hidden="true" style={{ '--crest': `hsl(${hueOf(name)} 32% 27%)` } as CSSProperties}>
      <svg viewBox="0 0 40 46"><path d="M20 1.5l17 5.3v15.6c0 11-7.3 18-17 22.1C10.3 40.4 3 33.4 3 22.4V6.8z" /></svg>
      <b>{name.charAt(0)}</b>
    </span>
  );
}

/** A face that takes a picture dropped on it, for the note at `note.path`. */
export function DropFace({ note, ctx, files, onUploaded, onError }: { note: NoteMeta } & Pick<TableProps, 'ctx' | 'files' | 'onUploaded' | 'onError'>) {
  const [over, setOver] = useState(false);
  const drop = async (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = pictureIn(e.dataTransfer);
    if (!file) return;
    try {
      const link = await uploadPicture(file, note.path, files);
      await editNote(note.path, (raw) => setFrontmatterField(raw, 'image', link));
      await onUploaded();
    } catch (err) {
      onError(`Could not add the picture: ${(err as Error).message}`);
    }
  };
  return (
    <span className={`tb-drop${over ? ' over' : ''}`} title="Drop a picture here to use it as the portrait" onDragOver={(e) => dragsFile(e.dataTransfer) && (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={(e) => void drop(e)}>
      <Face name={note.title} img={ctx.fileUrl(note.image)} />
    </span>
  );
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

export function PartyList({ empty, ...props }: Omit<TableProps, 'onNew'> & { empty?: ReactNode }) {
  const { notes } = props;
  const party = partyOf(notes);
  if (!party.length)
    return <p className="muted">{empty ?? <>No party yet. Add <code>player: Name</code> to each player character’s note.</>}</p>;
  return (
    <ul className="tb-party">
      {party.map((n) => (
        <li key={n.path}>
          <DropFace note={n} {...props} />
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
export function editNote(path: string, edit: (raw: string) => string): Promise<void> {
  // One at a time for each note, so quick clicks build on each other.
  const job = (editing.get(path) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const raw = await api.read(path);
    const next = edit(raw);
    if (next !== raw) await api.save(path, next);
  });
  editing.set(path, job);
  return job;
}
const editing = new Map<string, Promise<void>>();
