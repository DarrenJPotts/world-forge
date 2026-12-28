/** The editor's pages and their addresses (#/...), and which pane of the app this is. */
import { MAKERS, type Maker } from '../../shared/makers';
import type { NoteMeta } from '../../shared/types';

/**
 * Side by side: the side pane is this same app in a frame (/?pane=side#...), with its own tabs
 * and editor, and no sidebar or right-hand panel. The panes talk with postMessage.
 */
export const PAGE_PARAMS = new URLSearchParams(window.location.search);
export const SIDE = PAGE_PARAMS.get('pane') === 'side';
/**
 * A floating window (desktop app: Window → Open Page in Floating Window, or a tab's menu): one
 * page with its own tabs, no sidebar or panels, which can stay on top of other programs.
 * WIN is its window's id, for the pin button.
 */
export const FLOAT = PAGE_PARAMS.get('pane') === 'float';
export const WIN = Number(PAGE_PARAMS.get('win')) || 0;
/** Either: the app without its sidebar and right-hand panel. */
export const EMBED = SIDE || FLOAT;
export const PANE_MSG = 'wf-pane';
export type PaneMessage = { type: typeof PANE_MSG; open?: string; close?: boolean; closeHash?: string };
/** Tabs dragged between panes carry their page's address under their pane's own type. */
export const TAB_DRAG = FLOAT ? 'application/x-worldforge-tab-float' : SIDE ? 'application/x-worldforge-tab-side' : 'application/x-worldforge-tab-main';
export const FOREIGN_TAB = FLOAT ? 'application/x-worldforge-tab-none' : SIDE ? 'application/x-worldforge-tab-main' : 'application/x-worldforge-tab-side';

/** The game master's pages for running the campaign. Players never see them. */
export const TOOLS = { session: 'Run session', campaign: 'Campaign', planner: 'Planner', fight: 'Fights', rules: 'Rules', quests: 'Quests', factions: 'What’s going on', calendar: 'Calendar', names: 'Names', guide: 'What’s missing', boards: 'Whiteboards', guests: 'Let others in' } as const;

/** A phone, or a window as narrow as one: one pane at a time, and the sidebar slides over it. */
export const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
export type Tool = keyof typeof TOOLS;

export type Route =
  | { kind: 'tool'; tool: Tool }
  | { kind: 'note'; path: string }
  /** A maker: its list, or one note open in it. */
  | { kind: 'make'; maker: Maker; path?: string }
  /** All the coats of arms, or one open to change. */
  | { kind: 'arms'; path?: string }
  | { kind: 'new'; title: string }
  | { kind: 'category'; slug: string }
  | { kind: 'folder'; path: string }
  | { kind: 'handout'; path: string }
  | { kind: 'screen' }
  | { kind: 'board'; path: string }
  | { kind: 'timeline' }
  | { kind: 'world' }
  | { kind: 'health'; tab?: string }
  /** The web of the world, opened on one note when there is a path. */
  | { kind: 'graph'; path?: string }
  | { kind: 'families'; path?: string }
  | { kind: 'backups' }
  | { kind: 'replace' }
  /** What was changed in Foundry, to put into notes. */
  | { kind: 'foundry' }
  | { kind: 'publish' }
  | { kind: 'sessions' }
  | null;

export function parseHash(h = window.location.hash): Route {
  if (h.startsWith('#/note/')) return { kind: 'note', path: decodeURIComponent(h.slice(7)) };
  if (h.startsWith('#/new/')) return { kind: 'new', title: decodeURIComponent(h.slice(6)) };
  if (h.startsWith('#/category/')) return { kind: 'category', slug: decodeURIComponent(h.slice(11)) };
  if (h.startsWith('#/folder/')) return { kind: 'folder', path: decodeURIComponent(h.slice(9)) };
  if (h.startsWith('#/handout/')) return { kind: 'handout', path: decodeURIComponent(h.slice(10)) };
  if (h.startsWith('#/board/')) return { kind: 'board', path: decodeURIComponent(h.slice(8)) };
  const make = /^#\/make\/([a-z]+)(?:\/(.+))?$/.exec(h);
  if (make && MAKERS.includes(make[1] as Maker)) return { kind: 'make', maker: make[1] as Maker, path: make[2] ? decodeURIComponent(make[2]) : undefined };
  if (h === '#/arms' || h.startsWith('#/arms/')) return { kind: 'arms', path: h.slice(7) ? decodeURIComponent(h.slice(7)) : undefined };
  const tool = h.slice(2);
  if (h.startsWith('#/') && Object.hasOwn(TOOLS, tool)) return { kind: 'tool', tool: tool as Tool };
  if (h === '#/timeline') return { kind: 'timeline' };
  if (h === '#/world') return { kind: 'world' };
  if (h === '#/health' || h.startsWith('#/health/')) return { kind: 'health', tab: h.slice(9) || undefined };
  if (h === '#/graph') return { kind: 'graph' };
  if (h.startsWith('#/graph/')) return { kind: 'graph', path: decodeURIComponent(h.slice(8)) };
  if (h === '#/families' || h.startsWith('#/families/')) return { kind: 'families', path: h.slice(11) ? decodeURIComponent(h.slice(11)) : undefined };
  if (h === '#/screen') return { kind: 'screen' };
  if (h === '#/publish') return { kind: 'publish' };
  if (h === '#/replace') return { kind: 'replace' };
  if (h === '#/foundry') return { kind: 'foundry' };
  if (h === '#/backups') return { kind: 'backups' };
  if (h === '#/sessions') return { kind: 'sessions' };
  return null;
}

/** What the page area shows. A new article is a dialog over it, so not a view. */
export type View = { kind: 'note' } | Exclude<Route, null | { kind: 'note' | 'new' }>;

export function findHome(notes: NoteMeta[]): NoteMeta | undefined {
  const rootNotes = notes.filter((n) => !n.path.includes('/'));
  return (
    notes.find((n) => n.home) ??
    rootNotes.find((n) => /\bhome\b/i.test(n.title)) ??
    rootNotes.find((n) => /\b(index|readme)\b/i.test(n.title))
  );
}
