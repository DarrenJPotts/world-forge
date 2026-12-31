/** Journeys planned on maps, kept in the vault (.worldforge/table/journeys.json). */
import { plansFor, type Journey } from '../shared/journey';
import { setRouteStore } from '../shared/travel';
import { Shared } from './table';

export interface SavedJourney extends Journey {
  /** The map's note, and its picture. */
  map: string;
  key: string;
  /** The session prep the legs are written in. */
  prep?: string;
}
export const journeys = new Shared<{ list: SavedJourney[]; paces: Record<string, number> }>('journeys', { list: [], paces: {} });

/** The picture's path, whatever else is in its address. */
const pictureOf = (key: string) => new URL(key, window.location.href).searchParams.get('path') ?? key;
const NONE: Omit<SavedJourney, 'map' | 'key'> = { points: [], names: [], legs: [] };
export const journeyOn = (list: SavedJourney[], map: string, key: string): SavedJourney => list.find((j) => j.map === map && j.key === pictureOf(key)) ?? { ...NONE, map, key: pictureOf(key) };

export function editJourney(map: string, key: string, change: (j: SavedJourney) => SavedJourney) {
  journeys.set((v) => {
    const now = journeyOn(v.list, map, key);
    const next = change(now);
    const keep = next.points.length > 0 || !!next.prep;
    return { ...v, list: [...v.list.filter((j) => j !== now), ...(keep ? [{ ...next, legs: plansFor(next) }] : [])] };
  });
}

// Read when the app starts, so that a map finds its journey.
const listeners = new Set<() => boolean>();
journeys.subscribe(() => listeners.forEach((run) => run() || listeners.delete(run)));
setRouteStore({
  get: (map, key) => journeyOn(journeys.get().list, map, key),
  set: (map, key, route) => editJourney(map, key, (j) => ({ ...j, ...route })),
  listen: (run) => void listeners.add(run),
});
