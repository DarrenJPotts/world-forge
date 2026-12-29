import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { api } from '../../api';
import { setFrontmatterField } from '../../../shared/frontmatter';
import { gmText, HANDOUT_STYLES, handoutSettings, newHandout, setGmText } from '../../../shared/handout';
import { initPages } from '../../../shared/handoutPages';
import { renderHandout, type PageContext } from '../../../shared/layout';
import { splitFrontmatter, type Frontmatter } from '../../../shared/markdown';
import type { NoteMeta } from '../../../shared/types';
import { HandoutBar } from '../Handout';
import { ImagePicker, imageLink } from '../ImagePicker';
import type { TableProps } from '../tableParts';
import type { Making } from './useMaker';

/** How the sheet looks and what it says, and what only the game master knows about it. */
export function HandoutForm(props: TableProps & { meta: NoteMeta; making: Making; data: Frontmatter; view: RefObject<HTMLDivElement | null>; onPresent: (path: string) => void; onExport: (note: NoteMeta) => void }) {
  const { meta, making, data, files } = props;
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const raw = making.raw ?? '';
  const image = typeof data.image === 'string' && data.image.trim() ? data.image.trim() : null;
  const gm = gmText(raw);
  return (
    <>
      <HandoutBar
        meta={meta}
        data={data}
        text={raw}
        onEdit={(edit) => making.details(edit)}
        sheet={() => props.view.current?.querySelector<HTMLElement>('.ho-pages, .ho') ?? null}
        onSetField={making.setField}
        onPresent={() => props.onPresent(meta.path)}
        onExport={() => props.onExport(meta)}
        imageButton={<button type="button" onClick={() => setPicking(true)}>{image ? 'Change image' : '+ Add image'}</button>}
      />
      {gm === null ? (
        <p className="muted small">Your own notes on this one are laid out in a way this form can’t change. Open the note to edit them.</p>
      ) : (
        <label className="handout-text mk-handout-gm">
          Only you see this
          <textarea
            value={draft ?? gm}
            rows={4}
            spellCheck
            placeholder="Who wrote it, what it hides, where the party finds it"
            onChange={(e) => {
              const text = e.target.value;
              setDraft(text);
              making.details((r) => setGmText(r, text));
            }}
            onBlur={() => setDraft(null)}
          />
        </label>
      )}
      {picking && (
        <ImagePicker
          title={`Picture on “${meta.title}”`}
          files={files}
          notePath={meta.path}
          fields={[{ key: 'image', label: 'Picture on the handout' }]}
          current={{ image }}
          onPick={(path) => (making.setField('image', imageLink(path, files.includes(path) ? files : [...files, path])), setPicking(false))}
          onRemove={() => (making.setField('image', null), setPicking(false))}
          onUploaded={props.onUploaded}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}

/** A small picture of a sheet, out of its envelope. Only for looking at. */
function Sheet({ meta, raw, ctx }: { meta: NoteMeta; raw: string; ctx: PageContext }) {
  const html = useMemo(() => renderHandout(meta, setFrontmatterField(raw, 'envelope', null), ctx), [meta, raw, ctx]);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) initPages(box.current);
  }, [html]);
  return <div className="mk-sheet" aria-hidden="true" inert ref={box}><div dangerouslySetInnerHTML={{ __html: html }} /></div>;
}

/** For the list: the sheet as players see it, read once it comes into view. */
export function HandoutCard({ note, href, ctx }: { note: NoteMeta; href: string; ctx: PageContext }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [raw, setRaw] = useState<string | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (setNear(true), seen.disconnect()), { rootMargin: '300px' });
    seen.observe(box.current);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let on = true;
    // One that can't be read still has its name and its link.
    api.read(note.path).then((t) => on && setRaw(t), () => undefined);
    return () => void (on = false);
  }, [near, note.path, note.mtime]);
  const style = raw === null ? null : handoutSettings(splitFrontmatter(raw).data).style.name;
  return (
    <div ref={box}>
      {raw === null ? <div className="mk-sheet" /> : <Sheet meta={note} raw={raw} ctx={ctx} />}
      <a href={href}>{note.title}</a>
      <small>{[style, note.publish && !note.gm ? 'Players can see it' : 'Private'].filter(Boolean).join(' · ')}</small>
    </div>
  );
}

/** The kinds of sheet, each as it starts out. */
export function StylePicker({ value, onChange, ctx }: { value: string; onChange: (id: string) => void; ctx: PageContext }) {
  return (
    <div className="mk-styles" role="radiogroup" aria-label="Kind of handout">
      {HANDOUT_STYLES.map((s) => (
        <label key={s.id} className={value === s.id ? 'on' : ''}>
          <input type="radio" name="mk-style" value={s.id} checked={value === s.id} onChange={() => onChange(s.id)} />
          <Sheet meta={SAMPLES[s.id].meta} raw={SAMPLES[s.id].raw} ctx={ctx} />
          <span>{s.name}</span>
        </label>
      ))}
    </div>
  );
}

const SAMPLES = Object.fromEntries(HANDOUT_STYLES.map((s) => [s.id, { raw: newHandout(s.id), meta: { path: `${s.name}.md`, title: s.name, type: 'handout', aliases: [], tags: [], links: [] } as unknown as NoteMeta }]));
