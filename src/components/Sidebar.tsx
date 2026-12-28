import { createContext, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { folderHref, noteHref } from '../api';
import { categoryTree, nodeOfFolder, nodeOfNote, type Category, type CategoryNode } from '../../shared/layout';
import type { NoteMeta } from '../../shared/types';
import { pins as pinStore, suggestions, togglePin, useShared } from '../table';
import { folderState, rulesFrom, type Override, type VisibilityInfo, type VisibilityRules } from '../../shared/visibility';

/**
 * Which rows of a tree are open: remembered, and opened to show where you are. `target` is
 * the slash-separated path of the entry to show; `page` changes with every page you open.
 */
function useExpanded(storageKey: string, target: string | null, page: string | null) {
  const [open, setOpen] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(storageKey) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const save = (next: Set<string>) => {
    setOpen(next);
    localStorage.setItem(storageKey, JSON.stringify([...next]));
  };
  // Going to a page opens its parents once; you can still close them.
  useEffect(() => {
    if (!target) return;
    const parts = target.split('/');
    const parents = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
    if (!parents.every((p) => open.has(p))) save(new Set([...open, ...parents]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, page]);
  const toggle = (path: string) => {
    const next = new Set(open);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    save(next);
  };
  return { open, toggle };
}

// Eye toggles (player visibility) for folders and notes in the Files tab.
interface VisibilityCtx {
  rules: VisibilityRules;
  set: (path: string, state: Override | null) => void;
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

/** A tree in the sidebar: World's categories, or Files' folders with their notes. */
interface Tree {
  hrefOf: (node: CategoryNode) => string;
  open: Set<string>;
  toggle: (path: string) => void;
  /** The row to highlight, and whether it is the open page itself or only holds it. */
  here: string | null;
  hereIsPage: boolean;
  /** Files: list the notes too, with the eyes and the right-click menu for folders. */
  files: boolean;
  currentPath: string | null;
  onNewIn?: (folder?: string, type?: string) => void;
}

const indent = (depth: number) => ({ paddingLeft: 4 + depth * 14 });

/** One category or folder: the arrow expands or collapses it, the name opens its page. */
function TreeRow({ node, depth, tree }: { node: CategoryNode; depth: number; tree: Tree }) {
  const v = useContext(Visibility);
  const openMenu = useContext(RowMenu);
  const notes = tree.files ? node.notes : [];
  const canOpen = node.children.length + notes.length > 0;
  const expanded = canOpen && tree.open.has(node.slugPath);
  const current = tree.here === node.slugPath;
  const hidden = tree.files && v && node.folder && folderState(node.folder, v.rules).state === 'hidden';
  const { onNewIn } = tree;
  return (
    <div className={hidden ? 'vis-hidden' : undefined}>
      <div
        className={`cat-row ${current ? 'current' : ''}`}
        style={indent(depth)}
        onContextMenu={tree.files && openMenu && node.folder ? (e) => openMenu(e, node.folder!, true) : undefined}
      >
        {canOpen ? (
          <button
            type="button"
            className={`cat-toggle ${expanded ? 'open' : ''}`}
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${node.label}`}
            onClick={() => tree.toggle(node.slugPath)}
          >
            {CHEVRON}
          </button>
        ) : (
          <span className="cat-toggle-spacer" />
        )}
        <a href={tree.hrefOf(node)} className="cat-link" title={hidden ? `${node.label} (hidden from players)` : node.label} aria-current={current ? (tree.hereIsPage ? 'page' : 'true') : undefined}>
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
        {tree.files && node.folder && <FolderEye path={node.folder} />}
      </div>
      {expanded && (
        <div className="cat-children" role="group">
          <TreeRows nodes={node.children} notes={notes} depth={depth + 1} tree={tree} />
        </div>
      )}
    </div>
  );
}

/** Subfolders first, then notes. */
function TreeRows({ nodes, notes, depth, tree }: { nodes: CategoryNode[]; notes: NoteMeta[]; depth: number; tree: Tree }) {
  return (
    <>
      {nodes.map((c) => <TreeRow key={c.slugPath} node={c} depth={depth} tree={tree} />)}
      {notes.map((n) => <NoteRow key={n.path} note={n} depth={depth} current={n.path === tree.currentPath} />)}
    </>
  );
}

/** One note, lined up with the folders around it: its dot sits where a folder has its arrow. */
function NoteRow({ note, current, depth }: { note: NoteMeta; current: boolean; depth: number }) {
  const openMenu = useContext(RowMenu);
  const status = note.gm ? 'gm' : note.publish ? 'public' : 'private';
  const statusLabel = note.gm ? 'GM only' : note.publish ? 'Published' : 'Private';
  return (
    <div className={`cat-row ${current ? 'current' : ''}`} style={indent(depth)} onContextMenu={openMenu ? (e) => openMenu(e, note.path, false) : undefined}>
      <a href={noteHref(note.path)} className="cat-link cat-note" title={note.title} aria-current={current ? 'page' : undefined}>
        <span className="cat-dot"><span className={`dot ${status}`} title={statusLabel} aria-label={statusLabel} /></span>
        <span className="cat-name">{note.title}</span>
      </a>
      <NoteEye note={note} />
    </div>
  );
}

const CHEVRON = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>;

/** Part of the sidebar under a heading that folds it away; `folded` is what still shows then. */
function Group(props: { id: string; title: string; folded?: ReactNode; startFolded?: boolean; children: ReactNode }) {
  const key = `wf.nav.${props.id}`;
  const [open, setOpen] = useState(() => (localStorage.getItem(key) ?? (props.startFolded ? '0' : '1')) !== '0');
  const toggle = () => {
    localStorage.setItem(key, open ? '0' : '1');
    setOpen(!open);
  };
  return (
    <section className="nav-group">
      <button type="button" className={`nav-heading${open ? ' open' : ''}`} aria-expanded={open} onClick={toggle}>
        {props.title}
        {CHEVRON}
      </button>
      {open ? props.children : props.folded}
    </section>
  );
}

export function Sidebar(props: {
  /** False while the sidebar is hidden; it moves to the open page when it is shown again. */
  visible: boolean;
  vaultName: string;
  notes: NoteMeta[];
  /** The vault's folders, for the Files tab. */
  folders: CategoryNode;
  categories: Category[];
  /** Off in Player view, as on the published site. */
  subfolders: boolean;
  visibility: VisibilityInfo | null;
  onVisibility: (path: string, state: Override | null) => void;
  homePath: string | null;
  /** Opened from another device, where some pages can’t be used. */
  remote: boolean;
  currentPath: string | null;
  currentHash: string | null;
  onNew: () => void;
  onRename: (path: string, isFolder: boolean) => void;
  /** Off in Player view. A category made from `type:` passes its type and no folder. */
  onNewIn?: (folder?: string, type?: string) => void;
  /** Off in Player view. */
  onDuplicate?: (path: string) => void;
  onDelete?: (path: string, isFolder: boolean) => void;
  /** The notes opened last. */
  recent: string[];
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
            setMenu({ x: Math.min(e.clientX, window.innerWidth - 190), y: Math.min(e.clientY, window.innerHeight - 190), path, isFolder });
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
  const visCtx = useMemo<VisibilityCtx | null>(
    () => (props.visibility && props.onNewIn ? { rules: rulesFrom(props.visibility), set: props.onVisibility } : null),
    [props.visibility, props.onVisibility, props.onNewIn],
  );
  const trees = useMemo(() => props.categories.map((c) => categoryTree(c, props.subfolders)), [props.categories, props.subfolders]);
  // Where you are, in each tree. World lists categories, not notes, so an open note is shown by
  // its category; a folder's page and a category's page show each other's row where they match.
  const { currentPath, currentHash, folders } = props;
  const here = useMemo(() => {
    const route = /^#\/(category|folder)\/(.+)$/.exec(currentHash ?? '');
    const at = route ? decodeURIComponent(route[2]) : null;
    if (currentPath) return { world: nodeOfNote(trees, currentPath)?.slugPath ?? null, files: null, page: null };
    if (!route || !at) return { world: null, files: null, page: null };
    if (route[1] === 'folder') return { world: nodeOfFolder(trees, at)?.slugPath ?? null, files: nodeOfFolder([folders], at)?.slugPath ?? null, page: 'files' };
    const find = (nodes: CategoryNode[]): CategoryNode | null => nodes.reduce<CategoryNode | null>((hit, n) => hit ?? (n.slugPath === at ? n : find(n.children)), null);
    return { world: at, files: find(trees)?.folder ?? null, page: 'world' };
  }, [trees, folders, currentPath, currentHash]);
  const page = currentPath ?? currentHash;
  const world = useExpanded('wf.openCategories', here.world, page);
  const files = useExpanded('wf.openFolders', currentPath ?? here.files, page);
  const isFiles = tab === 'files';
  const tree: Tree = {
    hrefOf: isFiles ? (n) => folderHref(n.slugPath) : (n) => `#/category/${n.slugPath}`,
    open: isFiles ? files.open : world.open,
    toggle: isFiles ? files.toggle : world.toggle,
    here: isFiles ? here.files : here.world,
    hereIsPage: here.page === tab,
    files: isFiles,
    currentPath,
    onNewIn: props.onNewIn,
  };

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
    const b = box.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
    revealed.current = want;
  });

  const isHere = (href: string) => props.currentHash === href || !!props.currentHash?.startsWith(`${href}/`) || (!!props.currentPath && href === noteHref(props.currentPath));
  const navLinks = (links: [href: string, label: string][]) =>
    links.map(([href, label]) => (
      <a key={href} href={href} className={`world-link ${isHere(href) ? 'current' : ''}`} aria-current={isHere(href) ? 'page' : undefined}>
        {label}
      </a>
    ));
  /** Folded, a group still shows the page you are on. */
  const navGroup = (id: string, title: string, links: [href: string, label: string][]) => (
    <Group id={id} title={title} startFolded={id === 'world'} folded={navLinks(links.filter(([href]) => isHere(href)))}>{navLinks(links)}</Group>
  );

  const byPath = useMemo(() => new Map(props.notes.map((n) => [n.path, n])), [props.notes]);
  const { paths: pinned } = useShared(pinStore);
  const gm = props.subfolders;
  const pinRows = gm
    ? pinned.flatMap((p) => {
        const note = byPath.get(p);
        if (note) return [<NoteRow key={p} note={note} depth={0} current={p === currentPath} />];
        if (!nodeOfFolder([folders], p)) return [];
        return [
          <div key={p} className={`cat-row${here.files === p ? ' current' : ''}`} style={indent(0)} onContextMenu={openMenu ? (e) => openMenu(e, p, true) : undefined}>
            <a href={folderHref(p)} className="cat-link cat-note" title={p}>
              <span className="cat-dot"><svg className="pin-folder" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h5l2 2.5h8A1.5 1.5 0 0 1 21 9v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" /></svg></span>
              <span className="cat-name">{p.slice(p.lastIndexOf('/') + 1)}</span>
            </a>
          </div>,
        ];
      })
    : [];
  const newIdeas = useShared(suggestions).list.filter((s) => s.state === 'new').length;
  const recentNotes = gm ? props.recent.map((p) => byPath.get(p)).filter((n): n is NoteMeta => !!n && !pinned.includes(n.path)).slice(0, 4) : [];

  return (
    <nav className="sidebar" aria-label="Articles">
      <div className="sidebar-head">
        <a className="vault-name" href={props.homePath ? noteHref(props.homePath) : '#/world'} title={props.vaultName}>
          {props.vaultName}
        </a>
        <button className="primary" onClick={props.onNew}>+ New</button>
      </div>
      <input className="search" type="search" placeholder="Search articles…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <RowMenu.Provider value={openMenu}>
      <Visibility.Provider value={visCtx}>
      {!results && (
          <div className="world-nav">
            {pinRows.length > 0 && <Group id="pinned" title="Pinned">{pinRows}</Group>}
            {gm && navGroup('run', 'Run the game', [
              ['#/session', 'Run session'],
              ['#/campaign', 'Campaign'],
              ['#/planner', 'Planner'],
              ['#/fight', 'Fights'],
              ['#/rules', 'Rules'],
              ['#/quests', 'Quests'],
              ['#/factions', 'What’s going on'],
              ['#/boards', 'Whiteboards'],
              ['#/guests', newIdeas ? `Let others in (${newIdeas} new)` : 'Let others in'],
            ])}
            {gm && navGroup('lore', 'People and places', [
              ['#/make/person', 'People'],
              ['#/make/place', 'Places'],
              ['#/make/culture', 'Cultures'],
              ['#/make/religion', 'Religions'],
              ['#/make/species', 'Species'],
              ['#/make/language', 'Languages'],
              ['#/names', 'Names'],
              ['#/guide', 'What’s missing'],
            ])}
            {gm && navGroup('make', 'Make', [
              ['#/make/session', 'Session prep'],
              ['#/make/path', 'Heroic paths'],
              ['#/make/item', 'Items'],
              ['#/make/quest', 'Quest builder'],
              ['#/make/creature', 'Monsters'],
              ['#/make/encounter', 'Encounters'],
              ['#/make/handout', 'Handouts'],
              ['#/make/table', 'Tables'],
              ['#/arms', 'Coats of arms'],
            ])}
            {navGroup('world', 'World', [
              ...(props.homePath ? [[noteHref(props.homePath), 'Home'] as [string, string]] : []),
              ['#/world', 'World overview'],
              ...(gm ? [['#/calendar', 'Calendar'] as [string, string]] : []),
              ['#/timeline', 'Timeline'],
              ['#/sessions', 'Session log'],
              ['#/graph', 'Relationships'],
              ['#/families', 'Family trees'],
              ...(gm ? ([['#/publish', 'Publish'], ['#/health', 'Vault health'], ['#/replace', 'Find and replace'], ['#/foundry', 'From Foundry'], ['#/backups', 'Backups']] as [string, string][]).filter(([to]) => !props.remote || to === '#/health') : []),
            ])}
            {recentNotes.length > 0 && (
              <Group id="recent" title="Recent">
                {recentNotes.map((n) => <NoteRow key={n.path} note={n} depth={0} current={n.path === currentPath} />)}
              </Group>
            )}
          </div>
      )}
      {!results && (
        <div className="tabs" role="tablist" aria-label="Browse by">
          <button role="tab" aria-selected={tab === 'world'} className={tab === 'world' ? 'active' : ''} onClick={() => switchTab('world')} title="Articles by category">Categories</button>
          <button role="tab" aria-selected={tab === 'files'} className={tab === 'files' ? 'active' : ''} onClick={() => switchTab('files')} title="Every folder and note in the vault">Files</button>
        </div>
      )}
      <div className="tree" ref={treeRef}>
        {results ? (
          results.length ? results.map((n) => <NoteRow key={n.path} note={n} depth={0} current={n.path === currentPath} />) : <div className="muted pad">No matches</div>
        ) : (
          <TreeRows key={tab} nodes={isFiles ? folders.children : trees} notes={isFiles ? folders.notes : []} depth={0} tree={tree} />
        )}
      </div>
      </Visibility.Provider>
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
          <button type="button" role="menuitem" onClick={() => (setMenu(null), togglePin(menu.path))}>
            {pinned.includes(menu.path) ? 'Unpin' : 'Pin to the top'}
          </button>
          <button type="button" role="menuitem" onClick={() => (setMenu(null), props.onRename(menu.path, menu.isFolder))}>
            Rename or move…
          </button>
          {!menu.isFolder && props.onDuplicate && (
            <button type="button" role="menuitem" onClick={() => (setMenu(null), props.onDuplicate!(menu.path))}>
              Duplicate
            </button>
          )}
          <button type="button" role="menuitem" className="danger" onClick={() => (setMenu(null), props.onDelete?.(menu.path, menu.isFolder))}>
            Delete…
          </button>
        </div>
      )}
      <div className="legend">
        <span><span className="dot public" /> Published</span>
        <span><span className="dot private" /> Private</span>
        <span><span className="dot gm" /> GM only</span>
        {isFiles && !results && visCtx && <span title="Nothing in these folders is published. The eye beside a folder changes it."><s>Folder</s> Hidden from players</span>}
      </div>
    </nav>
  );
}
