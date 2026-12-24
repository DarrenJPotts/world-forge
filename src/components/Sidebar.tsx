import { createContext, useContext, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { noteHref } from '../api';
import { categoryTree, nodeOfNote, type Category, type CategoryNode } from '../../shared/layout';
import type { NoteMeta } from '../../shared/types';
import { folderState, rulesFrom, type Override, type VisibilityInfo, type VisibilityRules } from '../../shared/visibility';

interface Folder {
  name: string;
  path: string;
  folders: Map<string, Folder>;
  notes: NoteMeta[];
}

function buildTree(notes: NoteMeta[]): Folder {
  const root: Folder = { name: '', path: '', folders: new Map(), notes: [] };
  for (const n of notes) {
    const parts = n.path.split('/');
    parts.pop();
    let cur = root;
    for (const p of parts) {
      let next = cur.folders.get(p);
      if (!next) {
        next = { name: p, path: cur.path ? `${cur.path}/${p}` : p, folders: new Map(), notes: [] };
        cur.folders.set(p, next);
      }
      cur = next;
    }
    cur.notes.push(n);
  }
  return root;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Which category groups are expanded: remembered, and opened to show where you are.
 * `slug` is the category to show; `page` changes with every page you open.
 */
function useExpanded(slug: string | null, page: string | null) {
  const [open, setOpen] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('wf.openCategories') ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const save = (next: Set<string>) => {
    setOpen(next);
    localStorage.setItem('wf.openCategories', JSON.stringify([...next]));
  };
  // Navigating into a section opens its parents once; you can still close them.
  useEffect(() => {
    if (!slug) return;
    const parts = slug.split('/');
    const parents = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
    setOpen((prev) => {
      if (parents.every((p) => prev.has(p))) return prev;
      const next = new Set(prev);
      parents.forEach((p) => next.add(p));
      localStorage.setItem('wf.openCategories', JSON.stringify([...next]));
      return next;
    });
  }, [slug, page]);
  const toggle = (slugPath: string) => {
    const next = new Set(open);
    if (next.has(slugPath)) next.delete(slugPath);
    else next.add(slugPath);
    save(next);
  };
  return { open, toggle };
}

/** One row of the category tree: an arrow to expand or collapse it, and the name to open it. */
function CategoryLink(props: { node: CategoryNode; currentHash: string | null; /** The category of the open note. */ noteSlug: string | null; depth: number; open: Set<string>; toggle: (slugPath: string) => void; onNewIn?: (folder?: string, type?: string) => void }) {
  const { node, currentHash, noteSlug, depth, open, toggle, onNewIn } = props;
  const href = `#/category/${node.slugPath}`;
  const hasChildren = node.children.length > 0;
  const expanded = hasChildren && open.has(node.slugPath);
  const current = currentHash === href ? 'page' : noteSlug === node.slugPath ? 'true' : undefined;
  return (
    <>
      <div className={`cat-row ${current ? 'current' : ''}`} style={{ paddingLeft: 4 + depth * 14 }}>
        {hasChildren ? (
          <button
            type="button"
            className={`cat-toggle ${expanded ? 'open' : ''}`}
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${node.label}`}
            onClick={() => toggle(node.slugPath)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
          </button>
        ) : (
          <span className="cat-toggle-spacer" />
        )}
        <a href={href} className="cat-link" aria-current={current}>
          <span className="cat-name">{node.label}</span>
          <span className="count">{node.total}</span>
        </a>
        {onNewIn && (node.folder || node.type) && (
          <button
            type="button"
            className="row-add"
            title={node.folder ? `New article or folder in “${node.label}”` : `New article in “${node.label}”`}
            aria-label={`New in ${node.label}`}
            onClick={() => (node.folder ? onNewIn(node.folder) : onNewIn(undefined, node.type!))}
          >
            {PLUS}
          </button>
        )}
      </div>
      {expanded && (
        <div className="cat-children" role="group">
          {node.children.map((c) => (
            <CategoryLink key={c.slugPath} node={c} currentHash={currentHash} noteSlug={noteSlug} depth={depth + 1} open={open} toggle={toggle} onNewIn={onNewIn} />
          ))}
        </div>
      )}
    </>
  );
}

// Eye toggles (player visibility) for folders and notes in the Files tab.
interface VisibilityCtx {
  rules: VisibilityRules;
  set: (path: string, state: Override | null) => void;
  rename: (path: string, isFolder: boolean) => void;
  newIn: (folder: string) => void;
}
const Visibility = createContext<VisibilityCtx | null>(null);

/** Opens the right-click menu (Rename, Delete) for a note or folder. Null in Player view. */
type OpenMenu = (e: MouseEvent, path: string, isFolder: boolean) => void;
const RowMenu = createContext<OpenMenu | null>(null);

const PLUS = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;

const EYE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12z" /><circle cx="12" cy="12" r="3.2" /></svg>;
const EYE_OFF = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 4.5c6.5 0 10.5 7.5 10.5 7.5a17 17 0 0 1-3.3 4.2M6.4 6.4C3.4 8.4 1.5 12 1.5 12s4 7.5 10.5 7.5a9.9 9.9 0 0 0 5.6-1.9M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>;
const EYE_PART = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12z" strokeDasharray="3 3" /><circle cx="12" cy="12" r="3.2" /></svg>;

function stop(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
}

function FolderEye({ path }: { path: string }) {
  const v = useContext(Visibility);
  if (!v) return null;
  const cur = folderState(path, v.rules);
  const inherited = folderState(path, v.rules, true).state;
  const next: Override | null = cur.state === 'default' ? 'hidden' : cur.state === 'hidden' ? (inherited === 'hidden' || inherited === 'default' ? 'shown' : null) : inherited === 'default' ? null : 'hidden';
  const why = cur.own ? 'set here' : cur.from === 'config' ? 'from the site config' : cur.from ? `from “${cur.from}”` : '';
  const label =
    cur.state === 'shown'
      ? `Shown to players${why ? ` (${why})` : ''}. Notes inside are published unless they say publish: false.`
      : cur.state === 'hidden'
        ? `Hidden from players${why ? ` (${why})` : ''}. Nothing inside is published.`
        : 'Default: only notes marked publish: true are published.';
  const action = next === 'hidden' ? 'Click to hide it.' : next === 'shown' ? 'Click to show it.' : inherited === 'default' ? 'Click to go back to the default.' : `Click to ${inherited === 'shown' ? 'show' : 'hide'} it again, as its parent folder or the site config says.`;
  return (
    <button
      type="button"
      className={`eye eye-${cur.state}${cur.own ? ' own' : ''}`}
      title={`${label} ${action}`}
      aria-label={`${label} ${action}`}
      onClick={(e) => (stop(e), v.set(path, next))}
    >
      {cur.state === 'shown' ? EYE : cur.state === 'hidden' ? EYE_OFF : EYE_PART}
    </button>
  );
}

function NoteEye({ note }: { note: NoteMeta }) {
  const v = useContext(Visibility);
  if (!v) return null;
  const locked = note.gm || note.drawing;
  const own = v.rules.overrides[note.path.toLowerCase()];
  const label = locked
    ? `Never shown to players (${note.gm ? 'gm: true' : 'drawing'}).`
    : `${note.publish ? 'Shown to players' : 'Hidden from players'}${own ? ' (set here)' : ''}. Click to ${note.publish ? 'hide' : 'show'} it.`;
  return (
    <button
      type="button"
      className={`eye eye-${note.publish && !locked ? 'shown' : 'hidden'}${own ? ' own' : ''}`}
      title={label}
      aria-label={label}
      disabled={locked}
      onClick={(e) => (stop(e), v.set(note.path, note.publish ? 'hidden' : 'shown'))}
    >
      {note.publish && !locked ? EYE : EYE_OFF}
    </button>
  );
}

function NoteLink({ note, current, eye }: { note: NoteMeta; current: boolean; eye?: boolean }) {
  const openMenu = useContext(RowMenu);
  const status = note.gm ? 'gm' : note.publish ? 'public' : 'private';
  const statusLabel = note.gm ? 'GM only' : note.publish ? 'Published' : 'Private';
  const link = (
    <a href={noteHref(note.path)} className={`note-link ${current ? 'current' : ''}`} aria-current={current ? 'page' : undefined} onContextMenu={openMenu ? (e) => openMenu(e, note.path, false) : undefined}>
      <span className={`dot ${status}`} title={statusLabel} aria-label={statusLabel} />
      <span className="note-title">{note.title}</span>
    </a>
  );
  if (!eye) return link;
  return (
    <div className="note-row">
      {link}
      <NoteEye note={note} />
    </div>
  );
}

function FolderView({ folder, currentPath, depth }: { folder: Folder; currentPath: string | null; depth: number }) {
  const v = useContext(Visibility);
  const openMenu = useContext(RowMenu);
  const folders = [...folder.folders.values()].sort((a, b) => collator.compare(a.name, b.name));
  const notes = [...folder.notes].sort((a, b) => collator.compare(a.title, b.title));
  return (
    <>
      {folders.map((f) => (
        <details key={f.name} open={depth === 0 && !f.name.startsWith('_')} className={v && folderState(f.path, v.rules).state === 'hidden' ? 'vis-hidden' : undefined}>
          <summary onContextMenu={openMenu ? (e) => openMenu(e, f.path, true) : undefined}>
            <span className="folder-name">{f.name}</span>
            {v && (
              <button type="button" className="folder-rename" title={`Rename or move “${f.name}” (links update automatically)`} aria-label={`Rename ${f.name}`} onClick={(e) => (stop(e), v.rename(f.path, true))}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" /></svg>
              </button>
            )}
            {v && (
              <button type="button" className="row-add" title={`New article or folder in “${f.name}”`} aria-label={`New in ${f.name}`} onClick={(e) => (stop(e), v.newIn(f.path))}>
                {PLUS}
              </button>
            )}
            <FolderEye path={f.path} />
          </summary>
          <div className="folder-children">
            <FolderView folder={f} currentPath={currentPath} depth={depth + 1} />
          </div>
        </details>
      ))}
      {notes.map((n) => (
        <NoteLink key={n.path} note={n} current={n.path === currentPath} eye />
      ))}
    </>
  );
}

export function Sidebar(props: {
  /** False while the sidebar is hidden; it moves to the open page when it is shown again. */
  visible: boolean;
  vaultName: string;
  notes: NoteMeta[];
  categories: Category[];
  /** Off in Player view, as on the published site. */
  subfolders: boolean;
  visibility: VisibilityInfo | null;
  onVisibility: (path: string, state: Override | null) => void;
  homePath: string | null;
  currentPath: string | null;
  currentHash: string | null;
  onNew: () => void;
  onRename: (path: string, isFolder: boolean) => void;
  /** Off in Player view. A category made from `type:` passes its type and no folder. */
  onNewIn?: (folder?: string, type?: string) => void;
  /** Off in Player view. */
  onDelete?: (path: string, isFolder: boolean) => void;
  /** Open a note in the side pane. */
  onOpenSide?: (path: string) => void;
  /** Open a note in a floating window. */
  onFloat?: (path: string) => void;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number; path: string; isFolder: boolean } | null>(null);
  const openMenu = useMemo<OpenMenu | null>(
    () =>
      props.onDelete
        ? (e, path, isFolder) => {
            e.preventDefault();
            e.stopPropagation();
            setMenu({ x: Math.min(e.clientX, window.innerWidth - 190), y: Math.min(e.clientY, window.innerHeight - 150), path, isFolder });
          }
        : null,
    [props.onDelete],
  );
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
    };
  }, [menu]);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'world' | 'files'>(() => (localStorage.getItem('wf.tab') as 'world' | 'files') || 'world');
  const tree = useMemo(() => buildTree(props.notes), [props.notes]);
  const visCtx = useMemo<VisibilityCtx | null>(
    () => (props.visibility && props.onNewIn ? { rules: rulesFrom(props.visibility), set: props.onVisibility, rename: props.onRename, newIn: props.onNewIn } : null),
    [props.visibility, props.onVisibility, props.onRename, props.onNewIn],
  );
  const trees = useMemo(() => props.categories.map((c) => categoryTree(c, props.subfolders)), [props.categories, props.subfolders]);
  // The World tab lists categories, not notes, so an open note is shown by its category.
  const noteSlug = useMemo(() => (props.currentPath ? nodeOfNote(trees, props.currentPath)?.slugPath ?? null : null), [trees, props.currentPath]);
  const page = props.currentPath ?? props.currentHash;
  const expanded = useExpanded(noteSlug ?? props.currentHash?.match(/^#\/category\/(.+)$/)?.[1] ?? null, page);

  const switchTab = (t: 'world' | 'files') => {
    setTab(t);
    localStorage.setItem('wf.tab', t);
  };

  const q = query.trim().toLowerCase();
  const results = q
    ? props.notes
        .filter((n) => [n.title, ...n.aliases, ...n.tags, n.type ?? ''].some((s) => s.toLowerCase().includes(q)))
        .sort((a, b) => a.title.localeCompare(b.title))
    : null;

  // Whenever another page opens (or the list comes back into view), open the folders around
  // its entry and scroll to it. Once per page, so you can still scroll and close folders.
  // It runs after every render because the entry may only appear once its parents are open.
  const treeRef = useRef<HTMLDivElement>(null);
  const revealed = useRef('');
  const searching = !!results;
  useEffect(() => {
    const want = props.visible && !searching && page ? `${tab} ${page}` : '';
    if (want === revealed.current) return;
    if (!want) return void (revealed.current = '');
    const box = treeRef.current;
    const row = box?.querySelector<HTMLElement>('.current');
    if (!box || !row) return;
    for (let d = row.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
    const b = box.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
    revealed.current = want;
  });

  const isHere = (href: string) => props.currentHash === href || (!!props.currentPath && href === noteHref(props.currentPath));
  const navLink = (href: string, label: string, count?: number) => (
    <a key={href} href={href} className={`world-link ${isHere(href) ? 'current' : ''}`}>
      <span>{label}</span>
      {count !== undefined && <span className="count">{count}</span>}
    </a>
  );

  return (
    <nav className="sidebar" aria-label="Articles">
      <div className="sidebar-head">
        <a className="vault-name" href={props.homePath ? noteHref(props.homePath) : '#/world'} title={props.vaultName}>
          {props.vaultName}
        </a>
        <button className="primary" onClick={props.onNew}>+ New</button>
      </div>
      <input className="search" type="search" placeholder="Search articles…" value={query} onChange={(e) => setQuery(e.target.value)} />
      {!results && (
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'world'} className={tab === 'world' ? 'active' : ''} onClick={() => switchTab('world')}>World</button>
          <button role="tab" aria-selected={tab === 'files'} className={tab === 'files' ? 'active' : ''} onClick={() => switchTab('files')}>Files</button>
        </div>
      )}
      <RowMenu.Provider value={openMenu}>
      <div className="tree" ref={treeRef}>
        {results ? (
          results.length ? results.map((n) => <NoteLink key={n.path} note={n} current={n.path === props.currentPath} />) : <div className="muted pad">No matches</div>
        ) : tab === 'world' ? (
          <div className="world-nav">
            {props.homePath ? navLink(noteHref(props.homePath), 'Home') : null}
            {navLink('#/world', 'World overview')}
            {navLink('#/timeline', 'Timeline')}
            {navLink('#/sessions', 'Session log')}
            {navLink('#/graph', 'Relationships')}
            {props.subfolders && navLink('#/health', 'Vault health')}
            <div className="nav-heading">Categories</div>
            {trees.map((t) => <CategoryLink key={t.slugPath} node={t} currentHash={props.currentHash} noteSlug={noteSlug} depth={0} open={expanded.open} toggle={expanded.toggle} onNewIn={props.onNewIn} />)}
          </div>
        ) : (
          <Visibility.Provider value={visCtx}>
            <FolderView folder={tree} currentPath={props.currentPath} depth={0} />
          </Visibility.Provider>
        )}
      </div>
      </RowMenu.Provider>
      {menu && (
        <div className="tab-menu" style={{ left: menu.x, top: menu.y }} role="menu" onMouseDown={(e) => e.stopPropagation()}>
          {!menu.isFolder && props.onOpenSide && (
            <button type="button" role="menuitem" onClick={() => (setMenu(null), props.onOpenSide!(menu.path))}>
              Open to the side
            </button>
          )}
          {!menu.isFolder && props.onFloat && (
            <button type="button" role="menuitem" onClick={() => (setMenu(null), props.onFloat!(menu.path))}>
              Open in a floating window
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => (setMenu(null), props.onRename(menu.path, menu.isFolder))}>
            Rename or move…
          </button>
          <button type="button" role="menuitem" className="danger" onClick={() => (setMenu(null), props.onDelete?.(menu.path, menu.isFolder))}>
            Delete…
          </button>
        </div>
      )}
      <div className="legend">
        <span><span className="dot public" /> Published</span>
        <span><span className="dot private" /> Private</span>
        <span><span className="dot gm" /> GM only</span>
      </div>
    </nav>
  );
}
