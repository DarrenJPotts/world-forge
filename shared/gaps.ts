/**
 * What the world is still missing: a town with no ruler, a religion nobody follows, a person who
 * wants nothing. Each gap is one question, and the answer is written into the note it belongs in.
 */
import { linkValue } from './details';
import { addToField, setFrontmatterField } from './frontmatter';
import type { IdeaKind } from './ideas';
import type { TieKind } from './lore';
import type { ShownRelation } from './relations';
import { FACTION_TYPE, isArchived, type NoteMeta } from './types';

export type GapGroup = 'people' | 'places' | 'factions' | 'beliefs' | 'plot';
export const GAP_GROUPS: Record<GapGroup, string> = { people: 'People', places: 'Places', factions: 'Factions', beliefs: 'Cultures and beliefs', plot: 'Quests, events and items' };

interface Rule {
  id: string;
  group: GapGroup;
  /** `{}` stands for the note's title. */
  ask: string;
  why?: string;
  /** What asks loudest: 1 to 5. */
  weight: number;
  types: RegExp;
  /** The detail the answer goes in; any of `also` filled in counts as answered. */
  key: string;
  also?: string[];
  /** Answered by naming somebody or something: written in that note, under the key for its kind. */
  into?: Record<string, string>;
  /** The kinds of note offered as an answer. */
  names?: string[];
  /** Answered when any note is tied to this one in one of these ways. */
  ties?: TieKind[];
  /** Answered by a relation of this kind, written on either side. */
  relation?: ShownRelation['kind'];
  long?: boolean;
  number?: boolean;
  /** Several answers may be given, so a new one is added to those there. */
  many?: boolean;
  idea?: IdeaKind;
  when?: (n: NoteMeta) => boolean;
}

const PLACE = /^(settlement|location|building)$/;
const alive = (n: NoteMeta) => !n.dead && !n.player && !n.party;
const open = (n: NoteMeta) => !n.quest || !/^(done|completed|failed)$/.test(n.quest.state);

