import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isHandout } from '../../shared/handout';
import type { PageContext } from '../../shared/layout';
import { copyJournalHtml, exportPages, saveJournal, type ExportItem } from '../journalExport';

/** Saves notes and handouts as a journal for Foundry, or copies one note's HTML. */
export function ExportDialog(props: { name: string; items: ExportItem[]; ctx: PageContext; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(props.name);
  const [gm, setGm] = useState(false);
  const [pictures, setPictures] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<'saved' | 'copied' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => ref.current?.showModal(), []);

  const single = props.items.length === 1;
  const onlyHandouts = props.items.every((i) => i.meta && isHandout(i.meta.type));
  const ownText = props.items.every((i) => i.text !== undefined);
  // From a folder, players' journals leave out the notes players can't see. One note is always what was asked for.
  const hidden = single ? [] : props.items.filter((i) => i.meta && (!i.meta.publish || i.meta.gm));
  const items = gm ? props.items : props.items.filter((i) => !hidden.includes(i));

  const make = async () => {
    const { pages, missed } = await exportPages(items, props.ctx, { gm, pictures }, (n) => setBusy(single ? 'Making it…' : `Page ${n + 1} of ${items.length}…`));
    setNote(missed.length ? `Left out, because the picture couldn’t be read: ${[...new Set(missed)].join(', ')}.` : null);
    return pages;
  };
  const run = async (job: () => Promise<unknown>, as: 'saved' | 'copied') => {
    setBusy('Making it…');
    setDone(null);
    setNote(null);
    try {
      await job();
      setDone(as);
    } catch (e) {
      setNote(`That didn’t work: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => saveJournal(name.trim() || props.name, await make()), 'saved');
  };

  return (
    <dialog ref={ref} className="dialog" onCancel={props.onClose} onClose={props.onClose} onClick={(e) => e.stopPropagation()}>
      <form onSubmit={save}>
        <h2>Export to Foundry</h2>
        <label>
          Journal name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {!single && <p className="muted">{items.length} {items.length === 1 ? 'page' : 'pages'}, one for each article.{!gm && hidden.length > 0 && ` ${hidden.length} that players can’t see ${hidden.length === 1 ? 'is' : 'are'} left out.`}</p>}
        {!onlyHandouts && !ownText && (
          <label className="check-row">
            <input type="checkbox" checked={gm} onChange={(e) => (setGm(e.target.checked), setDone(null))} />
            <span>Include GM-only text, as Foundry secrets{gm && <><br /><span className="muted">Page names still show, so don’t share this journal if a name gives something away.</span></>}</span>
          </label>
        )}
        {!onlyHandouts && (
          <label className="check-row">
            <input type="checkbox" checked={pictures} onChange={(e) => (setPictures(e.target.checked), setDone(null))} />
            Include pictures
          </label>
        )}
        {done === 'saved' ? (
          <ol className="export-steps">
            <li>In Foundry’s Journal tab, create a journal entry (any name).</li>
            <li>Right-click it, choose <b>Import Data</b>, and pick the file you just saved.</li>
            <li>To let players read it, right-click it and choose <b>Configure Ownership</b>, then Observer.</li>
          </ol>
        ) : done === 'copied' ? (
          <p>Copied. Paste it into a text page in a Foundry journal.</p>
        ) : null}
        {note && <p role="alert">{note}</p>}
        <div className="dialog-actions">
          {busy && <span className="muted small dialog-left" role="status">{busy}</span>}
          <button type="button" onClick={props.onClose}>{done ? 'Close' : 'Cancel'}</button>
          {single && !onlyHandouts && (
            <button type="button" disabled={!!busy} onClick={() => void run(() => copyJournalHtml(make().then((p) => p[0].html ?? '')), 'copied')} title="Copy it as HTML, to paste into a journal page">Copy HTML</button>
          )}
          <button type="submit" className="primary" disabled={!!busy || !items.length}>Save journal</button>
        </div>
      </form>
    </dialog>
  );
}
