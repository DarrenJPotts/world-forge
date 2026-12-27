import { useId, useMemo, useRef, useState } from 'react';
import { noteHref } from '../api';
import { answer, answersFor, GAP_GROUPS, gapsIn, type Gap, type GapGroup } from '../../shared/gaps';
import { someIdeas } from '../../shared/ideas';
import { typeSingular } from '../../shared/types';
import { guide, useShared } from '../table';
import { editNote, Face, type TableProps } from './tableParts';

const idOf = (g: Pick<Gap, 'rule' | 'path'>) => `${g.rule}|${g.path}`;

/** What the world still lacks, one question at a time. Each answer is written into its note. */
export function GuidePage(props: TableProps) {
  const { notes, ctx, onError } = props;
  const { skip } = useShared(guide);
  const [group, setGroup] = useState<GapGroup | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  /** Put off until this page is opened again, and answered but not yet seen in the notes. */
  const [later, setLater] = useState<string[]>([]);
  const [last, setLast] = useState<{ gap: Gap; path: string; before: string; after: string } | null>(null);
  const all = useMemo(() => {
    const no = new Set(skip.map(([rule, path]) => `${rule}|${path}`));
    return gapsIn(notes, ctx.relations).filter((g) => !no.has(idOf(g)));
  }, [notes, ctx.relations, skip]);
  const count = (g: GapGroup) => all.filter((x) => x.group === g).length;
  const shown = all.filter((g) => (!group || g.group === group) && !later.includes(idOf(g)));
  const now = shown.find((g) => idOf(g) === picked) ?? shown[0];
  const next = (g: Gap) => (setLater((l) => [...l, idOf(g)]), setPicked(null));

  const save = async (gap: Gap, text: string) => {
    const change = answer(gap, text, notes);
    if (!change) return false;
    let before = '';
    let after = '';
    try {
      await editNote(change.path, (raw) => ((before = raw), (after = change.edit(raw))));
    } catch (e) {
      onError(`Could not save the answer: ${(e as Error).message}`);
      return true;
    }
    setLast({ gap, path: change.path, before, after });
    next(gap);
    await props.onUploaded();
    return true;
  };
  const undo = async () => {
    if (!last) return;
    let changed = false;
    await editNote(last.path, (raw) => (raw === last.after ? last.before : ((changed = true), raw))).catch((e: Error) => onError(`Could not undo: ${e.message}`));
    if (changed) onError('That note has been changed since, so the answer was left in it.');
    setLater((l) => l.filter((x) => x !== idOf(last.gap)));
    setPicked(idOf(last.gap));
    setLast(null);
    await props.onUploaded();
  };
  const wrote = last && notes.find((n) => n.path === last.path);

  return (
    <div className="tb-page">
      <header className="tb-head"><h1>What’s missing</h1></header>
      <p className="muted">Questions your world hasn’t answered yet, the ones that matter most first. Your answer is written into the note.</p>
      <div className="segmented" role="group" aria-label="Questions about">
        <button type="button" className={group ? '' : 'active'} aria-pressed={!group} onClick={() => setGroup(null)}>All {all.length}</button>
        {(Object.keys(GAP_GROUPS) as GapGroup[]).filter((g) => count(g) || group === g).map((g) => (
          <button key={g} type="button" className={group === g ? 'active' : ''} aria-pressed={group === g} onClick={() => (setGroup(g), setPicked(null))}>{GAP_GROUPS[g]} {count(g)}</button>
        ))}
      </div>
      {now ? (
        <Question key={idOf(now)} gap={now} {...props} onSave={(t) => save(now, t)} onLater={() => next(now)} onNever={() => (guide.set((s) => ({ skip: [...s.skip, [now.rule, now.path]] })), setPicked(null))} />
      ) : (
        <p className="gd-ask">{later.length ? 'That’s all for now.' : 'Nothing is missing here.'} {later.length > 0 && <button type="button" onClick={() => setLater([])}>Go through what you put off</button>}</p>
      )}
      {last && <p className="gd-done" role="status">Written in <a href={noteHref(last.path)}>{wrote ? wrote.title : last.gap.title}</a>. <button type="button" className="tb-link" onClick={() => void undo()}>Undo</button></p>}
      {shown.length > 1 && (
        <section>
          <h2>Then</h2>
          <ul className="gd-list">
            {shown.filter((g) => g !== now).slice(0, 12).map((g) => <li key={idOf(g)}><button type="button" onClick={() => (setPicked(idOf(g)), window.requestAnimationFrame(() => document.querySelector('.gd-ask')?.scrollIntoView({ block: 'nearest' })))}>{g.ask}</button></li>)}
          </ul>
        </section>
      )}
      {skip.length > 0 && <p className="muted">{skip.length === 1 ? 'One question is' : `${skip.length} questions are`} marked as not mattering here. <button type="button" className="tb-link" onClick={() => guide.set(() => ({ skip: [] }))}>Ask them again</button></p>}
    </div>
  );
}