const RULES: Rule[] = [
  { id: 'want', group: 'people', ask: 'What does {} want?', why: 'Only you see this. It tells you what they do when the party isn’t there.', weight: 5, types: /^character$/, key: 'gm_motive', also: ['motive', 'goal', 'gm_goal', 'gm_want'], long: true, idea: 'want', when: alive },
  { id: 'where', group: 'people', ask: 'Where is {} to be found?', weight: 4, types: /^character$/, key: 'location', also: ['home', 'residence'], names: ['settlement', 'building', 'location'], when: alive },
  { id: 'hides', group: 'people', ask: 'What is {} hiding?', why: 'Only you see this.', weight: 2, types: /^character$/, key: 'gm_secret', also: ['secret'], long: true, idea: 'secret', when: alive },
  { id: 'voice', group: 'people', ask: 'How does {} talk?', why: 'Only you see this.', weight: 1, types: /^character$/, key: 'gm_voice', also: ['voice'], long: true, idea: 'voice', when: alive },
  { id: 'ruler', group: 'places', ask: 'Who rules {}?', weight: 5, types: /^settlement$/, key: 'ruler', also: ['leader', 'rulers', 'mayor', 'lord', 'government', 'held_by'], names: ['character', 'organization', 'faction'], relation: 'leader' },
  { id: 'trouble', group: 'places', ask: 'What’s wrong in {}?', why: 'Only you see this. A place with a problem is a place with an adventure in it.', weight: 4, types: PLACE, key: 'gm_trouble', also: ['trouble'], long: true, idea: 'trouble' },
  { id: 'lives', group: 'places', ask: 'Who lives in {}?', why: 'Name someone who isn’t anywhere yet.', weight: 3, types: /^settlement$/, key: 'location', ties: ['lives'], into: { character: 'location' } },
  { id: 'trade', group: 'places', ask: 'What is {} known for making or selling?', weight: 2, types: /^settlement$/, key: 'trade', also: ['trades', 'exports'], idea: 'trade' },
  { id: 'region', group: 'places', ask: 'What region is {} in?', weight: 2, types: /^settlement$/, key: 'region', also: ['country', 'location', 'district'], names: ['location'] },
  { id: 'stands', group: 'places', ask: 'Where does {} stand?', weight: 4, types: /^building$/, key: 'location', also: ['region', 'district'], names: ['settlement', 'location'] },
  { id: 'enemy', group: 'factions', ask: 'Who stands in the way of {}?', why: 'A faction with no enemy has already won.', weight: 5, types: FACTION_TYPE, key: 'enemies', also: ['enemy', 'rivals', 'rival'], names: ['organization', 'faction', 'character', 'religion'], relation: 'enemy', many: true },
  { id: 'goal', group: 'factions', ask: 'What is {} trying to do?', why: 'Only you see this. It appears under What’s going on, where you can move it along.', weight: 5, types: FACTION_TYPE, key: 'gm_goal', also: ['goal', 'goals'], long: true },
  { id: 'leader', group: 'factions', ask: 'Who leads {}?', weight: 4, types: FACTION_TYPE, key: 'leader', also: ['leaders', 'head', 'lord', 'ruler'], names: ['character'], relation: 'leader' },
  { id: 'base', group: 'factions', ask: 'Where is {} based?', weight: 2, types: FACTION_TYPE, key: 'headquarters', also: ['location', 'seat', 'capital', 'base', 'region'], names: ['settlement', 'building', 'location'] },
  { id: 'follows', group: 'beliefs', ask: 'Who follows {}?', why: 'Name a person, a culture or a place.', weight: 5, types: /^(religion|deity)$/, key: 'worshippers', also: ['followers'], ties: ['faith'], into: { character: 'religion', culture: 'religions', settlement: 'religions', species: 'religions' } },
  { id: 'worships', group: 'beliefs', ask: 'Who or what does {} worship?', weight: 3, types: /^religion$/, key: 'deities', also: ['deity', 'gods', 'god'], names: ['deity'], many: true },
  { id: 'people', group: 'beliefs', ask: 'Who belongs to {}, or where do they live?', why: 'Name a person or a place.', weight: 5, types: /^culture$/, key: 'homeland', ties: ['culture'], into: { character: 'culture', settlement: 'cultures', location: 'cultures' } },
  { id: 'kin', group: 'beliefs', ask: 'Which person or culture is {}?', weight: 3, types: /^species$/, key: 'species', ties: ['species'], into: { character: 'species', culture: 'species' } },
  { id: 'home', group: 'beliefs', ask: 'Where do {} come from?', weight: 2, types: /^(culture|species)$/, key: 'homeland', also: ['origin'], names: ['location', 'settlement'] },
  { id: 'speaks', group: 'beliefs', ask: 'Who speaks {}?', why: 'Name a culture, a species or a person.', weight: 4, types: /^language$/, key: 'speakers', ties: ['speaks'], into: { culture: 'languages', species: 'languages', character: 'languages' } },
  { id: 'giver', group: 'plot', ask: 'Who wants {} done?', weight: 4, types: /^quest$/, key: 'quest_giver', also: ['giver', 'patron'], names: ['character', 'organization', 'faction'], when: open },
  { id: 'place', group: 'plot', ask: 'Where does {} take place?', weight: 3, types: /^(quest|event|conflict)$/, key: 'location', also: ['region', 'settlement', 'locations'], names: ['settlement', 'location', 'building'], when: open },
  { id: 'year', group: 'plot', ask: 'In what year was {}?', why: 'It then takes its place on the timeline.', weight: 5, types: /^(event|conflict)$/, key: 'year', also: ['date'], number: true },
  { id: 'owner', group: 'plot', ask: 'Who has {} now?', weight: 3, types: /^item$/, key: 'owner', also: ['location', 'held_by', 'bearer', 'wielder'], names: ['character', 'settlement', 'location', 'building'] },
];

/** Asked of any note of a known kind that has next to nothing in it. */
const EMPTY: Omit<Rule, 'group' | 'types'> = { id: 'what', ask: '{} is nearly empty. What would you say about it in one sentence?', weight: 4, key: 'summary', long: true };
const groupOf = (type: string): GapGroup | null =>
  type === 'character' ? 'people' : PLACE.test(type) ? 'places' : FACTION_TYPE.test(type) ? 'factions' : /^(religion|deity|culture|species|language)$/.test(type) ? 'beliefs' : /^(quest|event|conflict|item)$/.test(type) ? 'plot' : null;

export interface Gap {
  rule: string;
  path: string;
  title: string;
  group: GapGroup;
  ask: string;
  why?: string;
  key: string;
  names?: string[];
  into?: Record<string, string>;
  long?: boolean;
  number?: boolean;
  many?: boolean;
  idea?: IdeaKind;
}

/**
 * The questions to answer, the ones that matter most first: notes that much else points to come
 * before the rest, and nobody is asked about twice before everybody has been asked about once.
 */
