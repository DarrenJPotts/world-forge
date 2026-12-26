import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, boardHref, newHref, folderHref, handoutHref, noteHref } from './api';
import { createResolver } from '../shared/resolver';
import type { RenderEnv } from '../shared/markdown';
import { allCategoryNodes, categorize, findCategoryCover, findCategoryNode, folderTree, nodeOfFolder, renderCategoryPage, renderHomePage, renderRelationsPage, renderSessionsPage, renderTimelinePage, timelineData, type CategoryNode, type PageContext } from '../shared/layout';
import { relationIndex } from '../shared/relations';
import { calendarNote } from '../shared/calendar';
import { sessionList } from '../shared/sessions';
import { samePlayer } from '../shared/markdown';
import { addPin, movePin, plain, type MapPin } from '../shared/maps';
import { initPreviews, setPreviewSource } from '../shared/interactive';
import { categoryOf } from '../shared/types';
import { setFrontmatterField } from '../shared/frontmatter';
import { ImagePicker } from './components/ImagePicker';
import type { DesktopStatus, NoteMeta, VaultIndex, VaultInfo } from '../shared/types';
import { Sidebar } from './components/Sidebar';
import { Editor } from './components/Editor';
import { BoardsPage } from './components/BoardsPage';
import { Whiteboard } from './components/Whiteboard';
import { boardName } from '../shared/canvas';
import { CalendarPage } from './components/CalendarPage';
import { SessionPage } from './components/SessionPage';
import { DetailsForm } from './components/DetailsForm';
import { Preview, PagePane } from './components/Preview';
import { LinksPanel } from './components/LinksPanel';
import { NewNoteDialog } from './components/NewNoteDialog';
import { QuickSwitcher } from './components/QuickSwitcher';
import { AssistantPanel } from './components/AssistantPanel';
import { RenameDialog } from './components/RenameDialog';
import { DeleteDialog } from './components/DeleteDialog';
import { HealthPage } from './components/HealthPage';
import { HandoutShow } from './components/Handout';
import { ExportDialog } from './components/ExportDialog';
import { itemOf, type ExportItem } from './journalExport';
import { CampaignPage } from './components/CampaignPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FightPage } from './components/FightPage';
import { PlannerPage } from './components/PlannerPage';
import { QuestsPage } from './components/QuestsPage';
import { pins as pinStore, togglePin as togglePinned, useShared } from './table';
import { planRename } from '../shared/rename';
import { syncScroll } from './components/scrollSync';
import type { LiveLookups } from './components/livePreview';
import type { EditorView } from '@codemirror/view';
import { TabBar } from './components/TabBar';
import { NO_TABS, closeOthers, closeTab, cycle, loadTabs, moveTab, navigate, openInNewTab, pruneMissing, restore, samePage, saveTabs, type Tab, type Tabs } from './components/tabs';

type Mode = 'edit' | 'split' | 'read';

/**
 * Side by side: the side pane is this same app in a frame (/?pane=side#...), with its own tabs
 * and editor, and no sidebar or right-hand panel. The panes talk with postMessage.
 */
const PAGE_PARAMS = new URLSearchParams(window.location.search);
const SIDE = PAGE_PARAMS.get('pane') === 'side';
/**
 * A floating window (desktop app: Window → Open Page in Floating Window, or a tab's menu): one
 * page with its own tabs, no sidebar or panels, which can stay on top of other programs.
 * WIN is its window's id, for the pin button.
 */
const FLOAT = PAGE_PARAMS.get('pane') === 'float';
const WIN = Number(PAGE_PARAMS.get('win')) || 0;
/** Either: the app without its sidebar and right-hand panel. */
const EMBED = SIDE || FLOAT;
const PANE_MSG = 'wf-pane';
type PaneMessage = { type: typeof PANE_MSG; open?: string; close?: boolean; closeHash?: string };
/** Tabs dragged between panes carry their page's address under their pane's own type. */
const TAB_DRAG = FLOAT ? 'application/x-worldforge-tab-float' : SIDE ? 'application/x-worldforge-tab-side' : 'application/x-worldforge-tab-main';
const FOREIGN_TAB = FLOAT ? 'application/x-worldforge-tab-none' : SIDE ? 'application/x-worldforge-tab-main' : 'application/x-worldforge-tab-side';
interface Doc {
  path: string;
  text: string;
  saved: string;
}

/** The game master's pages for running the campaign. Players never see them. */
const noteHrefOf = (n: NoteMeta | null) => (n ? noteHref(n.path) : null);
const TOOLS = { session: 'Run session', campaign: 'Campaign', planner: 'Planner', fight: 'Fights', quests: 'Quests', calendar: 'Calendar', boards: 'Whiteboards' } as const;
type Tool = keyof typeof TOOLS;

type Route =
  | { kind: 'tool'; tool: Tool }
  | { kind: 'note'; path: string }
  | { kind: 'new'; title: string }
  | { kind: 'category'; slug: string }
  | { kind: 'folder'; path: string }
  | { kind: 'handout'; path: string }
  | { kind: 'board'; path: string }
  | { kind: 'timeline' }
  | { kind: 'world' }
  | { kind: 'health'; tab?: string }
  | { kind: 'graph' }
  | { kind: 'sessions' }
  | null;

function parseHash(h = window.location.hash): Route {
  if (h.startsWith('#/note/')) return { kind: 'note', path: decodeURIComponent(h.slice(7)) };
  if (h.startsWith('#/new/')) return { kind: 'new', title: decodeURIComponent(h.slice(6)) };
  if (h.startsWith('#/category/')) return { kind: 'category', slug: decodeURIComponent(h.slice(11)) };
  if (h.startsWith('#/folder/')) return { kind: 'folder', path: decodeURIComponent(h.slice(9)) };
  if (h.startsWith('#/handout/')) return { kind: 'handout', path: decodeURIComponent(h.slice(10)) };
  if (h.startsWith('#/board/')) return { kind: 'board', path: decodeURIComponent(h.slice(8)) };
  const tool = h.slice(2);
  if (h.startsWith('#/') && Object.hasOwn(TOOLS, tool)) return { kind: 'tool', tool: tool as Tool };
  if (h === '#/timeline') return { kind: 'timeline' };
  if (h === '#/world') return { kind: 'world' };
  if (h === '#/health' || h.startsWith('#/health/')) return { kind: 'health', tab: h.slice(9) || undefined };
  if (h === '#/graph') return { kind: 'graph' };
  if (h === '#/sessions') return { kind: 'sessions' };
  return null;
}

type View = { kind: 'note' } | { kind: 'tool'; tool: Tool } | { kind: 'category'; slug: string } | { kind: 'folder'; path: string } | { kind: 'handout'; path: string } | { kind: 'board'; path: string } | { kind: 'timeline' } | { kind: 'world' } | { kind: 'health'; tab?: string } | { kind: 'graph' } | { kind: 'sessions' };

function findHome(notes: NoteMeta[]): NoteMeta | undefined {
  const rootNotes = notes.filter((n) => !n.path.includes('/'));
  return (
    notes.find((n) => n.home) ??
    rootNotes.find((n) => /\bhome\b/i.test(n.title)) ??
    rootNotes.find((n) => /\b(index|readme)\b/i.test(n.title))
  );
}

/** A window with one side panel filled in, for the panel toggles. */
function PanelIcon({ side }: { side: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3">
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
      <line x1={side === 'left' ? 6 : 10} y1="2.5" x2={side === 'left' ? 6 : 10} y2="13.5" />
      <rect x={side === 'left' ? 1.5 : 10} y="2.5" width="4.5" height="11" fill="currentColor" opacity="0.35" stroke="none" />
    </svg>
  );
}

