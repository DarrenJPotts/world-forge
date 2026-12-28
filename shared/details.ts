/**
 * A note's details (its frontmatter) as a form: which fields a kind of article has, how each
 * is filled in, and how a value is written back.
 */
import YAML from 'yaml';
import { linkText } from './campaign';
import { BUILTIN_TEMPLATES } from './templates';
import { basename } from './resolver';
import { TYPES, typeSingular, type NoteMeta } from './types';

export type FieldKind = 'text' | 'long' | 'number' | 'check' | 'link' | 'links' | 'list' | 'image' | 'complex';

/** Fields with a place of their own at the top of the form, or no place in it at all. */
export const MAIN_FIELDS = ['type', 'publish', 'summary', 'image', 'banner', 'tags', 'aliases', 'quote', 'quote_author'];
const HIDDEN = new Set(['position', 'cssclasses', 'cssclass', 'excalidraw-plugin', 'image_aspect', 'foundry_sheet']);

const PLACES = ['settlement', 'location', 'building'];
const PEOPLE = ['character'];
const GROUPS = ['organization', 'faction', 'religion'];

/** Fields that name other articles, and the kinds suggested first. */
const LINKS: Record<string, string[]> = {
  species: ['species'], race: ['species'], location: PLACES, region: PLACES, homeland: PLACES, home: PLACES, birthplace: PLACES, headquarters: [...PLACES, ...GROUPS], home_port: PLACES, capital: PLACES, habitat: PLACES, origin: PLACES,
  ruler: PEOPLE, leader: PEOPLE, owner: PEOPLE, creator: PEOPLE, author: PEOPLE, quest_giver: PEOPLE, giver: PEOPLE, spouse: PEOPLE, mentor: PEOPLE, faction: GROUPS, organization: GROUPS, religion: ['religion', 'deity'], deity: ['deity', 'religion'], culture: ['culture'], language: ['language'], calendar: ['calendar'], map: ['map'],
};
const LINK_LISTS: Record<string, string[]> = {
  parents: PEOPLE, children: PEOPLE, siblings: PEOPLE, allies: [...PEOPLE, ...GROUPS], enemies: [...PEOPLE, ...GROUPS], friends: PEOPLE, rivals: PEOPLE, members: PEOPLE, participants: [...PEOPLE, ...GROUPS], belligerents: GROUPS, deities: ['deity', 'religion'], related: [], languages: ['language'], cultures: ['culture'], religions: ['religion', 'deity'], attended: PEOPLE, deaths: PEOPLE, worshippers: GROUPS, speakers: ['culture', 'species', 'character'],
};
const LONG = new Set(['summary', 'quote', 'recap', 'gm_motive', 'gm_goal', 'gm_secret', 'gm_voice', 'gm_trouble', 'symptoms']);
const IMAGES = new Set(['image', 'banner', 'cover', 'emblem', 'arms']);
const NUMBERS = new Set(['year', 'end', 'session']);
const LISTS = new Set(['tags', 'aliases', 'foes', 'reveal_to', 'domains', 'rulers', 'held_by']);

/** What is usually written in a field; anything else may be typed too. */
export const CHOICES: Record<string, string[]> = {
  status: ['Alive', 'Dead', 'Missing', 'Unknown'],
  settlement_type: ['City', 'Town', 'Village', 'Hamlet', 'Fortress', 'Port', 'Camp'],
  location_type: ['Forest', 'Mountains', 'River', 'Lake', 'Sea', 'Swamp', 'Plains', 'Desert', 'Island', 'Cave', 'Ruins', 'Road'],
  building_type: ['Tavern', 'Temple', 'Castle', 'Shop', 'House', 'Tower', 'Guildhall', 'Prison', 'Library'],
  org_type: ['Guild', 'Noble house', 'Order', 'Army', 'Cult', 'Gang', 'Council', 'Company'],
  item_type: ['Weapon', 'Armour', 'Potion', 'Jewellery', 'Book', 'Relic', 'Tool'],
  rarity: ['Common', 'Uncommon', 'Rare', 'Very rare', 'Unique'],
  danger_level: ['Harmless', 'Low', 'Medium', 'High', 'Deadly'],
};
const QUEST_STATUS = ['Rumour', 'Active', 'On hold', 'Completed', 'Failed'];
export const choicesFor = (key: string, type: string | null) => (key === 'status' && type === 'quest' ? QUEST_STATUS : CHOICES[key] ?? []);