export function gapsIn(notes: NoteMeta[], relations?: Map<string, ShownRelation[]>): Gap[] {
  const live = notes.filter((n) => !n.drawing && !n.home && !isArchived(n.path) && n.type);
  const tied = new Map<string, Set<TieKind>>();
  const byPath = new Map(live.map((n) => [n.path, n]));
  const tie = (path: string, kind: TieKind) => void tied.set(path, (tied.get(path) ?? new Set()).add(kind));
  const inbound = new Map<string, number>();
  for (const n of live) {
    for (const t of n.ties ?? []) {
      // "location" also says where a building stands; only people count as living somewhere.
      if (t.kind === 'lives' && n.type !== 'character') continue;
      tie(t.path, t.kind);
      // Someone at the inn lives in the town.
      if (t.kind === 'lives') for (const up of byPath.get(t.path)?.ties ?? []) if (up.kind === 'lives' || up.kind === 'within') tie(up.path, 'lives');
    }
    for (const l of new Set(n.links)) if (l !== n.path) inbound.set(l, (inbound.get(l) ?? 0) + 1);
  }
  const found: { gap: Gap; weight: number }[][] = [];
  for (const n of live) {
    const filled = new Set(n.filled ?? []);
    const type = n.type!;
    const mine: { gap: Gap; weight: number }[] = [];
    const add = (r: Omit<Rule, 'group' | 'types'>, group: GapGroup) =>
      mine.push({
        weight: r.weight * 2 + Math.min(8, inbound.get(n.path) ?? 0),
        gap: { rule: r.id, path: n.path, title: n.title, group, ask: r.ask.replace('{}', () => n.title), key: r.key, ...(r.why ? { why: r.why } : {}), ...(r.names ? { names: r.names } : {}), ...(r.into ? { into: r.into } : {}), ...(r.long ? { long: true } : {}), ...(r.number ? { number: true } : {}), ...(r.many ? { many: true } : {}), ...(r.idea ? { idea: r.idea } : {}) },
      });
    for (const r of RULES) {
      if (!r.types.test(type) || (r.when && !r.when(n))) continue;
      // Naming someone else answers it in their note, so this note's own key says nothing there.
      if ([...(r.into && r.id !== 'follows' && r.id !== 'speaks' ? [] : [r.key]), ...(r.also ?? [])].some((k) => filled.has(k))) continue;
      if (r.ties?.some((k) => tied.get(n.path)?.has(k))) continue;
      if (r.relation && relations?.get(n.path)?.some((x) => x.kind === r.relation)) continue;
      if (r.id === 'year' && n.year !== null) continue;
      add(r, r.group);
    }
    const group = groupOf(type);
    if (group && !n.summary && (n.words ?? 99) < 25) add(EMPTY, group);
    if (mine.length) found.push(mine.sort((a, b) => b.weight - a.weight));
  }
  const rounds = Math.max(0, ...found.map((f) => f.length));
  return Array.from({ length: rounds }, (_, i) => found.flatMap((f) => (f[i] ? [f[i]] : [])).sort((a, b) => b.weight - a.weight || a.gap.title.localeCompare(b.gap.title))).flat().map((x) => x.gap);
}

/** The notes that can be named as the answer; people who are nowhere yet come first for a place. */
export function answersFor(gap: Gap, notes: NoteMeta[]): NoteMeta[] {
  const types = gap.into ? Object.keys(gap.into) : gap.names;
  if (!types) return [];
  const taken = (n: NoteMeta) => (gap.into && n.filled?.includes(gap.into[n.type!]) ? 1 : 0);
  return notes
    .filter((n) => !n.drawing && !isArchived(n.path) && n.path !== gap.path && types.includes(n.type ?? '') && !(gap.into && n.dead))
    .sort((a, b) => taken(a) - taken(b) || types.indexOf(a.type!) - types.indexOf(b.type!) || a.title.localeCompare(b.title));
}

/** Which note an answer changes, and how. Null when it names something there is no note for. */
export function answer(gap: Gap, text: string, notes: NoteMeta[]): { path: string; edit: (raw: string) => string } | null {
  const said = text.trim();
  if (!said) return null;
  if (gap.into) {
    const want = said.replace(/^\[\[|\]\]$/g, '').toLowerCase();
    const who = answersFor(gap, notes).find((n) => n.title.toLowerCase() === want || n.aliases.some((a) => a.toLowerCase() === want));
    if (!who) return null;
    const own = notes.find((n) => n.path === gap.path)!;
    return { path: who.path, edit: (raw) => addToField(raw, gap.into![who.type!], linkTo(own, notes)) };
  }
  if (gap.number) {
    const year = /^-?\d+$/.test(said) ? Number(said) : null;
    return year === null ? null : { path: gap.path, edit: (raw) => setFrontmatterField(raw, gap.key, year) };
  }
  const value = gap.names ? linkValue(said, notes) : said;
  return { path: gap.path, edit: (raw) => (gap.many ? addToField(raw, gap.key, value) : setFrontmatterField(raw, gap.key, value)) };
}

/** A link that finds this note, even when another has the same name. */
function linkTo(n: NoteMeta, notes: NoteMeta[]): string {
  const file = n.path.slice(n.path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  const same = notes.filter((x) => x.path.toLowerCase().endsWith(`/${file.toLowerCase()}.md`) || x.path.toLowerCase() === `${file.toLowerCase()}.md`).length;
  const target = same > 1 ? n.path.replace(/\.md$/i, '') : file;
  return target === n.title ? `[[${target}]]` : `[[${target}|${n.title}]]`;
}
