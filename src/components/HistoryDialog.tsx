import { useEffect, useRef, useState } from 'react';
import { api, historyApi } from '../api';
import { diffCount } from '../../shared/diff';
import type { NoteVersion } from '../../shared/types';
import { DiffView } from './DiffView';

const BEFORE: Record<NoteVersion['before'], string> = {
  you: '',
  assistant: 'before the assistant changed it',
  player: 'before a player wrote in it',
  rename: 'before a rename updated its links',
  replace: 'before find and replace',
  restore: 'before a restore',
  outside: 'before a change in another program',
};

export function when(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) })}, ${time}`;
}

/** A note's earlier versions, what has changed since each, and a way back. */
export function HistoryDialog({ path, title, onClose, onRestored }: { path: string; title: string; onClose: () => void; onRestored: () => Promise<void> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState<string | null>(null);
  const [versions, setVersions] = useState<NoteVersion[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
    void Promise.all([historyApi.versions(path), api.read(path)]).then(
      ([list, text]) => {
        setNow(text);
        setVersions(list);
        if (list[0]) setOpen(list[0].hash);
      },
      (e: Error) => setError(e.message),
    );
  }, [path]);
  useEffect(() => {
    if (!open || texts[open] !== undefined) return;
    historyApi.text(path, open).then((t) => setTexts((all) => ({ ...all, [open]: t })), (e: Error) => setError(e.message));
  }, [open, path, texts]);

  const restore = async () => {
    if (!open) return;
    setBusy(true);
    try {
      await historyApi.restore(path, open);
      await onRestored();
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const shown = open ? texts[open] : undefined;
  const count = shown !== undefined && now !== null ? diffCount(shown, now) : null;

  return (
    <dialog ref={ref} className="dialog history" onCancel={onClose} onClose={onClose} aria-label={`History of ${title}`}>
      <header>
        <h2>History of “{title}”</h2>
        <button type="button" className="dialog-x" onClick={onClose} aria-label="Close">×</button>
      </header>
      {error && <p className="form-error">{error}</p>}
      {versions && !versions.length && <p className="muted pad">No earlier versions yet. Worldforge keeps one each time a note is written over, starting now. Copies of the whole vault from earlier days are under <a href="#/backups" onClick={onClose}>Backups</a>.</p>}
      {!!versions?.length && (
        <div className="history-cols">
          <ol className="history-list">
            {versions.map((v) => (
              <li key={v.hash + v.at}>
                <button type="button" className={open === v.hash ? 'on' : ''} aria-pressed={open === v.hash} onClick={() => setOpen(v.hash)}>
                  {when(v.at)}
                  {BEFORE[v.before] && <small>{BEFORE[v.before]}</small>}
                </button>
              </li>
            ))}
          </ol>
          <div className="history-diff">
            {shown !== undefined && now !== null ? (
              <>
                <p className="muted small">
                  From this version to the note as it is now{count && (count.added || count.removed) ? `: ${count.added} word${count.added === 1 ? '' : 's'} added, ${count.removed} removed` : ''}.
                </p>
                <DiffView before={shown} after={now} same="The note says the same now." />
              </>
            ) : (
              <p className="muted pad">Loading…</p>
            )}
          </div>
        </div>
      )}
      <div className="dialog-actions">
        <span className="muted small dialog-left">Restoring keeps the note as it is now in this list.</span>
        <button type="button" onClick={onClose}>Close</button>
        <button type="button" className="primary" disabled={busy || shown === undefined} onClick={() => void restore()}>{busy ? 'Restoring…' : 'Restore this version'}</button>
      </div>
    </dialog>
  );
}
