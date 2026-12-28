/** Long lists of choices under headings, for the dropdowns. */
import { folderLabel, typeLabel, type NoteMeta } from './types';

/** A heading and what is under it. An empty heading: choices that stand on their own. */
export type Group<T> = [string, T[]];

const KINDS: [string, string[]][] = [
  ['People and beliefs', ['character', 'organization', 'faction', 'species', 'culture', 'language', 'profession', 'religion', 'deity']],
  ['Places', ['settlement', 'location', 'building', 'map']],
  ['For the game', ['session', 'quest', 'encounter', 'creature', 'table', 'handout', 'rule', 'heroic-path']],
  ['Things and magic', ['item', 'vehicle', 'spell', 'condition']],
  ['History and lore', ['event', 'conflict', 'era', 'myth', 'document', 'lore', 'calendar']],
];
const kindAt = (type: string | null) => {
  const i = KINDS.findIndex(([, types]) => types.includes(type ?? ''));
  return i < 0 ? KINDS.length : i;
};
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Puts a list under headings, in the order the headings first come up. */
export function groupBy<T>(list: T[], heading: (t: T) => string): Group<T>[] {
  const groups = new Map<string, T[]>();
  for (const t of list) groups.set(heading(t), [...(groups.get(heading(t)) ?? []), t]);
  return [...groups];
}

/** Kinds of article under the headings above, and any others last. */
export const byKind = <T>(list: T[], type: (t: T) => string | null): Group<T>[] =>
  groupBy([...list].sort((a, b) => kindAt(type(a)) - kindAt(type(b))), (t) => KINDS[kindAt(type(t))]?.[0] ?? 'Other');

/**
 * Notes under the folders they are in, leaving out what those have in common: people in
 * "03 - Characters/NPCs/Harrow" are under "Harrow". At most two folders deep.
 */
export function byFolder(notes: NoteMeta[]): Group<NoteMeta>[] {
  const folders = (n: NoteMeta) => n.path.split('/').slice(0, -1);
  let shared = notes.length ? folders(notes[0]) : [];
  for (const n of notes) {
    const f = folders(n);
    const at = shared.findIndex((x, i) => x !== f[i]);
    if (at >= 0) shared = shared.slice(0, at);
  }
  const under = (n: NoteMeta) => folders(n).slice(shared.length).map(folderLabel).filter((f) => !/^npcs?$/i.test(f)).slice(0, 2);
  // What is not in a smaller folder comes first.
  const sorted = [...notes].sort((a, b) => collator.compare(under(a).join('/'), under(b).join('/')) || collator.compare(a.title, b.title));
  return groupBy(sorted, (n) => under(n).join(' › ') || folderLabel(shared[shared.length - 1] ?? '') || 'No folder');
}

/** Notes by what they are, or by folder when they are all the same kind of thing. */
export function noteGroups(notes: NoteMeta[]): Group<NoteMeta>[] {
  if (new Set(notes.map((n) => typeLabel(n.type))).size < 2) return byFolder(notes);
  const label = (n: NoteMeta) => (n.type ? typeLabel(n.type) : 'Other notes');
  return groupBy([...notes].sort((a, b) => Number(!a.type) - Number(!b.type) || kindAt(a.type) - kindAt(b.type) || collator.compare(label(a), label(b)) || collator.compare(a.title, b.title)), label);
}

/** Sessions by tens, once there are more than ten. */
export const byTens = <T extends { number: number }>(list: T[]): Group<T>[] =>
  list.length <= 10 ? [['', list]] : groupBy(list, ({ number }) => { const from = Math.floor(number / 10) * 10; return `Sessions ${from || 1} to ${from + 9}`; });