function Question({ gap, notes, ctx, onNew, onSave, onLater, onNever }: TableProps & { gap: Gap; onSave: (text: string) => Promise<boolean>; onLater: () => void; onNever: () => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<'name' | 'number' | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const note = notes.find((n) => n.path === gap.path);
  const options = useMemo(() => answersFor(gap, notes), [gap, notes]);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await onSave(text);
    setBusy(false);
    if (!ok) setProblem(gap.number ? 'number' : 'name');
  };
  const kinds = Object.keys(gap.into ?? {});
  const shared = { ref: box, value: text, 'aria-label': gap.ask, 'aria-invalid': !!problem, 'aria-describedby': problem ? `${id}-p` : undefined };
  return (
    <form className="gd-ask" onSubmit={(e) => (e.preventDefault(), void send())}>
      <div className="gd-about">
        <Face name={gap.title} img={ctx.fileUrl(note?.arms ?? note?.image ?? null)} />
        <div>
          <a href={noteHref(gap.path)}>{gap.title}</a>
          <small>{note?.summary ?? typeSingular(note?.type ?? '')}</small>
        </div>
      </div>
      <h2>{gap.ask}</h2>
      {gap.why && <p className="muted">{gap.why}</p>}
      {gap.long ? (
        <textarea {...shared} rows={3} onChange={(e) => (setText(e.target.value), setProblem(null))} onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && void send()} />
      ) : (
        <input {...shared} list={options.length ? id : undefined} inputMode={gap.number ? 'numeric' : undefined} placeholder={options.length ? 'Type a name' : undefined} onChange={(e) => (setText(e.target.value), setProblem(null))} />
      )}
      {options.length > 0 && <datalist id={id}>{options.map((n) => <option key={n.path} value={n.title}>{typeSingular(n.type ?? '')}</option>)}</datalist>}
      {problem === 'number' && <p id={`${id}-p`} className="form-error">Write the year as a number.</p>}
      {problem === 'name' && (
        <p id={`${id}-p`} className="form-error">There is no note called “{text.trim()}” yet. {kinds.map((k) => <button key={k} type="button" className="tb-link" onClick={() => onNew({ title: text.trim(), type: k })}>Make a {typeSingular(k).toLowerCase()}</button>)}</p>
      )}
      <div className="gd-buttons">
        <button type="submit" className="primary" disabled={!text.trim() || busy}>Save</button>
        {gap.idea && <button type="button" onClick={() => (setText(someIdeas(gap.idea!, 1, [text])[0] ?? text), box.current?.focus())}>{text ? 'Another idea' : 'Suggest one'}</button>}
        <button type="button" onClick={onLater}>Later</button>
        <button type="button" className="tb-link" onClick={onNever}>This doesn’t matter</button>
      </div>
    </form>
  );
}
