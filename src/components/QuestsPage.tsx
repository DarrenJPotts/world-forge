import { useState } from 'react';
import { makeHref, noteHref } from '../api';
import { QUEST_STATES, questsByState, type QuestState } from '../../shared/campaign';
import { setFrontmatterField } from '../../shared/frontmatter';
import type { NoteMeta } from '../../shared/types';
import { editNote, type TableProps } from './tableParts';

/** Quests by where they stand. Dragging a card, or its menu, changes `status` in the note. */
export function QuestsPage(props: TableProps & { compact?: boolean }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<QuestState | null>(null);
  // Shown in its new place at once, while the note is saved and read again.
  const [moved, setMoved] = useState<Record<string, { state: QuestState; mtime: number }>>({});
  const notes = props.notes.map((n) => {
    const m = moved[n.path];
    return n.quest && m && m.mtime === n.mtime ? { ...n, quest: { ...n.quest, state: m.state } } : n;
  });
  const groups = questsByState(notes);
  const total = groups.reduce((n, g) => n + g.quests.length, 0);

  const move = async (q: NoteMeta | undefined, state: QuestState) => {
    if (!q || q.quest!.state === state) return;
    setMoved((m) => ({ ...m, [q.path]: { state, mtime: q.mtime } }));
    try {
      await editNote(q.path, (raw) => setFrontmatterField(raw, 'status', QUEST_STATES.find((s) => s.id === state)!.write));
    } catch (e) {
      setMoved(({ [q.path]: _gone, ...rest }) => rest);
      props.onError(`Could not change ${q.title}: ${(e as Error).message}`);
    }
  };

  const card = (q: NoteMeta) => {
    const i = q.quest!;
    return (
      <li key={q.path} className="tb-quest" draggable onDragStart={(e) => (e.dataTransfer.setData('text/plain', q.title), setDrag(q.path))} onDragEnd={() => (setDrag(null), setOver(null))}>
        <a href={noteHref(q.path)} draggable={false}>{q.title}</a>
        {(q.summary ?? q.excerpt) && <p>{q.summary ?? q.excerpt}</p>}
        {i.total > 0 && (
          <span className="tb-steps" title={`${i.done} of ${i.total} steps done`}>
            <span><span style={{ width: `${(i.done / i.total) * 100}%` }} /></span>
            {i.done}/{i.total}
          </span>
        )}
        {i.next && <p className="tb-next">Next: {i.next}</p>}
        <small>{[i.giver && `From ${i.giver}`, i.location, i.reward && `Reward: ${i.reward}`].filter(Boolean).join(' · ')}</small>
        <select value={i.state} aria-label={`Status of ${q.title}`} onChange={(e) => void move(q, e.target.value as QuestState)}>
          {QUEST_STATES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </li>
    );
  };

  if (props.compact)
    return total ? (
      <ul className="tb-quests-list">{groups.filter((g) => g.id === 'active' || g.id === 'rumour').flatMap((g) => g.quests.map(card))}</ul>
    ) : (
      <p className="muted">No quests yet.</p>
    );

  return (
    <div className="tb-page">
      <header className="tb-head">
        <h1>Quests</h1>
        <button type="button" className="primary" onClick={() => props.onNew({ type: 'quest' })}>+ New quest</button>
        <a className="button" href={makeHref('quest')}>Quest builder</a>
      </header>
      {!total && <p className="muted">No quests yet. A quest is a note with <code>type: quest</code>. Tick boxes in it (<code>- [ ] Find the key</code>) show here as progress.</p>}
      <div className="tb-columns">
        {groups.map((g) => (
          <section
            key={g.id}
            className={`tb-column${over === g.id ? ' over' : ''}`}
            onDragOver={(e) => drag && (e.preventDefault(), setOver(g.id))}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              void move(notes.find((n) => n.path === drag), g.id);
            }}
          >
            <h2>{g.name} <span className="count">{g.quests.length}</span></h2>
            <ul>{g.quests.map(card)}</ul>
          </section>
        ))}
      </div>
    </div>
  );
}
