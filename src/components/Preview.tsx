import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { renderArticlePage, renderHomePage, type Category, type PageContext } from '../../shared/layout';
import { initInteractive, revealSection } from '../../shared/interactive';
import { addRegion, editFog, ownMap as mapOfPlace, type MapPin, type MapRegion } from '../../shared/maps';
import { categoryOf, FACTION_TYPE, type NoteMeta } from '../../shared/types';
import { startArms } from '../arms';
import { api, armsHref, makeHref, noteHref } from '../api';
import { loreKind } from '../../shared/lore';
import type { Maker } from '../../shared/makers';
import { ImagePicker, imageLink, type PickerField } from './ImagePicker';
import { calendarNote, daysIn, formatDay, type Calendar, type Day } from '../../shared/calendar';
import { toggleTask } from '../../shared/markdown';
import { dragsFile, pictureIn, uploadPicture } from '../uploadPicture';
import { isHandout } from '../../shared/handout';
import { HandoutBar } from './Handout';
import { StartFight } from './FightPage';

/** Notes about somewhere, which could have a map. */
const isPlace = (n: NoteMeta) => /^(location|settlement|building|place|region|city|town|village|dungeon|country)$/.test(n.type ?? '') || (!n.type && /location|place|settlement/i.test(categoryOf(n).label));

const MAKER_OPEN: Record<Maker, string> = { path: 'Open in the path maker', item: 'Open in the item maker', quest: 'Open in the quest builder', creature: 'Open in the monster maker', encounter: 'Open in the encounter builder', handout: 'Open in the handout maker', table: 'Open in the table maker', person: 'Open in the people maker', place: 'Open in the place maker', culture: 'Open in the culture maker', religion: 'Open in the religion maker', species: 'Open in the species maker', language: 'Open in the language maker' };
const makerFor = (n: NoteMeta): Maker | null => (n.heroicPath ? 'path' : n.type === 'item' || n.type === 'quest' || n.type === 'creature' || n.type === 'encounter' || n.type === 'handout' || n.type === 'table' ? n.type : loreKind(n.type) ?? (n.combat?.ferocity !== undefined ? 'creature' : null));

/** Where a note's coat of arms opens in the maker; null when it has none, or it is another kind of picture. */
function armsOf(meta: NoteMeta, ctx: PageContext): string | null {
  const url = meta.arms && /\.svg$/i.test(meta.arms) ? ctx.fileUrl(meta.arms) : null;
  const path = url && new URL(url, window.location.href).searchParams.get('path');
  return path ? armsHref(path) : null;
}
/** Those who usually bear arms. */
const bears = (n: NoteMeta) => FACTION_TYPE.test(n.type ?? '') || /^(settlement|region|country|character|religion)$/.test(n.type ?? '');

/** Scrolls to in-page targets (contents, timeline jumps) instead of changing the #/route. */
function handleTocClick(e: MouseEvent, root: HTMLElement | null): boolean {
  const a = (e.target as HTMLElement).closest('a[data-toc]');
  if (!a || !root) return false;
  e.preventDefault();
  const target = root.querySelector(`#${CSS.escape(a.getAttribute('data-toc')!)}`);
  revealSection(target);
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return true;
}

