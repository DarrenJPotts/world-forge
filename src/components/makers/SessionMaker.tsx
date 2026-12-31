import { useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { api, makeHref } from '../../api';
import { blocksInShort } from '../../../shared/blocks';
import { partyOf, questsByState } from '../../../shared/campaign';
import { defaultFolder } from '../../../shared/layout';
import { addPlace, addPrepScene, fresh, gmParts, headTitle, newId, placeGroups, placeScene, promptOf, readParts, sameTitle, scenesOf, sceneSpan, scenesToCome, stepScene, withTitle, writeParts, type Part, type PartOf } from '../../../shared/makers';
import { isSecretHeading, type Frontmatter } from '../../../shared/markdown';
import { addScenes, isParty, prepCandidates, sessionNumber } from '../../../shared/prep';
import { dangerOf, isLeg, legForFoundry, legInShort, resetLeg, rollInLeg, sayRolled } from '../../../shared/legs';
import { linkFor } from '../../../shared/resolver';
import { SCENE_TEMPLATES, templateTitle, type SceneTemplate } from '../../../shared/sceneTemplates';
import { safeFileName } from '../../../shared/templates';
import type { NoteMeta } from '../../../shared/types';
import { findPrep, startPrep } from '../../prep';
import { FORMATS, formatBox, formatFor, type Box } from '../boxFormat';
import type { TableProps } from '../tableParts';
import { Blocks } from './Blocks';
import { changePart, Detail, Order, SectionHead } from './fields';
import { MAKER_NAMES, startOf } from './kinds';
import { LegScene } from './LegScene';
import type { Making } from './useMaker';
import { Options } from '../Options';

type Scene = PartOf<'scene'>;
type Text = PartOf<'text'>;

/** The boxes whose text can be bold, italic and so on. */
const FORMATTED = '.bk textarea, .bk-tasks input:not([type=checkbox])';

const levelOf = (head: string | null) => /^\s*(#+)/.exec(head ?? '')?.[1].length ?? 0;
/** "# 3. Scenes" is "Scenes". */
const plainTitle = (head: string | null) => headTitle(head ?? '').replace(/^\d+\s*[.):-]\s*/, '');

/** The preps of the vault, newest first. */
export const preps = (notes: NoteMeta[]) =>
  notes.filter((n) => !n.drawing && (n.type === 'session' || (sessionNumber(n.path) !== null && /prep/i.test(n.path.split('/').pop()!)))).sort((a, b) => (sessionNumber(b.path) ?? -1) - (sessionNumber(a.path) ?? -1) || (b.date ?? '').localeCompare(a.date ?? ''));

export function SessionForm(props: TableProps & { path: string; title: string; making: Making; data: Frontmatter }) {
  const { making, data, notes } = props;
  const { parts, edit, setField } = making;
  const gm = gmParts(parts);
  const span = sceneSpan(parts);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<{ id: number; where: 'before' | 'after' } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const toggle = (id: number) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });

  // The box last written in, for the buttons that format it.
  const box = useRef<Box | null>(null);
  const [writing, setWriting] = useState(false);
  const onFocus = (e: FocusEvent) => {
    const at = e.target as HTMLElement;
    if (at.closest('.sp-format')) return;
    box.current = at.matches(FORMATTED) ? (at as Box) : null;
    setWriting(!!box.current);
  };
  const onFormatKey = (e: KeyboardEvent) => {
    const at = e.target as Box;
    if (e.defaultPrevented || !at.matches(FORMATTED)) return;
    const f = formatFor(e, at.selectionStart !== at.selectionEnd);
    if (f) (e.preventDefault(), formatBox(at, f));
  };

  // A scene or a heading just added is opened, with its name ready to be typed over.
  const [added, setAdded] = useState<{ title: string; known: Set<number> } | null>(null);
  const isNew = added && parts.find((p) => !added.known.has(p.id) && 'head' in p && p.head !== null && sameTitle(headTitle(p.head), added.title));
  useEffect(() => {
    if (!isNew) return;
    setOpen((o) => new Set(o).add(isNew.id));
    setAdded(null);
    const name = el.current?.querySelector<HTMLInputElement>(`[data-part="${isNew.id}"] :is(.mk-name, .mk-section-head input)`);
    name?.focus();
    name?.select();
    name?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew?.id]);
  const adding = (title: string, change: (ps: Part[]) => Part[]) => (setAdded({ title, known: new Set(parts.map((p) => p.id)) }), edit(change));
  const addScene = (place?: number) => {
    let n = scenesOf(parts).length + 1;
    while (parts.some((p) => 'head' in p && sameTitle(headTitle(p.head ?? ''), `Scene ${n}`))) n++;
    adding(`Scene ${n}`, (ps) => addPrepScene(ps, `Scene ${n}`, place));
  };
  const addFrom = (t: SceneTemplate, place?: number) => {
    const title = templateTitle(t, parts, place);
    adding(title, (ps) => addPrepScene(ps, title, place, t.text));
  };
  /** Buttons for a new scene, empty or from a template. */
  const sceneButtons = (place?: number, className?: string) => (
    <>
      <button type="button" className={className} onClick={() => addScene(place)}>+ Scene</button>
      {SCENE_TEMPLATES.map((t) => <button key={t.name} type="button" className={className} title="A scene with everything to fill in" onClick={() => addFrom(t, place)}>+ {t.name}</button>)}
    </>
  );
  const addQuest = async (q: NoteMeta) => {
    try {
      const scenes = scenesToCome(readParts(await api.read(q.path), 'quest'));
      if (!scenes.length) return props.onError(`“${q.title}” has no scenes left to add.`);
      edit((ps) => readParts(addScenes(writeParts('', ps), linkFor(q.path, notes), scenes).raw, 'session'), `Added what was missing from ${q.title}.`);
    } catch (e) {
      props.onError(`Could not read the quest: ${(e as Error).message}`);
    }
  };
  const quests = useMemo(() => questsByState(notes).filter((g) => g.id !== 'done' && g.id !== 'failed').map((g): [string, NoteMeta[]] => [g.name, g.quests.filter((q) => (q.quest?.total ?? 0) > (q.quest?.done ?? 0))]).filter(([, list]) => list.length), [notes]);
  const drop = () => {
    if (drag !== null && over) edit((ps) => placeScene(ps, drag, over.id, over.where), 'Moved the scene.');
    setDrag(null);
    setOver(null);
  };
  const dropOn = (id: number, scene: boolean) => ({
    onDragOver: (e: React.DragEvent) => {
      if (drag === null) return;
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      setOver({ id, where: scene && e.clientY < r.top + r.height / 2 ? 'before' : 'after' });
    },
    onDrop: (e: React.DragEvent) => drag !== null && (e.preventDefault(), drop()),
  });
  const mark = (id: number) => (over?.id === id && drag !== null && drag !== id ? ` drop-${over.where}` : '');

  // `plain`: a heading here would be read back as a scene or a section.
  const text = (p: Text, extra?: ReactNode, plain = false) => (
    <Blocks
      {...props}
      label={plainTitle(p.head) || 'the start'}
      text={p.text}
      level={plain ? undefined : Math.min(6, levelOf(p.head) + 1)}
      onQuest={(q) => void addQuest(q)}
      onChange={(t, undoable) => changePart<Text>(edit, p.id, (x) => fresh(x, { text: t }), undoable)}
    >{extra}</Blocks>
  );
  const party = (p: Text) => {
    if (!isParty(plainTitle(p.head))) return null;
    // By whole names: Bram is not in "Bramble".
    const named = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(p.text);
    const missing = partyOf(notes).filter((n) => !named(n.title));
    if (!missing.length) return null;
    const put = (x: Text) => fresh(x, { text: [promptOf(x.text) !== null ? '' : x.text.trimEnd(), missing.map((n) => `- ${linkFor(n.path, notes)}: `).join('\n')].filter(Boolean).join('\n') });
    return <button type="button" onClick={() => changePart<Text>(edit, p.id, put)}>+ {missing.map((n) => n.title).join(', ')}</button>;
  };

  // The biggest headings are the parts of the prep; they can be jumped to.
  const top = Math.min(...parts.flatMap((p) => ('head' in p && p.head ? [levelOf(p.head)] : [])));
  const mains = parts.filter((p) => 'head' in p && p.head !== null && levelOf(p.head) === top) as Text[];
  const jump = (id: number) => el.current?.querySelector(`[data-part="${id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const places = span ? parts.slice(span.at + 1, span.end).filter((p): p is Text => p.kind === 'text') : [];
  const placeAt = (i: number) => parts.slice(0, i).reverse().find((p) => p.kind === 'text')?.id;
  const visible = data.publish === true;
  const bare = visible && scenesOf(parts).length > 0 && !(span && isSecretHeading(headTitle((parts[span.at] as Text).head!)));

  return (
    <div ref={el} className="sp" onFocus={onFocus} onKeyDown={onFormatKey}>
      <div className="sp-bar">
      {mains.length > 1 && <nav className="sp-jump" aria-label="Parts of this prep">{mains.map((p) => <button key={p.id} type="button" className="quiet" onClick={() => jump(p.id)}>{plainTitle(p.head)}</button>)}</nav>}
        <div className="sp-format" role="toolbar" aria-label="Formatting">
          {FORMATS.filter((f) => !f.quiet).map((f) => (
            <button key={f.name} type="button" className={`quiet sp-${f.name.toLowerCase()}`} disabled={!writing} title={`${f.name} (${f.keys})`} aria-label={f.name} onMouseDown={(e) => e.preventDefault()} onClick={() => box.current?.isConnected && formatBox(box.current, f)}>{f.sign}</button>
          ))}
        </div>
      </div>
      {bare && <p className="mk-gaps">This prep is set to be shown to players, scenes and clues included. Untick “Players can see it” to keep it to yourself; they still get the recap.</p>}
      <div className="mk-details">
        <Detail name="session" label="Session" type="session" data={data} onSet={(k, v) => setField(k, v && /^\d+$/.test(v) ? Number(v) : v)} />
        <Detail name="date" label="Date" type="session" data={data} onSet={setField} />
        <Detail name="location" label="Where" type="session" data={data} onSet={setField} />
        <Detail name="summary" label="Summary" long type="session" data={data} onSet={setField} placeholder="One sentence, shown in lists" />
        <Detail name="recap" label="Recap for the players" long type="session" data={data} onSet={setField} placeholder="What happened, for the Session log. Players see this" />
      </div>
      {parts.map((p, i) => {
        if (p.kind === 'scene')
          return (
            <SceneCard
              key={p.id}
              scene={p}
              open={open.has(p.id)}
              className={`${drag === p.id ? ' dragged' : ''}${mark(p.id)}`}
              drop={dropOn(p.id, true)}
              onDrag={(on) => (setDrag(on ? p.id : null), setOver(null))}
              onToggle={() => toggle(p.id)}
              onChange={(c, undoable) => changePart<Scene>(edit, p.id, (s) => fresh(s, c), undoable)}
              order={
                <>
                  {places.length > 1 && (
                    <select value="" aria-label={`Move ${headTitle(p.head)} to another place`} title="Move it to another place" onChange={(e) => edit((ps) => placeScene(ps, p.id, Number(e.target.value), 'after'), `Moved ${headTitle(p.head)}.`)}>
                      <option value="">Move to…</option>
                      <Options groups={placeGroups(parts)} of={(x) => ({ value: x.id, name: x.name, disabled: x.id === placeAt(i) })} />
                    </select>
                  )}
                  <Order what={headTitle(p.head)} first={!stepScene(parts, p.id, -1)} last={!stepScene(parts, p.id, 1)} onMove={(by) => edit((ps) => stepScene(ps, p.id, by < 0 ? -1 : 1) ?? ps, `Moved ${headTitle(p.head)}.`)} onRemove={() => edit((ps) => ps.filter((x) => x.id !== p.id), `Removed ${headTitle(p.head)}.`)} />
                </>
              }
            >
              {isLeg(p.text) ? (
                <LegScene
                  {...props}
                  label={headTitle(p.head)}
                  text={p.text}
                  level={Math.min(6, levelOf(p.head) + 1)}
                  onQuest={(q) => void addQuest(q)}
                  onChange={(change, undoable) => changePart<Scene>(edit, p.id, (s) => fresh(s, { text: change(s.text) }), undoable)}
                  tools={<LegTools title={headTitle(p.head)} text={p.text} onChange={(t, undoable) => changePart<Scene>(edit, p.id, (s) => fresh(s, { text: t }), undoable)} />}
                />
              ) : (
                <Blocks
                  {...props}
                  label={headTitle(p.head)}
                  text={p.text}
                  level={Math.min(6, levelOf(p.head) + 1)}
                  onQuest={(q) => void addQuest(q)}
                  onChange={(t, undoable) => changePart<Scene>(edit, p.id, (s) => fresh(s, { text: t }), undoable)}
                />
              )}
            </SceneCard>
          );
        if (p.kind !== 'text') return null;
        if (p.head === null) return p.text.trim() ? <section key={p.id} className="mk-section">{text(p, null, true)}</section> : null;
        const inScenes = span && i > span.at && i < span.end;
        if (inScenes) {
          const next = parts[i + 1];
          const empty = next?.kind !== 'scene' && !(next?.kind === 'text' && i + 1 < span.end && levelOf(next.head) > levelOf(p.head));
          // A box of its own under the heading of a place stays in the note.
          const own = p.text.replace(/^\s*[-*+]\s+\[[ xX]\]\s+(scene\s+)?(completed?|done)\b.*$/im, '').trim();
          return (
            <section key={p.id} data-part={p.id} className={`sp-place${mark(p.id)}`} {...dropOn(p.id, false)}>
              <SectionHead part={p} edit={edit} gm={gm.has(p.id)} removable={empty && !own}><span className="sp-place-adds">{sceneButtons(p.id, 'mk-add')}</span></SectionHead>
              {own && text(p, null, true)}
              {empty && !own && <p className="muted small">No scenes here. Drag one in, or add one.</p>}
            </section>
          );
        }
        const small = levelOf(p.head) > top;
        return (
          <section key={p.id} data-part={p.id} className={`mk-section${small ? ' sp-small' : ''}`}>
            <SectionHead part={p} edit={edit} gm={gm.has(p.id)} removable={span?.at !== i} />
            {span?.at === i ? (
              <>
                {p.text.trim() && text(p, null, true)}
                <div className="mk-adds">
                  {sceneButtons()}
                  <button type="button" onClick={() => adding('New place', (ps) => addPlace(ps, 'New place'))}>+ Group</button>
                  {quests.length > 0 && (
                    <select value="" aria-label="Add the scenes of a quest" onChange={(e) => { const q = quests.flatMap(([, list]) => list).find((n) => n.path === e.target.value); if (q) void addQuest(q); }}>
                      <option value="">+ Scenes of a quest…</option>
                      <Options groups={quests} of={(q) => ({ value: q.path, name: q.title })} />
                    </select>
                  )}
                </div>
              </>
            ) : p.text.trim() || !small || parts[i + 1]?.kind !== 'text' || levelOf((parts[i + 1] as Text).head) <= levelOf(p.head) ? text(p, party(p)) : null}
          </section>
        );
      })}
      <div className="mk-adds">
        {!span && sceneButtons()}
        <button type="button" onClick={() => adding('New section', (ps) => [...ps, { id: newId(), kind: 'text', head: `${'#'.repeat(Number.isFinite(top) ? top : 1)} New section`, text: '' }])}>+ Section</button>
      </div>
    </div>
  );
}

/** Rolls for what happens on a journey leg, and starts it over. */
function LegTools({ title, text, onChange }: { title: string; text: string; onChange: (text: string, undoable: string) => void }) {
  const danger = dangerOf(text);
  const [copied, setCopied] = useState('');
  const roll = () => {
    const r = rollInLeg(text, danger!);
    onChange(r.text, sayRolled(r.rolled));
  };
  const start = resetLeg(text);
  return (
    <>
      {danger ? <button type="button" title="A D6 against the danger, then who it falls to. It is written under Events" onClick={roll}>Roll for an event</button> : <span className="muted small">Choose a danger to roll for an event.</span>}
      {start.trim() !== text.trim() && <button type="button" title="Takes out rolled events, and unticks the checklists. What you wrote stays" onClick={() => onChange(start, 'The leg is back at the start.')}>Reset leg</button>}
      <button type="button" title="The whole leg, to paste into Foundry" onClick={() => void navigator.clipboard.writeText(legForFoundry(title, text)).then(() => setCopied(text), () => undefined)}>{copied === text ? 'Copied' : 'Copy for Foundry'}</button>
    </>
  );
}

function SceneCard(props: { scene: Scene; open: boolean; className: string; drop: object; onDrag: (on: boolean) => void; onToggle: () => void; onChange: (c: Partial<Scene>, undoable?: string) => void; order: ReactNode; children: ReactNode }) {
  const s = props.scene;
  const title = headTitle(s.head);
  const [name, setName] = useState(title);
  useEffect(() => setName((n) => (n.trim() === title ? n : title)), [title]);
  const about = useMemo(() => (props.open ? '' : isLeg(s.text) ? legInShort(s.text) : blocksInShort(s.text)), [props.open, s.text]);
  return (
    <section className={`mk-scene${s.done ? ' done' : ''}${props.className}`} data-part={s.id} {...props.drop}>
      <div className="mk-ability-head">
        <span className="sp-grip" draggable title="Drag to move" aria-hidden="true" onDragStart={(e) => (e.dataTransfer.setData('text/plain', title), (e.dataTransfer.effectAllowed = 'move'), props.onDrag(true))} onDragEnd={() => props.onDrag(false)}>⠿</span>
        <button type="button" className={`df-fold${props.open ? ' open' : ''}`} aria-expanded={props.open} aria-label={`${props.open ? 'Fold' : 'Open'} ${title}`} onClick={props.onToggle}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg></button>
        <input className="mk-name" value={name} aria-label="Scene" onChange={(e) => (setName(e.target.value), e.target.value.trim() && props.onChange({ head: withTitle(s.head, e.target.value) }))} onBlur={() => setName(title)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <label className="mk-check" title="Left out of the next session’s prep"><input type="checkbox" checked={!!s.done} onChange={(e) => props.onChange({ done: e.target.checked })} /> Done</label>
        {props.order}
      </div>
      {!props.open && about && <p className="mk-about" onClick={props.onToggle}>{about}</p>}
      {props.open && props.children}
    </section>
  );
}

/** A new prep, which can start from the last one. */
export function SessionStart({ notes, mine, onUploaded }: TableProps & { mine: NoteMeta[] }) {
  const next = Math.max(0, ...notes.map((n) => sessionNumber(n.path) ?? 0)) + 1;
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [carry, setCarry] = useState(true);
  const [last, setLast] = useState<string | null>(null);
  const title = safeFileName(/^session\b/i.test(name.trim()) ? name : `Session ${next}${name.trim() ? ` - ${name.trim()}` : ''}`);
  const candidates = useMemo(() => prepCandidates(notes, sessionNumber(title) ?? next), [notes, title, next]);
  useEffect(() => {
    let live = true;
    void findPrep(candidates).then((p) => live && setLast(p?.path ?? null));
    return () => {
      live = false;
    };
  }, [candidates]);
  // Beside the last one, and in a folder of its own when that one has one.
  const dirs = (mine[0]?.path ?? '').split('/').slice(0, -1);
  const own = dirs.length > 0 && sessionNumber(dirs[dirs.length - 1]) !== null;
  const folder = mine[0] ? (own ? dirs.slice(0, -1) : dirs).join('/') : defaultFolder('session', MAKER_NAMES.session.folder, notes);
  const path = [folder, own ? title : '', `${title}.md`].filter(Boolean).join('/');
  const make = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.create(path, await startPrep(path, startOf('session', title), candidates, carry, notes));
      await onUploaded();
      window.location.hash = makeHref('session', path);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="mk-start" onSubmit={make}>
      <label className="mk-line wide"><span>Session {sessionNumber(title) ?? next}</span><input value={name} onChange={(e) => (setName(e.target.value), setError(''))} placeholder="What to call it" /></label>
      <button type="submit" className="primary" disabled={busy}>Make it</button>
      {last && <label className="mk-check" title="Everything but Where we left off, the Strong Start and scenes marked done"><input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} /> Carry over from “{last.split('/').pop()!.replace(/\.md$/i, '')}”</label>}
      <p className="muted small">{path}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  );
}
