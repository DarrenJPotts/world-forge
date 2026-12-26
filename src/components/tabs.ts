// Open tabs, as in Obsidian or VS Code. Each tab remembers one page of the app by its
// address (#/note/..., #/category/..., #/timeline); the address bar always shows the
// active tab's page, so the rest of the app needs to know nothing about tabs.
// These functions are pure: they take the tabs and return new ones.

export interface Tab {
  id: string;
  hash: string;
}

export interface Tabs {
  tabs: Tab[];
  active: string | null;
}

export const NO_TABS: Tabs = { tabs: [], active: null };

let counter = 0;
export const newTabId = () => `t${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Two addresses for the same page (one may be percent-encoded differently). */
export function samePage(a: string, b: string): boolean {
  const norm = (h: string) => {
    try {
      return decodeURIComponent(h).toLowerCase();
    } catch {
      return h.toLowerCase();
    }
  };
  return norm(a) === norm(b);
}

const find = (t: Tabs, hash: string) => t.tabs.find((tab) => samePage(tab.hash, hash));

/**
 * The page in the active tab changed (a link, the sidebar, Back). It replaces what that
 * tab showed, unless the page is already open in another tab, which is then brought forward.
 */
export function navigate(t: Tabs, hash: string, id = newTabId()): Tabs {
  const active = t.tabs.find((tab) => tab.id === t.active);
  if (active && samePage(active.hash, hash)) return t;
  const existing = find(t, hash);
  if (existing) return { ...t, active: existing.id };
  if (!active) return { tabs: [...t.tabs, { id, hash }], active: id };
  return { ...t, tabs: t.tabs.map((tab) => (tab === active ? { ...tab, hash } : tab)) };
}

/** Open a page in a new tab next to the active one (or bring it forward if already open). */
export function openInNewTab(t: Tabs, hash: string, id = newTabId(), focus = true): Tabs {
  const existing = find(t, hash);
  if (existing) return focus ? { ...t, active: existing.id } : t;
  const at = t.tabs.findIndex((tab) => tab.id === t.active);
  const tabs = [...t.tabs];
  tabs.splice(at < 0 ? tabs.length : at + 1, 0, { id, hash });
  return { tabs, active: focus || !t.active ? id : t.active };
}

/** Close a tab; closing the active one brings forward its right neighbour, or else its left. */
export function closeTab(t: Tabs, id: string): Tabs {
  const at = t.tabs.findIndex((tab) => tab.id === id);
  if (at < 0) return t;
  const tabs = t.tabs.filter((tab) => tab.id !== id);
  if (t.active !== id) return { ...t, tabs };
  const next = tabs[at] ?? tabs[at - 1] ?? null;
  return { tabs, active: next?.id ?? null };
}

/** Close every tab but one. */
export function closeOthers(t: Tabs, id: string): Tabs {
  const keep = t.tabs.find((tab) => tab.id === id);
  return keep ? { tabs: [keep], active: keep.id } : t;
}

/** Move a tab to a new position (drag and drop). */
export function moveTab(t: Tabs, id: string, to: number): Tabs {
  const from = t.tabs.findIndex((tab) => tab.id === id);
  if (from < 0) return t;
  const tabs = [...t.tabs];
  const [tab] = tabs.splice(from, 1);
  tabs.splice(Math.max(0, Math.min(to > from ? to - 1 : to, tabs.length)), 0, tab);
  return { ...t, tabs };
}

/** The tab `step` places away from the active one, wrapping round (Ctrl+Tab). */
export function cycle(t: Tabs, step: number): Tab | null {
  if (!t.tabs.length) return null;
  const at = Math.max(0, t.tabs.findIndex((tab) => tab.id === t.active));
  return t.tabs[(((at + step) % t.tabs.length) + t.tabs.length) % t.tabs.length];
}

/** Tabs saved last time, with the tabs opened since the page loaded added in after them. */
export function restore(saved: Tabs, current: Tabs): Tabs {
  let t: Tabs = { tabs: saved.tabs.filter((tab) => tab && typeof tab.hash === 'string' && tab.hash.startsWith('#/')), active: saved.active };
  for (const tab of current.tabs) t = openInNewTab(t, tab.hash, tab.id, tab.id === current.active);
  if (current.active) {
    const shown = current.tabs.find((tab) => tab.id === current.active);
    const match = shown && find(t, shown.hash);
    if (match) t = { ...t, active: match.id };
  }
  if (!t.tabs.some((tab) => tab.id === t.active)) t = { ...t, active: t.tabs[0]?.id ?? null };
  return t;
}

/** Drop tabs for notes and folders that no longer exist (deleted or renamed), except the one in view. */
export function pruneMissing(t: Tabs, exists: (path: string, isFolder: boolean) => boolean): Tabs {
  const tabs = t.tabs.filter((tab) => {
    const m = /^#\/(note|folder)\/(.+)$/.exec(tab.hash);
    if (tab.id === t.active || !m) return true;
    try {
      return exists(decodeURIComponent(m[2]), m[1] === 'folder');
    } catch {
      return true;
    }
  });
  return tabs.length === t.tabs.length ? t : { ...t, tabs };
}

const storageKey = (vault: string) => `wf.tabs:${vault}`;

export function loadTabs(vault: string): Tabs {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(vault)) ?? 'null') as Tabs | null;
    return raw && Array.isArray(raw.tabs) ? raw : NO_TABS;
  } catch {
    return NO_TABS;
  }
}

export function saveTabs(vault: string, t: Tabs) {
  try {
    localStorage.setItem(storageKey(vault), JSON.stringify(t));
  } catch {
    // Storage full or blocked: tabs just won't be remembered.
  }
}
