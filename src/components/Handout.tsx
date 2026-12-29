import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { renderHandout, type PageContext } from '../../shared/layout';
import { initMail } from '../../shared/interactive';
import { HANDOUT_EDGES, HANDOUT_FONTS, HANDOUT_SCRIPTS, HANDOUT_STYLES, SEAL_COLOURS, handoutSettings, setSheetText, sheetText } from '../../shared/handout';
import { EFFECTS, SIZES, type Effect } from '../../shared/paper';
import { initPages } from '../../shared/handoutPages';
import type { Frontmatter } from '../../shared/markdown';
import type { NoteMeta } from '../../shared/types';
import { copyHandoutPng, printHandout, saveHandoutPng } from '../handoutImage';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Pick(props: { label: string; value: string; options: { id: string; name: string }[]; onChange: (v: string) => void }) {
  return (
    <label>
      {props.label}
      <select value={props.value} onChange={(e) => props.onChange(e.target.value)}>
        {props.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </label>
  );
}

/** The options over a handout: how it looks, the lines around its text, and what to do with it. */
export function HandoutBar(props: {
  meta: NoteMeta;
  data: Frontmatter;
  /** The whole note, for the text box. */
  text: string;
  onEdit: (edit: (raw: string) => string) => void;
  /** The sheet on the page, or the box with its pages, for pictures and printing. */
  sheet: () => HTMLElement | null;
  onSetField: (key: string, value: string | number | boolean | null) => void;
  onPresent: () => void;
  onExport: () => void;
  imageButton: ReactNode;
}) {
  const s = handoutSettings(props.data);
  const [status, setStatus] = useState<string | null>(null);
  const set = props.onSetField;
  const run = async (busy: string, done: string | null, job: (sheet: HTMLElement) => Promise<unknown> | void) => {
    const sheet = props.sheet();
    if (!sheet) return;
    setStatus(busy);
    try {
      await job(sheet);
      setStatus(done);
    } catch (e) {
      setStatus(`That didn’t work: ${(e as Error).message}`);
    }
  };
  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(null), 5000);
    return () => clearTimeout(t);
  }, [status]);
  // Typed exactly as given, so a space at the end isn't lost while typing.
  const raw = (key: string) => (typeof props.data[key] === 'string' || typeof props.data[key] === 'number' ? String(props.data[key]) : '');
  const line = (key: string, label: string, placeholder = '') => (
    <label>
      {label}
      <input value={raw(key)} placeholder={placeholder} maxLength={key === 'seal_text' ? 3 : undefined} className={key === 'seal_text' ? 'short' : undefined} onChange={(e) => set(key, e.target.value || null)} />
    </label>
  );
  const words = sheetText(props.text);
  // Kept apart from the note while typing, so blank lines at the end stay put.
  const [draft, setDraft] = useState<string | null>(null);
  const check = (key: string, label: string, on: boolean, title?: string) => (
    <label className="check" title={title}>
      <input type="checkbox" checked={on} onChange={(e) => set(key, e.target.checked || null)} />
      {label}
    </label>
  );
  const effect = (id: Effect, on: boolean) => {
    const all = EFFECTS.map((e) => e.id).filter((e) => (e === id ? on : s.effects.includes(e)));
    set('effects', all.join(', ') || null);
  };
  return (
    <div className="handout-bar" onClick={(e) => e.stopPropagation()}>
      <div className="handout-actions">
        <button type="button" className="primary" onClick={props.onPresent} title="Open just the handout in its own window, to put on the players’ screen">Show on screen</button>
        <button type="button" onClick={() => void run('Making the picture…', null, (el) => saveHandoutPng(el, props.meta.title))} title="Save as a picture, for Discord or anything else. Each page gets its own.">Save picture</button>
        <button type="button" onClick={() => void run('Making the picture…', 'Copied. Paste it anywhere.', copyHandoutPng)} title="Copy as a picture">Copy picture</button>
        <button type="button" onClick={() => void run('Opening the print window…', null, (el) => printHandout(el, props.meta.title))} title="Print it, or save it as a PDF">Print or PDF</button>
        <button type="button" onClick={props.onExport} title="Save it as a journal to import into Foundry">Export to Foundry</button>
        {props.imageButton}
        {status && <span className="muted small" role="status">{status}</span>}
      </div>
      <div className="handout-fields">
        <Pick label="Style" value={s.style.id} options={HANDOUT_STYLES} onChange={(v) => set('style', v)} />
        <Pick label="Script" value={s.script ?? ''} options={[{ id: '', name: 'Readable' }, ...HANDOUT_SCRIPTS]} onChange={(v) => set('script', v || null)} />
        <Pick label="Paper" value={s.edges} options={HANDOUT_EDGES} onChange={(v) => set('edges', v === s.style.edges ? null : v)} />
        <Pick label="Size" value={s.size ?? ''} options={[{ id: '', name: 'Fits the text' }, ...SIZES]} onChange={(v) => set('size', v || null)} />
        <Pick label="Wax seal" value={s.seal ?? ''} options={[{ id: '', name: 'None' }, ...SEAL_COLOURS.map((c) => ({ id: c, name: cap(c) }))]} onChange={(v) => set('seal', v || null)} />
        {s.seal && line('seal_text', 'Seal letter', s.sealText)}
        {s.size && s.size !== 'square' && check('landscape', 'Sideways', s.landscape, 'Wider than it is high')}
        {s.style.id !== 'decree' && check('border', 'Border', s.border)}
        {check('envelope', 'Envelope', s.envelope, 'Players get it sealed, and click to open it')}
      </div>
      <div className="handout-worn" role="group" aria-label="Wear and tear">
        {check('stains', 'Stains', s.stains)}
        {check('folds', 'Creases', s.folds)}
        {EFFECTS.map((e) => (
          <label key={e.id} className="check">
            <input type="checkbox" checked={s.effects.includes(e.id)} onChange={(ev) => effect(e.id, ev.target.checked)} />
            {e.name}
          </label>
        ))}
      </div>
      <div className="handout-fonts" role="radiogroup" aria-label="Writing">
        {HANDOUT_FONTS.map((f) => (
          <button key={f.id} type="button" role="radio" aria-checked={s.font === f.id} className={`ho-font-${f.id}${s.font === f.id ? ' on' : ''}`} onClick={() => set('font', f.id === s.style.font ? null : f.id)}>
            <span>Aa</span>
            {f.name}
          </button>
        ))}
      </div>
      {words === null ? (
        <p className="muted small">Hidden text is mixed in with the words on this handout, so change those in the editor.</p>
      ) : (
        <label className="handout-text">
          Text
          <textarea
            value={draft ?? words}
            rows={7}
            spellCheck
            onChange={(e) => {
              const text = e.target.value;
              setDraft(text);
              props.onEdit((raw) => setSheetText(raw, text));
            }}
            onBlur={() => setDraft(null)}
          />
          <span>A line with only <code>\page</code> on it starts a new page.</span>
        </label>
      )}
      <div className="handout-fields">
        {s.envelope && line('to', 'Name on the envelope', 'Nobody')}
        {line('heading', 'Heading', s.style.heading ?? 'None')}
        {line('dateline', s.style.dateline)}
        {s.style.id === 'wanted' && line('reward', 'Reward')}
        {line('signature', 'Signature')}
      </div>
    </div>
  );
}

