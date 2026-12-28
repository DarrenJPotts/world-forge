/**
 * State shared by every window: fights, planner boards, quick notes and pinned notes. Changes show
 * here at once, are saved shortly after, and reach the other windows through the app's event
 * stream (App.tsx passes them on as `wf-table` events).
 */
import { useSyncExternalStore } from 'react';
import { newEncounter, type Encounter } from '../shared/campaign';
import { systemOf, type SystemId } from '../shared/rules';
import type { Suggestions } from '../shared/suggestions';

const ME = Math.random().toString(36).slice(2);
const headers = { 'Content-Type': 'application/json', 'X-Worldforge': '1' };

export class Shared<T extends object> {
  private value: T;
  private loaded = false;
  private started = false;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  constructor(private name: string, private empty: T) {
    this.value = empty;
  }
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    this.start();
    return () => void this.listeners.delete(f);
  };
  get = () => this.value;
  ready = () => this.loaded;
  private put(v: T) {
    this.value = v;
    this.listeners.forEach((f) => f());
  }
  async load() {
    const v = await fetch(`/api/table/${this.name}`).then((r) => (r.ok ? r.json() : null), () => null);
    // Something changed here while it loaded: that is newer.
    if (this.dirty) return;
    this.loaded = true;
    this.put(v ? { ...this.empty, ...v } : this.empty);
  }
  private start() {
    if (this.started) return;
    this.started = true;
    window.addEventListener('wf-table', (e) => {
      const d = (e as CustomEvent<{ name: string; value: T; by: string } | null>).detail;
      if (!d) return void this.load(); // the connection was lost for a while
      if (d.name !== this.name || d.by === ME || this.dirty) return;
      this.loaded = true;
      this.put({ ...this.value, ...d.value });
    });
    window.addEventListener('pagehide', () => this.save(true));
    void this.load();
  }
  set = (change: (v: T) => T) => {
    const next = change(this.value);
    if (next === this.value) return;
    this.put(next);
    this.dirty = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), 200);
  };
  private save(leaving = false) {
    if (!this.dirty) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const sent = this.value;
    fetch(`/api/table/${this.name}`, { method: 'PUT', headers, body: JSON.stringify({ value: sent, by: ME }), keepalive: leaving }).then(
      (r) => {
        if (!r.ok) return void (this.timer = setTimeout(() => this.save(), 3000));
        if (this.value === sent) this.dirty = false;
      },
      () => void (this.timer = setTimeout(() => this.save(), 3000)),
    );
  }
}

export interface Fights {
  list: Encounter[];
  open: string | null;
}

export type PanelKind = 'note' | 'party' | 'fight' | 'quests' | 'rules' | 'jot';
export interface BoardPanel {
  id: string;
  kind: PanelKind;
  path?: string;
  text?: string;
  /** Columns out of 12, and height in rows. */
  w: number;
  h: number;
}
export interface Board {
  id: string;
  name: string;
  panels: BoardPanel[];
}
export interface Planner {
  boards: Board[];
  open: string | null;
}

/** Notes and folders kept at the top of the sidebar, by path. */
export interface Pins {
  paths: string[];
}

export const pins = new Shared<Pins>('pins', { paths: [] });
export const togglePin = (path: string) => pins.set((p) => ({ paths: p.paths.includes(path) ? p.paths.filter((x) => x !== path) : [...p.paths, path] }));

/** Questions in the guide that don't matter for this world: [the question, the note it is about]. */
/** Read here; changed one at a time through the server (guestsApi.settle). */
export const suggestions = new Shared<Suggestions>('suggestions', { list: [] });
export const guide = new Shared<{ skip: [string, string][] }>('guide', { skip: [] });

/** The session screen: which session (null for the latest), and the quick notes of each. */
export interface SessionState {
  open: string | null;
  jots: Record<string, { text: string }>;
}
export const session = new Shared<SessionState>('session', { open: null, jots: {} });

export const fights = new Shared<Fights>('fight', { list: [], open: null });
export const planner = new Shared<Planner>('planner', { boards: [], open: null });

export function useShared<T extends object>(s: Shared<T>): T {
  return useSyncExternalStore(s.subscribe, s.get);
}

/** Whose rules this vault plays by (see shared/rules.ts). */
export const rules = new Shared<{ system?: string }>('rules', {});
export const useSystem = (): SystemId => systemOf(useShared(rules).system);
export const systemNow = (): SystemId => systemOf(rules.get().system);

/** The fight being run, made when there is none. */
export function editFight(change: (e: Encounter) => Encounter) {
  fights.set((f) => {
    const open = f.list.find((e) => e.id === f.open) ?? f.list[0];
    if (open) return { open: open.id, list: f.list.map((e) => (e.id === open.id ? change(e) : e)) };
    const made = change(newEncounter(undefined, systemNow()));
    return { list: [made], open: made.id };
  });
}

export function startFight(e: Encounter) {
  fights.set((f) => ({ list: [...f.list, e], open: e.id }));
}
