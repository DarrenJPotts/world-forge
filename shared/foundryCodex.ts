/**
 * Notes as sheets for Campaign Codex, a module for Foundry VTT. Worldforge saves one file, and the
 * small add-on in foundry/worldforge-codex makes the sheets from it with Codex's own functions.
 */
import type { Frontmatter } from './markdown';
import { isSecretKey } from './render';
import { questState } from './campaign';
import type { NoteMeta } from './types';

/** Codex's own names: a "tag" is a faction, and a "shop" is any place inside another ("Entry"). */
export type CodexKind = 'npc' | 'tag' | 'location' | 'region' | 'shop' | 'quest';
export const CODEX_NAMES: Record<CodexKind, [one: string, many: string]> = {
  npc: ['person', 'people'],
  tag: ['faction', 'factions'],
  // Which of the two a place becomes is only certain once its note has been read.
  region: ['place', 'places'],
  location: ['place', 'places'],
  shop: ['entry (a building)', 'entries (buildings)'],
  quest: ['quest', 'quests'],
};

export interface CodexObjective {
  text: string;
  done: boolean;
  /** Written where players can read it. */
  visible: boolean;
}
export interface CodexSheet {
  /** The note's path: importing it again changes the same sheet. */
  key: string;
  /** The sheet that is this note's own, when the note was made from one or has been renamed since. */
  sheet?: string;
  kind: CodexKind;
  name: string;
  /** Whether players may see the article in Worldforge. */
  visible: boolean;
  /** What players may read, as HTML. */
  info: string;
  /** What only the GM may. */
  notes: string;
  /** Name of a picture in the file. */
  image: string | null;
  links: { to: string; how: 'with' | 'inside' | 'giver' }[];
  quest?: { state: ReturnType<typeof questState>; objectives: CodexObjective[] };
}
export interface CodexFile {
  format: 'worldforge-codex';
  version: 1;
  name: string;
  sheets: CodexSheet[];
  /** Pictures by file name, as data: addresses. */
  pictures: Record<string, string>;
}

const REGION = /\b(region|country|kingdom|realm|empire|province|duchy|county|barony|continent|territory|land|island|world)\b/i;

/** Notes that other places are in: Codex can only put a place inside a region. */
export const widePlaces = (notes: NoteMeta[]) =>
  new Set(notes.filter((n) => /^(settlement|location|region|country)$/i.test(n.type ?? '')).flatMap((n) => (n.ties ?? []).filter((t) => t.kind === 'within' && !t.gm).map((t) => t.path)));

/** What a note becomes, or null when Codex has nothing like it. */
export function codexKind(meta: Pick<NoteMeta, 'type' | 'path'>, wide: Set<string>, locationType?: unknown): CodexKind | null {
  switch ((meta.type ?? '').toLowerCase()) {
    case 'character':
    case 'npc':
    case 'person':
      return 'npc';
    case 'organization':
    case 'organisation':
    case 'faction':
      return 'tag';
    case 'region':
    case 'country':
      return 'region';
    case 'settlement':
    case 'city':
    case 'town':
    case 'village':
      return 'location';
    case 'location':
      return wide.has(meta.path) || (typeof locationType === 'string' && REGION.test(locationType)) ? 'region' : 'location';
    case 'building':
      return 'shop';
    case 'quest':
      return 'quest';
    default:
      return null;
  }
}

/** What a sheet is linked to. What only the GM knows is left to the text of the GM's notes: players see links. */
export function codexLinks(meta: NoteMeta, data: Frontmatter, lookup: (target: string) => NoteMeta | null): CodexSheet['links'] {
  const out: CodexSheet['links'] = [];
  const add = (to: string | undefined, how: CodexSheet['links'][number]['how']) => {
    if (to && to !== meta.path && !out.some((l) => l.to === to)) out.push({ to, how });
  };
  if ((meta.type ?? '').toLowerCase() === 'quest') {
    for (const [key, value] of Object.entries(data)) {
      const k = key.toLowerCase();
      if (isSecretKey(key) || !/^(quest_giver|giver|location|related)$/.test(k)) continue;
      for (const v of [value].flat(3)) {
        if (typeof v !== 'string') continue;
        const names = [...v.matchAll(/\[\[([^\]|#]+)/g)].map((m) => m[1]);
        for (const n of names.length ? names : [v]) add(n.trim() ? lookup(n.trim())?.path : undefined, /giver$/.test(k) ? 'giver' : 'with');
      }
    }
  }
  for (const t of meta.ties ?? []) if (!t.gm && (t.kind === 'within' || t.kind === 'lives')) add(t.path, 'inside');
  for (const t of meta.ties ?? []) if (!t.gm && (t.kind === 'base' || t.kind === 'happened')) add(t.path, 'with');
  for (const r of meta.relations ?? []) if (!r.gm) add(r.path, 'with');
  return out;
}

/** Links and pictures as they stand in the file, for the add-on to fill in. */
export const codexLink = (key: string, label: string) => `@UUID[worldforge:${encodeURIComponent(key)}]{${label.replace(/[{}]/g, '')}}`;
export const codexPicture = (name: string) => `worldforge-picture:${name}`;

/** The same picture always gets the same name, so it is only stored once. */
export function pictureName(dataUrl: string): string | null {
  const ext = /^data:image\/(png|jpeg|webp|gif);base64,/.exec(dataUrl)?.[1];
  if (!ext) return null;
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < dataUrl.length; i++) {
    const c = dataUrl.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = (Math.imul(b ^ c, 0x5bd1e995) + (a >>> 13)) >>> 0;
  }
  return `${a.toString(36)}${b.toString(36)}${dataUrl.length.toString(36)}.${ext === 'jpeg' ? 'jpg' : ext}`;
}

export const codexFileName = (name: string) => `codex-${name.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-') || 'world'}.json`;
