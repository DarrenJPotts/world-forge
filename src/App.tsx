import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, armsHref, pictureChanged, boardHref, makeHref, newHref, folderHref, handoutHref, noteHref } from './api';
import { findCategoryCover, findCategoryNode, nodeOfFolder, renderCategoryPage, renderFamiliesPage, renderHomePage, renderRelationsPage, renderSessionsPage, renderTimelinePage, timelineData, type CategoryNode, type PageContext } from '../shared/layout';
import { calendarNote, moveOn } from '../shared/calendar';
import { sessionList } from '../shared/sessions';
import { addToField, setFrontmatterField } from '../shared/frontmatter';
import { linkFor } from '../shared/resolver';
import { JourneyPanels } from './components/JourneyPanel';
import { editNote } from './components/tableParts';
import { ImagePicker } from './components/ImagePicker';
import { isArchived, type DesktopStatus, type NoteMeta, type VaultIndex, type VaultInfo } from '../shared/types';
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
import { BackupsPage } from './components/BackupsPage';
import { ReplacePage } from './components/ReplacePage';
import { FoundryPage } from './components/FoundryPage';
import { GuestsPage } from './components/GuestsPage';
import { PublishPage } from './components/PublishPage';
import { ScreenPage } from './components/ScreenPage';
import { revealOnMap, type MapReveal } from './players';
import { HistoryDialog } from './components/HistoryDialog';
import { HandoutShow } from './components/Handout';
import { ExportDialog } from './components/ExportDialog';
import { itemOf, type ExportItem } from './journalExport';
import { CampaignPage } from './components/CampaignPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FightPage } from './components/FightPage';
import { RulesPage } from './components/RulesPage';
import { PlannerPage } from './components/PlannerPage';
import { QuestsPage } from './components/QuestsPage';
import { FactionsPage } from './components/FactionsPage';
import { NamesPage } from './components/NamesPage';
import { GuidePage } from './components/GuidePage';
import { TimelineTools } from './components/TimelineTools';
import { pins as pinStore, session as sessionStore, togglePin as togglePinned, useShared, useSystem } from './table';
import { planRename } from '../shared/rename';
import { unsaved } from './unsaved';
import { ArmsPage } from './components/makers/ArmsMaker';
import { MAKER_NAMES } from './components/makers/kinds';
import { MakerPage } from './components/makers/MakerPage';
import { syncScroll } from './components/scrollSync';
import type { EditorView } from '@codemirror/view';
import { TabBar } from './components/TabBar';
import { closeOthers, moveTab, navigate, NO_TABS, type Tabs } from './components/tabs';

import { boardPages, PAGES } from './app/pages';
import { setDiceSystem } from '../shared/interactive';
import { EMBED, findHome, FLOAT, FOREIGN_TAB, isPhone, parseHash, SIDE, TAB_DRAG, TOOLS, type View } from './app/route';
import { usePanes } from './app/usePanes';
import { useWorld } from './app/useWorld';

type Mode = 'edit' | 'split' | 'read';

interface Doc {
  path: string;
  text: string;
  saved: string;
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
  const system = useSystem();
  useEffect(() => setDiceSystem(system), [system]);
  const [index, setIndex] = useState<VaultIndex | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [view, setView] = useState<View>({ kind: 'note' });
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(() => (FLOAT || isPhone() ? 'read' : (localStorage.getItem('wf.mode') as Mode) || 'split'));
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
  // The note whose earlier versions are shown.
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The desktop app's quick updates: a newer build waiting for a restart.
  const [desktop, setDesktop] = useState<DesktopStatus | null>(null);
  const [updateHidden, setUpdateHidden] = useState(0);
  const [restarting, setRestarting] = useState(false);
  const [healthKey, setHealthKey] = useState(0);
  const [assistantOn, setAssistant] = useState(() => !isPhone() && localStorage.getItem('wf.assistant.open') === '1');
  // The side panels can be collapsed (Ctrl+\\ for the sidebar, Ctrl+Shift+\\ for the links panel).
  const [sidebarOpen, setSidebarOpen] = useState(() => !isPhone() && localStorage.getItem('wf.sidebar') !== '0');
  const [linksOpen, setLinksOpen] = useState(() => localStorage.getItem('wf.links') !== '0');
  const [assistantFocus, setAssistantFocus] = useState(0);
  const [selection, setSelection] = useState('');
  // Open tabs: each remembers a page by its address; the address bar shows the active one.
  const [tabs, setTabs] = useState<Tabs>(NO_TABS);
  const [switcherNewTab, setSwitcherNewTab] = useState(false);
  const onNewTab = useCallback(() => {
    setSwitcherNewTab(true);
    setSwitcher(true);
  }, []);
  const docRef = useRef<Doc | null>(null);
  docRef.current = doc;

