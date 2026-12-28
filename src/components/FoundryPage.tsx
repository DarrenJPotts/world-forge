import { useCallback, useEffect, useRef, useState } from 'react';
import { api, noteHref } from '../api';
import { changeText, readBack, type BackFile, type Change } from '../../shared/foundryBack';
import { CODEX_NAMES } from '../../shared/foundryCodex';
import { planBack, runBack, type BackPlan, type BackResult } from '../../shared/foundryPlan';
import type { PageContext } from '../../shared/layout';
import type { NoteMeta } from '../../shared/types';
import { diffLines } from '../../shared/diff';
import { DiffRows } from './DiffView';
import { editNote } from './tableParts';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The file, and what was unticked, for as long as the app is open: following a link here loses nothing. */
const held: { file: BackFile | null; off: Set<string> } = { file: null, off: new Set() };

const WHAT: Record<Change['type'], string> = { change: 'Changed', add: 'Added', remove: 'Taken out', tick: 'Step', status: 'Quest status', name: 'Renamed' };
/** Only the lines that went or came: there is no empty line on the other side of something new. */
const linesOf = (before: string, after: string) => diffLines(before, after).filter((r) => r.kind === 'gap' || r.kind === 'same' || r.parts.some((p) => p.text));
const folderOf = (path: string) => path.split('/').slice(0, -1).join(' / ');

