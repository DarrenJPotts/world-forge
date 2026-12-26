/** Tabs, the side pane, floating windows, and dragging between them. */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { api, noteHref } from '../api';
import type { DesktopStatus, NoteMeta, VaultIndex, VaultInfo } from '../../shared/types';
import { NO_TABS, closeTab, cycle, loadTabs, moveTab, navigate, openInNewTab, pruneMissing, restore, samePage, saveTabs, type Tab, type Tabs } from '../components/tabs';
import { EMBED, FLOAT, FOREIGN_TAB, PAGE_PARAMS, PANE_MSG, SIDE, TAB_DRAG, WIN, type PaneMessage } from './route';

interface Options {
  info: VaultInfo | null;
  index: VaultIndex | null;
  homeMeta: NoteMeta | undefined;
  desktop: DesktopStatus | null;
  /** Saves what is typed. */
  flush: () => Promise<void>;
  tabs: Tabs;
  setTabs: Dispatch<SetStateAction<Tabs>>;
  setError: (message: string | null) => void;
  /** Ctrl+T: choose a page for a new tab. */
  onNewTab: () => void;
}

export function usePanes({ info, index, homeMeta, desktop, flush, tabs, setTabs, setError, onNewTab }: Options) {
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const tabsLoaded = useRef(false);
  const closedTabs = useRef<string[]>([]);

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
        onNewTab();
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
  }, [openTab, closeTabId, selectTab, toOtherPane, onNewTab]);

  return {
    homeHash, sideFrame, panesRef, side, setSide, sideWidth, setSideWidth, toOtherPane, dropZone, setDropZone, closeSide, startResize,
    selectTab, closeTabId, openTab, openFloat, pinned, togglePin, takeFromOther, onPaneDragOver, onPaneDrop,
  };
}