/** Renders a generated page (category, timeline, world) and wires up maps and timelines. */
export function PagePane({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) initInteractive(ref.current);
  }, [html]);
  return <div className="pane preview-pane" ref={ref} onClick={(e) => handleTocClick(e, ref.current)} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Preview(props: {
  text: string;
  meta: NoteMeta;
  ctx: PageContext;
  playerView: boolean;
  visible: boolean;
  mentions: NoteMeta[];
  isHome: boolean;
  home?: { categories: Category[]; recent: NoteMeta[] };
  noteTitles: string[];
  onAddPin: (pin: MapPin) => void;
  /** Moves frontmatter pin number `src` (drag in "Move pins" mode). */
  onMovePin: (src: number, x: number, y: number) => void;
  /** Applies an edit to the note's raw text (regions, fog). */
  onEdit: (edit: (raw: string) => string) => void;
  /** Vault files, for the image picker. */
  files: string[];
  /** Sets or removes one frontmatter field of this note. */
  onSetField: (key: string, value: string | number | boolean | null) => void;
  /** Shows this handout on its own, for the players. */
  onPresent: () => void;
  /** Offers this note as a journal for Foundry. */
  onExport: () => void;
  onUploaded: () => Promise<void> | void;
}) {
  const { text, meta, ctx, playerView, mentions, isHome, home } = props;
  const ref = useRef<HTMLDivElement>(null);
  const [pinMode, setPinMode] = useState(false);
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [picking, setPicking] = useState(false);
  const [dating, setDating] = useState(false);
  const [dropOn, setDropOn] = useState<string | null>(null);
  /** The picture just put in place by a drop or paste, and what was there before. */
  const [placed, setPlaced] = useState<{ key: string; old: string | null; path: string } | null>(null);
  const [uploadError, setUploadError] = useState('');
  const pasteRef = useRef<(e: ClipboardEvent) => void>(() => undefined);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => pasteRef.current(e);
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
  const [moving, setMoving] = useState(false);
  const [regionPts, setRegionPts] = useState<[number, number][] | null>(null);
  const [regionDone, setRegionDone] = useState<[number, number][] | null>(null);
  const [fogMode, setFogMode] = useState(false);
  const [fogR, setFogR] = useState(8);
  const drawing = regionPts !== null;
  const editingMap = () => pinMode || drawing || fogMode || moving;
  const ownMap = () => ref.current?.querySelector<HTMLElement>('.wa-map[data-own]') ?? null;
  const aspect = () => Number(ownMap()?.dataset.aspect) || undefined;
  const stopModes = () => {
    setPinMode(false);
    setMoving(false);
    setRegionPts(null);
    setFogMode(false);
  };

  // While drawing a region, show the outline so far on the map.
  useEffect(() => {
    const canvas = ownMap()?.querySelector('.wa-map-canvas');
    canvas?.querySelector('.wa-draft')?.remove();
    if (!canvas || !regionPts?.length) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'wa-draft');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    const pts = regionPts.map((p) => p.join(',')).join(' ');
    svg.innerHTML = `<polyline points="${pts}"/>`;
    canvas.appendChild(svg);
    return () => svg.remove();
  });

  useEffect(() => {
    if (!drawing) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, .cm-editor')) return;
      if (e.key === 'Escape') setRegionPts(null);
      else if (e.key === 'Backspace') setRegionPts((p) => (p ? p.slice(0, -1) : p));
      else if (e.key === 'Enter') finishRegion();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const finishRegion = () => {
    if (regionPts && regionPts.length >= 3) setRegionDone(regionPts);
    setRegionPts(null);
  };
  const onMovePin = useRef(props.onMovePin);
  onMovePin.current = props.onMovePin;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onMove = (e: Event) => {
      const d = (e as CustomEvent<{ src: number; x: number; y: number }>).detail;
      onMovePin.current(d.src, d.x, d.y);
    };
    el.addEventListener('wf-pin-move', onMove);
    return () => el.removeEventListener('wf-pin-move', onMove);
  }, []);

  const page = useMemo(() => {
    if (meta.drawing) return null;
    if (isHome && home) {
      const h = renderHomePage({ meta, raw: text }, ctx, { player: playerView, categories: home.categories, recent: home.recent });
      return { html: h.html, error: h.article?.error ?? null, data: h.article?.data ?? {} };
    }
    const p = renderArticlePage(meta, text, ctx, { player: playerView, mentions });
    return { html: p.html, error: p.article.error, data: p.article.data };
  }, [meta, text, ctx, playerView, mentions, isHome, home]);

  useEffect(() => {
    if (ref.current) initInteractive(ref.current);
  }, [page]);

  useEffect(() => {
    if (!pinMode) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !draft && setPinMode(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinMode, draft]);

  if (!page) {
    pasteRef.current = () => undefined;
    return (
      <div className="pane preview-pane">
        <div className="notice warn standalone">This is an Excalidraw drawing. Open it in Obsidian to view or edit it. It is never published.</div>
      </div>
    );
  }

  const isMap = meta.type === 'map';
  const handout = isHandout(meta.type);
  const fields: PickerField[] = handout
    ? [{ key: 'image', label: 'Picture on the handout' }]
    : isMap
    ? [{ key: 'image', label: 'Map image' }, { key: 'banner', label: 'Banner' }]
    : isHome
      ? [{ key: 'banner', label: 'Banner' }, { key: 'emblem', label: 'Emblem' }, { key: 'image', label: 'Card image' }]
      : [{ key: 'image', label: 'Picture' }, { key: 'banner', label: 'Banner' }];
  const fieldValue = (k: string) => {
    const v = page.data[k];
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  };

  const takesPictures = !playerView && !editingMap();
  const place = async (file: File, key: string) => {
    setUploadError('');
    const old = fieldValue(key);
    try {
      const link = await uploadPicture(file, meta.path, props.files);
      await props.onUploaded();
      props.onSetField(key, link);
      setPlaced({ key, old, path: meta.path });
    } catch (e) {
      setUploadError(`Could not add the picture: ${(e as Error).message}`);
    }
  };
  /** A map note for this place, beside it: the pin of the place on other maps then leads into it. */
  const addMap = async (file: File) => {
    setUploadError('');
    try {
      const link = await uploadPicture(file, meta.path, props.files);
      const taken = new Set(props.files.map((f) => f.toLowerCase()));
      const base = `${meta.path.replace(/\.md$/i, '')} Map`;
      let path = `${base}.md`;
      for (let i = 2; taken.has(path.toLowerCase()); i++) path = `${base} ${i}.md`;
      const name = meta.path.split('/').pop()!.replace(/\.md$/i, '');
      const unique = props.files.filter((f) => f.toLowerCase().endsWith(`/${name}.md`.toLowerCase()) || f.toLowerCase() === `${name}.md`.toLowerCase()).length < 2;
      await api.create(path, `---\ntype: map\nimage: "${link}"\nmap_of: "[[${unique ? name : `${meta.path.replace(/\.md$/i, '')}|${name}`}]]"\n${meta.publish ? 'publish: true\n' : ''}---\n`);
      await props.onUploaded();
      window.location.hash = noteHref(path);
    } catch (e) {
      setUploadError(`Could not make the map: ${(e as Error).message}`);
    }
  };
  const makeArms = async () => {
    try {
      const href = await startArms(meta, props.files);
      await props.onUploaded();
      window.location.hash = href;
    } catch (e) {
      setUploadError(`Could not start the coat of arms: ${(e as Error).message}`);
    }
  };
  // The banner when dropped on the top of the page, the picture anywhere else.
  const dropField = (el: EventTarget | null) => ((el as HTMLElement | null)?.closest?.('.wa-hero') && fields.some((f) => f.key === 'banner') ? 'banner' : fields[0].key);
  // A pasted picture goes to the page under the pointer.
  pasteRef.current = (e) => {
    const el = e.target as HTMLElement | null;
    if (!takesPictures || picking || dating || e.defaultPrevented || el?.closest?.('input, textarea, [contenteditable=true], dialog') || !ref.current?.matches(':hover')) return;
    const file = pictureIn(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    void place(file, dropField(document.querySelector('.preview-pane .wa-hero:hover')));
  };

  const editing = pinMode || drawing || fogMode;
  const onClick = (e: MouseEvent) => {
    if (handleTocClick(e, ref.current)) return;
    // Ticking a task box edits the note (the box redraws from the new text).
    const box = (e.target as HTMLElement).closest<HTMLInputElement>('input.task-check');
    if (box && !box.disabled) {
      e.preventDefault();
      const n = Number(box.dataset.task);
      props.onEdit((raw) => toggleTask(raw, n));
      return;
    }
    if (!playerView && (e.target as HTMLElement).closest('.wa-arms') && armsOf(meta, ctx)) return void (window.location.hash = armsOf(meta, ctx)!);
    if (takesPictures && (e.target as HTMLElement).closest('.wa-portrait, .wa-crest')) return setPicking(true);
    if (!editing) return;
    const fig = (e.target as HTMLElement).closest<HTMLElement>('.wa-map[data-own]');
    const canvas = fig?.querySelector('.wa-map-canvas');
    if (!fig || !canvas || fig.dataset.dragged === '1' || (e.target as HTMLElement).closest('.wa-map-tools, .wa-map-popup, .wa-map-legend, .wa-map-layers')) return;
    e.preventDefault();
    e.stopPropagation();
    // The canvas may be zoomed and panned; its bounding box already reflects that.
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    const y = ((e.clientY - r.top) / r.height) * 100;
    if (pinMode) setDraft({ x, y });
    else if (drawing) {
      // Clicking near the first point closes the shape.
      const first = regionPts![0];
      if (regionPts!.length >= 3 && first && Math.hypot((x - first[0]) * r.width, (y - first[1]) * r.height) / 100 < 12) finishRegion();
      else setRegionPts([...regionPts!, [x, y]]);
    } else if (fogMode) {
      const a = aspect();
      if (e.altKey || e.shiftKey) props.onEdit((raw) => editFog(raw, { hideAt: { x, y }, aspect: a ?? 1 }));
      else props.onEdit((raw) => editFog(raw, { reveal: { x, y, r: fogR }, aspect: a }));
    }
  };

  return (
    <div className={`pane preview-pane ${playerView ? 'player' : ''} ${pinMode ? 'pin-mode' : ''} ${moving && !playerView ? 'pins-movable' : ''} ${drawing ? 'region-mode' : ''} ${fogMode ? 'fog-mode' : ''} ${handout && !playerView ? 'handout-pane' : ''} ${dropOn ? `drop-${dropOn === 'banner' ? 'banner' : 'image'}` : ''}`}
      ref={ref}
      onClickCapture={editing ? onClick : undefined}
      onClick={editing ? undefined : onClick}
      onDragOver={(e) => {
        if (!takesPictures || picking || !dragsFile(e.dataTransfer)) return;
        e.preventDefault();
        setDropOn(dropField(e.target));
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropOn(null)}
      onDrop={(e) => {
        if (!dropOn) return;
        e.preventDefault();
        setDropOn(null);
        const file = pictureIn(e.dataTransfer);
        if (file) void place(file, dropField(e.target));
        else setUploadError('That isn’t a picture.');
      }}
    >
      {dropOn && <div className="picture-drop"><span>Drop to set the {fields.find((f) => f.key === dropOn)?.label.toLowerCase()}</span></div>}
      {(playerView && !props.visible) || page.error || !playerView ? (
        <div className="preview-notices">
          {playerView && !props.visible && (
            <div className="notice">
              Players can’t see this article. {meta.gm ? 'It is marked gm: true.' : 'Add publish: true to its frontmatter, or put it in a publish folder.'}
            </div>
          )}
          {uploadError && <div className="notice warn">{uploadError} <button type="button" className="link-button" onClick={() => setUploadError('')}>Dismiss</button></div>}
          {!playerView && placed?.path === meta.path && (
            <div className="notice">
              {placed.old ? 'Changed' : 'Added'} the {fields.find((f) => f.key === placed.key)?.label.toLowerCase()}.{' '}
              <button type="button" className="link-button" onClick={() => (props.onSetField(placed.key, placed.old), setPlaced(null))}>Undo</button>{' '}
              <button type="button" className="link-button" onClick={() => setPlaced(null)}>Dismiss</button>
            </div>
          )}
          {page.error && <div className="notice warn">Frontmatter error: {page.error}</div>}
          {!playerView && handout && (
            <HandoutBar
              meta={meta}
              data={page.data}
              text={text}
              onEdit={props.onEdit}
              sheet={() => ref.current?.querySelector<HTMLElement>('.ho') ?? null}
              onSetField={props.onSetField}
              onPresent={props.onPresent}
              onExport={props.onExport}
              imageButton={<><button type="button" onClick={() => setPicking(true)}>{fieldValue('image') ? 'Change image' : '+ Add image'}</button><a className="button" href={makeHref('handout', meta.path)}>{MAKER_OPEN.handout}</a></>}
            />
          )}
          {!playerView && !handout && (
            <div className="gm-bar">
              {meta.type === 'encounter' && <StartFight note={meta} />}
              {makerFor(meta) && <a className="button" href={makeHref(makerFor(meta)!, meta.path)} onClick={(e) => e.stopPropagation()}>{MAKER_OPEN[makerFor(meta)!]}</a>}
              <button onClick={(e) => (e.stopPropagation(), setPicking(true))} title="Choose or upload a picture for this article">
                {fieldValue(fields[0].key) ? 'Change image' : '+ Add image'}
              </button>
              {armsOf(meta, ctx) ? (
                <a className="button" href={armsOf(meta, ctx)!} onClick={(e) => e.stopPropagation()}>Coat of arms</a>
              ) : !meta.arms && bears(meta) ? (
                <button onClick={(e) => (e.stopPropagation(), void makeArms())} title="Design a shield for them. It goes on this page and their cards.">+ Coat of arms</button>
              ) : null}
              {!isMap && !isHome && (
                <button onClick={(e) => (e.stopPropagation(), setDating(true))} title="Place this article on the timeline">
                  {meta.year !== null ? `Timeline: ${meta.date ?? meta.year}` : '+ Add to timeline'}
                </button>
              )}
              {!meta.map && !handout && !isHome && isPlace(meta) && !mapOfPlace(meta, ctx, false) && (
                <label className="gm-file" title="Choose the map’s picture. It gets a page of its own, and this place’s pin on other maps leads into it." onClick={(e) => e.stopPropagation()}>
                  + Add its map
                  <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addMap(f); }} />
                </label>
              )}
              <button onClick={(e) => (e.stopPropagation(), props.onExport())} title="Save this article as a journal to import into Foundry">Export to Foundry</button>
              {meta.chronology && <span className="muted small">Chronology: {meta.chronology.events.length} events on the timeline.</span>}
              {isMap && (
                <button className={pinMode ? 'primary' : ''} onClick={(e) => (e.stopPropagation(), stopModes(), setPinMode(!pinMode))}>
                  {pinMode ? 'Click the map to place a pin (Esc to stop)' : '+ Add map pin'}
                </button>
              )}
              {isMap && Array.isArray(page.data.pins) && page.data.pins.length > 0 && (
                <button className={moving ? 'primary' : ''} onClick={(e) => (e.stopPropagation(), stopModes(), setMoving(!moving))} title="Drag pins to new places">
                  {moving ? 'Done moving pins' : 'Move pins'}
                </button>
              )}
              {isMap && (
                <button className={drawing ? 'primary' : ''} onClick={(e) => (e.stopPropagation(), stopModes(), setRegionPts(drawing ? null : []))} title="Outline an area on the map">
                  {drawing ? (regionPts!.length >= 3 ? 'Finish region (Enter)' : 'Click points around the area…') : '+ Draw region'}
                </button>
              )}
              {drawing && regionPts!.length >= 3 && (
                <button onClick={(e) => (e.stopPropagation(), finishRegion())}>Done</button>
              )}
              {isMap && (
                <button className={fogMode ? 'primary' : ''} onClick={(e) => (e.stopPropagation(), stopModes(), setFogMode(!fogMode))} title="Choose what players can see">
                  {fogMode ? 'Done with fog' : page.data.fog === true ? 'Fog of war' : '+ Fog of war'}
                </button>
              )}
              {fogMode && (
                <span className="fog-tools" onClick={(e) => e.stopPropagation()}>
                  {page.data.fog !== true ? (
                    <button onClick={() => props.onEdit((raw) => editFog(raw, { on: true, aspect: aspect() }))}>Cover the map</button>
                  ) : (
                    <>
                      <label className="small">
                        Brush
                        <input type="range" min={2} max={30} value={fogR} onChange={(e) => setFogR(Number(e.target.value))} />
                      </label>
                      <button onClick={() => props.onEdit((raw) => editFog(raw, { all: true }))}>Reveal all</button>
                      <button onClick={() => props.onEdit((raw) => editFog(raw, { all: false }))}>Cover all</button>
                      <button onClick={() => props.onEdit((raw) => editFog(raw, { on: false }))}>Turn off</button>
                    </>
                  )}
                </span>
              )}
              {isMap && (
                <span className="muted small">
                  {fogMode
                    ? page.data.fog === true
                      ? 'Click to reveal an area to players; Alt-click to cover it again. Player view shows what they see.'
                      : 'Fog hides the map from players until you reveal parts of it.'
                    : drawing
                      ? 'Click around the area; click the first point or press Enter to finish, Backspace to undo, Esc to cancel.'
                      : 'Scroll or pinch to zoom, drag to pan. Pins, regions and fog are saved in this note’s frontmatter.'}
                </span>
              )}
            </div>
          )}
        </div>
      ) : null}
      <div dangerouslySetInnerHTML={{ __html: page.html }} />
      {picking && (
        <ImagePicker
          title={`Image for “${meta.title}”`}
          files={props.files}
          notePath={meta.path}
          fields={fields}
          current={Object.fromEntries(fields.map((f) => [f.key, fieldValue(f.key)]))}
          onPick={(path, field) => {
            props.onSetField(field ?? 'image', imageLink(path, props.files));
            setPicking(false);
          }}
          onRemove={(field) => {
            props.onSetField(field ?? 'image', null);
            setPicking(false);
          }}
          onUploaded={props.onUploaded}
          onClose={() => setPicking(false)}
        />
      )}
      {dating && (
        <TimelineDialog
          year={meta.year}
          end={meta.endYear}
          date={meta.date}
          day={meta.day ?? null}
          calendar={calendarNote(ctx.notes ?? [])?.calendar ?? null}
          era={meta.type === 'era'}
          onCancel={() => setDating(false)}
          onSave={(v) => {
            props.onSetField('year', v.year);
            props.onSetField('end', v.end);
            props.onSetField('date', v.date);
            if (v.era !== (meta.type === 'era')) props.onSetField('type', v.era ? 'era' : null);
            setDating(false);
          }}
        />
      )}
      {regionDone && (
        <RegionDialog
          titles={props.noteTitles}
          onCancel={() => setRegionDone(null)}
          onSave={(r) => {
            props.onEdit((raw) => addRegion(raw, { ...r, points: regionDone }));
            setRegionDone(null);
          }}
        />
      )}
      {draft && (
        <PinDialog
          titles={props.noteTitles}
          types={[...new Set((Array.isArray(page.data.pins) ? page.data.pins : []).map((p) => (p && typeof p === 'object' ? (p as { type?: unknown }).type : null)).filter((t): t is string => typeof t === 'string'))]}
          onCancel={() => setDraft(null)}
          onSave={(p) => {
            props.onAddPin({ ...draft, ...p });
            setDraft(null);
            setPinMode(false);
          }}
        />
      )}
    </div>
  );
}

