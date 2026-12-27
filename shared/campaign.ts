/**
 * The game master's side of a campaign, worked out from the notes: the party, the quests
 * and what a fight needs to know about each creature.
 */
import type { Frontmatter } from './markdown';
import { SCENE_BOX_RE } from './prep';
import { isArchived, type NoteMeta } from './types';

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
/** "[[Path/Name|Shown]]" as it reads. */
export const linkText = (s: string) => s.replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, t: string, shown?: string) => shown ?? t.split('#')[0].split('/').pop()!.replace(/\.md$/i, ''));

// ---------------------------------------------------------------------------
// Quests
// ---------------------------------------------------------------------------

export const QUEST_STATES = [
  { id: 'rumour', name: 'Rumours', write: 'Rumour' },
  { id: 'active', name: 'Active', write: 'Active' },
  { id: 'hold', name: 'On hold', write: 'On hold' },
  { id: 'done', name: 'Completed', write: 'Completed' },
  { id: 'failed', name: 'Failed', write: 'Failed' },
] as const;
export type QuestState = (typeof QUEST_STATES)[number]['id'];

export interface QuestInfo {
  state: QuestState;
  giver: string;
  location: string;
  reward: string;
  /** Tick boxes in the note: how many are ticked, and the first that isn't. */
  done: number;
  total: number;
  next: string;
}

export function questState(status: unknown): QuestState {
  const s = text(status).toLowerCase();
  if (/fail|lost|abandon/.test(s)) return 'failed';
  if (/complete|done|finish|resolved|success/.test(s)) return 'done';
  if (/hold|pause|paused|wait|later/.test(s)) return 'hold';
  if (/rumou?r|hook|unstarted|not started|available|offered|new/.test(s)) return 'rumour';
  return 'active';
}

const TASK_RE = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/gm;

