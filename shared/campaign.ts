/**
 * The game master's side of a campaign, worked out from the notes: the party, the quests
 * and what a fight needs to know about each creature.
 */
import { dsCombat, dsFence, isDrawSteel } from './dsblock';
import { isMinion, maliceFor } from './drawsteel';
import type { Frontmatter } from './markdown';
import type { SystemId } from './rules';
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
  /** Whose numbers these are; Dragonbane's when it doesn't say. */
  system?: SystemId;
  /** Draw Steel: what a creature is worth in a fight, its level and what kind it is: "Horde Harrier". */
  ev?: number;
  level?: number;
  role?: string;
}

const STAT_KEYS: [Exclude<keyof CombatStats, 'system' | 'role'>, RegExp][] = [
  ['hp', /^(hp|hit points?|health|stamina)$/i],
  ['wp', /^(wp|will ?points?|willpower)$/i],
  ['ferocity', /^ferocity$/i],
  ['armour', /^armou?r( rating)?$/i],
  ['movement', /^(movement|move|speed)$/i],
  ['size', /^size$/i],
];

/** From `stats:`, or else the first table in the note with an HP row. */
export function combatStats(stats: unknown, body: string): CombatStats | null {
  const block = isDrawSteel(stats) ? stats : stats && typeof stats === 'object' ? null : dsFence(body);
  if (block) return dsCombat(block);
  let rows: [string, string][] = [];
  if (stats && typeof stats === 'object' && !Array.isArray(stats)) rows = Object.entries(stats).map(([k, v]) => [k, text(v)]);
  else
    for (const m of body.matchAll(/^\|([^|\n]+)\|([^|\n]+)\|?\s*$/gm)) {
      const key = m[1].replace(/[*_`:]/g, '').trim();
      // Only the first creature in a note with several.
      if (/^(hp|hit points?|stamina)$/i.test(key) && rows.some(([k]) => /^(hp|hit points?|stamina)$/i.test(k))) break;
      rows.push([key, m[2].replace(/[*_`]/g, '').trim()]);
    }
  const table = Object.fromEntries(rows);
  if (isDrawSteel(table)) return dsCombat(table);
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
  s = s.replace(/[(,|]?\s*(?:(?:hp|stamina)\s*:?\s*(\d+)|(\d+)\s*(?:hp|stamina))\s*\)?/i, (_m, a?: string, b?: string) => ((hp = Number(a ?? b)), ' '));
  s = s.replace(/\s*[x×]\s*(\d{1,2})\s*$/i, (_m, n: string) => ((count = Number(n)), '')).trim();
  s = s.replace(/^(\d{1,2})\s*[x×]?\s+/i, (_m, n: string) => ((count = Number(n)), ''));
  return { name: linkText(s).replace(/\s+/g, ' ').trim(), count: Math.max(1, Math.min(30, count)), hp };
}

export type Side = 'party' | 'foe';

export interface Combatant {
  id: string;
  name: string;
  side: Side;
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
  /** Dragonbane: death rolls made at 0 HP, up to three of each. */
  death?: { good: number; bad: number };
  /** Draw Steel: a squad of minions sharing `hp`, how many it began with and the Stamina of each. */
  squad?: { count: number; each: number };
  /** Draw Steel: foes with the same number act together. */
  group?: number;
}

export interface Encounter {
  id: string;
  name: string;
  round: number;
  combatants: Combatant[];
  /** Whose rules it is fought by; Dragonbane's when it doesn't say. */
  system?: SystemId;
  /** Draw Steel: who began, and whose turn it is (null when everyone has acted). */
  first?: Side;
  up?: Side | null;
  malice?: number;
  tokens?: number;
  /** Victories each hero has, on average. */
  victories?: number;
  /** What the fight is about, who is still to come, and what is running out. */
  objective?: string;
  waves?: { when: string; foes: string[]; in: boolean }[];
  clocks?: { name: string; done: number; max: number }[];
}

const newId = () => Math.random().toString(36).slice(2, 10);

export const newEncounter = (name = 'Encounter', system: SystemId = 'dragonbane'): Encounter => ({ id: newId(), name, round: 0, combatants: [], ...(system === 'dragonbane' ? {} : { system }) });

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

/** Out of the fight. A hero at 0 isn't: they still make death rolls, or act while dying. */
export const isDown = (c: Combatant) => (c.side === 'foe' ? c.hp !== null && c.hp <= 0 : (c.death?.bad ?? 0) >= 3 || (c.hp !== null && c.hp < 0 && c.hp <= -windedAt(c)));

/** Draw Steel: half the full Stamina. */
export const windedAt = (c: Combatant) => Math.floor((c.max ?? 0) / 2);
/** How many of a squad are still standing. */
export const standing = (c: Combatant) => (c.squad ? Math.ceil(Math.max(0, c.hp ?? 0) / c.squad.each) : 1);

