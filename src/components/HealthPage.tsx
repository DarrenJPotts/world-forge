import { useCallback, useEffect, useState } from 'react';
import { api, newHref, noteHref } from '../api';
import type { HealthReport } from '../../shared/health';

type Report = HealthReport & { ignored: string[] };
const TABS = ['mentions', 'brackets', 'broken', 'empty', 'orphans', 'duplicates'] as const;
type Tab = (typeof TABS)[number];

const short = (p: string) => p.replace(/\.md$/i, '');
const name = (p: string) => short(p.slice(p.lastIndexOf('/') + 1));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Vault health: what's broken, missing or unlinked, with one-click fixes. */
export function HealthPage(props: { tab?: string; refreshKey: number; onChanged: () => void; onRename: (path: string) => void; onBeforeChange: () => Promise<void> }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('mentions');
  useEffect(() => {
    if (TABS.includes(props.tab as Tab)) setTab(props.tab as Tab);
  }, [props.tab]);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    try {
      setReport(await api.health());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, props.refreshKey]);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await props.onBeforeChange();
      await fn();
      await load();
      props.onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const linkAll = (target: string, notes: { path: string; phrase: string }[]) =>
    act(`all:${target}`, async () => {
      for (const n of notes) await api.linkMention(n.path, n.phrase, target);
    });

  if (error && !report) return <div className="health"><p className="form-error">Could not check the vault: {error}</p></div>;
  if (!report) return <div className="health"><p className="muted">Checking the vault…</p></div>;

  const s = report.stats;
  const tabs: { id: Tab; label: string; count: number; hint: string }[] = [
    { id: 'mentions', label: 'Unlinked mentions', count: s.mentions, hint: 'Names of articles written as plain text. Link them so readers can follow.' },
    { id: 'brackets', label: 'Single brackets', count: s.brackets, hint: 'Names written as [Name], which stay plain text. A link needs two brackets: [[Name]].' },
    { id: 'broken', label: 'Articles to write', count: s.broken, hint: 'Links to notes that don’t exist yet. Create them, or fix the link.' },
    { id: 'empty', label: 'Empty notes', count: s.empty, hint: 'Notes with under 25 words. The most linked ones are at the top.' },
    { id: 'orphans', label: 'Orphans', count: s.orphans, hint: 'Notes nothing links to. Readers can only find them by search.' },
    { id: 'duplicates', label: 'Duplicate names', count: s.duplicates, hint: 'Notes sharing a name, so a link to that name is ambiguous. Rename all but one.' },
  ];
  const q = filter.trim().toLowerCase();
  const match = (...texts: string[]) => !q || texts.some((t) => t.toLowerCase().includes(q));
  const current = tabs.find((t) => t.id === tab)!;

  return (
    <div className="health">
      <header className="health-head">
        <h1>Vault health</h1>
        <p className="muted">
          {plural(s.notes, 'note')} · {plural(s.links, 'link')}
          <button type="button" className="link-button" onClick={load}>Check again</button>
        </p>
      </header>
      {error && <p className="form-error">{error}</p>}

      <div className="health-tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`health-tab ${tab === t.id ? 'active' : ''} ${t.count ? '' : 'clear'}`} onClick={() => setTab(t.id)}>
            <span className="health-count">{t.count}</span>
            {t.label}
          </button>
        ))}
      </div>
      <div className="health-bar">
        <p className="muted small">{current.hint}</p>
        <input type="search" className="health-filter" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter this list" />
      </div>

      {tab === 'mentions' && (
        <ul className="health-list">
          {report.mentions.filter((m) => match(m.title, m.path)).map((m) => {
            const expanded = open.has(m.path);
            return (
              <li key={m.path} className="health-item">
                <div className="health-row">
                  <button type="button" className={`cat-toggle ${expanded ? 'open' : ''}`} aria-expanded={expanded} aria-label={`Show mentions of ${m.title}`} onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(m.path)) n.delete(m.path); else n.add(m.path); return n; })}>
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
                  </button>
                  <a href={noteHref(m.path)} className="health-name">{m.title}</a>
                  <span className="muted small">named in {plural(m.total, 'note')} without a link</span>
                  <span className="health-actions">
                    <button type="button" className="primary" disabled={!!busy} onClick={() => linkAll(m.path, m.notes)}>{busy === `all:${m.path}` ? 'Linking…' : `Link all ${m.total}`}</button>
                    <button type="button" disabled={!!busy} title="Stop suggesting links to this note" onClick={() => act(`ign:${m.path}`, () => api.ignoreMentions(m.path, true))}>Ignore</button>
                  </span>
                </div>
                {expanded && (
                  <ul className="health-sub">
                    {m.notes.map((n) => (
                      <li key={n.path}>
                        <a href={noteHref(n.path)}>{name(n.path)}</a>
                        <span className="health-context">…{n.context}…</span>
                        <button type="button" disabled={!!busy} onClick={() => act(`one:${m.path}:${n.path}`, () => api.linkMention(n.path, n.phrase, m.path))}>Link</button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
          {report.ignored.length > 0 && (
            <li className="health-ignored muted small">
              Not suggested:{' '}
              {report.ignored.map((p) => (
                <button key={p} type="button" className="chip" title="Suggest links to this note again" onClick={() => act(`un:${p}`, () => api.ignoreMentions(p, false))}>{name(p)} ×</button>
              ))}
            </li>
          )}
        </ul>
      )}

      {tab === 'brackets' && (
        <ul className="health-list">
          {report.brackets.filter((b) => match(b.path, ...b.names.map((n) => n.text))).map((b) => {
            const known = b.names.filter((n) => n.to);
            return (
              <li key={b.path} className="health-item">
                <div className="health-row">
                  <a href={noteHref(b.path)} className="health-name">{name(b.path)}</a>
                  <span className="muted small">{short(b.path)}</span>
                  <span className="health-actions">
                    {known.length > 1 && (
                      <button type="button" className="primary" disabled={!!busy} title="Link the names that have an article" onClick={() => act(`br:${b.path}`, async () => { for (const n of known) await api.linkBracket(b.path, n.text); })}>
                        {busy === `br:${b.path}` ? 'Linking…' : `Link ${known.length}`}
                      </button>
                    )}
                  </span>
                </div>
                <ul className="health-sub">
                  {b.names.map((n) => (
                    <li key={n.text}>
                      {n.to ? <a href={noteHref(n.to)}>{n.text}</a> : <span className="health-name missing" title="No article by this name yet">{n.text}</span>}
                      <span className="health-context">…{n.context}…</span>
                      <button type="button" disabled={!!busy} onClick={() => act(`br:${b.path}:${n.text}`, () => api.linkBracket(b.path, n.text))}>{n.to ? 'Link' : 'Link anyway'}</button>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}

      {tab === 'broken' && (
        <ul className="health-list">
          {report.broken.filter((b) => match(b.target, ...b.from)).map((b) => (
            <li key={b.target} className="health-item">
              <div className="health-row">
                <span className="health-name missing">{b.target}</span>
                <span className="muted small">linked from {b.from.map((f, i) => <span key={f}>{i ? ', ' : ''}<a href={noteHref(f)}>{name(f)}</a></span>)}</span>
                <span className="health-actions">
                  <a className="button primary" href={newHref(b.target.split('/').pop() ?? b.target)}>Create note</a>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {tab === 'empty' && (
        <ul className="health-list">
          {report.empty.filter((e) => match(e.path)).map((e) => (
            <li key={e.path} className="health-item">
              <div className="health-row">
                <a href={noteHref(e.path)} className="health-name">{name(e.path)}</a>
                <span className="muted small">{short(e.path)}</span>
                <span className="health-meta">{e.words ? plural(e.words, 'word') : 'empty'} · {e.inbound ? `${plural(e.inbound, 'link')} in` : 'no links in'}</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {tab === 'orphans' && (
        <ul className="health-list">
          {report.orphans.filter((p) => match(p)).map((p) => (
            <li key={p} className="health-item">
              <div className="health-row">
                <a href={noteHref(p)} className="health-name">{name(p)}</a>
                <span className="muted small">{short(p)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {tab === 'duplicates' && (
        <ul className="health-list">
          {report.duplicates.filter((d) => match(d.name, ...d.paths)).map((d) => (
            <li key={d.name} className="health-item">
              <div className="health-row"><span className="health-name">{d.name}</span><span className="muted small">{plural(d.paths.length, 'note')}</span></div>
              <ul className="health-sub">
                {d.paths.map((p) => (
                  <li key={p}>
                    <a href={noteHref(p)}>{short(p)}</a>
                    <button type="button" onClick={() => props.onRename(p)}>Rename…</button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {current.count === 0 && <p className="health-clear">Nothing to fix here.</p>}
    </div>
  );
}
