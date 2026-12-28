import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { api, noteHref } from '../api';
import { choicesFor, detailFields, fieldKind, fieldLabel, KNOWN_FIELDS, linkTypes, linkValue, MAIN_FIELDS, shownValue, TYPE_CHOICES } from '../../shared/details';
import { setFrontmatterField } from '../../shared/frontmatter';
import { iconFor } from '../../shared/icons';
import { splitFrontmatter } from '../../shared/markdown';
import { imageTarget, isSecretKey } from '../../shared/render';
import { createResolver, type Resolver } from '../../shared/resolver';
import { typeSingular, type NoteMeta } from '../../shared/types';
import { dragsFile, pictureIn, uploadPicture } from '../uploadPicture';
import { ImagePicker, imageLink } from './ImagePicker';
import { byKind } from '../../shared/groups';
import { Options } from './Options';

type Value = string | number | boolean | string[] | null;

export interface DetailsProps {
  raw: string;
  /** Changes the note's text. */
  onEdit: (edit: (raw: string) => string) => void;
  /** Shows the details as text instead. */
  onRaw: () => void;
  notePath: string;
  notes: NoteMeta[];
  files: string[];
  onUploaded: () => Promise<void> | void;
}

/** A text box that saves shortly after typing stops, on Enter and on leaving it. */
export function Typed(props: { value: string; onSave: (v: string) => void; long?: boolean; list?: string; placeholder?: string; label: string; numeric?: boolean }) {
  const [text, setText] = useState(props.value);
  const saved = useRef(props.value);
  const latest = useRef({ text, save: props.onSave });
  latest.current = { text, save: props.onSave };
  // Changed elsewhere (undo, another window): follow it, unless it is what was typed here.
  useEffect(() => {
    if (props.value !== saved.current) setText(props.value);
    saved.current = props.value;
  }, [props.value]);
  const commit = () => {
    const t = latest.current.text;
    if (t.trim() === saved.current.trim()) return;
    saved.current = t;
    latest.current.save(t.trim());
  };
  useEffect(() => {
    const timer = setTimeout(commit, 700);
    return () => clearTimeout(timer);
  }, [text]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => commit, []);
  const shared = {
    value: text,
    placeholder: props.placeholder,
    'aria-label': props.label,
    onBlur: commit,
  };
  if (props.long) return <textarea {...shared} rows={Math.min(6, Math.max(2, Math.ceil(text.length / 70)))} onChange={(e) => setText(e.target.value)} />;
  return <input {...shared} list={props.list} inputMode={props.numeric ? 'numeric' : undefined} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && commit()} />;
}

/** Several values as chips, with a box to add another. */
export function Chips(props: { values: string[]; onSave: (v: string[]) => void; make: (typed: string) => string; hrefOf?: (value: string) => string | null; list?: string; label: string; placeholder?: string }) {
  const [text, setText] = useState('');
  const add = () => {
    const made = props.make(text.trim());
    setText('');
    if (made && !props.values.includes(made)) props.onSave([...props.values, made]);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && !text && props.values.length) props.onSave(props.values.slice(0, -1));
  };
  return (
    <div className="df-chips">
      {props.values.map((v) => {
        const href = props.hrefOf?.(v);
        return (
          <span key={v} className="df-chip">
            {href ? <a href={href}>{shownValue(v)}</a> : shownValue(v)}
            <button type="button" aria-label={`Remove ${shownValue(v)}`} onClick={() => props.onSave(props.values.filter((x) => x !== v))}>×</button>
          </span>
        );
      })}
      <input value={text} list={props.list} placeholder={props.values.length ? '' : props.placeholder} aria-label={`Add to ${props.label}`} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={() => text.trim() && add()} />
    </div>
  );
}