export default function App() {
  const [info, setInfo] = useState<VaultInfo | null>(null);
  const [index, setIndex] = useState<VaultIndex | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [view, setView] = useState<View>({ kind: 'note' });
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(() => (FLOAT ? 'read' : (localStorage.getItem('wf.mode') as Mode) || 'split'));
  // In Split view the editor and the preview scroll together.
  const [editorView, setEditorView] = useState<EditorView | null>(null);
  useEffect(() => {
    if (mode !== 'split' || !editorView) return;
    return syncScroll(editorView, () => editorView.dom.closest('.workspace')?.querySelector<HTMLElement>('.preview-pane') ?? null);
  }, [mode, editorView]);
  const [playerView, setPlayerView] = useState(false);
  // In player view: one player's edition (their shared secrets and revealed notes), or everyone's.
  const [viewAs, setViewAs] = useState<string | null>(null);
  const [switcher, setSwitcher] = useState(false);
  const [exporting, setExporting] = useState<{ name: string; items: ExportItem[] } | null>(null);
  const [newNote, setNewNote] = useState<{ title: string; folder?: string; kind?: 'note' | 'folder'; type?: string; handoutText?: string } | null>(null);
  const [renaming, setRenaming] = useState<{ path: string; isFolder: boolean } | null>(null);
  const [deleting, setDeleting] = useState<{ path: string; isFolder: boolean } | null>(null);
  // The last delete, for its Undo button.
  const [trashed, setTrashed] = useState<{ path: string; trashed: string; isFolder: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The desktop app's quick updates: a newer build waiting for a restart.
  const [desktop, setDesktop] = useState<DesktopStatus | null>(null);
  const [updateHidden, setUpdateHidden] = useState(0);
  const [restarting, setRestarting] = useState(false);
  const [healthKey, setHealthKey] = useState(0);
  const [assistant, setAssistant] = useState(() => localStorage.getItem('wf.assistant.open') === '1');
  // The side panels can be collapsed (Ctrl+\\ for the sidebar, Ctrl+Shift+\\ for the links panel).
  const [sidebarOpen, setSidebarOpen] = useState(() => localStorage.getItem('wf.sidebar') !== '0');
  const [linksOpen, setLinksOpen] = useState(() => localStorage.getItem('wf.links') !== '0');
  const [assistantFocus, setAssistantFocus] = useState(0);
  const [selection, setSelection] = useState('');
  // Open tabs: each remembers a page by its address; the address bar shows the active one.
  const [tabs, setTabs] = useState<Tabs>(NO_TABS);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const tabsLoaded = useRef(false);
  const closedTabs = useRef<string[]>([]);
  const [switcherNewTab, setSwitcherNewTab] = useState(false);
  const docRef = useRef<Doc | null>(null);
  docRef.current = doc;

  useEffect(() => void (EMBED || localStorage.setItem('wf.mode', mode)), [mode]);
  useEffect(() => void (EMBED || localStorage.setItem('wf.assistant.open', assistant ? '1' : '0')), [assistant]);
  useEffect(() => void (EMBED || localStorage.setItem('wf.sidebar', sidebarOpen ? '1' : '0')), [sidebarOpen]);
  useEffect(() => void (EMBED || localStorage.setItem('wf.links', linksOpen ? '1' : '0')), [linksOpen]);
  useEffect(() => setSelection(''), [doc?.path]);

  // The text this window last sent for each note, so its own saves aren't taken for outside changes.
  const lastSent = useRef(new Map<string, string>());

  const refreshIndex = useCallback(async () => {
    try {
      setIndex(await api.index());
    } catch (e) {
      setError(`Could not load the vault: ${(e as Error).message}`);
    }
  }, []);

  useEffect(() => {
    api.info().then(setInfo, (e) => setError(`Could not reach the Worldforge server: ${(e as Error).message}`));
    refreshIndex();
  }, [refreshIndex]);

  const save = useCallback(
    async (path: string, text: string) => {
      try {
        lastSent.current.set(path.toLowerCase(), text);
        await api.save(path, text);
        setDoc((d) => (d && d.path === path ? { ...d, saved: text } : d));
        refreshIndex();
      } catch (e) {
        setError(`Save failed: ${(e as Error).message}`);
      }
    },
    [refreshIndex],
  );

  const flush = useCallback(async () => {
    const d = docRef.current;
    if (d && d.text !== d.saved) await save(d.path, d.text);
  }, [save]);

  const openPath = useCallback(
    async (path: string) => {
      await flush();
      try {
        const text = await api.read(path);
        setDoc({ path, text, saved: text });
        setView({ kind: 'note' });
        setError(null);
      } catch (e) {
        setError(`Could not open ${path}: ${(e as Error).message}`);
      }
    },
    [flush],
  );

  // Files changed outside Worldforge (Obsidian, git, a sync tool, another window): refresh the
  // index, and the open note unless it has unsaved typing. Our own saves come back here too;
  // they read the same text as already saved, so nothing changes.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const changed = new Set<string>();
    let all = false;
    const apply = async () => {
      timer = null;
      const paths = [...changed];
      const everything = all;
      changed.clear();
      all = false;
      refreshIndex();
      const d = docRef.current;
      if (!d || (!everything && !paths.some((p) => p.toLowerCase() === d.path.toLowerCase()))) return;
      let text: string;
      try {
        text = await api.read(d.path);
      } catch {
        return; // Deleted or renamed: the index refresh shows that.
      }
      const cur = docRef.current;
      if (!cur || cur.path !== d.path || text === cur.saved || text === lastSent.current.get(cur.path.toLowerCase())) return;
      if (cur.text !== cur.saved) {
        setNotice('This note was changed outside Worldforge while you had unsaved typing in it. Your version is still in the editor; saving it will replace the other change.');
        return;
      }
      setDoc((c) => (c && c.path === d.path && c.text === c.saved ? { path: d.path, text, saved: text } : c));
    };
    const queue = (paths: string[] | null) => {
      if (!paths || !paths.length) all = true;
      else paths.forEach((p) => changed.add(p));
      if (timer) clearTimeout(timer);
      timer = setTimeout(apply, 150);
    };
    const es = new EventSource('/api/events');
    let lost = false;
    es.onmessage = (e) => {
      try {
        const paths = (JSON.parse(e.data) as { paths?: string[] }).paths ?? null;
        queue(paths);
        window.dispatchEvent(new CustomEvent('wf-files', { detail: paths }));
      } catch {
        queue(null);
      }
    };
    es.addEventListener('table', (e) => window.dispatchEvent(new CustomEvent('wf-table', { detail: JSON.parse((e as MessageEvent<string>).data) })));
    es.onerror = () => {
      lost = true;
    };
    // After a dropped connection (the server restarted, the laptop slept) catch up on what was missed.
    es.onopen = () => {
      if (lost) {
        queue(null);
        window.dispatchEvent(new CustomEvent('wf-table', { detail: null }));
      }
      lost = false;
    };
    return () => {
      es.close();
      if (timer) clearTimeout(timer);
    };
  }, [refreshIndex]);

  // The assistant changed a file: reload the index, and the open note unless it has unsaved typing.
  const onAssistantChanged = useCallback(
    async (path: string) => {
      refreshIndex();
      const d = docRef.current;
      if (!d || d.path.toLowerCase() !== path.toLowerCase()) return;
      if (d.text !== d.saved) {
        setNotice('The assistant changed this note while you had unsaved typing in it. Your version is still in the editor; saving it will undo the assistant’s change.');
        return;
      }
      try {
        const text = await api.read(d.path);
        setDoc((cur) => (cur && cur.path === d.path && cur.text === cur.saved ? { path: d.path, text, saved: text } : cur));
      } catch {
        // It may have been deleted or renamed; the index refresh shows that.
      }
    },
    [refreshIndex],
  );

  // Hash routing: #/note/<path>, #/new/<title>, #/category/<slug>, #/folder/<path>, #/timeline, #/world
  useEffect(() => {
    let lastHash = '';
    const onHash = () => {
      const r = parseHash();
      if (r?.kind === 'new') {
        setNewNote({ title: r.title });
        history.replaceState(null, '', lastHash || window.location.pathname + window.location.search);
        return;
      }
      lastHash = window.location.hash;
      if (r) setTabs((t) => navigate(t, window.location.hash));
      if (r?.kind === 'note') openPath(r.path);
      else if (r?.kind === 'category') flush().then(() => setView({ kind: 'category', slug: r.slug }));
      else if (r?.kind === 'folder') flush().then(() => setView({ kind: 'folder', path: r.path }));
      else if (r?.kind === 'handout') flush().then(() => setView({ kind: 'handout', path: r.path }));
      else if (r?.kind === 'board') flush().then(() => setView({ kind: 'board', path: r.path }));
      else if (r?.kind === 'tool') flush().then(() => setView({ kind: 'tool', tool: r.tool }));
      else if (r?.kind === 'timeline') flush().then(() => setView({ kind: 'timeline' }));
      else if (r?.kind === 'world') flush().then(() => setView({ kind: 'world' }));
      else if (r?.kind === 'health') flush().then(() => setView({ kind: 'health', tab: r.tab }));
      else if (r?.kind === 'graph') flush().then(() => setView({ kind: 'graph' }));
      else if (r?.kind === 'sessions') flush().then(() => setView({ kind: 'sessions' }));
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [openPath, flush]);

  // The notes opened last, for the sidebar. One already in the short list keeps its place, so the list holds still while you click in it.
  const recentKey = info ? `wf.recent:${info.root}` : null;
  const [recentPaths, setRecentPaths] = useState<string[]>([]);
  useEffect(() => {
    if (!recentKey) return;
    try {
      setRecentPaths(JSON.parse(localStorage.getItem(recentKey) ?? '[]') as string[]);
    } catch {
      // start afresh
    }
  }, [recentKey]);
  useEffect(() => {
    if (!recentKey || !doc?.path) return;
    const path = doc.path;
    setRecentPaths((list) => {
      if (list.slice(0, 5).includes(path)) return list;
      const next = [path, ...list.filter((p) => p !== path)].slice(0, 12);
      localStorage.setItem(recentKey, JSON.stringify(next));
      return next;
    });
  }, [recentKey, doc?.path]);
  const pinnedNotes = useShared(pinStore).paths;

  // With nothing in the URL, open the vault's home note (or the world overview).
  useEffect(() => {
    if (!index || docRef.current || parseHash()) return;
    const home = findHome(index.notes);
    window.location.hash = home ? noteHref(home.path) : '#/world';
  }, [index]);

  // Autosave shortly after typing stops.
  useEffect(() => {
    if (!doc || doc.text === doc.saved) return;
    const t = setTimeout(() => save(doc.path, doc.text), 800);
    return () => clearTimeout(t);
  }, [doc, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The editor uses Ctrl+K on a selection to make a link; it marks the key as handled.
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'o')) {
        e.preventDefault();
        setSwitcher((v) => !v);
        return;
      }
      // By key as well as position: on some keyboard layouts the backslash is not on the Backslash key.
      if (!EMBED && (e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'Backslash' || e.key === '\\' || e.key === '|')) {
        e.preventDefault();
        if (e.shiftKey) setLinksOpen((v) => !v);
        else setSidebarOpen((v) => !v);
        return;
      }
      if (!EMBED && (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setAssistant(true);
        setAssistantFocus((k) => k + 1);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        flush();
      }
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      const d = docRef.current;
      if (d && d.text !== d.saved) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [flush]);

  // In the desktop app, notice a quick update (npm run desktop:update): the app pings the page
  // when one is staged, and the page also checks when it gets focus and once a minute.
  useEffect(() => {
    // The main window shows updates; the others only need to know they are in the desktop app.
    if (EMBED) return void api.desktop().then(setDesktop);
    const check = () => void api.desktop().then(setDesktop);
    check();
    const timer = setInterval(check, 60_000);
    window.addEventListener('wf-update', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('wf-update', check);
      window.removeEventListener('focus', check);
    };
  }, []);

  const restartForUpdate = useCallback(async () => {
    setRestarting(true);
    try {
      await flush();
      await (sideFrame.current?.contentWindow as (Window & { __wfFlush?: () => Promise<void> }) | null | undefined)?.__wfFlush?.();
      await api.restart();
    } catch (e) {
      setRestarting(false);
      setError(`Could not restart: ${(e as Error).message}`);
    }
  }, [flush]);

  const resolver = useMemo(() => (index ? createResolver(index.notes, index.files) : null), [index]);
  const meta = index?.notes.find((n) => n.path === doc?.path) ?? null;
  const templatesPrefix = (info?.templatesFolder ?? '_templates').toLowerCase() + '/';

  // In player view, everything behaves as on the published site.
  const isVisible = useCallback(
    (n: NoteMeta | undefined) =>
      !!n &&
      (!playerView ||
        ((n.publish || (!!viewAs && !!n.revealTo?.some((p) => samePlayer(p, viewAs)))) && !n.gm && !n.drawing && !n.path.toLowerCase().startsWith(templatesPrefix))),
    [playerView, viewAs, templatesPrefix],
  );
  const players = useMemo(() => {
    const names = new Map<string, string>();
    for (const p of [...(info?.players ?? []), ...(index?.notes ?? []).flatMap((n) => n.forPlayers ?? [])]) {
      if (!names.has(p.toLowerCase())) names.set(p.toLowerCase(), p);
    }
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  }, [info, index]);

  const ctx = useMemo<PageContext | null>(() => {
    if (!resolver || !index) return null;
    const byPath = new Map(index.notes.map((n) => [n.path, n]));
    const env: RenderEnv = {
      resolveNote: (target) => {
        const p = resolver.note(target);
        if (p) return isVisible(byPath.get(p)) ? { href: noteHref(p), title: byPath.get(p)?.title ?? p } : null;
        const board = playerView || !/\.canvas$/i.test(target) ? null : resolver.file(target);
        if (board) return { href: boardHref(board), title: boardName(board) };
        // A link to a folder opens its page. The player site has no folder pages.
        const folder = playerView || resolver.file(target) ? null : resolver.folder(target);
        return folder ? { href: folderHref(folder), title: folder.slice(folder.lastIndexOf('/') + 1) } : null;
      },
      resolveFile: (target) => {
        const p = resolver.file(target);
        return p && !(playerView && /\.canvas$/i.test(p)) ? api.fileUrl(p) : null;
      },
      missingHref: playerView ? undefined : (target) => newHref(target),
      toggleTasks: !playerView,
      sourceLines: true,
    };
    const home = findHome(index.notes);
    return {
      env,
      worldTitle: info?.name ?? 'World',
      homeHref: home ? noteHref(home.path) : '#/world',
      timelineHref: '#/timeline',
      notes: index.notes.filter(isVisible),
      calendarHref: playerView ? noteHrefOf(calendarNote(index.notes.filter(isVisible))) : '#/calendar',
      graphHref: '#/graph',
      sessionsHref: '#/sessions',
      viewer: playerView ? viewAs : null,
      relations: relationIndex(index.notes, { player: playerView, visible: (p) => isVisible(byPath.get(p)) }),
      categoryHref: (slug) => `#/category/${slug}`,
      noteHref: (p) => (isVisible(byPath.get(p)) ? noteHref(p) : null),
      fileUrl: (target) => (target ? env.resolveFile(target) : null),
      lookup: (target) => {
        const p = resolver.note(target);
        const n = p ? byPath.get(p) : undefined;
        return n && isVisible(n) ? n : null;
      },
      // Player view matches the published site, which hides subfolder names.
      subfolders: !playerView,
      categoryImage: (slugPath, folder) => {
        const p = findCategoryCover(slugPath, folder, { chosen: index.categoryImages, files: index.files, notes: index.notes, visible: (n) => isVisible(n) });
        return p ? api.fileUrl(p) : null;
      },
    };
  }, [resolver, index, isVisible, playerView, viewAs, info]);
  // Live preview in the editor finds links and images the same way the preview does.
  const liveLookups = useMemo<LiveLookups>(
    () => ({
      note: (target) => ctx?.env.resolveNote(target) ?? null,
      missing: (target) => newHref(target),
      file: (target) => ctx?.env.resolveFile(target) ?? null,
    }),
    [ctx],
  );

  // Hover previews for links in the Read view (same cards as the published site).
  useEffect(() => {
    if (!index || !ctx) return;
    const byPath = new Map(index.notes.map((n) => [n.path, n]));
    setPreviewSource((href) => {
      if (!href.startsWith('#/note/')) return null;
      const n = byPath.get(decodeURIComponent(href.slice(7)));
      if (!n || !isVisible(n)) return null;
      const s = n.summary ? plain(n.summary) : n.excerpt;
      const i = ctx.fileUrl(n.image ?? n.banner);
      return { t: n.title, k: categoryOf(n).kind, ...(s ? { s } : {}), ...(i ? { i } : {}) };
    });
    initPreviews();
  }, [index, ctx, isVisible]);

  const visibleNotes = useMemo(
    () => (index?.notes ?? []).filter((n) => isVisible(n) && !n.drawing && !n.path.toLowerCase().startsWith(templatesPrefix)),
    [index, isVisible, templatesPrefix],
  );
  const homeMeta = index ? findHome(index.notes) : undefined;
  const categories = useMemo(() => categorize(visibleNotes.filter((n) => n !== homeMeta)), [visibleNotes, homeMeta]);

  const mentions = useMemo(() => {
    if (!meta) return [];
    return visibleNotes.filter((n) => n !== homeMeta && (playerView ? n.publicLinks : n.links).includes(meta.path));
  }, [meta, visibleNotes, playerView, homeMeta]);

  const recent = useMemo(() => [...visibleNotes].filter((n) => n !== homeMeta).sort((a, b) => b.mtime - a.mtime).slice(0, 8), [visibleNotes, homeMeta]);
  const homeData = useMemo(() => ({ categories, recent }), [categories, recent]);

  // The Files tab's tree, and each folder's own page.
  const folders = useMemo(() => folderTree(playerView ? visibleNotes : index?.notes ?? []), [index, playerView, visibleNotes]);
  const categoryNodes = useMemo(() => allCategoryNodes(categories), [categories]);
  // The category or folder in view.
  const categoryNode = useMemo(() => {
    if (view.kind === 'folder') return nodeOfFolder([folders], view.path);
    return view.kind === 'category' && ctx ? findCategoryNode(categories, view.slug, ctx.subfolders) : null;
  }, [view, categories, ctx, folders]);
  // Folder pages share their cover with the category page for the same folder.
  const coverSlug = useCallback((node: { slugPath: string; folder: string | null }) => {
    if (node.slugPath !== node.folder) return node.slugPath;
    return categoryNodes.find((c) => c.folder === node.folder)?.slugPath ?? null;
  }, [categoryNodes]);
  // ---- Tabs ----
  // Bring back last time's tabs for this vault once it's known, keeping the page now in view.
  useEffect(() => {
    if (!info || tabsLoaded.current) return;
    tabsLoaded.current = true;
    // Read now: the save below runs in this same pass, before the restored tabs are set.
    const saved = FLOAT ? NO_TABS : loadTabs(info.root + (SIDE ? '#side' : ''));
    setTabs((cur) => restore(saved, cur));
  }, [info]);
  useEffect(() => {
    if (info && tabsLoaded.current && !FLOAT) saveTabs(info.root + (SIDE ? '#side' : ''), tabs);
  }, [info, tabs]);
  // Tabs for notes that were deleted or renamed away go.
  useEffect(() => {
    if (!index) return;
    const paths = new Set(index.notes.map((n) => n.path.toLowerCase()));
    const dirs = new Set([...paths].flatMap((p) => p.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))));
    setTabs((t) => pruneMissing(t, (p, isFolder) => (isFolder ? dirs : paths).has(p.toLowerCase())));
  }, [index]);

  const showHash = (hash: string) => {
    if (!samePage(window.location.hash, hash)) window.location.hash = hash;
  };
  const homeHash = useCallback(() => (homeMeta ? noteHref(homeMeta.path) : '#/world'), [homeMeta]);
  // ---- Side by side ----
  const sideFrame = useRef<HTMLIFrameElement>(null);
  const panesRef = useRef<HTMLDivElement>(null);
  // The side pane's first page (its frame's address), or null when there is no side pane.
  const [side, setSide] = useState<string | null>(null);
  const [sideWidth, setSideWidth] = useState(() => Number(localStorage.getItem('wf.sideWidth')) || 0);
  // Open the side pane again if it was open last time, on the page it showed.
  const sideRestored = useRef(false);
  useEffect(() => {
    if (EMBED || !info || sideRestored.current) return;
    sideRestored.current = true;
    if (localStorage.getItem(`wf.side:${info.root}`) !== '1') return;
    const saved = loadTabs(info.root + '#side');
    const shown = saved.tabs.find((t) => t.id === saved.active) ?? saved.tabs[0];
    if (shown) setSide(shown.hash);
  }, [info]);
  useEffect(() => {
    if (!EMBED && info && sideRestored.current) localStorage.setItem(`wf.side:${info.root}`, side ? '1' : '0');
  }, [info, side]);
  useEffect(() => {
    if (sideWidth) localStorage.setItem('wf.sideWidth', String(sideWidth));
  }, [sideWidth]);
  // The main pane saves the side pane's typing before a restart for an update.
  useEffect(() => {
    if (EMBED) (window as { __wfFlush?: () => Promise<void> }).__wfFlush = flush;
  }, [flush]);

  /** Show a page in the other pane: the side pane (opening it), or from the side pane the main one. */
  const toOtherPane = useCallback((href: string) => {
    // A floating window has no side pane: a new tab instead.
    if (FLOAT) return void window.dispatchEvent(new CustomEvent('wf:open-tab', { detail: { href } }));
    const msg: PaneMessage = { type: PANE_MSG, open: href };
    if (SIDE) return window.parent.postMessage(msg, window.location.origin);
    const frame = sideFrame.current?.contentWindow;
    if (frame) frame.postMessage(msg, window.location.origin);
    else setSide(href);
  }, []);
  /** Send the other pane a message (to the side pane only if it is open). */
  const tellOther = useCallback((msg: Omit<PaneMessage, 'type'>) => {
    const to = SIDE ? window.parent : sideFrame.current?.contentWindow;
    to?.postMessage({ type: PANE_MSG, ...msg } satisfies PaneMessage, window.location.origin);
  }, []);
  // Dragging a tab: over the far half of this pane's page (to split, or move to the other
  // pane), or anywhere on this page when it comes from the other pane (to move it here).
  const [dropZone, setDropZone] = useState<'half' | 'all' | null>(null);
  useEffect(() => {
    const clear = () => setDropZone(null);
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, []);

  /** Close the side pane. From inside it: save, then ask the main pane to remove it. */
  const closeSide = useCallback(async () => {
    if (!SIDE) return setSide(null);
    await flush();
    window.parent.postMessage({ type: PANE_MSG, close: true } satisfies PaneMessage, window.location.origin);
  }, [flush]);
  const startResize = (e: React.PointerEvent) => {
    const panes = panesRef.current;
    if (!panes) return;
    e.preventDefault();
    const box = panes.getBoundingClientRect();
    panes.classList.add('resizing');
    const move = (ev: PointerEvent) => setSideWidth(Math.round(Math.max(320, Math.min(box.right - ev.clientX, box.width - 320))));
    const up = () => {
      panes.classList.remove('resizing');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const selectTab = useCallback((tab: Tab | null | undefined) => {
    if (!tab) return;
    setTabs((t) => ({ ...t, active: tab.id }));
    showHash(tab.hash);
  }, []);
  const closeTabId = useCallback(
    (id: string) => {
      const before = tabsRef.current;
      const closing = before.tabs.find((t) => t.id === id);
      if (!closing) return;
      closedTabs.current = [...closedTabs.current.slice(-19), closing.hash];
      const after = closeTab(before, id);
      if (!after.tabs.length && FLOAT) {
        void flush().then(() => window.close());
        return;
      }
      if (!after.tabs.length && SIDE) {
        void closeSide();
        return;
      }
      if (!after.tabs.length) {
        // Closing the last tab goes home, as a fresh tab.
        const home = homeHash();
        setTabs(navigate(NO_TABS, home));
        showHash(home);
        return;
      }
      setTabs(after);
      const next = after.tabs.find((t) => t.id === after.active);
      if (before.active === id && next) showHash(next.hash);
    },
    [homeHash, closeSide, flush],
  );
  const openTab = useCallback((href: string, background = false) => {
    if (!href.startsWith('#/') || href.startsWith('#/new/')) {
      window.location.hash = href;
      return;
    }
    setTabs((t) => openInNewTab(t, href, undefined, !background));
    if (!background) showHash(href);
  }, []);

  /** Open a page in a floating window (in the browser version, a popup window without the pin). */
  const openFloat = useCallback(
    (href: string) => {
      if (desktop) void api.openWindow(href).catch((e) => setError(`Could not open a window: ${(e as Error).message}`));
      else window.open(`${window.location.pathname}?pane=float${href}`, '_blank', 'popup,width=560,height=760');
    },
    [desktop],
  );
  // A floating window's Always on top: keep it above other programs (desktop app only).
  const [pinned, setPinned] = useState(() => PAGE_PARAMS.get('top') === '1');
  useEffect(() => {
    if (!FLOAT) return;
    const onTop = (e: Event) => setPinned(!!(e as CustomEvent<boolean>).detail);
    window.addEventListener('wf-ontop', onTop);
    return () => window.removeEventListener('wf-ontop', onTop);
  }, []);
  const togglePin = () => {
    const on = !pinned;
    void api.setOnTop(WIN, on).then(() => setPinned(on), (e) => setError(`Could not change Always on top: ${(e as Error).message}`));
  };

  // Messages between the panes: open a page here, or (in the main pane) close the side pane.
  useEffect(() => {
    const onMessage = (e: MessageEvent<PaneMessage>) => {
      if (e.origin !== window.location.origin || e.data?.type !== PANE_MSG) return;
      const from = SIDE ? window.parent : sideFrame.current?.contentWindow;
      if (!from || e.source !== from) return;
      if (typeof e.data.open === 'string' && e.data.open.startsWith('#/')) openTab(e.data.open);
      // A tab dragged from here to the other pane: close it here.
      if (typeof e.data.closeHash === 'string') {
        const tab = tabsRef.current.tabs.find((t) => samePage(t.hash, e.data.closeHash!));
        if (tab) closeTabId(tab.id);
      }
      if (e.data.close && !SIDE) {
        setSide(null);
        // A closed side pane starts afresh next time.
        if (info) saveTabs(info.root + '#side', NO_TABS);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [openTab, info, closeTabId]);

  /** Move a tab of this pane to the other one (dragged onto the far half of the page). */
  const moveToOther = useCallback(
    (hash: string) => {
      toOtherPane(hash);
      const tab = tabsRef.current.tabs.find((t) => samePage(t.hash, hash));
      if (tab) closeTabId(tab.id);
    },
    [toOtherPane, closeTabId],
  );
  /** A tab from the other pane dropped here: open it here (at a place in the tab row) and close it there. */
  const takeFromOther = useCallback(
    (hash: string, at?: number) => {
      if (!hash.startsWith('#/')) return;
      openTab(hash);
      if (at !== undefined) setTabs((t) => {
        const tab = t.tabs.find((x) => samePage(x.hash, hash));
        return tab ? moveTab(t, tab.id, at) : t;
      });
      tellOther({ closeHash: hash });
    },
    [openTab, tellOther],
  );
  const onPaneDragOver = (e: React.DragEvent<HTMLElement>) => {
    if (FLOAT) return;
    const types = e.dataTransfer.types;
    if ((e.target as Element).closest?.('.tab-bar') || !(types.includes(FOREIGN_TAB) || types.includes(TAB_DRAG))) {
      if (dropZone) setDropZone(null);
      return;
    }
    let zone: 'half' | 'all' | null = 'all';
    if (!types.includes(FOREIGN_TAB)) {
      const r = e.currentTarget.getBoundingClientRect();
      zone = (SIDE ? e.clientX < r.left + r.width / 2 : e.clientX > r.left + r.width / 2) ? 'half' : null;
    }
    if (zone) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    }
    if (zone !== dropZone) setDropZone(zone);
  };
  const onPaneDrop = (e: React.DragEvent<HTMLElement>) => {
    const zone = dropZone;
    setDropZone(null);
    if (!zone) return;
    e.preventDefault();
    const foreign = e.dataTransfer.getData(FOREIGN_TAB);
    if (foreign) return takeFromOther(foreign);
    const own = e.dataTransfer.getData(TAB_DRAG);
    if (own && zone === 'half') moveToOther(own);
  };

  // Ctrl+click or middle-click a link: open it in a new tab; Alt+click: in the other pane. Tab shortcuts.
  useEffect(() => {
    const linkOf = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a[href^="#/"]') as HTMLAnchorElement | null;
      return a?.getAttribute('href') ?? null;
    };
    const onClick = (e: MouseEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.button === 0) {
        const href = linkOf(e);
        if (!href || href.startsWith('#/new/')) return;
        e.preventDefault();
        e.stopPropagation();
        toOtherPane(href);
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return;
      const href = linkOf(e);
      if (!href) return;
      e.preventDefault();
      e.stopPropagation();
      openTab(href);
    };
    const onAux = (e: MouseEvent) => {
      if (e.button !== 1) return;
      const href = linkOf(e);
      if (!href) return;
      e.preventDefault();
      e.stopPropagation();
      openTab(href, true);
    };
    const onMiddleDown = (e: MouseEvent) => {
      if (e.button === 1 && linkOf(e)) e.preventDefault(); // no autoscroll
    };
    const onOpenTab = (e: Event) => {
      const { href, background } = (e as CustomEvent<{ href: string; background?: boolean }>).detail;
      openTab(href, background);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = tabsRef.current;
      const key = e.key.toLowerCase();
      let handled = true;
      if (key === 'w' && !e.shiftKey) {
        if (t.active) closeTabId(t.active);
      } else if (key === 't' && !e.shiftKey) {
        setSwitcherNewTab(true);
        setSwitcher(true);
      } else if (key === 't' && e.shiftKey) {
        const hash = closedTabs.current.pop();
        if (hash) openTab(hash);
      } else if (e.key === 'Tab' || e.key === 'PageDown' || e.key === 'PageUp') {
        selectTab(cycle(t, e.key === 'PageUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1));
      } else if (/^[1-9]$/.test(e.key) && !e.shiftKey) {
        selectTab(e.key === '9' ? t.tabs[t.tabs.length - 1] : t.tabs[Number(e.key) - 1]);
      } else handled = false;
      if (handled) e.preventDefault();
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('auxclick', onAux, true);
    document.addEventListener('mousedown', onMiddleDown, true);
    window.addEventListener('wf:open-tab', onOpenTab);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('auxclick', onAux, true);
      document.removeEventListener('mousedown', onMiddleDown, true);
      window.removeEventListener('wf:open-tab', onOpenTab);
      window.removeEventListener('keydown', onKey);
    };
  }, [openTab, closeTabId, selectTab, toOtherPane]);

  const PAGE_TITLES: Record<string, string> = { timeline: 'Timeline', world: 'Home', health: 'Vault health', graph: 'Relationships', sessions: 'Session log' };
  const tabTitle = useCallback(
    (hash: string): { title: string; detail?: string } => {
      const route = parseHash(hash);
      if (route?.kind === 'note') {
        const note = index?.notes.find((n) => n.path.toLowerCase() === route.path.toLowerCase());
        const folder = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
        return { title: note?.title ?? route.path.split('/').pop()!.replace(/\.md$/i, ''), detail: folder || undefined };
      }
      if (route?.kind === 'category') {
        const node = ctx ? findCategoryNode(categories, route.slug, ctx.subfolders) : null;
        return { title: node?.label ?? route.slug, detail: 'Category' };
      }
      if (route?.kind === 'folder') {
        const cut = route.path.lastIndexOf('/');
        return { title: route.path.slice(cut + 1), detail: cut > 0 ? route.path.slice(0, cut) : 'Folder' };
      }
      if (route?.kind === 'handout') return { title: route.path.split('/').pop()!.replace(/\.md$/i, ''), detail: 'Shown to players' };
      if (route?.kind === 'board') return { title: boardName(route.path), detail: 'Whiteboard' };
      if (route?.kind === 'tool') return { title: TOOLS[route.tool], detail: 'Page' };
      if (route) return { title: PAGE_TITLES[route.kind] ?? route.kind, detail: 'Page' };
      return { title: hash };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [index, categories, ctx],
  );
  // A floating window is titled after its page.
  useEffect(() => {
    if (!FLOAT) return;
    const tab = tabs.tabs.find((t) => t.id === tabs.active);
    if (tab) document.title = `${tabTitle(tab.hash).title} — Worldforge`;
  }, [tabs, tabTitle]);

  const coverKey = categoryNode ? coverSlug(categoryNode) : null;
  const coverChosen = coverKey ? index?.categoryImages[coverKey] ?? null : null;
  const coverPath =
    categoryNode && index
      ? findCategoryCover(coverKey ?? '', categoryNode.folder, { chosen: index.categoryImages, files: index.files, notes: index.notes, visible: isVisible })
      : null;
  const [coverPicker, setCoverPicker] = useState(false);
  const setCover = async (slugPath: string, image: string | null) => {
    setCoverPicker(false);
    try {
      await api.setCategoryImage(slugPath, image);
      await refreshIndex();
    } catch (e) {
      setError(`Could not set the cover image: ${(e as Error).message}`);
    }
  };

  const pageHtml = useMemo(() => {
    if (!ctx || view.kind === 'note' || view.kind === 'health' || view.kind === 'handout' || view.kind === 'board' || view.kind === 'tool') return null;
    if (view.kind === 'timeline') return renderTimelinePage(timelineData(visibleNotes, { player: playerView }), ctx);
    if (view.kind === 'graph') return renderRelationsPage(ctx);
    if (view.kind === 'sessions') return renderSessionsPage(sessionList(index?.notes ?? []), ctx, { player: playerView });
    if (view.kind === 'world') return renderHomePage(null, ctx, { player: playerView, categories, recent }).html;
    if (view.kind === 'folder') {
      const node = nodeOfFolder([folders], view.path);
      if (!node) return `<div class="wa-article"><div class="wa-layout no-sidebar"><p class="wa-empty">${playerView ? 'Nothing in this folder is visible to players.' : 'This folder has no notes, or no longer exists.'}</p></div></div>`;
      return renderCategoryPage(node, { ...ctx, categoryHref: folderHref, categoryImage: (path, folder) => ctx.categoryImage?.(coverSlug({ slugPath: path, folder }) ?? '', folder) ?? null });
    }
    const node = findCategoryNode(categories, view.slug, ctx.subfolders);
    return node ? renderCategoryPage(node, ctx) : `<div class="wa-article"><div class="wa-layout no-sidebar"><p class="wa-empty">No articles in this category${playerView ? ' are visible to players' : ''}.</p></div></div>`;
  }, [ctx, view, visibleNotes, categories, playerView, recent, index, folders, coverSlug]);

  const noteTitles = useMemo(() => [...new Set((index?.notes ?? []).filter((n) => !n.drawing).map((n) => n.title))].sort(), [index]);

  const linkSuggestions = useMemo(
    () => (index?.notes ?? []).flatMap((n) => [{ label: n.title, detail: n.type ?? '' }, ...n.aliases.map((a) => ({ label: a, detail: `→ ${n.title}` }))]),
    [index],
  );

  const setVisibility = useCallback(
    async (path: string, state: 'hidden' | 'shown' | null) => {
      try {
        await api.setVisibility(path, state);
        await refreshIndex();
      } catch (e) {
        setError(`Could not change visibility of ${path}: ${(e as Error).message}`);
      }
    },
    [refreshIndex],
  );

  const createNote = async (path: string, content: string) => {
    await api.create(path, content);
    await refreshIndex();
    setNewNote(null);
    window.location.hash = noteHref(path);
  };

  const startRename = useCallback(async (path: string, isFolder: boolean) => {
    await flush();
    setRenaming({ path, isFolder });
  }, [flush]);

  const doRename = async (to: string) => {
    if (!renaming || !index) return { moved: 0, updated: [] };
    await flush();
    const from = renaming.path;
    const result = await api.rename(from, to);
    const renames = planRename(index.files, from, to);
    setRenaming(null);
    await refreshIndex();
    setHealthKey((k) => k + 1);
    const current = docRef.current?.path;
    if (view.kind !== 'note') {
      // On another page: stay there, following a renamed folder. The note behind it is read again when opened.
      setDoc(null);
      if (view.kind === 'board' && renames.has(view.path)) window.location.hash = boardHref(renames.get(view.path)!);
      if (view.kind === 'folder' && (view.path + '/').toLowerCase().startsWith(from.toLowerCase() + '/')) window.location.hash = folderHref(to + view.path.slice(from.length));
    } else if (current) {
      const next = renames.get(current) ?? current;
      // Reopen the current note: it may have moved, or had its links rewritten.
      if (next !== current) window.location.hash = noteHref(next);
      else await openPath(current);
    }
    setNotice(`Renamed to ${to}. ${result.updated.length ? `Updated links in ${result.updated.length} note${result.updated.length === 1 ? '' : 's'}.` : 'No links needed changing.'}`);
    return result;
  };

  const startDelete = useCallback(
    async (path: string, isFolder: boolean) => {
      await flush();
      setRenaming(null);
      setDeleting({ path, isFolder });
    },
    [flush],
  );

  const doDelete = async () => {
    if (!deleting) return;
    const { path, isFolder } = deleting;
    const inside = (p: string) => (isFolder ? p.toLowerCase().startsWith(path.toLowerCase() + '/') : p === path);
    const r = await api.remove(path);
    setDeleting(null);
    // Leave a deleted open note without saving it again.
    const cur = docRef.current;
    if (cur && inside(cur.path)) {
      lastSent.current.delete(cur.path.toLowerCase());
      setDoc(null);
      if (view.kind === 'note') window.location.hash = homeHash();
    }
    if (view.kind === 'board' && inside(view.path)) window.location.hash = '#/boards';
    if (isFolder && view.kind === 'folder' && inside(view.path + '/')) {
      const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      window.location.hash = parent ? folderHref(parent) : homeHash();
    }
    await refreshIndex();
    setHealthKey((k) => k + 1);
    setNotice(null);
    setTrashed({ path: r.path, trashed: r.trashed, isFolder });
  };

  const undoDelete = async () => {
    if (!trashed) return;
    try {
      const r = await api.restore(trashed.trashed, trashed.path);
      setTrashed(null);
      await refreshIndex();
      setHealthKey((k) => k + 1);
      if (!trashed.isFolder && /\.md$/i.test(r.path)) window.location.hash = noteHref(r.path);
      else if (/\.canvas$/i.test(r.path)) window.location.hash = boardHref(r.path);
    } catch (e) {
      setTrashed(null);
      setNotice(`Could not undo: ${(e as Error).message} It is still in the vault’s .trash folder.`);
    }
  };

  const folderList = useMemo(() => {
    const set = new Set<string>();
    for (const f of index?.files ?? []) {
      const parts = f.split('/');
      for (let i = 1; i < parts.length; i++) set.add(parts.slice(0, i).join('/'));
    }
    return [...set].sort();
  }, [index]);

  const onAddPin = (pin: MapPin) => setDoc((d) => (d ? { ...d, text: addPin(d.text, pin) } : d));
  const onMovePin = (src: number, x: number, y: number) => setDoc((d) => (d ? { ...d, text: movePin(d.text, src, x, y) } : d));

  const toolProps = (c: PageContext, i: VaultIndex) => ({
    ctx: c,
    notes: i.notes.filter((n) => !n.path.toLowerCase().startsWith(templatesPrefix)),
    onNew: (o: { title?: string; type?: string; folder?: string }) => setNewNote({ title: '', ...o }),
    onError: setError,
    files: i.files,
    onUploaded: refreshIndex,
  });
  const campaignTitle = ctx?.worldTitle ?? 'Campaign';
  // What is typed is saved first, so the export has it.
  const startExport = (name: string, items: ExportItem[]) => void flush().then(() => setExporting({ name, items }));
  const exportFolder = (node: CategoryNode) => {
    const all = (n: CategoryNode): NoteMeta[] => [...n.notes, ...n.children.flatMap(all)];
    startExport(node.label, all(node).filter((n) => !n.drawing && !n.path.toLowerCase().startsWith(templatesPrefix)).map(itemOf));
  };

  const dirty = !!doc && doc.text !== doc.saved;
  const showingNote = view.kind === 'note';
  // Only the handout, over everything else: nothing of the app may show on the players' screen.
  if (view.kind === 'handout') {
    return (
      <HandoutShow
        path={view.path}
        meta={index?.notes.find((n) => n.path.toLowerCase() === view.path.toLowerCase()) ?? null}
        ctx={ctx}
        pin={FLOAT && desktop ? { on: pinned, toggle: togglePin } : undefined}
        onClose={() => (FLOAT ? window.close() : (window.location.hash = noteHref(view.path)))}
      />
    );
  }

  return (
    <div className={`app${EMBED ? ' side-pane' : ''}${FLOAT ? ' float-pane' : ''}${assistant && !EMBED ? ' assistant-open' : ''}${sidebarOpen ? '' : ' sidebar-closed'}${linksOpen && showingNote ? '' : ' links-closed'}`}>
      {!EMBED && <Sidebar
        visible={sidebarOpen}
        vaultName={info?.name ?? 'Vault'}
        notes={index?.notes ?? []}
        folders={folders}
        categories={categories}
        subfolders={!playerView}
        visibility={index?.visibility ?? null}
        onVisibility={setVisibility}
        homePath={homeMeta?.path ?? null}
        currentPath={showingNote ? doc?.path ?? null : null}
        currentHash={showingNote ? null : window.location.hash}
        recent={recentPaths}
        onNew={() => setNewNote({ title: '' })}
        onRename={startRename}
        onDelete={playerView ? undefined : startDelete}
        onNewIn={playerView ? undefined : (folder, type) => setNewNote({ title: '', folder, type })}
        onOpenSide={(p) => toOtherPane(noteHref(p))}
        onFloat={(p) => openFloat(noteHref(p))}
      />}

      <div className={`panes${side ? ' split' : ''}`} ref={panesRef}>
      <main
        className="main"
        onDragOver={onPaneDragOver}
        onDrop={onPaneDrop}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropZone(null);
        }}
      >
        {dropZone && (
          <div className={`pane-drop ${dropZone}${SIDE ? ' in-side' : ''}`} aria-hidden="true">
            <span>{dropZone === 'all' ? 'Move here' : SIDE ? 'Move to the main pane' : side ? 'Move to the side pane' : 'Split: show it side by side'}</span>
          </div>
        )}
        {tabs.tabs.length > 0 && (
          <TabBar
            tabs={tabs}
            titleFor={tabTitle}
            dirty={!!doc && doc.text !== doc.saved && view.kind === 'note'}
            onSelect={(id) => selectTab(tabs.tabs.find((t) => t.id === id))}
            onClose={closeTabId}
            onCloseOthers={(id) => {
              setTabs((t) => closeOthers(t, id));
              selectTab(tabs.tabs.find((t) => t.id === id));
            }}
            onMove={(id, to) => setTabs((t) => moveTab(t, id, to))}
            onNew={() => {
              setSwitcherNewTab(true);
              setSwitcher(true);
            }}
            onFloat={(id) => {
              const tab = tabs.tabs.find((t) => t.id === id);
              if (tab) openFloat(tab.hash);
            }}
            onToOther={FLOAT ? undefined : (id) => {
              const tab = tabs.tabs.find((t) => t.id === id);
              if (tab) toOtherPane(tab.hash);
            }}
            otherLabel={SIDE ? 'Open in the main pane' : 'Open to the side'}
            onSplit={EMBED ? undefined : () => toOtherPane(tabs.tabs.find((t) => t.id === tabs.active)?.hash ?? window.location.hash)}
            onCloseSplit={SIDE ? closeSide : undefined}
            dragType={FLOAT ? undefined : TAB_DRAG}
            foreignType={FLOAT ? undefined : FOREIGN_TAB}
            onDropForeign={takeFromOther}
          />
        )}
        <header className="toolbar">
          {!EMBED && <button
            type="button"
            className={`panel-toggle${sidebarOpen ? ' on' : ''}`}
            onClick={() => setSidebarOpen((v) => !v)}
            title={`${sidebarOpen ? 'Hide' : 'Show'} the sidebar (Ctrl+\\)`}
            aria-label={`${sidebarOpen ? 'Hide' : 'Show'} the sidebar`}
            aria-pressed={sidebarOpen}
          >
            <PanelIcon side="left" />
          </button>}
          <div className="crumbs">
            {showingNote && doc ? (
              <>
                <button type="button" className="crumb-path crumb-rename" title="Rename or move this note (links update automatically)" onClick={() => startRename(doc.path, false)}>
                  {doc.path.replace(/\.md$/i, '')}
                </button>
                {!EMBED && !playerView && (
                  <button type="button" className={`crumb-pin${pinnedNotes.includes(doc.path) ? ' on' : ''}`} onClick={() => togglePinned(doc.path)} aria-pressed={pinnedNotes.includes(doc.path)} title={pinnedNotes.includes(doc.path) ? 'Unpin this note from the sidebar' : 'Pin this note to the top of the sidebar'} aria-label="Pin to the sidebar">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3.5h6l-.8 6.2 3.3 3.3v1.5h-11V13l3.3-3.3zM12 14.5v6" /></svg>
                  </button>
                )}
                <span className={`save-state ${dirty ? 'dirty' : ''}`}>{dirty ? 'Unsaved' : 'Saved'}</span>
              </>
            ) : (
              <span className="crumb-path">{view.kind === 'tool' ? TOOLS[view.tool] : view.kind === 'board' ? <><a href="#/boards">Whiteboards</a> / {boardName(view.path)}</> : view.kind === 'timeline' ? 'Timeline' : view.kind === 'world' ? 'World overview' : view.kind === 'health' ? 'Vault health' : view.kind === 'graph' ? 'Relationships' : view.kind === 'sessions' ? 'Session log' : view.kind === 'folder' ? view.path : 'Category'}</span>
            )}
          </div>
          <div className="toolbar-actions">
            {!EMBED && <button type="button" className={`assistant-toggle${assistant ? ' on' : ''}`} onClick={() => setAssistant((v) => !v)} title="AI assistant, working in this vault (Ctrl+Shift+L)">
              ✦ Assistant
            </button>}
            {FLOAT && desktop && (
              <label className={`player-toggle on-top-toggle ${pinned ? 'on' : ''}`} title="Keep this window above other programs, such as Foundry, even in full screen (Ctrl+Shift+P)">
                <input type="checkbox" checked={pinned} onChange={togglePin} />
                Always on top
              </label>
            )}
            <label className={`player-toggle ${playerView ? 'on' : ''}`} title="Preview exactly what players will see on the published site">
              <input type="checkbox" checked={playerView} onChange={(e) => setPlayerView(e.target.checked)} />
              Player view
            </label>
            {playerView && players.length > 0 && (
              <select className="view-as" value={viewAs ?? ''} onChange={(e) => setViewAs(e.target.value || null)} aria-label="View as player" title="See one player's edition: secrets shared with them and notes revealed to them">
                <option value="">All players</option>
                {players.map((p) => (
                  <option key={p} value={p}>
                    As {p}
                  </option>
                ))}
              </select>
            )}
            {showingNote && (
              <div className="segmented" role="group" aria-label="Layout">
                {(['edit', 'split', 'read'] as Mode[]).map((m) => (
                  <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
                    {m === 'edit' ? 'Edit' : m === 'split' ? 'Split' : 'Read'}
                  </button>
                ))}
              </div>
            )}
            {!assistant && !EMBED && showingNote && (
              <button
                type="button"
                className={`panel-toggle links-toggle${linksOpen ? ' on' : ''}`}
                onClick={() => setLinksOpen((v) => !v)}
                title={`${linksOpen ? 'Hide' : 'Show'} the links panel (Ctrl+Shift+\\)`}
                aria-label={`${linksOpen ? 'Hide' : 'Show'} the links panel`}
                aria-pressed={linksOpen}
              >
                <PanelIcon side="right" />
              </button>
            )}
          </div>
        </header>

        {trashed && (
          <div className="notice-bar" role="status">
            Deleted “{trashed.path.split('/').pop()!.replace(/\.md$/i, '')}”. It’s in the vault’s .trash folder.
            <button type="button" className="notice-action" onClick={undoDelete}>Undo</button>
            <button onClick={() => setTrashed(null)} aria-label="Dismiss">×</button>
          </div>
        )}
        {!EMBED && desktop?.ready && desktop.ready !== updateHidden && (
          <div className="notice-bar" role="status">
            {restarting ? 'Restarting Worldforge…' : 'A Worldforge update is ready. Your notes are saved before it restarts.'}
            {!restarting && <button type="button" className="notice-action" onClick={restartForUpdate}>Restart now</button>}
            {!restarting && <button onClick={() => setUpdateHidden(desktop.ready!)} aria-label="Later" title="Later">×</button>}
          </div>
        )}
        {notice && (
          <div className="notice-bar" role="status">
            {notice}
            <button onClick={() => setNotice(null)} aria-label="Dismiss">×</button>
          </div>
        )}
        {error && (
          <div className="error-bar" role="alert">
            {error}
            <button onClick={() => setError(null)} aria-label="Dismiss">×</button>
          </div>
        )}

        {view.kind === 'board' && !playerView && ctx && index ? (
          <div className="workspace mode-read">
            <ErrorBoundary key={view.path} what="Whiteboard">
              <Whiteboard {...toolProps(ctx, index)} path={view.path} onRename={() => startRename(view.path, false)} onDelete={() => startDelete(view.path, false)} />
            </ErrorBoundary>
          </div>
        ) : (view.kind === 'tool' || view.kind === 'board') && playerView ? (
          <div className="empty">Only you see this page. Turn off Player view to use it.</div>
        ) : view.kind === 'tool' && ctx && index ? (
          <div className="workspace mode-read tool-scroll">
            <ErrorBoundary key={view.tool} what={TOOLS[view.tool]}>
            {view.tool === 'campaign' && <CampaignPage {...toolProps(ctx, index)} title={campaignTitle} onExport={(items) => startExport(items[0].name, items)} />}
            {view.tool === 'session' && <SessionPage {...toolProps(ctx, index)} />}
            {view.tool === 'calendar' && <CalendarPage {...toolProps(ctx, index)} />}
            {view.tool === 'boards' && <BoardsPage {...toolProps(ctx, index)} />}
            {view.tool === 'planner' && <PlannerPage {...toolProps(ctx, index)} />}
            {view.tool === 'fight' && <FightPage {...toolProps(ctx, index)} />}
            {view.tool === 'quests' && <QuestsPage {...toolProps(ctx, index)} />}
            </ErrorBoundary>
          </div>
        ) : view.kind === 'health' ? (
          <div className="workspace mode-read health-scroll">
            <HealthPage tab={view.tab} refreshKey={healthKey} onChanged={refreshIndex} onRename={(p) => startRename(p, false)} onBeforeChange={flush} />
          </div>
        ) : !showingNote && pageHtml ? (
          <div className="workspace mode-read page-with-tools">
            {(view.kind === 'category' || view.kind === 'folder') && !playerView && categoryNode && (
              <div className="page-tools">
                {!categoryNode.folder && categoryNode.type && <button onClick={() => setNewNote({ title: '', type: categoryNode.type! })}>+ New article here</button>}
                {categoryNode.folder && (
                  <>
                    <button onClick={() => setNewNote({ title: '', folder: categoryNode.folder! })}>+ New article here</button>
                    <button onClick={() => setNewNote({ title: '', folder: categoryNode.folder!, kind: 'folder' })}>+ New folder</button>
                  </>
                )}
                {categoryNode.total > 0 && <button onClick={() => exportFolder(categoryNode)} title="Save everything in here as one journal to import into Foundry">Export to Foundry</button>}
                {coverKey && <button onClick={() => setCoverPicker(true)}>{coverPath ? 'Change cover image' : '+ Cover image'}</button>}
                <span className="muted small">
                  {coverChosen
                    ? 'Shown on this section’s tile and banner, and to players for top-level categories.'
                    : coverPath
                      ? `Using ${coverPath} automatically.`
                      : 'Or put a cover.png in the folder, or give its folder note an image.'}
                </span>
                {coverPicker && coverKey && (
                  <ImagePicker
                    title={`Cover image for “${categoryNode.label}”`}
                    files={index?.files ?? []}
                    notePath={categoryNode.folder ? `${categoryNode.folder}/_.md` : null}
                    current={{ '': coverChosen }}
                    onPick={(p) => setCover(coverKey, p)}
                    onRemove={() => setCover(coverKey, null)}
                    onUploaded={refreshIndex}
                    onClose={() => setCoverPicker(false)}
                  />
                )}
              </div>
            )}
            <PagePane html={pageHtml} />
          </div>
        ) : doc && ctx && meta ? (
          <div className={`workspace mode-${mode}`}>
            {mode !== 'read' && (
              <Editor
                key={doc.path}
                value={doc.text}
                suggestions={linkSuggestions}
                onChange={(text) => setDoc((d) => (d ? { ...d, text } : d))}
                onSelection={setSelection}
                onView={setEditorView}
                lookups={liveLookups}
                details={(d) => <DetailsForm key={doc.path} {...d} notePath={doc.path} notes={index?.notes ?? []} files={index?.files ?? []} onUploaded={refreshIndex} />}
                onMakeHandout={(text) => setNewNote({ title: '', handoutText: text })}
                onAskClaude={() => {
                  setAssistant(true);
                  setAssistantFocus((k) => k + 1);
                }}
              />
            )}
            {mode !== 'edit' && (
              <Preview
                text={doc.text}
                meta={meta}
                ctx={ctx}
                playerView={playerView}
                visible={isVisible(meta)}
                mentions={mentions}
                isHome={meta === homeMeta}
                home={homeData}
                noteTitles={noteTitles}
                files={index?.files ?? []}
                onSetField={(key, value) => setDoc((d) => (d ? { ...d, text: setFrontmatterField(d.text, key, value) } : d))}
                onPresent={() => void flush().then(() => openFloat(handoutHref(meta.path)))}
                onExport={() => startExport(meta.title, [itemOf(meta)])}
                onUploaded={refreshIndex}
                onAddPin={onAddPin}
                onMovePin={onMovePin}
                onEdit={(edit) => setDoc((d) => (d ? { ...d, text: edit(d.text) } : d))}
              />
            )}
          </div>
        ) : (
          <div className="empty">{index && index.notes.length === 0 ? 'This vault is empty. Create your first article.' : 'Loading…'}</div>
        )}
      </main>
      {side && (
        <>
          <div
            className="pane-resizer"
            role="separator"
            aria-orientation="vertical"
            title="Drag to resize; double-click for half and half"
            onPointerDown={startResize}
            onDoubleClick={() => {
              setSideWidth(0);
              localStorage.removeItem('wf.sideWidth');
            }}
          />
          <iframe ref={sideFrame} className="side-frame" title="Side pane" src={`${window.location.pathname}?pane=side${side}`} style={sideWidth ? { flexBasis: sideWidth } : undefined} />
        </>
      )}
      </div>

      {EMBED ? null : assistant && info ? (
        <AssistantPanel
          notes={index?.notes ?? []}
          notePath={showingNote ? doc?.path ?? null : null}
          selection={showingNote && mode !== 'read' ? selection : ''}
          beforeSend={flush}
          onChanged={onAssistantChanged}
          onClose={() => setAssistant(false)}
          focusKey={assistantFocus}
        />
      ) : (
        <LinksPanel index={index} meta={showingNote ? meta : null} onVisibility={setVisibility} />
      )}

      {exporting && ctx && <ExportDialog name={exporting.name} items={exporting.items} ctx={ctx} onClose={() => setExporting(null)} />}

      {switcher && index && (
        <QuickSwitcher
          notes={index.notes}
          pages={[
            { label: 'Home', detail: 'Page', href: '#/world', keys: 'world overview' },
            { label: 'Timeline', detail: 'Page', href: '#/timeline', keys: 'history' },
            { label: 'Calendar', detail: 'Page', href: '#/calendar', keys: 'date today months moon festivals holy days reminders' },
            { label: 'Session log', detail: 'Page', href: '#/sessions', keys: 'recaps sessions' },
            { label: 'Relationships', detail: 'Page', href: '#/graph', keys: 'graph family' },
            { label: 'Vault health', detail: 'Page', href: '#/health', keys: 'broken links orphans' },
            { label: 'Run session', detail: 'Page', href: '#/session', keys: 'session screen table prep party fight dice notes play' },
            { label: 'Campaign', detail: 'Page', href: '#/campaign', keys: 'sessions party house rules' },
            { label: 'Planner', detail: 'Page', href: '#/planner', keys: 'board gm screen session' },
            { label: 'Fights', detail: 'Page', href: '#/fight', keys: 'encounter initiative combat hp' },
            { label: 'Quests', detail: 'Page', href: '#/quests', keys: 'quest tracker' },
            { label: 'Whiteboards', detail: 'Page', href: '#/boards', keys: 'canvas board plot mind map' },
            ...index.files.filter((f) => /\.canvas$/i.test(f)).map((f) => ({ label: boardName(f), detail: 'Whiteboard', href: boardHref(f), keys: f })),
          ]}
          onClose={() => {
            setSwitcher(false);
            setSwitcherNewTab(false);
          }}
          onNew={(title) => (window.location.hash = newHref(title))}
          onOpen={switcherNewTab ? (href) => openTab(href) : undefined}
          placeholder={switcherNewTab ? 'Open in a new tab…' : undefined}
        />
      )}
      {renaming && (
        <RenameDialog path={renaming.path} isFolder={renaming.isFolder} folders={folderList} onCancel={() => setRenaming(null)} onRename={doRename} onDelete={() => startDelete(renaming.path, renaming.isFolder)} />
      )}
      {deleting && (
        <DeleteDialog path={deleting.path} isFolder={deleting.isFolder} index={index} onCancel={() => setDeleting(null)} onDelete={doDelete} />
      )}

      {newNote && info && (
        <NewNoteDialog
          initialTitle={newNote.title}
          initialFolder={newNote.folder}
          initialKind={newNote.kind}
          initialType={newNote.type}
          handoutText={newNote.handoutText}
          templatesFolder={info.templatesFolder}
          notes={index?.notes ?? []}
          onCancel={() => setNewNote(null)}
          onCreate={createNote}
        />
      )}
    </div>
  );
}
