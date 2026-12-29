import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { isHandout } from '../../shared/handout';
import type { PageContext } from '../../shared/layout';
import { CODEX_NAMES, codexKind, widePlaces, type CodexKind } from '../../shared/foundryCodex';
import { copyJournalHtml, exportCodex, exportPages, saveCodex, saveJournal, type ExportItem } from '../journalExport';

/** Where Foundry gets the add-on that reads Codex files. */
const ADDON = 'https://raw.githubusercontent.com/DarrenJPotts/world-forge/main/foundry/worldforge-codex/module.json';

/** Saves notes and handouts as a journal for Foundry, or copies one note's HTML. */
export function ExportDialog(props: { name: string; items: ExportItem[]; ctx: PageContext; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(props.name);
  const wide = useMemo(() => widePlaces(props.ctx.notes ?? []), [props.ctx.notes]);
  const fits = props.items.filter((i) => i.meta && codexKind(i.meta, wide));
  const [codex, setCodex] = useState(() => fits.length > 0 && localStorage.getItem('wf.export.codex') === '1');
  const [gm, setGm] = useState(codex);
  const [pictures, setPictures] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [done, setDone] = useState<'saved' | 'copied' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => ref.current?.showModal(), []);

  const single = props.items.length === 1;
  const onlyHandouts = props.items.every((i) => i.meta && isHandout(i.meta.type));
  const ownText = props.items.every((i) => i.text !== undefined);
  // From a folder, players' journals leave out the notes players can't see. One note is always what was asked for.
  const hidden = single ? [] : props.items.filter((i) => i.meta && (!i.meta.publish || i.meta.gm));
  const items = (codex ? fits : props.items).filter((i) => gm || !hidden.includes(i));
  const choose = (on: boolean) => {
    setCodex(on);
    // Codex has a page only the GM can open, so secrets have a safe place to go.
    setGm(on);
    setDone(null);
    localStorage.setItem('wf.export.codex', on ? '1' : '0');
  };
  const kinds = new Map<CodexKind, number>();
  for (const i of items) {
    const found = i.meta && codexKind(i.meta, wide);
    const k = found === 'region' ? 'location' : found;
    if (k) kinds.set(k, (kinds.get(k) ?? 0) + 1);
  }

  // What goes along, and what doesn't: a file from the whole vault is too much to take on trust.
  const byName = (list: ExportItem[]) => [...list].sort((a, b) => a.name.localeCompare(b.name));
  const seen = (i: ExportItem) => !!i.meta && i.meta.publish && !i.meta.gm;
  const overview = codex && !single
    ? ([
        ['Players can read', byName(items.filter(seen))],
        ['Only you can read', byName(items.filter((i) => !seen(i)))],
        ['Left out: hidden from players', byName(fits.filter((i) => !items.includes(i)))],
        ['Left out: no sheet for this kind', byName(props.items.filter((i) => !fits.includes(i)))],
      ] as const).filter(([, list]) => list.length)
    : [];

  const progress = (n: number) => setBusy(single ? 'Making it…' : `${codex ? 'Sheet' : 'Page'} ${n + 1} of ${items.length}…`);
  const report = (missed: string[]) => setNote(missed.length ? `Left out, because the picture couldn’t be read: ${[...new Set(missed)].join(', ')}.` : null);
  const make = async () => {
    const { pages, missed } = await exportPages(items, props.ctx, { gm, pictures }, progress);
    report(missed);
    return pages;
  };
  const makeCodex = async () => {
    const { file, missed } = await exportCodex(name.trim() || props.name, items, props.ctx, { gm, pictures }, progress);
    report(missed);
    saveCodex(file);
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
    void run(async () => (codex ? makeCodex() : saveJournal(name.trim() || props.name, await make())), 'saved');
  };

  return (
    <dialog ref={ref} className="dialog" onCancel={props.onClose} onClose={props.onClose} onClick={(e) => e.stopPropagation()}>
      <form onSubmit={save}>
        <h2>Export to Foundry</h2>
        {fits.length > 0 && (
          <div className="segmented" role="group" aria-label="Save as">
            <button type="button" className={codex ? '' : 'active'} aria-pressed={!codex} onClick={() => choose(false)}>Journal</button>
            <button type="button" className={codex ? 'active' : ''} aria-pressed={codex} onClick={() => choose(true)}>Campaign Codex sheets</button>
          </div>
        )}
        <label>
          {codex ? 'File name' : 'Journal name'}
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {codex && (
          <p className="muted">
            {items.length ? `This makes ${[...kinds].map(([k, n]) => `${n} ${CODEX_NAMES[k][n === 1 ? 0 : 1]}`).join(', ')}.` : 'Nothing here can be exported with these choices.'}
            {props.items.length > fits.length && ` ${props.items.length - fits.length} left out: Codex has no sheet for that kind of article. Save those as a journal.`}
            {!gm && hidden.some((i) => fits.includes(i)) && ' Articles players can’t see are left out.'}
          </p>
        )}
        {overview.length > 0 && (
          <details className="export-overview">
            <summary>See which</summary>
            {overview.map(([title, list]) => (
              <section key={title}>
                <h3>{title} <span className="muted">{list.length}</span></h3>
                <ul>{list.map((i) => <li key={i.key} title={i.key}>{i.name} <span className="muted">{i.meta?.type ?? 'no type'}</span></li>)}</ul>
              </section>
            ))}
          </details>
        )}
        {!codex && !single && <p className="muted">{items.length} {items.length === 1 ? 'page' : 'pages'}, one for each article.{!gm && hidden.length > 0 && ` ${hidden.length} that players can’t see ${hidden.length === 1 ? 'is' : 'are'} left out.`}</p>}
        {!onlyHandouts && !ownText && (
          <label className="check-row">
            <input type="checkbox" checked={gm} onChange={(e) => (setGm(e.target.checked), setDone(null))} />
            <span>{codex ? 'Include GM-only text and articles, on pages only the GM can open' : 'Include GM-only text, as Foundry secrets'}{gm && !codex && <><br /><span className="muted">Page names still show, so don’t share this journal if a name gives something away.</span></>}</span>
          </label>
        )}
        {!onlyHandouts && (
          <label className="check-row">
            <input type="checkbox" checked={pictures} onChange={(e) => (setPictures(e.target.checked), setDone(null))} />
            Include pictures
          </label>
        )}
        {done === 'saved' && codex ? (
          <ol className="export-steps">
            <li>Once only: in Foundry’s setup screen, choose <b>Install Module</b>, paste this address, and turn on <b>Worldforge for Campaign Codex</b> in your world. <button type="button" onClick={() => void navigator.clipboard.writeText(ADDON).then(() => setCopied(true), () => undefined)}>{copied ? 'Copied' : 'Copy address'}</button></li>
            <li>In the Journal tab, choose <b>Import from Worldforge</b> and pick the file you just saved. It shows what is new there before anything is made. New articles that players can read are ticked, and you can tick others by hand.</li>
            <li>After changing notes here, do the same again and tick what changed: the same sheets are updated, and what you changed in Foundry is kept.</li>
          </ol>
        ) : done === 'saved' ? (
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
          {single && !onlyHandouts && !codex && (
            <button type="button" disabled={!!busy} onClick={() => void run(() => copyJournalHtml(make().then((p) => p[0].html ?? '')), 'copied')} title="Copy it as HTML, to paste into a journal page">Copy HTML</button>
          )}
          <button type="submit" className="primary" disabled={!!busy || !items.length}>{codex ? 'Save for Codex' : 'Save journal'}</button>
        </div>
      </form>
    </dialog>
  );
}
