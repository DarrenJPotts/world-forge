import { useMemo, useState } from 'react';
import { noteHref } from '../api';
import { renderMarkdown } from '../../shared/markdown';
import { findRules, SYSTEMS } from '../../shared/rules';
import { isArchived, type NoteMeta } from '../../shared/types';
import { rules as rulesStore, useSystem } from '../table';
import type { TableProps } from './tableParts';

const RULE_RE = /\b(house ?rules?|homebrew|rules)\b/i;
export const houseRules = (notes: NoteMeta[]) => notes.filter((n) => !isArchived(n.path) && (n.type === 'rule' || RULE_RE.test(n.title))).sort((a, b) => a.title.localeCompare(b.title));

const PLAIN = { dice: true, resolveNote: () => null, resolveFile: () => null };

/** Which game this vault plays, its rules in short, and the table's own. `compact`: beside the prep. */
export function RulesPage({ compact, ...props }: TableProps & { compact?: boolean }) {
  const id = useSystem();
  const game = SYSTEMS[id];
  const [query, setQuery] = useState('');
  const found = useMemo(() => findRules(game, query), [game, query]);
  const own = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return houseRules(props.notes).filter((n) => words.every((w) => `${n.title} ${n.summary ?? ''}`.toLowerCase().includes(w)));
  }, [props.notes, query]);
  return (
    <div className={compact ? 'rl compact' : 'tb-page rl'}>
      <header className="tb-head">
        {!compact && <h1>Rules</h1>}
        {!compact && (
          <div className="segmented" role="group" aria-label="Which game you play">
            {Object.values(SYSTEMS).map((s) => (
              <button key={s.id} type="button" className={s.id === id ? 'active' : ''} aria-pressed={s.id === id} onClick={() => rulesStore.set(() => ({ system: s.id }))}>{s.name}</button>
            ))}
          </div>
        )}
        <input type="search" value={query} placeholder="Find a rule…" aria-label="Find a rule" onChange={(e) => setQuery(e.target.value)} />
      </header>
      {!compact && <p className="muted">{game.what}</p>}
      {(own.length > 0 || !query) && (
        <section>
          <h2>House rules</h2>
          {own.length > 0 && <ul className="tb-list">{own.map((n) => <li key={n.path}><a href={noteHref(n.path)}>{n.title}</a>{n.summary && <small className="muted"> {n.summary}</small>}</li>)}</ul>}
          {!compact && <button type="button" className="mk-add" onClick={() => props.onNew({ type: 'rule' })}>+ House rule</button>}
          {compact && !own.length && <p className="muted">None yet.</p>}
        </section>
      )}
      {found.map((s) => (
        <section key={s.title}>
          <h2>{s.title}</h2>
          <div className="rl-list">
            {s.entries.map((e) => (
              <article key={e.title}>
                <h3>{e.title}</h3>
                <div className="rl-text" dangerouslySetInnerHTML={{ __html: renderMarkdown(e.text, PLAIN) }} />
              </article>
            ))}
          </div>
        </section>
      ))}
      {!found.length && !own.length && <p className="muted">Nothing about “{query.trim()}” here.</p>}
      <p className="muted small">{game.credit}</p>
    </div>
  );
}