export function questInfo(data: Frontmatter, body: string): QuestInfo {
  const tasks = [...body.matchAll(TASK_RE)];
  const open = tasks.find((t) => t[1] === ' ');
  // A scene's own box says only "Scene complete": what is next is the scene.
  const scene = open && SCENE_BOX_RE.test(open[0].trimStart()) ? [...body.slice(0, open.index).matchAll(/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/gm)].pop()?.[1].replace(/\s*:[*_]*$/, '') : null;
  const field = (...keys: string[]) => linkText(keys.map((k) => text(data[k])).find(Boolean) ?? '');
  return {
    state: questState(data.status),
    giver: field('quest_giver', 'giver'),
    location: field('location'),
    reward: field('reward'),
    done: tasks.filter((t) => t[1] !== ' ').length,
    total: tasks.length,
    next: open ? linkText(scene ?? open[2]).replace(/[*_`]/g, '').trim() : '',
  };
}

/** Quests by state, in the usual order; archived ones are left out. */
export function questsByState(notes: NoteMeta[]): { id: QuestState; name: string; quests: NoteMeta[] }[] {
  const quests = notes.filter((n) => n.quest && !isArchived(n.path)).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  return QUEST_STATES.map((s) => ({ id: s.id, name: s.name, quests: quests.filter((q) => q.quest!.state === s.id) }));
}

// ---------------------------------------------------------------------------
// The party
// ---------------------------------------------------------------------------

const PARTY_FOLDER_RE = /^(the )?(party|pcs?|player characters?|heroes|adventurers)$/i;

/**
 * The player characters: notes that say `player: Name` or `party: true`. With none marked,
 * the notes in a folder called Party or Player Characters, or in a Characters folder when the
 * NPCs have a folder of their own (in it, or next to it).
 */
export function partyOf(notes: NoteMeta[]): NoteMeta[] {
  const live = notes.filter((n) => !isArchived(n.path) && !n.drawing && n.party !== false);
  const sort = (list: NoteMeta[]) => list.sort((a, b) => a.title.localeCompare(b.title));
  const marked = live.filter((n) => n.party || (n.player && n.type === 'character'));
  if (marked.length) return sort(marked);
  const label = (f: string) => f.replace(/^\d+\s*[-.)]\s*/, '').trim();
  const beside = new Set<string>();
  for (const n of notes) {
    const parts = n.path.split('/');
    parts.slice(0, -1).forEach((f, i) => /^npcs?$/i.test(label(f)) && beside.add(parts.slice(0, i).join('/')));
  }
  return sort(
    live.filter((n) => {
      const folder = n.path.split('/').slice(0, -1);
      if (n.type !== 'character' && n.type !== null) return false;
      if (folder.some((f) => PARTY_FOLDER_RE.test(label(f)))) return true;
      const last = folder[folder.length - 1];
      return !!last && /^characters?$/i.test(label(last)) && label(last).toLowerCase() !== n.title.toLowerCase() && (beside.has(folder.join('/')) || beside.has(folder.slice(0, -1).join('/')));
    }),
  );
}

// ---------------------------------------------------------------------------
// Fights
// ---------------------------------------------------------------------------

export interface CombatStats {
  hp: number;
  wp?: number;
  ferocity?: number;
  armour?: number;
  movement?: number;
  size?: string;
  /** What its attack does on average, each turn. */
  damage?: number;
}

const STAT_KEYS: [keyof CombatStats, RegExp][] = [
  ['hp', /^(hp|hit points?|health)$/i],
  ['wp', /^(wp|will ?points?|willpower)$/i],
  ['ferocity', /^ferocity$/i],
  ['armour', /^armou?r( rating)?$/i],
  ['movement', /^(movement|move|speed)$/i],
  ['size', /^size$/i],
];

/** From `stats:`, or else the first table in the note with an HP row. */
export function combatStats(stats: unknown, body: string): CombatStats | null {
  let rows: [string, string][] = [];
  if (stats && typeof stats === 'object' && !Array.isArray(stats)) rows = Object.entries(stats).map(([k, v]) => [k, text(v)]);
  else
    for (const m of body.matchAll(/^\|([^|\n]+)\|([^|\n]+)\|?\s*$/gm)) {
      const key = m[1].replace(/[*_`:]/g, '').trim();
      // Only the first creature in a note with several.
      if (/^(hp|hit points?)$/i.test(key) && rows.some(([k]) => /^(hp|hit points?)$/i.test(k))) break;
      rows.push([key, m[2].replace(/[*_`]/g, '').trim()]);
    }
  const out: Partial<CombatStats> = {};
  for (const [key, re] of STAT_KEYS) {
    const hit = rows.find(([k]) => re.test(k.trim()))?.[1];
    if (!hit) continue;
    if (key === 'size') out.size = hit;
    else {
      const n = Number(/\d+/.exec(hit)?.[0]);
      if (Number.isFinite(n)) out[key] = n;
    }
  }
  return out.hp ? (out as CombatStats) : null;
}

/** `foes:` as a list of lines, however it was written. */
export function foeLines(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(foeLines);
  // Unquoted, - [[Wolf]] is a list inside a list to YAML, and "Wolf: 3" is a map.
  if (v && typeof v === 'object') return Object.entries(v).map(([k, n]) => (text(n) ? `${k} x${text(n)}` : k));
  const s = text(v);
  return s ? s.split(/\n|,(?![^[]*\]\])/).map((x) => x.trim()).filter(Boolean) : [];
}

export interface FoeLine {
  name: string;
  count: number;
  hp: number | null;
}

/** "[[Dire Wolf]] x3", "3 Bandits", "Cultist (12 HP) x2". */
export function parseFoe(line: string): FoeLine {
  let s = line.trim().replace(/^[-*+]\s+/, '');
  let count = 1;
  let hp: number | null = null;
  s = s.replace(/[(,|]?\s*(?:hp\s*:?\s*(\d+)|(\d+)\s*hp)\s*\)?/i, (_m, a?: string, b?: string) => ((hp = Number(a ?? b)), ' '));
  s = s.replace(/\s*[x×]\s*(\d{1,2})\s*$/i, (_m, n: string) => ((count = Number(n)), '')).trim();
  s = s.replace(/^(\d{1,2})\s*[x×]?\s+/i, (_m, n: string) => ((count = Number(n)), ''));
  return { name: linkText(s).replace(/\s+/g, ' ').trim(), count: Math.max(1, Math.min(30, count)), hp };
}

export interface Combatant {
  id: string;
  name: string;
  side: 'party' | 'foe';
  /** The note it came from. */
  path?: string;
  hp: number | null;
  max: number | null;
  wp?: number | null;
  armour?: number;
  /** Turns each round (a monster's Ferocity). */
  turns: number;
  /** Initiative cards this round, and those already played. */
  cards: number[];
  played: number[];
  conditions: string[];
}

export interface Encounter {
  id: string;
  name: string;
  round: number;
  combatants: Combatant[];
  /** What the fight is about, who is still to come, and what is running out. */
  objective?: string;
  waves?: { when: string; foes: string[]; in: boolean }[];
  clocks?: { name: string; done: number; max: number }[];
}

export const CONDITIONS = ['Exhausted', 'Sickly', 'Dazed', 'Angry', 'Scared', 'Disheartened', 'Prone', 'Poisoned', 'Bleeding', 'Hidden'];

const newId = () => Math.random().toString(36).slice(2, 10);

export const newEncounter = (name = 'Encounter'): Encounter => ({ id: newId(), name, round: 0, combatants: [] });

/** Adds a creature; several of a kind are numbered on from those already there. */
export function addCombatant(e: Encounter, c: Partial<Combatant> & { name: string }, count = 1): Encounter {
  const kin = e.combatants.filter((x) => x.name === c.name || x.name.replace(/ \d+$/, '') === c.name);
  const number = count > 1 || kin.length > 0;
  let next = Math.max(kin.length ? 1 : 0, ...kin.map((x) => Number(/ (\d+)$/.exec(x.name)?.[1] ?? 0)));
  // One "Wolf" on its own becomes "Wolf 1" when others join it.
  const combatants = e.combatants.map((x) => (number && x.name === c.name && x.side !== 'party' ? { ...x, name: `${c.name} 1` } : x));
  const made = Array.from({ length: count }, (): Combatant => ({
    side: 'foe', hp: null, max: null, turns: 1, cards: [], played: [], conditions: [], ...c, id: newId(), name: number ? `${c.name} ${++next}` : c.name,
  }));
  return { ...e, combatants: [...combatants, ...made] };
}

export const isDown = (c: Combatant) => c.side === 'foe' && c.hp !== null && c.hp <= 0;

/**
 * A new round: everyone draws initiative cards 1 to 10, one for each turn they get. With more
 * than ten turns a second deck is shuffled in, so two may share a number.
 */
export function drawRound(e: Encounter, rng: () => number = Math.random): Encounter {
  const deck: number[] = [];
  const draw = () => {
    if (!deck.length) deck.push(...Array.from({ length: 10 }, (_, i) => i + 1));
    return deck.splice(Math.floor(rng() * deck.length), 1)[0];
  };
  return {
    ...e,
    round: e.round + 1,
    combatants: e.combatants.map((c) => ({ ...c, played: [], cards: isDown(c) ? [] : Array.from({ length: Math.max(1, c.turns) }, draw).sort((a, b) => a - b) })),
  };
}

export interface Turn {
  id: string;
  card: number;
  /** Which of its cards this is. */
  nth: number;
  done: boolean;
}

/** This round's turns in order. Of two on the same card, the party goes first. */
export function turnOrder(e: Encounter): Turn[] {
  const party = new Set(e.combatants.filter((c) => c.side === 'party').map((c) => c.id));
  return e.combatants
    .flatMap((c) => c.cards.map((card, nth) => ({ id: c.id, card, nth, done: c.played.includes(nth) })))
    .sort((a, b) => a.card - b.card || Number(party.has(b.id)) - Number(party.has(a.id)));
}

/** The turn being taken: the first not done, of someone still standing. */
export function currentTurn(e: Encounter): Turn | null {
  const down = new Set(e.combatants.filter(isDown).map((c) => c.id));
  return turnOrder(e).find((t) => !t.done && !down.has(t.id)) ?? null;
}

const patch = (e: Encounter, id: string, f: (c: Combatant) => Combatant): Encounter => ({ ...e, combatants: e.combatants.map((c) => (c.id === id ? f(c) : c)) });

export const updateCombatant = (e: Encounter, id: string, change: Partial<Combatant>) => patch(e, id, (c) => ({ ...c, ...change }));

export const setPlayed = (e: Encounter, turn: Turn, done: boolean) =>
  patch(e, turn.id, (c) => ({ ...c, played: done ? [...new Set([...c.played, turn.nth])] : c.played.filter((n) => n !== turn.nth) }));

/** Waiting: two turns swap cards. */
export function swapTurns(e: Encounter, a: Turn, b: Turn): Encounter {
  const put = (enc: Encounter, t: Turn, card: number) => patch(enc, t.id, (c) => ({ ...c, cards: c.cards.map((x, i) => (i === t.nth ? card : x)) }));
  return put(put(e, a, b.card), b, a.card);
}

export const changeHp = (e: Encounter, id: string, by: number) =>
  patch(e, id, (c) => (c.hp === null ? c : { ...c, hp: Math.max(0, Math.min(c.max ?? Infinity, c.hp + by)) }));

/** The note a line of foes means: "3 Bandits" is Bandits, or else Bandit. */
export const foeNote = (f: Pick<FoeLine, 'name' | 'count'>, find: (name: string) => NoteMeta | null) => find(f.name) ?? (f.count > 1 ? find(f.name.replace(/([^s])s$/i, '$1')) : null);

/** Combatants for the lines of a prepared encounter. `find` looks a name up among the notes. */
export function loadFoes(e: Encounter, lines: string[], find: (name: string) => NoteMeta | null): Encounter {
  return lines.map(parseFoe).reduce((enc, f) => {
    if (!f.name) return enc;
    // "3 Bandits" are Bandit 1, 2 and 3, unless there is a note called Bandits.
    const one = f.count > 1 ? f.name.replace(/([^s])s$/i, '$1') : f.name;
    const whole = find(f.name);
    const note = whole ?? find(one);
    return addCombatant(enc, foeFrom(whole ? f.name : one, note, f.hp), f.count);
  }, e);
}

export function foeFrom(name: string, note: NoteMeta | null, hp: number | null = null): Partial<Combatant> & { name: string } {
  const s = note?.combat;
  const max = hp ?? s?.hp ?? null;
  return { name, ...(note ? { path: note.path } : {}), hp: max, max, ...(s?.armour ? { armour: s.armour } : {}), ...(s?.wp ? { wp: s.wp } : {}), turns: s?.ferocity ?? 1 };
}