  useEffect(() => void (EMBED || localStorage.setItem('wf.mode', mode)), [mode]);
  useEffect(() => void (EMBED || localStorage.setItem('wf.assistant.open', assistantOn ? '1' : '0')), [assistantOn]);
  useEffect(() => void (EMBED || localStorage.setItem('wf.sidebar', sidebarOpen ? '1' : '0')), [sidebarOpen]);
  useEffect(() => void (EMBED || localStorage.setItem('wf.links', linksOpen ? '1' : '0')), [linksOpen]);
  useEffect(() => setSelection(''), [doc?.path]);
  // On a phone the sidebar lies over the page: it makes way for what was picked in it.
  useEffect(() => void (isPhone() && setSidebarOpen(false)), [doc?.path, view]);
  const remote = !!info?.remote;
  const assistant = assistantOn && !remote;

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
    await unsaved.flush?.();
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
      else paths.forEach((p) => (changed.add(p), /\.svg$/i.test(p) && pictureChanged(p)));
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
      else if (r) flush().then(() => setView(r));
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
      if ((d && d.text !== d.saved) || unsaved.dirty()) e.preventDefault();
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

  const { meta, templatesPrefix, isVisible, players, ctx, liveLookups, visibleNotes, homeMeta, categories, mentions, recent, homeData, folders, categoryNode, coverSlug } = useWorld({ info, index, notePath: doc?.path ?? null, view, playerView: playerView || view.kind === 'screen', viewAs: view.kind === 'screen' ? null : viewAs });
  const {
    homeHash, sideFrame, panesRef, side, sideWidth, setSideWidth, toOtherPane, dropZone, setDropZone, closeSide, startResize,
    selectTab, closeTabId, openTab, openFloat, pinned, togglePin, takeFromOther, onPaneDragOver, onPaneDrop,
  } = usePanes({ info, index, homeMeta, desktop, flush, tabs, setTabs, setError, onNewTab });

  const PAGE_TITLES: Record<string, string> = { timeline: 'Timeline', world: 'Home', health: 'Vault health', backups: 'Backups', graph: 'Relationships', families: 'Family trees', screen: 'Players’ screen', replace: 'Find and replace', foundry: 'From Foundry', publish: 'Publish', sessions: 'Session log' };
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
      if (route?.kind === 'make') return route.path ? { title: index?.notes.find((n) => n.path === route.path)?.title ?? route.path.split('/').pop()!.replace(/\.md$/i, ''), detail: MAKER_NAMES[route.maker].one } : { title: MAKER_NAMES[route.maker].many, detail: 'Page' };
      if (route?.kind === 'arms') return route.path ? { title: route.path.split('/').pop()!.replace(/\.svg$/i, ''), detail: 'Coat of arms' } : { title: 'Coats of arms', detail: 'Page' };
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
    if (tab) document.title = `${tabTitle(tab.hash).title} · Worldforge`;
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
    if (!ctx || view.kind === 'note' || view.kind === 'health' || view.kind === 'backups' || view.kind === 'replace' || view.kind === 'foundry' || view.kind === 'publish' || view.kind === 'screen' || view.kind === 'handout' || view.kind === 'board' || view.kind === 'tool' || view.kind === 'make' || view.kind === 'arms') return null;
    if (view.kind === 'timeline') return renderTimelinePage(timelineData(visibleNotes, { player: playerView }), { ...ctx, notes: visibleNotes }, { player: playerView });
    if (view.kind === 'graph') return renderRelationsPage({ ...ctx, notes: visibleNotes }, { player: playerView, focus: view.path, edit: !playerView });
    if (view.kind === 'families') return renderFamiliesPage(ctx, { focus: view.path });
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

