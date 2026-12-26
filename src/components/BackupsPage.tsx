import { useCallback, useEffect, useState } from 'react';
import { api, historyApi } from '../api';
import type { BackupChange, BackupInfo } from '../../shared/types';
import { DiffView } from './DiffView';

const size = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
const dayName = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The daily copies of the vault: what has changed since each, and a way to put files back. */
export function BackupsPage({ onChanged, onBeforeChange, onNotice }: { onChanged: () => Promise<void>; onBeforeChange: () => Promise<void>; onNotice: (text: string) => void }) {
  const [list, setList] = useState<BackupInfo[] | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [changes, setChanges] = useState<BackupChange[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [look, setLook] = useState<{ path: string; before: string; after: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => historyApi.backups().then(setList, (e: Error) => setError(e.message)), []);
  useEffect(() => void load(), [load]);
  const open = useCallback((d: string | null) => {
    setDay(d);
    setChanges(null);
    setPicked(new Set());
    setLook(null);
    if (d) historyApi.changes(d).then(setChanges, (e: Error) => setError(e.message));
  }, []);
  const run = async (what: string, job: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await onBeforeChange();
      await job();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const compare = async (c: BackupChange) => {
    if (look?.path === c.path) return setLook(null);
    const before = await historyApi.backupText(day!, c.path);
    const after = c.state === 'gone' ? '' : await api.read(c.path);
    setLook({ path: c.path, before, after });
  };
  const restore = (paths: string[]) =>
    run('restore', async () => {
      const { restored } = await historyApi.restoreFiles(day!, paths);
      await onChanged();
      onNotice(`Put back ${plural(restored, 'file')} from ${dayName(day!)}.`);
      open(day);
    });

  return (
    <div className="health backups">
      <header className="health-head">
        <h1>Backups</h1>
        <p className="muted">
          A copy of the whole vault is kept each day you use Worldforge: the last 14, then one a week for 12 weeks.
          <button type="button" disabled={!!busy} onClick={() => void run('now', async () => { const b = await historyApi.backUpNow(); await load(); onNotice(`Backed up ${plural(b.files, 'file')}.`); })}>{busy === 'now' ? 'Backing up…' : 'Back up now'}</button>
        </p>
      </header>
      {error && <p className="form-error">{error}</p>}
      {list && !list.length && <p className="muted">The first copy is made shortly after Worldforge starts.</p>}
      <ul className="health-list">
        {list?.map((b) => (
          <li key={b.day} className="health-item">
            <div className="health-row">
              <button type="button" className={`cat-toggle ${day === b.day ? 'open' : ''}`} aria-expanded={day === b.day} aria-label={`What changed since ${dayName(b.day)}`} onClick={() => open(day === b.day ? null : b.day)}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
              </button>
              <button type="button" className="link-button health-name" onClick={() => open(day === b.day ? null : b.day)}>{dayName(b.day)}</button>
              <span className="health-meta">{plural(b.files, 'file')} · {size(b.bytes)}{b.skipped ? ` · ${b.skipped} left out` : ''}</span>
            </div>
            {day === b.day && (
              <div className="backup-changes">
                {!changes && <p className="muted">Comparing with the vault…</p>}
                {changes && !changes.length && <p className="muted">Nothing has changed since this copy.</p>}
                {!!changes?.length && (
                  <>
                    <div className="backup-bar">
                      <label><input type="checkbox" checked={picked.size === changes.length} onChange={(e) => setPicked(new Set(e.target.checked ? changes.map((c) => c.path) : []))} /> {plural(changes.length, 'file')} changed or gone since</label>
                      <button type="button" className="primary" disabled={!picked.size || !!busy} onClick={() => void restore([...picked])}>{busy === 'restore' ? 'Putting back…' : `Put back ${picked.size || ''}`}</button>
                    </div>
                    <ul className="health-sub">
                      {changes.map((c) => (
                        <li key={c.path}>
                          <input type="checkbox" checked={picked.has(c.path)} aria-label={c.path} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(c.path); else n.delete(c.path); return n; })} />
                          <span className="health-context">{c.path}</span>
                          <span className="muted small">{c.state === 'gone' ? 'gone or moved' : 'changed'}</span>
                          {/\.md$/i.test(c.path) && <button type="button" onClick={() => void compare(c).catch((e: Error) => setError(e.message))}>{look?.path === c.path ? 'Hide' : 'Compare'}</button>}
                          {look?.path === c.path && <div className="backup-diff"><DiffView before={look.before} after={look.after} /></div>}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="muted small">Kept in your user folder on this computer (.worldforge\history), apart from the vault. Files added since a copy are never removed when you put files back. For safety against a lost or broken computer, also keep a copy somewhere else.</p>
    </div>
  );
}
