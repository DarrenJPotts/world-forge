/** What the players are shown: their screen, and what was revealed to them while playing. */
import { api } from './api';
import { setFrontmatterField } from '../shared/frontmatter';
import { showOnMap } from '../shared/maps';
import type { MapList } from '../shared/mapshapes';
import type { NoteMeta } from '../shared/types';
import { editNote } from './components/tableParts';
import { Shared } from './table';

/** On the players' screen: a note (its handout, map or picture), or a picture from the vault. */
export type Shown = { kind: 'note'; path: string } | { kind: 'picture'; file: string };
export const screen = new Shared<{ show: Shown | null }>('screen', { show: null });

/** Something players learned at the table, newest first. */
export interface Known {
  id: string;
  /** `seen`: it was on their screen, but its article is still hidden. */
  how: 'revealed' | 'seen';
  what: 'note' | 'pin' | 'picture';
  /** The note, the map a pin is on, or the picture's file. */
  path: string;
  /** For pins and pictures; notes go by their own title. */
  name?: string;
  /** The session it happened in. */
  session: string | null;
}
export const known = new Shared<{ list: Known[] }>('known', { list: [] });

/** The session being played, for what is learned while its screen is open. */
let playing: string | null = null;
export const setPlaying = (key: string | null) => void (playing = key);

export function learn(k: Omit<Known, 'id' | 'session'>) {
  known.set((v) => {
    const same = v.list.find((x) => x.what === k.what && x.path === k.path && x.name === k.name);
    // Seen first and revealed after is one thing learned, not two.
    if (same && (same.how === 'revealed' || same.how === k.how)) return v;
    return { list: [{ ...k, id: Math.random().toString(36).slice(2, 10), session: same?.session ?? playing }, ...v.list.filter((x) => x !== same)] };
  });
}
export const forget = (id: string) => known.set((v) => ({ list: v.list.filter((x) => x.id !== id) }));

export function putOnScreen(show: Shown | null, title?: string) {
  screen.set(() => ({ show }));
  if (show?.kind === 'note') learn({ how: 'seen', what: 'note', path: show.path });
  if (show?.kind === 'picture') learn({ how: 'seen', what: 'picture', path: show.file, name: title ?? show.file.split('/').pop()!.replace(/\.\w+$/, '') });
}

/** Lets players see a note (on their site once published, and in Player view), or hides it again. */
export async function setKnown(note: NoteMeta, show: boolean): Promise<void> {
  // `gm: true` wins over everything else, so it has to go first.
  if (show && note.gm) await editNote(note.path, (raw) => setFrontmatterField(raw, 'gm', null));
  await api.setVisibility(note.path, show ? 'shown' : 'hidden');
  if (show) learn({ how: 'revealed', what: 'note', path: note.path });
  else known.set((v) => ({ list: v.list.filter((x) => x.what !== 'note' || x.path !== note.path) }));
}

/** Asked for from a pin's or region's popup on a map. */
export interface MapReveal {
  map: string;
  kind: MapList;
  src: number;
  label: string;
  show: boolean;
}
export async function revealOnMap(r: MapReveal, note: NoteMeta | null): Promise<void> {
  // Players don't get a pin that leads to an article they can't see.
  if (r.show && note && !note.publish) await setKnown(note, true);
  await editNote(r.map, (raw) => showOnMap(raw, r.kind, r.src, r.show));
  if (r.show) learn({ how: 'revealed', what: 'pin', path: r.map, name: r.label });
  else known.set((v) => ({ list: v.list.filter((x) => x.what !== 'pin' || x.path !== r.map || x.name !== r.label) }));
}