  // "Add a relationship" beside the web: written in the first note's details.
  useEffect(() => {
    const onConnect = (e: Event) => {
      const { from, to, key, done } = (e as CustomEvent<{ from: string; to: string; key: string; done: (text: string) => void }>).detail;
      const link = linkFor(to, index?.notes ?? []);
      void flush()
        .then(() => editNote(from, (raw) => addToField(raw, key, link)))
        .then(refreshIndex)
        .then(() => done('Added.'), (err: Error) => done(`Could not add it: ${err.message}`));
    };
    window.addEventListener('wf-connect', onConnect);
    return () => window.removeEventListener('wf-connect', onConnect);
  }, [index, flush, refreshIndex]);

  // "Show players" on a map's pins and regions.
  useEffect(() => {
    const onReveal = (e: Event) => {
      const { note, ...r } = (e as CustomEvent<MapReveal & { note: string | null }>).detail;
      void flush()
        .then(() => revealOnMap(r, index?.notes.find((n) => n.path === note) ?? null))
        .then(refreshIndex)
        .catch((err: Error) => setError(`Could not change what players see: ${err.message}`));
    };
    window.addEventListener('wf-map-reveal', onReveal);
    return () => window.removeEventListener('wf-map-reveal', onReveal);
  }, [index, flush, refreshIndex]);

  // The scale of a map, for journeys on it.
  useEffect(() => {
    const onScale = (e: Event) => {
      const { map, width } = (e as CustomEvent<{ map: string; width: string }>).detail;
      void flush().then(() => editNote(map, (raw) => setFrontmatterField(raw, 'map_width', width))).then(refreshIndex).catch((err: Error) => setError(`Could not set the scale: ${err.message}`));
    };
    window.addEventListener('wf-map-scale', onScale);
    return () => {
      window.removeEventListener('wf-map-scale', onScale);
    };
  }, [index, flush, refreshIndex]);

  /** Moves the calendar on by the days of a journey (or back), and writes a line in the session's quick notes. Says what it did. */
  const travelDays = async (days: number, line: string | null): Promise<string> => {
    const cal = calendarNote(index?.notes ?? []);
    const latest = line && (sessionStore.get().open ?? sessionList((index?.notes ?? []).filter((n) => !isArchived(n.path)))[0]?.key);
    if (latest) sessionStore.set((v) => ({ ...v, jots: { ...v.jots, [latest]: { text: [v.jots[latest]?.text.trimEnd(), line].filter(Boolean).join('\n') } } }));
    const dated = !!cal?.calendar?.today && days !== 0;
    if (dated) {
      await flush();
      await editNote(cal!.path, (raw) => moveOn(raw, days));
      await refreshIndex();
    }
    const said = [dated && `the calendar has moved ${days > 0 ? 'on' : 'back'}`, latest && 'it’s in the session’s quick notes'].filter(Boolean).join(', and ');
    return said ? `${said[0].toUpperCase()}${said.slice(1)}.` : '';
  };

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
      if (view.kind === 'arms' && view.path && renames.has(view.path)) window.location.hash = armsHref(renames.get(view.path)!);
      if (view.kind === 'make' && view.path && renames.has(view.path)) window.location.hash = makeHref(view.maker, renames.get(view.path)!);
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