/** How someone is doing, in a word, or nothing to say. */
export function stateOf(c: Combatant, system: SystemId = 'dragonbane'): string {
  if (c.hp === null) return '';
  if (system === 'dragonbane') return isDown(c) ? (c.side === 'foe' ? 'Down' : 'Dead') : c.hp <= 0 ? ((c.death?.good ?? 0) >= 3 ? 'Lives: heal D6' : 'Death rolls') : '';
  if (isDown(c)) return c.side === 'foe' ? 'Down' : 'Dead';
  if (c.hp <= 0) return 'Dying';
  return !c.squad && c.max && c.hp <= windedAt(c) ? 'Winded' : '';
}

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

/**
 * Damage (below 0) or healing. In Draw Steel a hero goes on below 0, to where they die. In Dragonbane a
 * hero hurt at 0 has failed a death roll, and a blow that would take them as far below 0 as their full hit points kills outright.
 */
export function changeHp(e: Encounter, id: string, by: number): Encounter {
  return patch(e, id, (c) => {
    if (c.hp === null || !by) return c;
    const hero = c.side === 'party';
    const least = hero && e.system === 'drawsteel' && c.max ? -windedAt(c) : 0;
    const hp = Math.max(least, Math.min(c.max ?? Infinity, c.hp + by));
    if (e.system === 'drawsteel' || !hero) return { ...c, hp };
    const { death, ...rest } = c;
    if (hp > 0) return { ...rest, hp };
    if (by > 0) return c;
    const bad = c.max && c.hp + by <= -c.max ? 3 : Math.min(3, (death?.bad ?? 0) + (c.hp <= 0 ? 1 : 0));
    return { ...rest, hp, death: { good: death?.good ?? 0, bad } };
  });
}

// Draw Steel: the sides take turns, a hero or a group of foes at a time, until everyone has acted.

/** Who takes a turn together with this one: their group, or only themselves. */
export const actsWith = (e: Encounter, c: Combatant) => (c.group === undefined ? [c] : e.combatants.filter((x) => x.side === c.side && x.group === c.group));
export const canAct = (c: Combatant) => !isDown(c) && c.played.length < Math.max(1, c.turns);
const left = (e: Encounter, side: Side) => e.combatants.some((c) => c.side === side && canAct(c));
const other = (side: Side): Side => (side === 'party' ? 'foe' : 'party');
const nextUp = (e: Encounter, after: Side): Side | null => (left(e, other(after)) ? other(after) : left(e, after) ? after : null);

/** The next round, and its Malice. `first`: which side begins, asked before the first round. */
export function nextSides(e: Encounter, first: Side = e.first ?? 'party'): Encounter {
  const round = e.round + 1;
  const heroes = e.combatants.filter((c) => c.side === 'party' && !isDown(c)).length;
  const next: Encounter = { ...e, round, first, malice: (e.malice ?? 0) + maliceFor(round, heroes, e.victories), combatants: e.combatants.map((c) => ({ ...c, cards: [], played: [] })) };
  return { ...next, up: nextUp(next, other(first)) };
}

/** Someone, and their group, has acted (or hasn't after all): then it is the other side's turn. */
export function takeTurn(e: Encounter, id: string, back = false): Encounter {
  const who = e.combatants.find((c) => c.id === id);
  if (!who) return e;
  const ids = new Set(actsWith(e, who).map((c) => c.id));
  const next = { ...e, combatants: e.combatants.map((c) => (!ids.has(c.id) ? c : back ? { ...c, played: c.played.slice(0, -1) } : canAct(c) ? { ...c, played: [...c.played, c.played.length] } : c)) };
  return { ...next, up: back ? who.side : nextUp(next, who.side) };
}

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
    const made = foeFrom(whole ? f.name : one, note, f.hp);
    if (enc.system !== 'drawsteel') return addCombatant(enc, made, f.count);
    // What is on one line acts together, and minions fight in squads of up to eight.
    const group = 1 + Math.max(0, ...enc.combatants.map((c) => c.group ?? 0));
    if (!isMinion(note?.combat) || !made.max) return addCombatant(enc, { ...made, group }, f.count);
    const each = made.max;
    return Array.from({ length: Math.ceil(f.count / 8) }, (_, i) => Math.min(8, f.count - i * 8)).reduce((x, count, i) => addCombatant(x, { ...made, hp: each * count, max: each * count, squad: { count, each }, group: group + i }), enc);
  }, e);
}

export function foeFrom(name: string, note: NoteMeta | null, hp: number | null = null): Partial<Combatant> & { name: string } {
  const s = note?.combat;
  const max = hp ?? s?.hp ?? null;
  // A solo creature takes two turns a round.
  return { name, ...(note ? { path: note.path } : {}), hp: max, max, ...(s?.armour ? { armour: s.armour } : {}), ...(s?.wp ? { wp: s.wp } : {}), turns: s?.ferocity ?? (/\bsolo\b/i.test(s?.role ?? '') ? 2 : 1) };
}