/** A picture you can click to choose, drop on, or paste into; without one, the crest of its kind. */
export function Picture(props: { label: string; value: unknown; url: string | null; wide?: boolean; crest: string; onSet: (v: string | null) => void } & Pick<DetailsProps, 'notePath' | 'files' | 'onUploaded'>) {
  const [picking, setPicking] = useState(false);
  const [state, setState] = useState<'over' | 'busy' | null>(null);
  const [error, setError] = useState('');
  const take = async (file: File | null) => {
    if (!file) return setState(null);
    setState('busy');
    setError('');
    try {
      const link = await uploadPicture(file, props.notePath, props.files);
      await props.onUploaded();
      props.onSet(link);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setState(null);
    }
  };
  return (
    <div className={`df-picture${props.wide ? ' wide' : ''}${state === 'over' ? ' over' : ''}`}>
      <button
        type="button"
        title={`${props.url ? 'Change' : 'Add'} the ${props.label.toLowerCase()}: click to choose, or drop or paste a picture here`}
        aria-label={`${props.label}: ${props.url ? 'change' : 'add a picture'}`}
        onClick={() => setPicking(true)}
        onDragOver={(e) => dragsFile(e.dataTransfer) && (e.preventDefault(), setState('over'))}
        onDragLeave={() => setState(null)}
        onDrop={(e) => (e.preventDefault(), void take(pictureIn(e.dataTransfer)))}
        onPaste={(e) => {
          const file = pictureIn(e.clipboardData);
          if (file) (e.preventDefault(), void take(file));
        }}
      >
        {props.url ? <img src={props.url} alt="" /> : <span className="df-crest" aria-hidden="true" dangerouslySetInnerHTML={{ __html: props.crest }} />}
        <span className="df-picture-label">{state === 'busy' ? 'Saving…' : state === 'over' ? 'Drop it here' : props.url ? props.label : `+ ${props.label}`}</span>
      </button>
      {error && <p className="form-error small">{error}</p>}
      {picking && (
        <ImagePicker
          title={props.label}
          files={props.files}
          notePath={props.notePath}
          current={{ '': typeof props.value === 'string' ? props.value : null }}
          onPick={(p) => (props.onSet(imageLink(p, props.files.includes(p) ? props.files : [...props.files, p])), setPicking(false))}
          onRemove={() => (props.onSet(null), setPicking(false))}
          onUploaded={props.onUploaded}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}

/** Notes for a field's suggestions: the kinds it usually names first. */
export function NoteOptions({ id, notes, types }: { id: string; notes: NoteMeta[]; types: string[] }) {
  const sorted = useMemo(() => {
    const rank = (n: NoteMeta) => (n.type && types.includes(n.type) ? 0 : 1);
    return notes.filter((n) => !n.drawing && n.type !== 'session' && n.type !== 'handout').sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
  }, [notes, types]);
  return <datalist id={id}>{sorted.map((n) => <option key={n.path} value={n.title}>{n.type ? typeSingular(n.type) : ''}</option>)}</datalist>;
}

function Row({ name, secret, children, onRemove }: { name: string; secret?: boolean; children: ReactNode; onRemove?: () => void }) {
  return (
    <div className="df-row">
      <span className="df-label">
        {name}
        {secret && <span className="df-gm" title="Never shown to players">GM</span>}
      </span>
      <div className="df-value">{children}</div>
      {onRemove && <button type="button" className="df-remove" aria-label={`Remove the field ${name}`} title="Remove this field" onClick={onRemove}>×</button>}
    </div>
  );
}

const FOLD_KEY = 'wf.details';

/** A note's details as a form, in place of the --- block at the top of its text. */
export function DetailsForm(props: DetailsProps) {
  const { raw, onEdit, notes, files } = props;
  const uid = useId();
  const [open, setOpen] = useState(() => localStorage.getItem(FOLD_KEY) !== '0');
  const [extra, setExtra] = useState<string[]>([]);
  const [adding, setAdding] = useState('');
  const { data, error } = useMemo(() => splitFrontmatter(raw), [raw]);
  const resolver: Resolver = useMemo(() => createResolver(notes, files), [notes, files]);
  const type = typeof data.type === 'string' && data.type.trim() ? data.type.trim().toLowerCase() : null;
  const set = (key: string, value: Value) => onEdit((r) => setFrontmatterField(r, key, value));
  const standard = useMemo(() => new Set(detailFields(type, {})), [type]);
  const fields = detailFields(type, data, extra);
  const text = (key: string) => (data[key] == null ? '' : String(data[key]));
  const textList = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x != null && x !== '').map(String) : v == null || v === '' ? [] : String(v).split(',').map((s) => s.trim()).filter(Boolean));
  const hrefOf = (v: unknown) => {
    const m = /^\[\[([^\]|#]+)/.exec(String(v ?? '').trim());
    const p = m ? resolver.note(m[1]) : null;
    return p ? noteHref(p) : null;
  };
  const urlOf = (v: unknown) => {
    const t = imageTarget(v);
    const p = t ? resolver.file(t) : null;
    return p ? api.fileUrl(p) : null;
  };
  const crest = iconFor(type ?? 'lore');

  const fold = () => {
    localStorage.setItem(FOLD_KEY, open ? '0' : '1');
    setOpen(!open);
  };

  const control = (key: string): ReactNode => {
    const v = data[key];
    const label = fieldLabel(key);
    const kind = fieldKind(key, v);
    // An emptied field of its kind goes from the note; one of the note's own stays, blank, until it is removed.
    const save = (t: string) => {
      if (!t && standard.has(key)) return set(key, null);
      if (!t && !extra.includes(key)) setExtra((x) => [...x, key]);
      set(key, t || null);
    };
    const options = `${uid}-${key}`;
    switch (kind) {
      case 'complex':
        return <button type="button" className="link-button" onClick={props.onRaw}>{Array.isArray(v) ? `${v.length} entries` : `${Object.keys(v as object).length} values`}, edit as text</button>;
      case 'check':
        return <input type="checkbox" checked={v === true || v === 'true'} aria-label={label} onChange={(e) => set(key, e.target.checked)} />;
      case 'image':
        return <Picture label={label} value={v} url={urlOf(v)} crest={crest} onSet={(x) => set(key, x)} notePath={props.notePath} files={files} onUploaded={props.onUploaded} />;
      case 'links':
      case 'list': {
        const types = linkTypes(key);
        return (
          <>
            <Chips label={label} values={textList(v)} hrefOf={hrefOf} list={types ? options : undefined} make={(t) => (types ? linkValue(t, notes) : t)} onSave={(list) => set(key, list)} placeholder={types ? 'Add a name…' : 'Add…'} />
            {types && <NoteOptions id={options} notes={notes} types={types} />}
          </>
        );
      }
      case 'link': {
        const href = hrefOf(v);
        return (
          <>
            <Typed label={label} value={shownValue(v)} list={options} onSave={(t) => save(linkValue(t, notes))} />
            <NoteOptions id={options} notes={notes} types={linkTypes(key) ?? []} />
            {href && <a className="df-go" href={href} title={`Open ${shownValue(v)}`} aria-label={`Open ${shownValue(v)}`}>↗</a>}
          </>
        );
      }
      case 'number':
        return <Typed label={label} value={text(key)} numeric onSave={(t) => (t && Number.isFinite(Number(t)) ? set(key, Number(t)) : save(t))} />;
      default: {
        const choices = choicesFor(key, type);
        return (
          <>
            <Typed label={label} value={text(key)} long={kind === 'long'} list={choices.length ? options : undefined} onSave={save} />
            {choices.length > 0 && <datalist id={options}>{choices.map((c) => <option key={c} value={c} />)}</datalist>}
          </>
        );
      }
    }
  };

  const summaryLine = [type ? typeSingular(type) : null, ...fields.slice(0, 6).map((k) => (fieldKind(k, data[k]) === 'complex' ? '' : textList(data[k]).map(shownValue).join(', ')))].filter(Boolean).slice(0, 4).join(' · ');
  const publish = data.publish === true || data.publish === 'true' ? 'yes' : data.publish === false || data.publish === 'false' ? 'no' : '';

  return (
    <div className="details-form">
      <div className="df-head">
        <button type="button" className={`df-fold${open ? ' open' : ''}`} aria-expanded={open} onClick={fold}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
          Details
        </button>
        {!open && <span className="df-summary">{summaryLine}</span>}
        <button type="button" className="link-button" onClick={props.onRaw} title="Show these details as they are written in the note">Edit as text</button>
      </div>
      {open && error && <p className="notice warn">The details have a mistake in them ({error}). Use “Edit as text” to put it right.</p>}
      {open && !error && (
        <>
          <div className="df-top">
            <Picture label="Picture" value={data.image} url={urlOf(data.image)} crest={crest} onSet={(x) => set('image', x)} notePath={props.notePath} files={files} onUploaded={props.onUploaded} />
            <div className="df-main">
              <Row name="Kind">
                <select value={type ?? ''} aria-label="Kind of article" onChange={(e) => set('type', e.target.value || null)}>
                  <option value="">Article</option>
                  {type && !TYPE_CHOICES.some((t) => t.id === type) && <option value={type}>{typeSingular(type)}</option>}
                  <Options groups={byKind(TYPE_CHOICES, (t) => t.id)} of={(t) => ({ value: t.id, name: t.name })} />
                </select>
              </Row>
              <Row name="Players">
                <select value={publish} aria-label="Whether players see it" onChange={(e) => set('publish', e.target.value === '' ? null : e.target.value === 'yes')}>
                  <option value="">As its folder says</option>
                  <option value="yes">Can see it</option>
                  <option value="no">Can’t see it</option>
                </select>
              </Row>
              <Row name="Summary"><Typed long label="Summary" value={text('summary')} placeholder="One or two sentences, shown on cards and at the top of the page" onSave={(t) => set('summary', t || null)} /></Row>
              <Row name="Tags"><Chips label="tags" values={textList(data.tags)} make={(t) => t.replace(/^#/, '')} onSave={(l) => set('tags', l)} placeholder="Add a tag…" /></Row>
              <Row name="Also called"><Chips label="other names" values={textList(data.aliases)} make={(t) => t} onSave={(l) => set('aliases', l)} placeholder="Other names that link here…" /></Row>
            </div>
          </div>
          {fields.length > 0 && (
            <div className="df-fields">
              {fields.map((k) => (
                <Row key={k} name={fieldLabel(k)} secret={isSecretKey(k)} onRemove={standard.has(k) ? undefined : () => (setExtra((x) => x.filter((y) => y !== k)), set(k, null))}>{control(k)}</Row>
              ))}
            </div>
          )}
          <details className="df-more" open={!!(data.quote || data.banner) || undefined}>
            <summary>Banner and quote</summary>
            <Picture wide label="Banner" value={data.banner ?? data.cover} url={urlOf(data.banner ?? data.cover)} crest="" onSet={(x) => set(data.cover && !data.banner ? 'cover' : 'banner', x)} notePath={props.notePath} files={files} onUploaded={props.onUploaded} />
            <Row name="Quote"><Typed long label="Quote" value={text('quote')} onSave={(t) => set('quote', t || null)} /></Row>
            <Row name="Said by"><Typed label="Who said the quote" value={shownValue(data.quote_author)} onSave={(t) => set('quote_author', t || null)} /></Row>
          </details>
          <form
            className="df-add"
            onSubmit={(e) => {
              e.preventDefault();
              const key = adding.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '');
              if (key && !MAIN_FIELDS.includes(key)) setExtra((x) => [...new Set([...x, key])]);
              setAdding('');
            }}
          >
            <input list={`${uid}-add`} value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add a field…" aria-label="Name of a field to add" />
            <datalist id={`${uid}-add`}>{KNOWN_FIELDS.filter((k) => !fields.includes(k)).map((k) => <option key={k} value={fieldLabel(k)} />)}</datalist>
            <button type="submit" disabled={!adding.trim()}>Add</button>
          </form>
        </>
      )}
    </div>
  );
}