  /** Makes a copy and opens it, in the same kind of page. */
  const duplicate = async (path: string) => {
    try {
      await flush();
      const { path: copy } = await api.duplicate(path);
      await refreshIndex();
      window.location.hash = /\.canvas$/i.test(copy) ? boardHref(copy) : /\.svg$/i.test(copy) ? armsHref(copy) : view.kind === 'make' && view.path === path ? makeHref(view.maker, copy) : noteHref(copy);
      setNotice(`This is the copy: “${copy.split('/').pop()!.replace(/(\.excalidraw)?\.[^.]+$/i, '')}”.`);
    } catch (e) {
      setNotice(null);
      setError(`Could not duplicate it: ${(e as Error).message}`);
    }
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
    if (view.kind === 'arms' && view.path && inside(view.path)) window.location.hash = armsHref();
    if (view.kind === 'make' && view.path && inside(view.path)) window.location.hash = makeHref(view.maker);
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

  const exportWorld = () => index && startExport(campaignTitle, index.notes.filter((n) => !n.drawing && !n.path.toLowerCase().startsWith(templatesPrefix)).map(itemOf));

  const dirty = !!doc && doc.text !== doc.saved;
  const showingNote = view.kind === 'note';
  if (view.kind === 'screen') return <ScreenPage notes={index?.notes ?? []} ctx={ctx} />;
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
      {!EMBED && sidebarOpen && <button type="button" className="nav-shade" aria-label="Close the sidebar" onClick={() => setSidebarOpen(false)} />}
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
        remote={remote}
        currentPath={showingNote ? doc?.path ?? null : null}
        currentHash={showingNote ? null : window.location.hash}
        recent={recentPaths}
        onNew={() => setNewNote({ title: '' })}
        onRename={startRename}
        onDuplicate={playerView ? undefined : (p) => void duplicate(p)}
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
            onNew={onNewTab}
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
                {!playerView && (
                  <button type="button" className="crumb-pin" onClick={() => void duplicate(doc.path)} title="Duplicate this note" aria-label="Duplicate">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4" /></svg>
                  </button>
                )}
                {!playerView && (
                  <button type="button" className="crumb-pin" onClick={() => void flush().then(() => setHistoryOf(doc.path))} title="Earlier versions of this note" aria-label="History">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4v4h4M12 8v4.4l3 1.8" /></svg>
                  </button>
                )}
                <span className={`save-state ${dirty ? 'dirty' : ''}`}>{dirty ? 'Unsaved' : 'Saved'}</span>
              </>
            ) : (
              <span className="crumb-path">{view.kind === 'tool' ? TOOLS[view.tool] : view.kind === 'make' ? (view.path ? <><a href={makeHref(view.maker)}>{MAKER_NAMES[view.maker].many}</a> / {tabTitle(makeHref(view.maker, view.path)).title}</> : MAKER_NAMES[view.maker].many) : view.kind === 'arms' ? (view.path ? <><a href={armsHref()}>Coats of arms</a> / {tabTitle(armsHref(view.path)).title}</> : 'Coats of arms') : view.kind === 'board' ? <><a href="#/boards">Whiteboards</a> / {boardName(view.path)}</> : view.kind === 'timeline' ? 'Timeline' : view.kind === 'world' ? 'World overview' : view.kind === 'health' ? 'Vault health' : view.kind === 'backups' ? 'Backups' : view.kind === 'publish' ? 'Publish' : view.kind === 'replace' ? 'Find and replace' : view.kind === 'foundry' ? 'From Foundry' : view.kind === 'graph' ? 'Relationships' : view.kind === 'families' ? 'Family trees' : view.kind === 'sessions' ? 'Session log' : view.kind === 'folder' ? view.path : 'Category'}</span>
            )}
          </div>
          <div className="toolbar-actions">
            {!EMBED && !remote && <button type="button" className={`assistant-toggle${assistant ? ' on' : ''}`} onClick={() => setAssistant((v) => !v)} title="AI assistant, working in this vault (Ctrl+Shift+L)">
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
              <Whiteboard {...toolProps(ctx, index)} path={view.path} onRename={() => startRename(view.path, false)} onDuplicate={() => void duplicate(view.path)} onDelete={() => startDelete(view.path, false)} />
            </ErrorBoundary>
          </div>
        ) : (view.kind === 'tool' || view.kind === 'board' || view.kind === 'make' || view.kind === 'arms') && playerView ? (
          <div className="empty">Only you see this page. Turn off Player view to use it.</div>
        ) : view.kind === 'tool' && ctx && index ? (
          <div className="workspace mode-read tool-scroll">
            <ErrorBoundary key={view.tool} what={TOOLS[view.tool]}>
            {view.tool === 'campaign' && <CampaignPage {...toolProps(ctx, index)} title={campaignTitle} onExport={(items) => startExport(items[0].name, items)} />}
            {view.tool === 'session' && <SessionPage {...toolProps(ctx, index)} onOpenScreen={() => openFloat('#/screen')} />}
            {view.tool === 'calendar' && <CalendarPage {...toolProps(ctx, index)} />}
            {view.tool === 'boards' && <BoardsPage {...toolProps(ctx, index)} />}
            {view.tool === 'planner' && <PlannerPage {...toolProps(ctx, index)} />}
            {view.tool === 'fight' && <FightPage {...toolProps(ctx, index)} />}
            {view.tool === 'rules' && <RulesPage {...toolProps(ctx, index)} />}
            {view.tool === 'quests' && <QuestsPage {...toolProps(ctx, index)} />}
            {view.tool === 'names' && <NamesPage {...toolProps(ctx, index)} />}
            {view.tool === 'guide' && <GuidePage {...toolProps(ctx, index)} />}
            {view.tool === 'guests' && <GuestsPage {...toolProps(ctx, index)} remote={remote} />}
            {view.tool === 'factions' && <FactionsPage {...toolProps(ctx, index)} />}
            </ErrorBoundary>
          </div>
        ) : view.kind === 'make' && ctx && index ? (
          <div className="workspace mode-read">
            <ErrorBoundary key={`${view.maker}:${view.path ?? ''}`} what={MAKER_NAMES[view.maker].many}>
              <MakerPage {...toolProps(ctx, index)} maker={view.maker} path={view.path} onPresent={(p) => void flush().then(() => openFloat(handoutHref(p)))} onExport={(n) => startExport(n.title, [itemOf(n)])} onRename={(p) => startRename(p, false)} onDuplicate={(p) => void duplicate(p)} onNotice={setNotice} />
            </ErrorBoundary>
          </div>
        ) : view.kind === 'arms' && ctx && index ? (
          <div className={`workspace mode-read${view.path ? '' : ' tool-scroll'}`}>
            <ErrorBoundary key={view.path ?? ''} what="Coats of arms">
              <ArmsPage {...toolProps(ctx, index)} path={view.path} onRename={(p) => startRename(p, false)} onDuplicate={(p) => void duplicate(p)} onDelete={(p) => startDelete(p, false)} />
            </ErrorBoundary>
          </div>
        ) : view.kind === 'health' ? (
          <div className="workspace mode-read health-scroll">
            <HealthPage tab={view.tab} refreshKey={healthKey} onChanged={refreshIndex} onRename={(p) => startRename(p, false)} onBeforeChange={flush} />
          </div>
        ) : view.kind === 'publish' ? (
          <div className="workspace mode-read health-scroll">
            <PublishPage onBeforeChange={flush} />
          </div>
        ) : view.kind === 'replace' ? (
          <div className="workspace mode-read health-scroll">
            <ReplacePage notes={index?.notes ?? []} onBeforeChange={flush} onChanged={refreshIndex} onRename={(p) => startRename(p, false)} />
          </div>
        ) : view.kind === 'foundry' && ctx ? (
          <div className="workspace mode-read health-scroll">
            <FoundryPage notes={index?.notes ?? []} ctx={ctx} onBeforeChange={flush} onChanged={refreshIndex} />
          </div>
        ) : view.kind === 'backups' ? (
          <div className="workspace mode-read health-scroll">
            <BackupsPage onChanged={refreshIndex} onBeforeChange={flush} onNotice={setNotice} />
          </div>
        ) : !showingNote && pageHtml ? (
          <div className="workspace mode-read page-with-tools">
            {view.kind === 'world' && !playerView && (
              <div className="page-tools">
                <button onClick={exportWorld} title="Save every article for Foundry, as a journal or as Campaign Codex sheets">Export to Foundry</button>
                <a href="#/foundry" title="Put what you changed on Campaign Codex sheets into your articles">Changes from Foundry</a>
              </div>
            )}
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
            {view.kind === 'timeline' && !playerView && ctx && index && <TimelineTools {...toolProps(ctx, index)} />}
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
                onAskClaude={remote ? undefined : () => {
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

      {ctx && index && !playerView && <JourneyPanels {...toolProps(ctx, index)} onDays={travelDays} />}
      {exporting && ctx && <ExportDialog name={exporting.name} items={exporting.items} ctx={ctx} onClose={() => setExporting(null)} />}

      {switcher && index && (
        <QuickSwitcher
          notes={index.notes}
          pages={[...PAGES, ...boardPages(index.files)]}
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
      {historyOf && <HistoryDialog path={historyOf} title={index?.notes.find((n) => n.path === historyOf)?.title ?? historyOf} onClose={() => setHistoryOf(null)} onRestored={() => openPath(historyOf).then(refreshIndex)} />}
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
