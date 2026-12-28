/**
 * Creatures and encounters for their makers: a creature's `stats:` as a sheet to fill in, the foes,
 * reinforcements and clocks of an encounter, and a rough guess at how dangerous a fight is.
 */
import YAML from 'yaml';
import { foeLines, foeNote, linkText, parseFoe, type CombatStats } from './campaign';
import { dsNameOf, isDrawSteel } from './dsblock';
import { organizationOf, typical } from './drawsteel';
import { DICE_TEXT_RE, parseDice, rowRange } from './dice';
import { editFrontmatter } from './frontmatter';
import { splitFrontmatter, type Frontmatter } from './markdown';
import { entriesOf, nameOf, skillsOf } from './statblock';
import { readParts, type Part, type PartOf } from './makers';
import type { Organization } from './drawsteel';
import type { SystemId } from './rules';
import type { NoteMeta } from './types';

export interface Named {
  name: string;
  text: string;
}

// ---------------------------------------------------------------------------
// A creature's sheet, kept in `stats:`
// ---------------------------------------------------------------------------

/** The numbers every creature has, and those only some do. */
export const SHEET_NUMBERS = ['Ferocity', 'HP', 'Armour', 'Movement', 'Size'] as const;
export const SHEET_MORE = ['WP', 'Damage bonus'] as const;
/** Draw Steel's: what a creature is, its numbers, its characteristics, and what only some have. */
export const DS_NUMBERS = ['Stamina', 'Speed', 'Size', 'Stability', 'Free strike'] as const;
export const DS_MORE = ['Keywords', 'Movement', 'Immunity', 'Weakness', 'With captain'] as const;
const LISTS_RE = { skills: /^skills?$/i, traits: /^traits?$/i, attacks: /^attacks?$/i, abilities: /^abilities$/i, villain_actions: /^villain[ _]actions?$/i };
export type SheetList = 'traits' | 'attacks' | 'abilities' | 'villain_actions';

export interface Sheet {
  numbers: Record<string, string>;
  /** "Awareness 14, Sneaking 12" */
  skills: string;
  traits: Named[];
  attacks: Named[];
  /** Players may read the numbers. */
  open: boolean;
}

export function readSheet(data: Frontmatter): Sheet {
  const stats = data.stats && typeof data.stats === 'object' && !Array.isArray(data.stats) ? (data.stats as Record<string, unknown>) : {};
  const get = (re: RegExp) => Object.entries(stats).find(([k]) => re.test(k.trim()))?.[1];
  const numbers: Record<string, string> = {};
  for (const [k, v] of Object.entries(stats)) {
    const name = nameOf(k);
    if (name && v != null && typeof v !== 'object') numbers[name] = String(v);
  }
  return {
    numbers,
    skills: skillsOf(get(LISTS_RE.skills)).map(([n, v]) => `${n} ${v}`).join(', '),
    traits: entriesOf(get(LISTS_RE.traits)),
    attacks: entriesOf(get(LISTS_RE.attacks)),
    open: stats.public === true,
  };
}

/** Whose sheet a creature is on: its own numbers say, or else the vault's rules do. */
export function sheetSystem(data: Frontmatter, vault: SystemId): SystemId {
  if (isDrawSteel(data.stats)) return 'drawsteel';
  const stats = data.stats && typeof data.stats === 'object' ? Object.keys(data.stats) : [];
  return stats.some((k) => /^(ferocity|hp|hit points?|wp|damage[ _]bonus|armou?r( rating)?)$/i.test(k)) ? 'dragonbane' : vault;
}