/** The kinds of article suggested first in a field that names one; null when it isn't such a field. */
export const linkTypes = (key: string): string[] | null => LINKS[key] ?? LINK_LISTS[key] ?? null;

const ALIAS: Record<string, string> = { faction: 'organization', session: 'session-prep' };
const templateFields = new Map<string, string[]>();
function fieldsOfType(type: string | null): string[] {
  if (!type) return [];
  const id = ALIAS[type] ?? type;
  if (!templateFields.has(id)) {
    const fm = /^---\n([\s\S]*?)\n---/.exec(BUILTIN_TEMPLATES.find((t) => t.id === id)?.content ?? '');
    let keys: string[] = [];
    try {
      keys = fm ? Object.keys((YAML.parse(fm[1].replace(/\{\{[^}]*\}\}/g, 'x')) as object) ?? {}) : [];
    } catch {
      // A template that isn't plain YAML has no fields to offer.
    }
    templateFields.set(id, keys);
  }
  return templateFields.get(id)!;
}

/** The fields shown for a note, below the main ones: its kind's own, then whatever else it has. */
export function detailFields(type: string | null, data: Record<string, unknown>, extra: string[] = []): string[] {
  const keys = [...fieldsOfType(type), ...Object.keys(data), ...extra];
  return [...new Set(keys)].filter((k) => !MAIN_FIELDS.includes(k) && !HIDDEN.has(k.toLowerCase()));
}

/** Names offered when adding a field. */
export const KNOWN_FIELDS = [...new Set([...BUILTIN_TEMPLATES.flatMap((t) => fieldsOfType(t.id)), ...Object.keys(LINKS), ...Object.keys(LINK_LISTS), 'year', 'end', 'date', 'world_date', 'player', 'party', 'gm', 'reveal_to'])].filter((k) => !MAIN_FIELDS.includes(k)).sort();

export function fieldKind(key: string, value: unknown): FieldKind {
  const k = key.toLowerCase();
  if (Array.isArray(value)) return value.some((v) => v && typeof v === 'object') ? 'complex' : k in LINK_LISTS || k in LINKS ? 'links' : 'list';
  if (value && typeof value === 'object') return 'complex';
  if (typeof value === 'boolean') return 'check';
  if (value == null || value === '') {
    if (k in LINK_LISTS) return 'links';
    if (LISTS.has(k)) return 'list';
    if (k === 'party' || k === 'gm' || k === 'home') return 'check';
  }
  if (IMAGES.has(k)) return 'image';
  if (LONG.has(k) || (typeof value === 'string' && (value.includes('\n') || value.length > 90))) return 'long';
  if (NUMBERS.has(k) && (value == null || value === '' || typeof value === 'number')) return 'number';
  // Text with a link somewhere in it ("the hills by [[Harrow]]") is edited as it is written.
  if (k in LINKS && (value == null || value === '' || !/\[\[/.test(String(value)) || /^\[\[[^[\]]+\]\]$/.test(String(value).trim()))) return 'link';
  return 'text';
}

export function fieldLabel(key: string): string {
  const s = key.replace(/^(gm|secret)[_\- ](?=.)/i, '').replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** How a value reads in the form: a link by its name. */
export const shownValue = (v: unknown): string => (v == null ? '' : typeof v === 'string' && /^\[\[[^[\]]+\]\]$/.test(v.trim()) ? linkText(v.trim()) : String(v));

/** What is written for a typed name: a link to the article of that name, or the text itself. */
export function linkValue(typed: string, notes: NoteMeta[]): string {
  const text = typed.trim();
  if (!text || /\[\[/.test(text)) return text;
  const want = text.toLowerCase();
  const file = (n: NoteMeta) => basename(n.path).replace(/\.md$/i, '');
  const live = notes.filter((n) => !n.drawing);
  const hit = live.find((n) => file(n).toLowerCase() === want) ?? live.find((n) => n.title.toLowerCase() === want) ?? live.find((n) => n.aliases.some((a) => a.toLowerCase() === want));
  if (!hit) return text;
  const name = file(hit);
  const unique = notes.filter((n) => file(n).toLowerCase() === name.toLowerCase()).length === 1;
  const target = unique ? name : hit.path.replace(/\.md$/i, '');
  return target.toLowerCase() === want ? `[[${target}]]` : `[[${target}|${text}]]`;
}

/** Article kinds for the Type menu, by name, without the ones that mean the same. */
export const TYPE_CHOICES = Object.keys(TYPES).filter((t) => t !== 'faction').map((id) => ({ id, name: typeSingular(id) })).sort((a, b) => a.name.localeCompare(b.name));