const PIN_TYPES = ['city', 'town', 'castle', 'temple', 'ruin', 'dungeon', 'forest', 'mountain', 'port', 'tavern', 'camp', 'battle', 'person'];

function PinDialog(props: { titles: string[]; types: string[]; onCancel: () => void; onSave: (p: Omit<MapPin, 'x' | 'y'>) => void }) {
  const [link, setLink] = useState('');
  const [label, setLabel] = useState('');
  const [type, setType] = useState('');
  const [gm, setGm] = useState(false);
  const linkRef = useRef<HTMLInputElement>(null);
  useEffect(() => linkRef.current?.focus(), []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const target = link.trim().replace(/^\[\[|\]\]$/g, '');
    props.onSave({ link: target ? `[[${target}]]` : undefined, label: label.trim() || undefined, gm, type: type.trim() || undefined });
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()} onKeyDown={(e) => e.key === 'Escape' && props.onCancel()}>
      <form className="modal" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <h2>New map pin</h2>
        <label>
          Links to article
          <input ref={linkRef} list="wf-pin-titles" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Leave empty for a label-only pin" />
          <datalist id="wf-pin-titles">
            {props.titles.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label>
          Label
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={link || 'Shown on hover'} />
        </label>
        <label>
          Category (sets the icon and legend filter)
          <input list="wf-pin-types" value={type} onChange={(e) => setType(e.target.value)} placeholder="e.g. town, ruin, tavern; empty: from the article" />
          <datalist id="wf-pin-types">
            {[...new Set([...props.types, ...PIN_TYPES])].map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label className="check">
          <input type="checkbox" checked={gm} onChange={(e) => setGm(e.target.checked)} />
          GM only (hidden from players)
        </label>
        <div className="modal-actions">
          <button type="button" onClick={props.onCancel}>Cancel</button>
          <button type="submit" className="primary" disabled={!link.trim() && !label.trim()}>Add pin</button>
        </div>
      </form>
    </div>
  );
}

function TimelineDialog(props: {
  year: number | null;
  end: number | null;
  date: string | null;
  day: Day | null;
  calendar: Calendar | null;
  era: boolean;
  onCancel: () => void;
  onSave: (v: { year: number | null; end: number | null; date: string | null; era: boolean }) => void;
}) {
  const [year, setYear] = useState(props.year?.toString() ?? '');
  const [end, setEnd] = useState(props.end?.toString() ?? '');
  const [date, setDate] = useState(props.date ?? '');
  const [era, setEra] = useState(props.era);
  const cal = props.calendar;
  const [month, setMonth] = useState(props.day?.m ?? 0);
  const [dayOf, setDayOf] = useState(props.day?.d ?? 0);
  const n = (s: string) => (s.trim() && Number.isFinite(Number(s)) ? Number(s) : null);
  const valid = (!year.trim() || n(year) !== null) && (!end.trim() || n(end) !== null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const y = n(year);
    const own = cal && month && y !== null && !era ? formatDay(cal, { y, m: month, d: dayOf ? Math.min(dayOf, daysIn(cal, y, month)) : null }) : null;
    props.onSave({ year: y, end: n(end), date: own ?? (date.trim() || null), era });
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()} onKeyDown={(e) => e.key === 'Escape' && props.onCancel()}>
      <form className="modal" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <h2>Place on the timeline</h2>
        <div className="form-row">
          <label>
            Year
            <input autoFocus inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} placeholder="e.g. 2169 or -40" />
          </label>
          <label>
            Until (optional)
            <input inputMode="numeric" value={end} onChange={(e) => setEnd(e.target.value)} placeholder="End year" />
          </label>
        </div>
        {cal && !era && (
          <div className="form-row">
            <label>
              Month
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
                <option value={0}>Not known</option>
                {cal.months.map((m, i) => <option key={i} value={i + 1}>{m.name}</option>)}
              </select>
            </label>
            <label>
              Day
              <select value={dayOf} disabled={!month} onChange={(e) => setDayOf(Number(e.target.value))}>
                <option value={0}>Not known</option>
                {month > 0 && Array.from({ length: daysIn(cal, n(year) ?? 1, month) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            </label>
          </div>
        )}
        {!(cal && month && !era) && <label>
          Date as shown (optional)
          <input value={date} onChange={(e) => setDate(e.target.value)} placeholder="e.g. Spring, 2169 AE" />
        </label>}
        <label className="check">
          <input type="checkbox" checked={era} onChange={(e) => setEra(e.target.checked)} />
          This is an era (an age that groups events)
        </label>
        {!valid && <p className="form-error">Years must be whole numbers.</p>}
        <div className="modal-actions">
          {props.year !== null && <button type="button" onClick={() => props.onSave({ year: null, end: null, date: null, era: false })}>Remove from timeline</button>}
          <button type="button" onClick={props.onCancel}>Cancel</button>
          <button type="submit" className="primary" disabled={!valid || !year.trim()}>Save</button>
        </div>
      </form>
    </div>
  );
}

function RegionDialog(props: { titles: string[]; onCancel: () => void; onSave: (r: Omit<MapRegion, 'src' | 'points'>) => void }) {
  const [name, setName] = useState('');
  const [link, setLink] = useState('');
  const [color, setColor] = useState('#aeb8b7');
  const [gm, setGm] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const target = link.trim().replace(/^\[\[|\]\]$/g, '');
    props.onSave({ name: name.trim() || undefined, link: target ? `[[${target}]]` : undefined, color: color === '#aeb8b7' ? undefined : color, gm });
  };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()} onKeyDown={(e) => e.key === 'Escape' && props.onCancel()}>
      <form className="modal" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <h2>New region</h2>
        <label>
          Name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. The Northern Reaches" />
        </label>
        <label>
          Links to article
          <input list="wf-region-titles" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Optional" />
          <datalist id="wf-region-titles">
            {props.titles.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label className="check">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          Outline colour
        </label>
        <label className="check">
          <input type="checkbox" checked={gm} onChange={(e) => setGm(e.target.checked)} />
          GM only (hidden from players)
        </label>
        <div className="modal-actions">
          <button type="button" onClick={props.onCancel}>Cancel</button>
          <button type="submit" className="primary" disabled={!name.trim() && !link.trim()}>Add region</button>
        </div>
      </form>
    </div>
  );
}
