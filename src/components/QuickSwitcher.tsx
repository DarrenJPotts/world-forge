import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { categoryOf, type NoteMeta } from '../../shared/types';

export interface SwitcherItem {
  label: string;
  detail: string;
  href: string;
  /** Extra words to match (aliases, folder). */
  keys: string;
}

/** Scores a candidate: prefix > word start > substring > letters in order. 0 = no match. */
export function matchScore(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  const t = text.toLowerCase();
  if (!q) return 1;
  if (t.startsWith(q)) return 100 - Math.min(50, t.length - q.length);
  const at = t.indexOf(q);
  if (at > 0 && /[\s\-_/(]/.test(t[at - 1])) return 70;
  if (at >= 0) return 50;
  let i = 0;
  for (const c of t) if (c === q[i]) i++;
  return i === q.length ? 20 : 0;
}

/** Ctrl+K: jump to any note or page by typing part of its name. */
export function QuickSwitcher(props: {
  notes: NoteMeta[];
  pages: SwitcherItem[];
  onClose: () => void;
  onNew: (title: string) => void;
  /** Opens the chosen page; by default it replaces the current one. */
  onOpen?: (href: string) => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const all = useMemo<SwitcherItem[]>(
    () => [
      ...props.pages,
      ...props.notes
        .filter((n) => !n.drawing)
        .map((n) => ({ label: n.title, detail: `${categoryOf(n).kind} · ${n.path.replace(/\.md$/i, '')}`, href: `#/note/${encodeURIComponent(n.path)}`, keys: `${n.aliases.join(' ')} ${n.path}` })),
    ],
    [props.notes, props.pages],
  );

  const results = useMemo(() => {
    if (!query.trim()) return all.slice(0, 12);
    return all
      .map((it) => ({ it, s: Math.max(matchScore(query, it.label), matchScore(query, it.keys) * 0.6) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s || a.it.label.localeCompare(b.it.label))
      .slice(0, 40)
      .map((r) => r.it);
  }, [all, query]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const go = (it: SwitcherItem | undefined) => {
    if (it) (props.onOpen ?? ((href: string) => (window.location.hash = href)))(it.href);
    else if (query.trim()) props.onNew(query.trim());
    props.onClose();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') props.onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(results.length, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[active]);
    }
  };

  return (
    <div className="modal-backdrop switcher-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="switcher" role="dialog" aria-label="Go to">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          placeholder={props.placeholder ?? "Go to a note or page…"}
          role="combobox"
          aria-expanded="true"
          aria-controls="wf-switcher-list"
          aria-activedescendant={`wf-sw-${active}`}
        />
        <ul id="wf-switcher-list" ref={listRef} role="listbox">
          {results.map((it, i) => (
            <li key={it.href} id={`wf-sw-${i}`} role="option" aria-selected={i === active} className={i === active ? 'active' : ''} onMouseEnter={() => setActive(i)} onMouseDown={(e) => (e.preventDefault(), go(it))}>
              <span>{it.label}</span>
              <small>{it.detail}</small>
            </li>
          ))}
          {query.trim() && (
            <li id={`wf-sw-${results.length}`} role="option" aria-selected={active === results.length} className={`switcher-new ${active === results.length ? 'active' : ''}`} onMouseEnter={() => setActive(results.length)} onMouseDown={(e) => (e.preventDefault(), go(undefined))}>
              <span>+ New note “{query.trim()}”</span>
            </li>
          )}
        </ul>
        <div className="switcher-hint">↑↓ to choose · Enter to open · Esc to close</div>
      </div>
    </div>
  );
}