/** Only the handout, filling the window: what goes on the players' screen. */
export function HandoutShow(props: { meta: NoteMeta | null; ctx: PageContext | null; path: string; onClose: () => void; pin?: { on: boolean; toggle: () => void } }) {
  const { meta, ctx } = props;
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [whole, setWhole] = useState(true);
  const [idle, setIdle] = useState(false);
  /** Which page is up, from 0, and how many there are. */
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  // Read again whenever the note changes, so edits show up on the players' screen.
  useEffect(() => {
    if (!meta || !ctx) return;
    let live = true;
    api.read(meta.path).then(
      (raw) => live && (setHtml(renderHandout(meta, raw, ctx)), setError(null)),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [meta, ctx]);

  // Players open a letter themselves; once open, it stays open through edits.
  const opened = useRef(false);
  useEffect(() => {
    opened.current = false;
  }, [props.path]);
  useEffect(() => {
    const mail = stage.current?.querySelector<HTMLElement>('.ho-mail');
    if (mail && !opened.current) initMail(mail, () => (opened.current = true));
  }, [html]);

  useEffect(() => setPage(0), [props.path]);
  // One page at a time. They are set out again when the text changes, and once its fonts are in.
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const turn = () => {
      const all = el.querySelectorAll<HTMLElement>('.ho-pages > .ho');
      const at = Math.min(page, Math.max(0, all.length - 1));
      all.forEach((p, i) => (p.hidden = i !== at));
      setPages(all.length || 1);
      setPage(at);
    };
    el.addEventListener('ho-pages', turn);
    void initPages(el);
    turn();
    return () => el.removeEventListener('ho-pages', turn);
  }, [html, page]);

  // Fit the whole sheet in the window, or (after a click) its width, to scroll and read.
  useEffect(() => {
    const fit = () => {
      const sheet = stage.current?.querySelector<HTMLElement>('.ho:not([hidden])');
      if (!sheet || !box.current) return;
      const [w, h] = [box.current.clientWidth - 40, box.current.clientHeight - 40];
      const [sw, sh] = [sheet.offsetWidth, sheet.offsetHeight];
      if (sw && sh) setZoom(whole ? Math.min(w / sw, h / sh) : Math.min(w / sw, 1.6));
    };
    fit();
    void document.fonts.ready.then(fit);
    const ro = new ResizeObserver(fit);
    if (box.current) ro.observe(box.current);
    if (stage.current) ro.observe(stage.current);
    return () => ro.disconnect();
  }, [html, whole, page, pages]);

  const close = useRef(props.onClose);
  close.current = props.onClose;
  const turnTo = (by: number) => {
    if (stage.current?.querySelector('.ho-mail.sealed')) return; // still in its envelope
    setPage((p) => Math.max(0, Math.min(pagesNow.current - 1, p + by)));
    box.current?.scrollTo(0, 0);
  };
  const pagesNow = useRef(pages);
  pagesNow.current = pages;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), 2500);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) close.current();
      else if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey) fullScreen();
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') turnTo(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turnTo(-1);
    };
    wake();
    window.addEventListener('pointermove', wake);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  const fullScreen = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});

  return (
    <div className={`handout-show${idle ? ' idle' : ''}`} ref={box} onClick={() => setWhole((v) => !v)} title={idle ? undefined : whole ? 'Click to zoom in' : 'Click to see all of it'}>
      <div className="handout-show-tools" onClick={(e) => e.stopPropagation()}>
        {pages > 1 && (
          <>
            <button type="button" disabled={page === 0} onClick={() => turnTo(-1)} aria-label="Page before" title="Page before (←)">←</button>
            <span>Page {page + 1} of {pages}</span>
            <button type="button" disabled={page === pages - 1} onClick={() => turnTo(1)} aria-label="Next page" title="Next page (→)">→</button>
          </>
        )}
        <button type="button" onClick={fullScreen}>Full screen (F)</button>
        {props.pin && <button type="button" aria-pressed={props.pin.on} onClick={props.pin.toggle}>{props.pin.on ? '✓ ' : ''}Always on top</button>}
        <button type="button" onClick={props.onClose}>Close (Esc)</button>
      </div>
      {error || (ctx && !meta) ? (
        <p className="muted">{error ?? 'This handout no longer exists.'}</p>
      ) : (
        html && <div className="handout-stage" ref={stage} style={{ zoom }} dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </div>
  );
}
