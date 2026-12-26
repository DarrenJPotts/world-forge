import { useMemo, useState, type FormEvent } from 'react';
import { noteHref } from '../api';
import { linkText, questsByState } from '../../shared/campaign';
import { setFrontmatterField } from '../../shared/frontmatter';
import { sessionList } from '../../shared/sessions';
import { isArchived, type NoteMeta } from '../../shared/types';
import type { ExportItem } from '../journalExport';
import { session as sessionStore } from '../table';
import { boardForSession, openBoard } from './PlannerPage';
import { editNote, PartyList, type TableProps } from './tableParts';

const RULE_RE = /\b(house ?rules?|homebrew|rules)\b/i;

/** The campaign at a glance: its sessions down the middle, the party, quests and house rules beside them. */
export function CampaignPage(props: TableProps & { title: string; onExport: (items: ExportItem[]) => void }) {
  const { notes, ctx } = props;
  const sessions = useMemo(() => sessionList(notes.filter((n) => !isArchived(n.path))), [notes]);
  const byPath = useMemo(() => new Map(notes.map((n) => [n.path, n])), [notes]);
  const quests = questsByState(notes).filter((g) => g.id === 'active').flatMap((g) => g.quests);
  const rules = notes.filter((n) => !isArchived(n.path) && (n.type === 'rule' || RULE_RE.test(n.title))).sort((a, b) => a.title.localeCompare(b.title));
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [writing, setWriting] = useState<string | null>(null);

  const next = sessions[0] ?? null;
  const names = (paths: NoteMeta | string[] | undefined) => (Array.isArray(paths) ? paths : []);

  return (
    <div className="tb-page tb-campaign">
      <header className="tb-head">
        <h1>{props.title}</h1>
        <button type="button" className="primary" onClick={() => props.onNew({ title: `Session ${(next?.endNumber ?? next?.number ?? 0) + 1}`, type: 'session' })}>+ Next session</button>
      </header>
      <div className="tb-campaign-grid">
        <ol className="tb-timeline">
          {!sessions.length && <li className="muted">No sessions yet. Name notes or folders like “Session 1 - The Beginning”.</li>}
          {sessions.map((s, i) => {
            const metas = s.notes.map((p) => byPath.get(p)).filter((n): n is NoteMeta => !!n);
            const attended = names(metas.find((n) => n.attended)?.attended);
            const deaths = names(metas.find((n) => n.deaths)?.deaths);
            const recap = s.recap ? linkText(s.recap.gm).replace(/[*_`#>]+/g, '').trim() : metas[0]?.summary ?? '';
            const long = recap.length > 320;
            const all = open.has(s.key);
            return (
              <li key={s.key} className={i === 0 ? 'latest' : ''}>
                <span className="tb-when">{s.endNumber ? `${s.number}–${s.endNumber}` : s.number}</span>
                <div>
                  <h2>{metas[0] ? <a href={noteHref(metas[0].path)}>{s.title}</a> : s.title}</h2>
                  {s.date && <small className="muted">{s.date}</small>}
                  {recap && writing !== s.key ? (
                    <p>
                      {long && !all ? `${recap.slice(0, 300).replace(/\s+\S*$/, '')}… ` : `${recap} `}
                      {long && <button type="button" className="tb-link" onClick={() => setOpen((o) => { const n = new Set(o); if (!n.delete(s.key)) n.add(s.key); return n; })}>{all ? 'Less' : 'More'}</button>}
                    </p>
                  ) : null}
                  {writing === s.key && metas[0] && <RecapForm note={metas[0]} onError={props.onError} onClose={() => setWriting(null)} />}
                  {attended.length > 0 && <p className="tb-small">There: {attended.join(', ')}</p>}
                  {deaths.length > 0 && <p className="tb-small tb-deaths">Died: {deaths.join(', ')}</p>}
                  <div className="tb-actions">
                    {metas.slice(1).map((n) => <a key={n.path} href={noteHref(n.path)}>{n.title}</a>)}
                    {!s.recap && writing !== s.key && metas[0] && i < 2 && <button type="button" onClick={() => setWriting(s.key)}>Write recap</button>}
                    {i === 0 && <button type="button" onClick={() => (sessionStore.set((v) => ({ ...v, open: null })), (window.location.hash = '#/session'))}>Run this session</button>}
                    {i === 0 && <button type="button" onClick={() => (openBoard(boardForSession(notes, s.key)), (window.location.hash = '#/planner'))}>Plan on a board</button>}
                    {s.recap?.player && (
                      <button type="button" title="The players’ recap, as a journal for Foundry" onClick={() => props.onExport([{ key: `recap:${s.key}`, name: `Session ${s.number}${s.title ? `: ${s.title}` : ''}`, text: s.recap!.player }])}>Export recap</button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <aside>
          <section>
            <h2>Party</h2>
            <PartyList notes={notes} ctx={ctx} files={props.files} onUploaded={props.onUploaded} onError={props.onError} />
          </section>
          <section>
            <h2><a href="#/quests">Active quests</a></h2>
            {quests.length ? (
              <ul className="tb-list">{quests.map((q) => <li key={q.path}><a href={noteHref(q.path)}>{q.title}</a>{q.quest!.next && <small className="muted">Next: {q.quest!.next}</small>}</li>)}</ul>
            ) : (
              <p className="muted">None. <button type="button" className="tb-link" onClick={() => props.onNew({ type: 'quest' })}>Add one</button></p>
            )}
          </section>
          <section>
            <h2>House rules</h2>
            {rules.length ? <ul className="tb-list">{rules.map((n) => <li key={n.path}><a href={noteHref(n.path)}>{n.title}</a></li>)}</ul> : <p className="muted">None. <button type="button" className="tb-link" onClick={() => props.onNew({ type: 'rule' })}>Add one</button></p>}
          </section>
        </aside>
      </div>
    </div>
  );
}

/** Writes `recap:` in the session's note; the Session log and the player site show it. */
function RecapForm(props: { note: NoteMeta; onError: (message: string) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await editNote(props.note.path, (raw) => setFrontmatterField(raw, 'recap', text.trim()));
      props.onClose();
    } catch (err) {
      props.onError(`Could not save the recap: ${(err as Error).message}`);
    }
  };
  return (
    <form className="tb-recap" onSubmit={save}>
      <textarea autoFocus rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened, as the players would tell it…" aria-label="Recap" />
      <p className="muted small">Players see this in the Session log. Saved as <code>recap:</code> in “{props.note.title}”.</p>
      <div className="tb-actions">
        <button type="submit" className="primary" disabled={!text.trim()}>Save recap</button>
        <button type="button" onClick={props.onClose}>Cancel</button>
      </div>
    </form>
  );
}
