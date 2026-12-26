import { useState } from 'react';
import { api, noteHref, replaceApi } from '../api';
import { replaceIn, type ReplaceOptions } from '../../shared/replace';
import type { NoteMeta, ReplaceHit } from '../../shared/types';
import { DiffView } from './DiffView';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Changes words in every note, after showing what would change. */
export function ReplacePage({ notes, onBeforeChange, onChanged, onRename }: { notes: NoteMeta[]; onBeforeChange: () => Promise<void>; onChanged: () => Promise<void>; onRename: (path: string) => void }) {
  const [o, setO] = useState<ReplaceOptions>({ find: '', replace: '', wholeWord: true });
  /** What was found, and the words it was found with. */
  const [found, setFound] = useState<{ o: ReplaceOptions; hits: ReplaceHit[] } | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [look, setLook] = useState<{ path: string; before: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ text: string; undo: boolean } | null>(null);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await onBeforeChange();
      await job();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const search = () =>
    run(async () => {
      setDone(null);
      setLook(null);
      setFound({ o, hits: await replaceApi.preview(o) });
      setOff(new Set());
    });
  const change = (p: Partial<ReplaceOptions>) => setO((x) => ({ ...x, ...p }));

  const hits = found?.hits.filter((h) => h.count) ?? [];
  const chosen = hits.filter((h) => !off.has(h.path));
  const kept = found?.hits.reduce((n, h) => n + h.kept, 0) ?? 0;
  const stale = !!found && JSON.stringify(found.o) !== JSON.stringify(o);
  const named = found && notes.find((n) => n.title.toLowerCase() === found.o.find.trim().toLowerCase());
  const total = chosen.reduce((n, h) => n + h.count, 0);
  const replace = () =>
    run(async () => {
      const r = await replaceApi.run(found!.o, chosen.map(({ path, mtime }) => ({ path, mtime })));
      await onChanged();
      setFound(null);
      setDone({ text: `Changed ${plural(r.changed.length, 'note')}.${r.skipped.length ? ` Left ${plural(r.skipped.length, 'note')} alone because ${r.skipped.length === 1 ? 'it was' : 'they were'} edited in the meantime: ${r.skipped.join(', ')}.` : ''}`, undo: r.changed.length > 0 });
    });
  const undo = () =>
    run(async () => {
      const r = await replaceApi.undo();
      await onChanged();
      setDone({ text: `Put back ${plural(r.changed.length, 'note')}.${r.skipped.length ? ` Not ${r.skipped.join(', ')}: edited since.` : ''}`, undo: false });
    });

  return (
    <div className="health replace">
      <header className="health-head">
        <h1>Find and replace</h1>
        <p className="muted">Changes words in every note. You see what would change first, and each note’s earlier version is kept.</p>
      </header>
      <form className="replace-form" onSubmit={(e) => (e.preventDefault(), void search())}>
        <label>Find<input autoFocus value={o.find} onChange={(e) => change({ find: e.target.value })} /></label>
        <label>Replace with<input value={o.replace} onChange={(e) => change({ replace: e.target.value })} /></label>
        <button type="submit" className="primary" disabled={busy || !o.find.trim()}>{busy && !found ? 'Looking…' : 'Show what would change'}</button>
        <div>
          <label><input type="checkbox" checked={!!o.wholeWord} onChange={(e) => change({ wholeWord: e.target.checked })} /> Whole words only</label>
          <label><input type="checkbox" checked={!!o.matchCase} onChange={(e) => change({ matchCase: e.target.checked })} /> Match capitals</label>
          <label title="Changes where links point to. Links to notes that don’t have the new name will break."><input type="checkbox" checked={!!o.links} onChange={(e) => change({ links: e.target.checked })} /> Also where links point</label>
        </div>
      </form>
      {error && <p className="form-error">{error}</p>}
      {done && <p className="replace-done" role="status">{done.text} {done.undo && <button type="button" disabled={busy} onClick={() => void undo()}>Undo</button>}</p>}
      {found && (
        <>
          {named && <p className="replace-tip">“{named.title}” is a note. <button type="button" onClick={() => onRename(named.path)}>Rename the note</button> to change its name and every link to it.</p>}
          {!hits.length && <p className="muted">“{found.o.find}” isn’t in any note’s text.</p>}
          {kept > 0 && <p className="muted">{kept === 1 ? '1 match is' : `${kept} matches are`} left alone, in links or property names, so nothing breaks.</p>}
          {hits.length > 0 && (
            <div className="backup-bar">
              <label><input type="checkbox" checked={!off.size} onChange={(e) => setOff(new Set(e.target.checked ? [] : hits.map((h) => h.path)))} /> {plural(hits.length, 'note')}</label>
              <button type="button" className="primary" disabled={busy || stale || !chosen.length} title={stale ? 'The words changed: look again first' : undefined} onClick={() => void replace()}>
                {found.o.replace ? 'Replace' : 'Remove'} {total} in {plural(chosen.length, 'note')}
              </button>
              {stale && <span className="muted">The words changed. Look again first.</span>}
            </div>
          )}
          <ul className="health-list">
            {hits.map((h) => (
              <li key={h.path} className="health-item">
                <div className="health-row">
                  <input type="checkbox" checked={!off.has(h.path)} aria-label={`Change ${h.title}`} onChange={(e) => setOff((s) => { const n = new Set(s); if (e.target.checked) n.delete(h.path); else n.add(h.path); return n; })} />
                  <button type="button" className={`cat-toggle ${look?.path === h.path ? 'open' : ''}`} aria-expanded={look?.path === h.path} aria-label={`What would change in ${h.title}`} onClick={() => (look?.path === h.path ? setLook(null) : void api.read(h.path).then((before) => setLook({ path: h.path, before }), (e: Error) => setError(e.message)))}>
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
                  </button>
                  <a className="health-name" href={noteHref(h.path)}>{h.title}</a>
                  <span className="health-meta">{h.count}× · {h.path.split('/').slice(0, -1).join(' / ')}</span>
                </div>
                {look?.path === h.path ? <DiffView before={look.before} after={replaceIn(look.before, found.o).text} /> : <p className="replace-sample muted">{h.sample}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
