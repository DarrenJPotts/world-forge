import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, noteHref } from '../../api';
import { addScene, fresh, gmParts, headTitle, newId, removeScene, renameScene, sameTitle, SCENE_LABELS, sceneFlow, scenesOf, type PartOf } from '../../../shared/makers';
import type { Frontmatter } from '../../../shared/markdown';
import { addScenes, isPrep, prepCandidates } from '../../../shared/prep';
import { linkFor } from '../../../shared/resolver';
import { isArchived } from '../../../shared/types';
import { editNote, type TableProps } from '../tableParts';
import { Area, changePart, Detail, Order, TextSection } from './fields';
import type { Making } from './useMaker';

type Scene = PartOf<'scene'>;

export function QuestForm(props: TableProps & { path: string; title: string; making: Making; data: Frontmatter }) {
  const { making, data } = props;
  const { parts, edit, setField } = making;
  const gm = gmParts(parts);
  const scenes = scenesOf(parts);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const list = useRef<HTMLDivElement>(null);
  const [goTo, setGoTo] = useState<number | null>(null);
  useEffect(() => {
    if (goTo === null) return;
    const el = list.current?.querySelector(`[data-scene="${goTo}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setGoTo(null);
  }, [goTo]);
  const show = (id: number) => (setOpen((o) => new Set(o).add(id)), setGoTo(id));
  const add = () => {
    let n = scenes.length + 1;
    while (scenes.some((s) => sameTitle(headTitle(s.head), `Scene ${n}`))) n++;
    edit((ps) => addScene(ps, `Scene ${n}`));
    setWanted(`Scene ${n}`);
  };
  // A scene just added opens by itself, with its name ready to be typed over.
  const [wanted, setWanted] = useState<string | null>(null);
  const isNew = wanted ? scenes.find((s) => sameTitle(headTitle(s.head), wanted)) : null;
  useEffect(() => {
    if (!isNew) return;
    show(isNew.id);
    setWanted(null);
    const box = list.current?.querySelector<HTMLInputElement>(`[data-scene="${isNew.id}"] .mk-name`);
    box?.focus();
    box?.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew?.id]);
  const swap = (a: Scene, by: number) => {
    const b = scenes[scenes.indexOf(a) + by];
    edit((ps) => ps.map((p) => (p.id === a.id ? fresh(b) : p.id === b.id ? fresh(a) : p)), `Moved ${headTitle(a.head)}.`);
  };
  const lastScene = parts.findLastIndex((p) => p.kind === 'scene');
  const steps = parts.findIndex((p) => p.kind === 'text' && p.head !== null && /^(steps|scenes|situations|stages)\b/i.test(headTitle(p.head)));
  const addAfter = lastScene >= 0 ? lastScene : steps;
  const toCome = () => scenes.filter((s) => !s.done).map((s) => ({
    title: headTitle(s.head),
    lines: [...(s.text.trim() ? [...s.text.trim().split('\n'), ''] : []), ...s.blocks.filter((b) => b.text.trim()).flatMap((b) => [`**${b.label}**`, ...b.text.trim().split('\n'), '']), ...(s.leads.length ? [`**Leads to:** ${s.leads.join(', ')}`] : [])],
  }));
  const addButtons = (
    <div key="add-scene" className="mk-adds">
      <button type="button" className="mk-add" onClick={add}>+ Scene</button>
      {scenes.length > 0 && <ToPrep {...props} place={linkFor(props.path, props.notes)} scenes={toCome} what="scene" />}
    </div>
  );

  return (
    <div ref={list}>
      <div className="mk-details">
        <Detail name="status" label="Where it stands" type="quest" data={data} onSet={setField} />
        <Detail name="quest_giver" label="Who gives it" type="quest" data={data} onSet={setField} />
        <Detail name="location" label="Where" type="quest" data={data} onSet={setField} />
        <Detail name="reward" label="Reward" type="quest" data={data} onSet={setField} />
        <Detail name="summary" label="Summary" long type="quest" data={data} onSet={setField} placeholder="One sentence, shown on the quest board" />
      </div>
      {parts.map((p, i) => {
        const after = i === addAfter ? addButtons : null;
        if (p.kind === 'scene')
          return (
            <div key={p.id}>
              <SceneCard
                scene={p}
                scenes={scenes}
                open={open.has(p.id)}
                onToggle={() => setOpen((o) => { const n = new Set(o); if (!n.delete(p.id)) n.add(p.id); return n; })}
                onChange={(c) => changePart<Scene>(edit, p.id, (s) => fresh(s, c))}
                onName={(t) => edit((ps) => renameScene(ps, p.id, t))}
                order={<Order what={headTitle(p.head)} first={scenes[0] === p} last={scenes[scenes.length - 1] === p} onMove={(by) => swap(p, by)} onRemove={() => edit((ps) => removeScene(ps, p.id), `Removed ${headTitle(p.head)}.`)} />}
              />
              {after}
            </div>
          );
        if (p.kind !== 'text') return null;
        if (p.head === null) return p.text.trim() ? <Area key={p.id} label="Before the first heading" value={p.text} onChange={(text) => changePart<PartOf<'text'>>(edit, p.id, (x) => fresh(x, { text }))} /> : null;
        // A heading that only groups the scenes under it.
        if (i > steps && i < lastScene && steps >= 0) return p.text.trim() ? <TextSection key={p.id} part={p} edit={edit} gm={gm.has(p.id)} /> : /^sections?$/i.test(headTitle(p.head)) ? null : <h3 key={p.id} className="mk-group">{headTitle(p.head)}</h3>;
        return (
          <div key={p.id}>
            {i === steps && !p.text.trim() ? <h2 className="mk-group">{headTitle(p.head)}</h2> : <TextSection part={p} edit={edit} gm={gm.has(p.id)} />}
            {i === steps && scenes.length > 0 && <FlowMap scenes={scenes} onOpen={show} />}
            {after}
          </div>
        );
      })}
      <div className="mk-adds">
        {addAfter < 0 && <button type="button" onClick={add}>+ Scene</button>}
        <button type="button" onClick={() => edit((ps) => [...ps, { id: newId(), kind: 'text', head: '## Notes', text: '' }])}>+ Section</button>
      </div>
    </div>
  );
}

function SceneCard(props: { scene: Scene; scenes: Scene[]; open: boolean; onToggle: () => void; onChange: (c: Partial<Scene>) => void; onName: (t: string) => void; order: ReactNode }) {
  const s = props.scene;
  const title = headTitle(s.head);
  const [name, setName] = useState(title);
  useEffect(() => setName((n) => (n.trim() === title ? n : title)), [title]);
  const taken = props.scenes.some((x) => x !== s && sameTitle(headTitle(x.head), name));
  // Renamed as it is typed, everywhere it is named, unless another scene has that name.
  const rename = (to: string) => {
    setName(to);
    if (to.trim() && !props.scenes.some((x) => x !== s && sameTitle(headTitle(x.head), to))) props.onName(to);
  };
  const others = props.scenes.filter((x) => x !== s && !s.leads.some((l) => sameTitle(l, headTitle(x.head))));
  const block = (i: number, text: string) => props.onChange({ blocks: s.blocks.map((b, n) => (n === i ? { ...b, text } : b)) });
  const about = [...s.blocks.map((b) => b.label), ...(s.leads.length ? [`leads to ${s.leads.join(', ')}`] : [])].join(' · ');
  return (
    <section className={`mk-scene${s.done ? ' done' : ''}`} data-scene={s.id}>
      <div className="mk-ability-head">
        <button type="button" className={`df-fold${props.open ? ' open' : ''}`} aria-expanded={props.open} aria-label={`${props.open ? 'Fold' : 'Open'} ${title}`} onClick={props.onToggle}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg></button>
        <input className="mk-name" value={name} aria-label="Scene" aria-invalid={taken} title={taken ? 'Another scene has this name' : undefined} onChange={(e) => rename(e.target.value)} onBlur={() => setName(title)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <label className="mk-check"><input type="checkbox" checked={!!s.done} onChange={(e) => props.onChange({ done: e.target.checked })} /> Done</label>
        {props.order}
      </div>
      {!props.open && about && <p className="mk-about" onClick={props.onToggle}>{about}</p>}
      {props.open && (
        <>
          <Area label="What they find" value={s.text} rows={3} onChange={(text) => props.onChange({ text })} placeholder="What the party sees, hears and smells" />
          {s.blocks.map((b, i) => (
            <div key={`${b.label}-${i}`} className="mk-block">
              <Area label={b.label} value={b.text} onChange={(text) => block(i, text)} placeholder="- " />
              <button type="button" className="quiet" aria-label={`Remove ${b.label}`} title="Remove" onClick={() => props.onChange({ blocks: s.blocks.filter((_, n) => n !== i) })}>×</button>
            </div>
          ))}
          <div className="mk-adds">
            {SCENE_LABELS.filter((l) => !s.blocks.some((b) => sameTitle(b.label, l))).map((l) => <button key={l} type="button" onClick={() => props.onChange({ blocks: [...s.blocks, { label: l, text: '- ' }] })}>+ {l}</button>)}
          </div>
          <div className="mk-leads">
            <span>Leads to</span>
            {s.leads.map((l) => <span key={l} className="df-chip">{l}<button type="button" aria-label={`Doesn’t lead to ${l}`} onClick={() => props.onChange({ leads: s.leads.filter((x) => x !== l) })}>×</button></span>)}
            {others.length > 0 && (
              <select value="" aria-label="Add a scene it leads to" onChange={(e) => props.onChange({ leads: [...s.leads, e.target.value] })}>
                <option value="">+ Scene…</option>
                {others.map((x) => <option key={x.id} value={headTitle(x.head)}>{headTitle(x.head)}</option>)}
              </select>
            )}
          </div>
        </>
      )}
    </section>
  );
}

const BOX = { w: 148, h: 46, x: 48, y: 14 };

/** The scenes as a map of what leads to what. Press one to open it. */
function FlowMap({ scenes, onOpen }: { scenes: Scene[]; onOpen: (id: number) => void }) {
  const flow = useMemo(() => sceneFlow(scenes), [scenes]);
  if (!flow.cols) return scenes.length > 1 ? <p className="muted small">Say what each scene leads to, and a map of the quest is drawn here.</p> : null;
  const at = (i: number) => ({ x: flow.at[i]!.col * (BOX.w + BOX.x) + 2, y: flow.at[i]!.row * (BOX.h + BOX.y) + 2 });
  const width = flow.cols * (BOX.w + BOX.x) - BOX.x + 4;
  const height = flow.rows * (BOX.h + BOX.y) - BOX.y + 4;
  // Ways back run under the scenes.
  const back = flow.edges.some(([a, b]) => flow.at[b]!.col <= flow.at[a]!.col);
  const line = ([a, b]: [number, number]) => {
    const p = at(a);
    const q = at(b);
    if (flow.at[b]!.col > flow.at[a]!.col) {
      const [x1, y1, x2, y2] = [p.x + BOX.w, p.y + BOX.h / 2, q.x - 6, q.y + BOX.h / 2];
      return `M${x1} ${y1}C${x1 + BOX.x / 2} ${y1} ${x2 - BOX.x / 2} ${y2} ${x2} ${y2}`;
    }
    const [x1, y1, x2, y2] = [p.x + BOX.w / 2 - 10, p.y + BOX.h, q.x + BOX.w / 2 + 10, q.y + BOX.h + 6];
    return `M${x1} ${y1}C${x1} ${y1 + 34} ${x2} ${y2 + 34} ${x2} ${y2}`;
  };
  return (
    <div className="mk-flow">
      <div style={{ width, height: height + (back ? 34 : 0) }}>
        <svg width={width} height={height + (back ? 34 : 0)} aria-hidden="true">
          <defs><marker id="mk-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" /></marker></defs>
          {flow.edges.map((e) => <path key={e.join('-')} d={line(e)} markerEnd="url(#mk-arrow)" />)}
        </svg>
        {scenes.map((s, i) => flow.at[i] && (
          <button key={s.id} type="button" className={s.done ? 'done' : ''} style={{ left: at(i).x, top: at(i).y, width: BOX.w, height: BOX.h }} onClick={() => onOpen(s.id)}><span>{headTitle(s.head)}</span></button>
        ))}
      </div>
    </div>
  );
}

/** Copies scenes into a session prep, under the heading `place`. `what`: a scene or a fight. */
export function ToPrep({ notes, place, scenes, what, onError, onUploaded }: TableProps & { place: string; scenes: () => { title: string; lines: string[] }[]; what: string }) {
  const [preps, setPreps] = useState<string[] | null>(null);
  const [to, setTo] = useState('');
  const [said, setSaid] = useState<{ text: string; path: string } | null>(null);
  const look = async () => {
    const found: string[] = [];
    for (const p of prepCandidates(notes.filter((n) => !isArchived(n.path)), null).slice(0, 15)) if (found.length < 5 && isPrep(await api.read(p).catch(() => ''))) found.push(p);
    setPreps(found);
    setTo(found[0] ?? '');
  };
  const name = (p: string) => p.split('/').slice(-2).map((x) => x.replace(/\.md$/i, '')).filter((x, i, l) => i === l.length - 1 || x !== l[i + 1]).join(' / ');
  const send = async () => {
    let added = 0;
    try {
      await editNote(to, (raw) => {
        const r = addScenes(raw, place, scenes());
        added = r.added;
        return r.raw;
      });
      setSaid({ text: added ? `Added ${added} ${what}${added === 1 ? '' : 's'} to` : 'Already in', path: to });
      setPreps(null);
      await onUploaded();
    } catch (e) {
      onError(`Could not add them: ${(e as Error).message}`);
    }
  };
  if (!preps) return <><button type="button" onClick={() => void look()}>Add to a session prep…</button>{said && <span className="muted small" role="status">{said.text} <a href={noteHref(said.path)}>{name(said.path)}</a>.</span>}</>;
  if (!preps.length) return <span className="muted small">There is no session prep yet. Make one with + New, from the “Session prep” template.</span>;
  return (
    <>
      <select value={to} aria-label="Session prep" onChange={(e) => setTo(e.target.value)}>{preps.map((p) => <option key={p} value={p}>{name(p)}</option>)}</select>
      <button type="button" className="primary" onClick={() => void send()}>Add {scenes().length} {what}{scenes().length === 1 ? '' : 's'}</button>
      <button type="button" className="quiet" onClick={() => setPreps(null)}>Cancel</button>
    </>
  );
}