/** Shows what was changed in Foundry, and puts what the GM ticks into the notes. */
export function FoundryPage({ notes, ctx, onBeforeChange, onChanged }: { notes: NoteMeta[]; ctx: PageContext; onBeforeChange: () => Promise<void>; onChanged: () => Promise<void> }) {
  const [file, setFile] = useState(held.file);
  const [off, setOff] = useState(held.off);
  const [plan, setPlan] = useState<BackPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<BackResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  held.file = file;
  held.off = off;

  // Notes may change while this is open, here or in another program: it is worked out afresh each time.
  useEffect(() => {
    if (!file || busy) return;
    let live = true;
    planBack(file, notes, ctx.lookup, api.read).then((p) => live && setPlan(p), (e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [file, notes, ctx, busy]);

  const open = useCallback(async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    setDone(null);
    try {
      const next = readBack(await f.text());
      await onBeforeChange();
      setPlan(null);
      setOff(new Set());
      setFile(next);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [onBeforeChange]);

  const ids = plan ? [...plan.notes.flatMap((p) => p.changes.filter((c) => c.fit !== 'lost').map((c) => c.change.id)), ...plan.made.map((m) => m.id)] : [];
  const chosen = new Set(ids.filter((id) => !off.has(id)));
  const nChanges = plan?.notes.reduce((n, p) => n + p.changes.filter((c) => chosen.has(c.change.id)).length, 0) ?? 0;
  const nNotes = plan?.notes.filter((p) => p.changes.some((c) => chosen.has(c.change.id))).length ?? 0;
  const nMade = plan?.made.filter((m) => chosen.has(m.id) && !m.twin).length ?? 0;
  const nJoined = plan?.made.filter((m) => chosen.has(m.id) && m.twin).length ?? 0;
  const label = [nChanges && `Put ${plural(nChanges, 'change')} into ${plural(nNotes, 'article')}`, nMade && `${nChanges ? 'make' : 'Make'} ${plural(nMade, 'new article')}`, nJoined && `${nChanges || nMade ? 'connect' : 'Connect'} ${nJoined}`].filter(Boolean).join(', ');
  const tick = (list: string[], on: boolean) => setOff((s) => { const n = new Set(s); for (const id of list) if (on) n.delete(id); else n.add(id); return n; });

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onBeforeChange();
      setDone(await runBack(plan!, chosen, { read: api.read, edit: editNote, create: api.create, rename: api.rename }));
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = (id: string, text: string) => void navigator.clipboard.writeText(text).then(() => setCopied(id), () => undefined);

  const row = (note: NoteMeta, { change: c, fit }: BackPlan['notes'][number]['changes'][number]) => {
    const t = changeText(c);
    const who = c.type === 'name' ? 'Links to it change too' : c.hidden ? 'Only you see this' : note.publish && !note.gm ? 'Players can read this' : 'Players can’t see this article';
    return (
      <li key={c.id} className="from-foundry-change">
        <div className="health-row">
          {fit === 'lost' ? <span className="from-foundry-none" /> : <input type="checkbox" checked={!off.has(c.id)} aria-label={`${WHAT[c.type]}: ${(t.after || t.before).slice(0, 60)}`} onChange={(e) => tick([c.id], e.target.checked)} />}
          <b>{c.type === 'tick' ? (c.now!.box === 'x' ? 'Ticked' : 'Unticked') : WHAT[c.type]}</b>
          <span className="muted small">{who}{fit === 'end' && '. Goes at the end of the article'}</span>
          {fit === 'lost' && c.type !== 'remove' && <button type="button" onClick={() => copy(c.id, t.after)}>{copied === c.id ? 'Copied' : 'Copy text'}</button>}
        </div>
        {fit === 'lost' && <p className="from-foundry-lost">Worldforge can’t tell where this belongs, or the article has changed there too. Change it by hand in <a href={noteHref(note.path)}>the article</a>.</p>}
        <DiffRows rows={linesOf(t.before, t.after)} />
      </li>
    );
  };

  return (
    <div className="health from-foundry" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), void open(e.dataTransfer.files[0]))}>
      <header className="health-head">
        <h1>From Foundry</h1>
        <p className="muted">Brings what you changed on Campaign Codex sheets back into your articles. Nothing changes until you choose it here, and each article’s earlier version is kept.</p>
      </header>
      <input ref={pick} type="file" accept=".json,application/json" hidden onChange={(e) => (void open(e.target.files?.[0]), (e.target.value = ''))} />
      <p><button type="button" className={plan ? '' : 'primary'} disabled={busy} onClick={() => pick.current?.click()}>{file ? 'Pick another file' : 'Pick the file from Foundry'}</button></p>
      {!file && (
        <ol className="export-steps">
          <li>In Foundry’s Journal tab, choose <b>Save for Worldforge</b>. It is next to <b>Import from Worldforge</b>, and comes with version 1.1 of the add-on.</li>
          <li>Pick the saved file here, or drop it on this page.</li>
        </ol>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {done && (
        <div className="replace-done" role="status">
          <p>{[done.changes && `Put ${plural(done.changes, 'change')} into ${plural(done.notes, 'article')}.`, done.made && `Made ${plural(done.made, 'new article')}.`, done.joined && `Connected ${plural(done.joined, 'article')} to ${done.joined === 1 ? 'its sheet' : 'their sheets'}.`].filter(Boolean).join(' ') || 'Nothing was changed.'} Next time, export to Foundry as usual: the same sheets are updated.</p>
          {done.problems.length > 0 && <ul>{done.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        </div>
      )}
      {file && !plan && !error && <p className="muted">Comparing with your articles…</p>}
      {plan && (
        <>
          {!plan.notes.length && !plan.made.length && <p className="muted">{done ? 'Nothing else in this file is new.' : 'Everything in this file is already in your articles.'}</p>}
          {plan.gone.length > 0 && <p className="replace-tip">Left out, because the article was deleted, renamed or moved here: {plan.gone.join(', ')}.</p>}
          {ids.length > 0 && (
            <div className="backup-bar from-foundry-bar">
              <label><input type="checkbox" checked={chosen.size === ids.length} onChange={(e) => tick(ids, e.target.checked)} /> All of it</label>
              <button type="button" className="primary" disabled={busy || !chosen.size} onClick={() => void run()}>{busy ? 'Working…' : label || 'Nothing chosen'}</button>
            </div>
          )}
          <ul className="health-list">
            {plan.notes.map((p) => {
              const own = p.changes.filter((c) => c.fit !== 'lost').map((c) => c.change.id);
              return (
                <li key={p.sheet.id} className="health-item">
                  <div className="health-row">
                    {own.length > 0 ? <input type="checkbox" checked={own.every((id) => !off.has(id))} aria-label={`Everything for ${p.note.title}`} onChange={(e) => tick(own, e.target.checked)} /> : <span className="from-foundry-none" />}
                    <a className="health-name" href={noteHref(p.note.path)}>{p.note.title}</a>
                    <span className="health-meta">{folderOf(p.note.path)}</span>
                  </div>
                  <ul className="health-sub">{p.changes.map((c) => row(p.note, c))}</ul>
                </li>
              );
            })}
          </ul>
          {plan.made.length > 0 && (
            <>
              <h2 className="from-foundry-made">Made in Foundry</h2>
              <ul className="health-list">
                {plan.made.map((m) => (
                  <li key={m.id} className="health-item">
                    <div className="health-row">
                      <input type="checkbox" checked={!off.has(m.id)} aria-label={m.twin ? `Connect ${m.sheet.name}` : `Make an article for ${m.sheet.name}`} onChange={(e) => tick([m.id], e.target.checked)} />
                      <span className="health-name">{m.sheet.name}</span>
                      <span className="muted small">{m.sheet.kind === 'shop' ? 'building' : CODEX_NAMES[m.sheet.kind][0]}</span>
                      <span className="health-meta">{m.twin ? '' : folderOf(m.path)}</span>
                    </div>
                    {m.twin
                      ? <p className="from-foundry-lost">You already have <a href={noteHref(m.twin.path)}>an article with this name</a>. This connects the two, so exporting updates the sheet and doesn’t make a second one. The article’s text stays as it is.</p>
                      : <p className="from-foundry-lost">{m.sheet.open ? 'Players can open the sheet, so they will be able to read this article.' : 'Hidden from players, like the sheet.'}{m.sheet.made!.more > 0 && ` Only the first of the sheet’s ${m.sheet.made!.more + 1} quests comes along.`}</p>}
                    <details><summary>{m.twin ? 'What the sheet says' : 'What the article will say'}</summary><pre>{m.text.replace(/^---\n[\s\S]*?\n---\n+/, '') || 'Nothing yet.'}</pre></details>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
