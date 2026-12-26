import { useMemo, useState } from 'react';
import { noteHref } from '../api';
import { linkText, questsByState } from '../../shared/campaign';
import { renderMarkdown } from '../../shared/markdown';
import { sessionList } from '../../shared/sessions';
import { isArchived, type NoteMeta } from '../../shared/types';
import { foundry, toFoundry, useShared } from '../table';
import { boardForSession, openBoard } from './PlannerPage';
import { PartyList, type TableProps } from './tableParts';

const RULE_RE = /\b(house ?rules?|homebrew|rules)\b/i;

/** The campaign at a glance: its sessions down the middle, the party, quests and house rules beside them. */
export function CampaignPage(props: TableProps & { title: string }) {
  const { notes, ctx } = props;
  const live = useShared(foundry);
  const sessions = useMemo(() => sessionList(notes.filter((n) => !isArchived(n.path))), [notes]);
  const byPath = useMemo(() => new Map(notes.map((n) => [n.path, n])), [notes]);
  const quests = questsByState(notes).filter((g) => g.id === 'active').flatMap((g) => g.quests);
  const rules = notes.filter((n) => !isArchived(n.path) && (n.type === 'rule' || RULE_RE.test(n.title))).sort((a, b) => a.title.localeCompare(b.title));
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState<string | null>(null);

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
                  {recap ? (
                    <p>
                      {long && !all ? `${recap.slice(0, 300).replace(/\s+\S*$/, '')}… ` : `${recap} `}
                      {long && <button type="button" className="tb-link" onClick={() => setOpen((o) => { const n = new Set(o); if (!n.delete(s.key)) n.add(s.key); return n; })}>{all ? 'Less' : 'More'}</button>}
                    </p>
                  ) : (
                    <p className="muted">{i === 0 ? 'Not played yet, or no recap written.' : 'No recap.'}</p>
                  )}
                  {attended.length > 0 && <p className="tb-small">There: {attended.join(', ')}</p>}
                  {deaths.length > 0 && <p className="tb-small tb-deaths">Died: {deaths.join(', ')}</p>}
                  <div className="tb-actions">
                    {metas.slice(1).map((n) => <a key={n.path} href={noteHref(n.path)}>{n.title}</a>)}
                    {i === 0 && <button type="button" onClick={() => (openBoard(boardForSession(notes, s.key)), (window.location.hash = '#/planner'))}>Plan on a board</button>}
                    {live.connected && s.recap?.player && (
                      <button
                        type="button"
                        title="Puts the players’ recap in Foundry’s journal, where the companion app shows it too"
                        onClick={async () => {
                          setSent(null);
                          try {
                            await toFoundry({ do: 'journal', key: `recap:${s.key}`, name: `Session ${s.number}: ${s.title}`, html: renderMarkdown(linkText(s.recap!.player.replace(/!\[\[[^\]]*\]\]/g, '')), { resolveNote: () => null, resolveFile: () => null }), show: false });
                            setSent(s.key);
                          } catch (e) {
                            props.onError((e as Error).message);
                          }
                        }}
                      >
                        {sent === s.key ? 'Sent' : 'Send recap to Foundry'}
                      </button>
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
            <PartyList notes={notes} ctx={ctx} />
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