/** A Draw Steel creature's sheet. */
export interface DsSheet {
  numbers: Record<string, string>;
  abilities: Named[];
  villain: Named[];
  traits: Named[];
  open: boolean;
  /** Abilities written as the Obsidian plugin's `features:`, which are changed in the note. */
  elsewhere: boolean;
}
export function readDsSheet(data: Frontmatter): DsSheet {
  const stats = data.stats && typeof data.stats === 'object' && !Array.isArray(data.stats) ? (data.stats as Record<string, unknown>) : {};
  const get = (re: RegExp) => Object.entries(stats).find(([k]) => re.test(k.trim()))?.[1];
  const numbers: Record<string, string> = {};
  for (const [k, v] of Object.entries(stats)) {
    const name = dsNameOf(k);
    if (name && v != null && (typeof v !== 'object' || Array.isArray(v))) numbers[name] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  const mapped = (v: unknown) => Array.isArray(v) && v.some((x) => x && typeof x === 'object');
  const list = (re: RegExp) => (mapped(get(re)) ? [] : entriesOf(get(re)));
  return {
    numbers,
    abilities: list(LISTS_RE.abilities),
    villain: list(LISTS_RE.villain_actions),
    traits: list(LISTS_RE.traits),
    open: stats.public === true,
    elsewhere: get(/^features$/i) !== undefined || mapped(get(LISTS_RE.abilities)) || mapped(get(LISTS_RE.traits)) || mapped(get(LISTS_RE.villain_actions)),
  };
}
export const isEmptyDs = (s: DsSheet) => !Object.keys(s.numbers).length && !s.abilities.length && !s.villain.length && !s.traits.length && !s.elsewhere;

export function setDsNumber(raw: string, name: string, value: string): string {
  const v = value.trim();
  return editStats(raw, (stats) => {
    const key = keyIn(stats, (k) => dsNameOf(k) === name, name.toLowerCase().replace(/ /g, '_'));
    if (v) stats.set(key, /^[-+]?\d{1,4}$/.test(v) ? Number(v) : v);
    else stats.delete(key);
  });
}

/** A new creature with the numbers its kind usually has, one ability to rename, and what leaders and solos get. */
export function putTypical(raw: string, level: number, organization: Organization, role: string): string {
  const t = typical(level, organization, role);
  const alone = organization === 'Leader' || organization === 'Solo';
  const ranged = /artillery|controller|hexer|support/i.test(role);
  const numbers: Record<string, string> = {
    Level: String(level), Organization: organization, Role: alone ? '' : role, EV: String(t.ev), Stamina: String(t.stamina), Speed: '5', Size: organization === 'Solo' ? '2' : '1M', Stability: '0', 'Free strike': String(t.freeStrike),
    Might: String(ranged ? 0 : t.best), Agility: '0', Reason: String(ranged ? t.best : 0), Intuition: '0', Presence: '0',
  };
  let next = Object.entries(numbers).reduce((r, [k, v]) => setDsNumber(r, k, v), raw);
  next = setNamed(next, 'abilities', [{ name: 'Signature attack', text: `Main action · ${ranged ? 'Ranged 10' : 'Melee 1'} · ${organization === 'Minion' ? 'One creature for each minion' : alone || organization === 'Elite' ? 'Two creatures' : 'One creature'}\nPower roll +${t.best}\n11 or lower: ${t.damage[0]} damage\n12-16: ${t.damage[1]} damage\n17+: ${t.damage[2]} damage` }]);
  if (organization === 'Solo') next = setNamed(next, 'traits', [{ name: 'Solo', text: 'It takes two turns each round, not one after the other. At the end of a turn it can take 5 damage to end an effect that a saving throw would end.' }]);
  if (alone) next = setNamed(next, 'villain_actions', ['First', 'Second', 'Third'].map((n) => ({ name: `${n} villain action`, text: 'What it does, once in the fight, at the end of someone else’s turn.' })));
  return next;
}

/** What a Draw Steel creature still lacks. */
export function dsGaps(s: DsSheet): string[] {
  const out: string[] = [];
  const kind = organizationOf(s.numbers.Organization ?? s.numbers.Role);
  if (!s.numbers.Stamina) out.push('No Stamina yet, so it can’t join a fight.');
  if (!s.numbers.EV) out.push('No EV yet, so it isn’t counted when you build an encounter.');
  if (!s.numbers.Level) out.push('No level yet.');
  if (!kind) out.push('Not yet a minion, horde, platoon, elite, leader or solo.');
  if (!s.elsewhere) {
    if (!s.abilities.length) out.push('No abilities yet.');
    const empty = s.abilities.filter((a) => !a.text.trim()).map((a) => a.name || 'An ability');
    if (empty.length) out.push(`${empty.join(', ')} ${empty.length > 1 ? 'don’t' : 'doesn’t'} say what happens.`);
    if ((kind === 'Leader' || kind === 'Solo') && s.villain.length !== 3) out.push(`${kind === 'Leader' ? 'Leaders' : 'Solos'} have three villain actions; this one has ${s.villain.length || 'none'}.`);
  }
  return out;
}

export const isEmptySheet = (s: Sheet) => !Object.keys(s.numbers).length && !s.skills && !s.traits.length && !s.attacks.length;

function editStats(raw: string, change: (stats: YAML.YAMLMap, doc: YAML.Document) => void): string {
  return editFrontmatter(raw, (doc) => {
    if (!YAML.isMap(doc.get('stats'))) doc.set('stats', doc.createNode({}));
    const stats = doc.get('stats') as YAML.YAMLMap;
    // "{}" is one line; what is written into it isn't.
    if (!stats.items.length) stats.flow = false;
    change(stats, doc);
    if (!stats.items.length) doc.delete('stats');
  });
}
/** The key as this note writes it ("armor", "Hit points"), or the usual one. */
const keyIn = (stats: YAML.YAMLMap, is: (key: string) => boolean, usual: string) => stats.items.map((i) => String(YAML.isScalar(i.key) ? i.key.value : i.key)).find((k) => is(k.trim())) ?? usual;

export function setNumber(raw: string, name: string, value: string): string {
  const v = value.trim();
  return editStats(raw, (stats) => {
    const key = keyIn(stats, (k) => nameOf(k) === name, name.toLowerCase().replace(/ /g, '_'));
    if (v) stats.set(key, /^\d{1,4}$/.test(v) ? Number(v) : v);
    else stats.delete(key);
  });
}

export function setSkills(raw: string, value: string): string {
  const list = skillsOf(value);
  return editStats(raw, (stats, doc) => {
    const key = keyIn(stats, (k) => LISTS_RE.skills.test(k), 'skills');
    if (!list.length) return void stats.delete(key);
    const node = doc.createNode(Object.fromEntries(list)) as YAML.YAMLMap;
    node.flow = true;
    stats.set(key, node);
  });
}

/** "Claws! | Hits everyone within 2 metres." Text without a name keeps the bar when it could be taken for one. */
export function namedLine(n: Named): string {
  const name = n.name.replace(/\|/g, ' ').trim();
  const text = n.text.trim();
  return name ? `${name} | ${text}`.trim() : /[:|]/.test(text) ? `| ${text}` : text;
}

export function setNamed(raw: string, list: SheetList, entries: Named[]): string {
  const lines = entries.map(namedLine).filter(Boolean);
  return editStats(raw, (stats, doc) => {
    const key = keyIn(stats, (k) => LISTS_RE[list].test(k), list);
    if (lines.length) stats.set(key, doc.createNode(lines));
    else stats.delete(key);
  });
}

export function setOpen(raw: string, open: boolean): string {
  return editStats(raw, (stats) => void (open ? stats.set('public', true) : stats.delete('public')));
}

/** The first creature in a note as a sheet, from its details or its tables, to start another from. */
export function sheetFrom(raw: string): Sheet {
  const sheet = readSheet(splitFrontmatter(raw).data);
  if (!isEmptySheet(sheet)) return sheet;
  const parts = readParts(raw, 'creature');
  for (const r of parts.find((p): p is PartOf<'numbers'> => p.kind === 'numbers')?.rows ?? []) {
    const name = nameOf(r.label);
    if (name) sheet.numbers[name] = r.value;
    else if (LISTS_RE.skills.test(r.label)) sheet.skills = skillsOf(r.value).map(([n, v]) => `${n} ${v}`).join(', ');
  }
  // An attack on 1–2 is there twice, so that it stays as likely.
  sheet.attacks = (parts.find((p): p is PartOf<'rolls'> => p.kind === 'rolls')?.rows ?? []).flatMap((r) => Array.from({ length: Math.min(6, weightOf(r.roll)) }, () => ({ name: r.name, text: r.text })));
  return sheet;
}

export function putSheet(raw: string, s: Sheet): string {
  let next = raw;
  for (const [name, v] of Object.entries(s.numbers)) next = setNumber(next, name, v);
  if (s.skills) next = setSkills(next, s.skills);
  if (s.traits.length) next = setNamed(next, 'traits', s.traits);
  if (s.attacks.length) next = setNamed(next, 'attacks', s.attacks);
  return next;
}

const shape = (ferocity: number, hp: number, armour: number, movement: number, size: string, skills: string, traits: Named[], attacks: [string, string][]): Sheet => ({
  numbers: { Ferocity: String(ferocity), HP: String(hp), Armour: String(armour), Movement: String(movement), Size: size },
  skills,
  traits,
  attacks: attacks.map(([name, text]) => ({ name, text })),
  open: false,
});

/** Starting points to change. The numbers are ours, not from a rulebook. */
export const SHAPES: { id: string; name: string; what: string; sheet: Sheet }[] = [
  {
    id: 'beast', name: 'Beast', what: 'Fast, hunts, knows when to run',
    sheet: shape(1, 20, 1, 14, 'Normal', 'Awareness 12, Sneaking 12', [{ name: 'Hunter', text: 'Flees at half its hit points unless it is cornered or guarding young.' }], [
      ['Bite!', 'Bites one target within 2 metres. 2D6 piercing damage.'],
      ['Pounce!', 'Leaps up to 6 metres at one target. 2D6 slashing damage, and the target falls prone.'],
      ['Claws!', 'Rakes one target within 2 metres. 2D8 slashing damage.'],
      ['Drag away!', 'One target within 2 metres takes D8 piercing damage and is dragged 4 metres.'],
      ['Circle', 'Moves up to its full movement without free attacks. Its next attack can’t be parried.'],
      ['Howl', 'Everyone within 10 metres makes a WIL roll or becomes Scared.'],
    ]),
  },
  {
    id: 'brute', name: 'Brute', what: 'Big, slow and hard to put down',
    sheet: shape(2, 45, 2, 10, 'Large', 'Awareness 8', [{ name: 'Unstoppable', text: 'It can’t be pushed or knocked over by anything smaller than itself.' }], [
      ['Smash!', 'One target within 2 metres takes 2D10 bludgeoning damage.'],
      ['Sweep!', 'Everyone in front of it within 4 metres takes 2D6 bludgeoning damage.'],
      ['Grab!', 'One target within 2 metres is held until it breaks free with a STR roll. D8 bludgeoning damage.'],
      ['Throw!', 'One target within 2 metres is thrown 6 metres and takes 2D8 bludgeoning damage.'],
      ['Break the ground!', 'Something nearby breaks: cover, a wall, a floor. Everyone within 4 metres makes an AGL roll or falls prone.'],
      ['Roar', 'Everyone within 10 metres makes a WIL roll or becomes Scared.'],
    ]),
  },
  {
    id: 'mob', name: 'Mob', what: 'A crowd or a company of soldiers as one creature',
    sheet: shape(2, 30, 1, 10, 'Swarm', 'Awareness 10', [{ name: 'Many hands', text: 'At half its hit points the mob thins: from then on it has Ferocity 1. At 0 it breaks and runs.' }], [
      ['Surround!', 'One target within 2 metres takes 2D6 damage and can’t move away until its next turn ends.'],
      ['Push!', 'Everyone within 2 metres is pushed back 4 metres and takes D6 damage.'],
      ['Missiles!', 'One target within 20 metres takes 2D6 piercing damage.'],
      ['Pull down!', 'One target within 2 metres takes D8 damage and falls prone.'],
      ['Shields up', 'The mob closes ranks: Armour 3 until its next turn.'],
      ['Shout', 'One order is shouted over the noise. The mob moves up to 10 metres without free attacks.'],
    ]),
  },
  {
    id: 'caster', name: 'Sorcerer', what: 'Dangerous at a distance, frail up close',
    sheet: shape(2, 22, 0, 10, 'Normal', 'Awareness 12, Persuasion 13', [{ name: 'Fragile', text: 'When it takes damage it loses hold of anything it was keeping up.' }], [
      ['Bolt!', 'One target within 20 metres takes 2D8 damage. It can’t be parried.'],
      ['Burst!', 'Everyone within 4 metres of a point it can see takes 2D6 damage.'],
      ['Bind!', 'One target within 10 metres makes a STR roll or can’t move until it breaks free.'],
      ['Whisper', 'One target within 10 metres makes a WIL roll or becomes Dazed.'],
      ['Step away', 'It vanishes and appears up to 10 metres away.'],
      ['Call', 'Something answers: a lesser creature joins the fight next round.'],
    ]),
  },
];

// ---------------------------------------------------------------------------
// An encounter's foes, reinforcements and clocks
// ---------------------------------------------------------------------------

export interface Foe {
  name: string;
  count: number;
  hp: number | null;
  /** As it was written, until it is changed. */
  src?: string;
}
export interface Wave {
  /** "Round 3", "When the gate falls". */
  when: string;
  foes: string[];
}
export interface Clock {
  name: string;
  done: number;
  max: number;
}
export interface EncounterPlan {
  objective: string;
  waves: Wave[];
  clocks: Clock[];
}

export const readFoe = (line: string): Foe => ({ ...parseFoe(line), src: line });

/** `isNote`: whether a note has that name, which makes it a link. */
export function foeLine(f: Foe, isNote: (name: string) => boolean, health = 'HP'): string {
  if (f.src !== undefined) return f.src;
  const name = f.name.replace(/[,|[\]\n]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return '';
  const hp = f.hp ? ` (${f.hp} ${health})` : '';
  if (isNote(name)) return `[[${name}]]${f.count > 1 ? ` x${f.count}` : ''}${hp}`;
  return `${f.count > 1 ? `${f.count} ` : ''}${name}${hp}`;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k} | ${strings(x).join(', ')}`) : v == null || v === '' ? [] : [String(v)]);

export const waveLines = strings;
export function readWave(line: string): Wave {
  // The bar in [[Wolf|wolves]] is the link's own.
  const cut = /^((?:\[\[[^\]]*\]\]|[^|])*)\|([\s\S]*)$/.exec(line);
  return cut ? { when: cut[1].trim(), foes: foeLines(cut[2]) } : { when: '', foes: foeLines(line) };
}
export const waveLine = (w: Wave) => (w.when.trim() || w.foes.length ? `${w.when.replace(/\|/g, ' ').trim() || 'Later'} | ${w.foes.join(', ')}`.trim() : '');
/** The round a wave comes in, when it says one. */
export const waveRound = (w: Wave) => Number(/\bround\s+(\d+)/i.exec(w.when)?.[1] ?? 0) || null;

export function readClock(line: string): Clock {
  const m = /^(.*?)\s*\|?\s*(?:(\d{1,2})\s*\/\s*)?(\d{1,2})\s*$/.exec(line);
  if (!m) return { name: line.trim(), done: 0, max: 4 };
  const max = Math.max(1, Math.min(12, Number(m[3])));
  return { name: m[1].trim(), done: Math.min(max, Number(m[2] ?? 0)), max };
}
export const clockLine = (c: Clock) => (c.name.trim() ? `${c.name.replace(/\|/g, ' ').trim()} | ${c.done}/${c.max}` : '');

export function readPlan(data: Frontmatter): EncounterPlan {
  return { objective: data.objective == null ? '' : linkText(String(data.objective)), waves: waveLines(data.waves).map(readWave), clocks: strings(data.clocks).map(readClock) };
}

/** A list in the details, one on each line; nothing at all when it is empty. */
export function setLines(raw: string, key: string, lines: string[]): string {
  return editFrontmatter(raw, (doc) => void (lines.length ? doc.set(key, doc.createNode(lines)) : doc.has(key) && doc.set(key, null)));
}

// ---------------------------------------------------------------------------
// How dangerous it is
// ---------------------------------------------------------------------------

const averageDice = (expr: string) => (parseDice(expr) ?? []).reduce((sum, t) => sum + t.sign * (t.sides ? (t.count * (t.sides + 1)) / 2 : t.count), 0);

/** The usual damage an attack says it does: "2D8 slashing damage" is 9. Null when it says none. */
export function damageOf(text: string): number | null {
  const plain = text.replace(/[*_]/g, '');
  for (const m of plain.matchAll(DICE_TEXT_RE)) if (/^\s*(?:points?\s+of\s+)?(?:[\w-]+\s+){0,3}damage\b/i.test(plain.slice(m.index + m[0].length))) return averageDice(m[0]);
  return null;
}

function weightOf(roll: string): number {
  const r = rowRange(roll.replace(/[*_]/g, ''));
  return r && Number.isFinite(r[1]) ? Math.max(1, r[1] - r[0] + 1) : 1;
}

/** What one turn's attack does on average, over all its attacks. Null when none says. */
export function turnDamage(attacks: { roll?: string; name: string; text: string }[]): number | null {
  const own = attacks.map((a) => damageOf(a.text));
  if (own.every((d) => d === null)) return null;
  // "Moves, then uses The Hook" does what The Hook does.
  const called = attacks.map((a) => a.name.split(/\s+[-–—:]\s+/).map((n) => n.replace(/[!?.:*]/g, '').trim()).filter((n) => n.length > 3));
  const damage = attacks.map((a, i) => own[i] ?? own.find((d, j) => d !== null && j !== i && called[j].some((n) => a.text.includes(n))) ?? 0);
  const weights = attacks.map((a) => (a.roll ? weightOf(a.roll) : 1));
  const total = weights.reduce((x, y) => x + y, 0);
  return damage.reduce((sum, d, i) => sum + d * weights[i], 0) / total;
}

/** For the index: the damage of the first creature in a note. */
export function noteDamage(data: Frontmatter, raw: string): number | null {
  const sheet = readSheet(data);
  if (sheet.attacks.length) return turnDamage(sheet.attacks);
  const table = readParts(raw, 'creature').find((p: Part): p is PartOf<'rolls'> => p.kind === 'rolls');
  return table ? turnDamage(table.rows) : null;
}

export interface PartyGuess {
  heroes: number;
  hp: number;
  /** What a hero's hit does, and how much of a foe's their armour stops. */
  damage: number;
  armour: number;
}
export interface Fighter {
  name: string;
  count: number;
  hp: number | null;
  stats?: CombatStats | null;
}
export interface Danger {
  rounds: number;
  /** Damage the party takes, all told, and how much of its hit points that is. */
  taken: number;
  share: number;
  level: 'Light' | 'Fair' | 'Hard' | 'Deadly';
  /** Foes without hit points or damage, for which something ordinary is assumed. */
  guessed: string[];
}

export const fightersOf = (lines: string[], find: (name: string) => NoteMeta | null): Fighter[] =>
  lines.map(parseFoe).filter((f) => f.name).map((f) => ({ name: f.name, count: f.count, hp: f.hp, stats: foeNote(f, find)?.combat }));

/** How often a hero hits, and how often a foe's attack isn't dodged or parried. */
export const HERO_HITS = 0.6;
export const FOE_HITS = 0.7;
const ORDINARY = { hp: 10, damage: 4.5 };

/** Foes are taken down one at a time, each group after the one before it. */
export function dangerOf(groups: Fighter[][], party: PartyGuess): Danger | null {
  const guessed = new Set<string>();
  let rounds = 0;
  let taken = 0;
  for (const group of groups) {
    const foes = group.flatMap((f) => {
      const hp = f.hp ?? f.stats?.hp ?? null;
      const damage = f.stats?.damage ?? null;
      if (hp === null || damage === null) guessed.add(f.name);
      const hits = Math.max(0, (damage ?? ORDINARY.damage) - party.armour) * FOE_HITS * (f.stats?.ferocity ?? 1);
      const time = (hp ?? ORDINARY.hp) / (Math.max(1, party.damage - (f.stats?.armour ?? 0)) * HERO_HITS * Math.max(1, party.heroes));
      return Array.from({ length: Math.max(0, f.count) }, () => ({ hits, time }));
    });
    let still = foes.reduce((sum, f) => sum + f.hits, 0);
    for (const f of foes) {
      taken += still * f.time;
      rounds += f.time;
      still -= f.hits;
    }
  }
  if (!rounds) return null;
  const share = taken / Math.max(1, party.heroes * party.hp);
  return { rounds, taken, share, level: share < 0.25 ? 'Light' : share < 0.6 ? 'Fair' : share < 1 ? 'Hard' : 'Deadly', guessed: [...guessed] };
}

/** What a creature still lacks to be run at the table. */
export function creatureGaps(numbers: Record<string, string>, attacks: { roll?: string; name: string; text: string }[], sides: number | null): string[] {
  const out: string[] = [];
  if (!numbers.HP) out.push('No hit points yet.');
  if (!numbers.Ferocity) out.push('No Ferocity yet: it gets one turn a round.');
  if (!attacks.length) out.push('No attacks yet.');
  const empty = attacks.filter((a) => !a.text.trim()).map((a) => a.name || 'An attack');
  if (empty.length) out.push(`${empty.join(', ')} ${empty.length > 1 ? 'don’t' : 'doesn’t'} say what happens.`);
  if (!sides && attacks.length > 1 && ![2, 3, 4, 6, 8, 10, 12, 20].includes(attacks.length)) out.push(`${attacks.length} attacks need a D${attacks.length}, which the app can roll and a hand can’t. ${[6, 8, 10, 12, 20].find((n) => n > attacks.length) ?? 20} would fit a real die.`);
  if (sides && attacks.length) {
    const ranges = attacks.map((a) => rowRange((a.roll ?? '').replace(/[*_]/g, '')));
    const hits = Array.from({ length: sides }, (_, i) => ranges.filter((r) => r && i + 1 >= r[0] && i + 1 <= r[1]).length);
    const list = (want: (n: number) => boolean) => hits.flatMap((n, i) => (want(n) ? [i + 1] : [])).join(', ');
    if (hits.some((n) => !n)) out.push(`Nothing happens on a roll of ${list((n) => !n)}.`);
    if (hits.some((n) => n > 1)) out.push(`More than one attack for a roll of ${list((n) => n > 1)}.`);
  }
  return out;
}
