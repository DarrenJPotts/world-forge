/**
 * Draw Steel: its rules in short and its conditions, what a fight is worth against a party, and
 * typical numbers for a new creature. Published under the DRAW STEEL Creator License; the notice it
 * asks for is in `credit`, and in the README.
 */
import type { CombatStats } from './campaign';
import type { RuleEntry, Rules, RuleSection } from './rules';

const CONDITIONS: RuleEntry[] = [
  { title: 'Bleeding', text: 'After a main action, a triggered action, or a test or ability roll with Might or Agility, lose 1d6 + your level in Stamina. Once for each action, and nothing prevents it.' },
  { title: 'Dazed', text: 'Only one thing on your turn: a main action, a maneuver or a move action. No triggered actions, free ones included, and no free maneuvers.' },
  { title: 'Frightened', text: 'Bane on ability rolls against whoever frightened you, and they have an edge against you. You can’t choose to move closer to them.' },
  { title: 'Grabbed', text: 'Speed 0. Only the grabber can force move you. Bane on abilities that don’t target the grabber, and no Knockback.' },
  { title: 'Prone', text: 'Your strikes take a bane, and melee abilities against you have an edge. You must crawl, which costs 1 more for each square.' },
  { title: 'Restrained', text: 'Speed 0, and you can’t stand up or be force moved. Bane on ability rolls and on Might and Agility tests; abilities against you have an edge. Teleporting ends it.' },
  { title: 'Slowed', text: 'Speed 2, unless it is already lower, and you can’t shift.' },
  { title: 'Taunted', text: 'Double bane on abilities that don’t target whoever taunted you, while you have line of effect to them.' },
  { title: 'Weakened', text: 'Bane on power rolls.' },
];

const REFERENCE: RuleSection[] = [
  {
    title: 'Rolling',
    entries: [
      { title: 'Power rolls', text: '2d10 and a characteristic. **11 or lower** is tier 1, **12 to 16** tier 2, **17 or higher** tier 3. A natural 19 or 20 is always tier 3. One roll counts for every target.' },
      { title: 'Edges and banes', text: 'An edge adds 2, a bane takes 2 away. Two or more make a double: nothing is added, and the result moves one tier up or down. One edge and one bane cancel out; a double edge and one bane leave one edge, and the other way round.' },
      { title: 'Critical hits', text: 'A natural 19 or 20 on an ability used as a main action gives another main action at once, even off your turn and even dazed.' },
      { title: 'Potency', text: '“M < 2 slowed” works on a target whose Might is below 2. The letters are Might, Agility, Reason, Intuition and Presence. For heroes, strong is their highest characteristic, average 1 less and weak 2 less.' },
      { title: 'Tests', text: '| Roll | Easy | Medium | Hard |\n|---|---|---|---|\n| 11 or lower | Success, with a consequence | Failure | Failure, with a consequence |\n| 12 to 16 | Success | Success, with a consequence | Failure |\n| 17 or higher | Success, with a reward | Success | Success |\n\nA fitting skill adds 2. A natural 19 or 20 succeeds with a reward. When nothing better comes to mind, a consequence is 2 Malice at the start of the next fight, and a reward is a hero token.' },
      { title: 'Helping and group tests', text: 'To help, make a test: tier 1 gives them a bane, tier 2 an edge, tier 3 a double edge. A group test succeeds when at least half the heroes do.' },
    ],
  },
  {
    title: 'A round of combat',
    entries: [
      { title: 'Who goes first', text: 'If one side is surprised, the other. Otherwise roll a d10: on 6 or higher the players choose which side starts, and on 5 or lower the Director does. The same side starts every round.' },
      { title: 'Taking turns', text: 'The sides take turns one at a time: a hero, then a group of foes, until one side has none left and the other finishes. The players choose their own order. Everyone in a group of foes acts before play passes back.' },
      { title: 'Your turn', text: 'A main action, a maneuver and a move action, in any order. The main action can be spent on another maneuver or move. One triggered action a round, on anyone’s turn.' },
      { title: 'Main actions', text: 'An ability, or: **Charge**, **Defend** (double bane on ability rolls against you until your next turn), **Free strike**, **Heal** (someone beside you spends a Recovery or makes a saving throw).' },
      { title: 'Maneuvers', text: 'Aid attack, catch breath, escape a grab, grab, hide, knockback, make or help with a test, search for the hidden, stand up, use a consumable.' },
      { title: 'Move actions', text: 'Advance (your speed), disengage (shift 1) or ride. Leaving an enemy’s side without shifting lets them make a free strike.' },
      { title: 'Surprise', text: 'Until the end of round 1: no triggered actions, and ability rolls against you have an edge.' },
      { title: 'How long it lasts', text: '**Save ends**: at the end of each of your turns, roll a d10; 6 or higher ends it. **EoT**: until the end of the target’s next turn.' },
    ],
  },
  {
    title: 'Stamina',
    entries: [
      { title: 'Winded and dying', text: 'Winded at half your Stamina or less. At 0 a hero is dying: they can still act, but they are bleeding and can’t catch breath. They die at minus half their Stamina. Foes die at 0.' },
      { title: 'Recoveries', text: 'Each gives back a third of your Stamina. **Catch breath** is a maneuver that spends one. Outside a fight, spend as many as you like.' },
      { title: 'Temporary Stamina', text: 'Lost first. It doesn’t add up: keep the higher. Gone when the fight ends.' },
      { title: 'Immunity and weakness', text: 'Weakness adds its number to the damage, then immunity takes its number away. Only the highest of each counts.' },
      { title: 'Respite', text: '24 hours in a safe place: all Stamina and Recoveries, one activity, and every Victory becomes 1 XP.' },
      { title: 'Hero tokens', text: 'One for each hero at the start of a session, shared by all. **1**: two surges, or a failed saving throw succeeds, or reroll a test. **2**: Stamina equal to a Recovery, without spending one.' },
    ],
  },
  {
    title: 'For the Director',
    entries: [
      { title: 'Malice', text: 'Starts at the heroes’ average Victories. Each round, the first included, adds one for each hero and the number of the round. What is left at the end is lost.' },
      { title: 'Malice anyone can use', text: 'At the start of a creature’s turn. **3**: its next potency is 1 higher. **5 or more**: extra damage equal to its highest characteristic, and 1 more for each extra Malice, up to three times that; not two rounds in a row.' },
      { title: 'Minions', text: 'Up to eight of a kind act as a squad and share their Stamina. One dies each time the squad loses one minion’s worth. One roll for all of them; up to three can go for the same target, and each after the first adds its free strike. An area only kills the minions in it.' },
      { title: 'Captains', text: 'A squad can have one captain who isn’t a minion. They act together, and the squad gains its “With captain” line.' },
      { title: 'Leaders and solos', text: 'Three villain actions, each once a fight and at most one a round, at the end of someone else’s turn. A solo takes two turns a round, not one after the other.' },
      { title: 'Free strikes', text: 'A foe’s free strike does its number in damage, with no roll.' },
    ],
  },
  {
    title: 'Building fights',
    entries: [
      { title: 'The budget', text: 'A hero is worth 4 and twice their level. Add up the party, and one more hero for every 2 Victories they have on average. Compare that with the EV of the foes. Minions’ EV is for four of them.' },
      { title: 'How hard', text: '| | Foes are worth | Victories |\n|---|---|---|\n| Trivial | More than a hero less than the party | 0 |\n| Easy | Up to a hero less | 1 |\n| Standard | The same, up to a hero more | 1 |\n| Hard | Up to three heroes more | 2 |\n| Extreme | More than that | 2 or more |' },
      { title: 'Keep in mind', text: 'No foe more than 2 levels above the heroes (3 with 6 Victories, 1 for a solo). At most 8 foes for each hero, and above 3 at least half should be minions. About as many groups as heroes, each worth one or two of them.' },
    ],
  },
  {
    title: 'Outside combat',
    entries: [
      { title: 'Montage tests', text: 'Two rounds in which each hero makes a test or helps, without using the same skill twice. For five heroes: 5 successes before 5 failures is easy, 6 before 4 moderate, 7 before 3 hard. Each hero more or less changes both by 1, to 2 at least. Out of time with 2 more successes than failures is a partial success.' },
      { title: 'Negotiation', text: '| Attitude | Interest | Patience |\n|---|---|---|\n| Hostile | 1 | 2 |\n| Suspicious | 2 | 2 |\n| Neutral | 2 | 3 |\n| Open | 3 | 3 |\n| Friendly | 3 | 4 |\n| Trusting | 3 | 5 |\n\nAt interest 5 they offer more than was asked, at 4 yes, at 3 yes but, at 2 no but, at 1 no, and at 0 it ends badly. With no patience left, they make a last offer.' },
      { title: 'Arguments', text: 'A test with Reason, Intuition or Presence.\n\n| Roll | Uses a motivation | Uses neither |\n|---|---|---|\n| 11 or lower | Patience −1 | Interest −1, patience −1 |\n| 12 to 16 | Interest +1, patience −1 | Patience −1 |\n| 17 or higher | Interest +1 | Interest +1, patience −1 |\n\nTouching a pitfall costs 1 of each, whatever the roll. Using a motivation again costs 1 patience.' },
      { title: 'Motivations and pitfalls', text: 'Benevolence, discovery, freedom, greed, higher authority, justice, legacy, peace, power, protection, revelry, vengeance.' },
      { title: 'Projects', text: 'Each respite, a project roll adds its total to the goal. A natural 19 or 20 rolls again.' },
    ],
  },
];

export const DRAW_STEEL: Rules = {
  id: 'drawsteel',
  name: 'Draw Steel',
  what: 'Fights take turns side by side and count Malice, creatures have Stamina and abilities with three tiers, and encounters are measured against the party’s strength.',
  health: 'Stamina',
  conditions: CONDITIONS,
  states: ['Hidden', 'Surprised'],
  reference: REFERENCE,
  credit: 'The rules in short; the books have the rest. Worldforge is an independent product published under the DRAW STEEL Creator License and is not affiliated with MCDM Productions, LLC. DRAW STEEL © 2026 MCDM Productions, LLC.',
  assistant: `
The campaign is played with Draw Steel. Rolls are 2d10 plus a characteristic, read as three tiers (11 or
lower, 12-16, 17+). Creatures have a stats: map (level, organization, role, ev, keywords, stamina, speed,
size, stability, free_strike, might, agility, reason, intuition, presence, immunity, weakness,
with_captain, and abilities, villain_actions and traits), drawn as a stat block. Each ability is a block
string: "Name | Main action · Melee 1 · One creature", then "Power roll +2", "11 or lower: 5 damage",
"12-16: 7 damage" and "17+: 9 damage" on lines of their own, then lines like "Effect: ..." or "3 Malice: ...".
Organizations are Minion, Horde, Platoon, Elite, Leader and Solo; a minion's EV is for four of them.
In a fight's foes, each line is a group that acts together, and "2 Guards (20 Stamina)" gives Stamina there.
Distances are in squares.
`.trim(),
};

// ---------------------------------------------------------------------------
// What a fight is worth
// ---------------------------------------------------------------------------

export const ORGANIZATIONS = ['Minion', 'Horde', 'Platoon', 'Elite', 'Leader', 'Solo'] as const;
export type Organization = (typeof ORGANIZATIONS)[number];
export const ROLES = ['Ambusher', 'Artillery', 'Brute', 'Controller', 'Defender', 'Harrier', 'Hexer', 'Mount', 'Support'] as const;

/** "Horde Harrier" → Horde. */
export const organizationOf = (role: string | undefined): Organization | null => ORGANIZATIONS.find((o) => new RegExp(`\\b${o}\\b`, 'i').test(role ?? '')) ?? null;
export const isMinion = (c: Pick<CombatStats, 'role'> | null | undefined) => organizationOf(c?.role) === 'Minion';

export interface DsParty {
  heroes: number;
  level: number;
  /** Victories each hero has, on average. */
  victories: number;
}
export const heroStrength = (level: number) => 4 + 2 * level;

export type Difficulty = 'Trivial' | 'Easy' | 'Standard' | 'Hard' | 'Extreme';
export interface Budget {
  /** What the foes are worth, and what the party is. */
  ev: number;
  strength: number;
  level: Difficulty;
  /** The most each difficulty can be worth. */
  upTo: Record<Exclude<Difficulty, 'Extreme'>, number>;
  notes: string[];
}

/** An encounter against a party, by the budget in the Monsters book. Null with no foe that has an EV. */
export function budgetOf(foes: { name: string; count: number; stats?: CombatStats | null }[], party: DsParty): Budget | null {
  const known = foes.filter((f) => f.stats?.ev !== undefined);
  if (!known.length) return null;
  const hero = heroStrength(party.level);
  const strength = hero * (party.heroes + Math.floor(party.victories / 2));
  const ev = known.reduce((sum, f) => sum + (f.stats!.ev! * f.count) / (isMinion(f.stats) ? 4 : 1), 0);
  const level = ev < strength - hero ? 'Trivial' : ev < strength ? 'Easy' : ev <= strength + hero ? 'Standard' : ev <= strength + 3 * hero ? 'Hard' : 'Extreme';
  const notes: string[] = [];
  const names = (l: typeof foes) => [...new Set(l.map((f) => f.name))].join(', ');
  const unknown = foes.filter((f) => f.stats?.ev === undefined);
  if (unknown.length) notes.push(`No EV for ${names(unknown)}, so ${unknown.length > 1 ? 'they aren’t' : 'it isn’t'} counted.`);
  const high = known.filter((f) => (f.stats!.level ?? 0) > party.level + (organizationOf(f.stats!.role) === 'Solo' ? 1 : party.victories >= 6 ? 3 : 2));
  if (high.length) notes.push(`${names(high)}: too high a level for these heroes.`);
  const odd = known.filter((f) => isMinion(f.stats) && f.count % 4);
  if (odd.length) notes.push(`${names(odd)}: minions come in fours.`);
  const all = foes.reduce((n, f) => n + f.count, 0);
  const minions = known.reduce((n, f) => n + (isMinion(f.stats) ? f.count : 0), 0);
  if (all > 8 * party.heroes) notes.push(`${all} foes is a lot to run: at most 8 for each hero.`);
  else if (all > 3 * party.heroes && minions < all / 2) notes.push('With this many foes, at least half should be minions.');
  if (known.reduce((n, f) => n + (organizationOf(f.stats!.role) === 'Leader' ? f.count : 0), 0) > 1) notes.push('More than one leader: their villain actions add up.');
  return { ev, strength, level, upTo: { Trivial: strength - hero - 1, Easy: strength - 1, Standard: strength + hero, Hard: strength + 3 * hero }, notes };
}

/** Malice at the start of a round: the first brings the heroes' Victories too. */
export const maliceFor = (round: number, heroes: number, victories = 0) => heroes + round + (round === 1 ? Math.floor(victories) : 0);

// ---------------------------------------------------------------------------
// Typical numbers
// ---------------------------------------------------------------------------

export interface Typical {
  ev: number;
  stamina: number;
  freeStrike: number;
  /** Its highest characteristic, which its power rolls add. */
  best: number;
  /** What its signature ability does, by tier. */
  damage: [number, number, number];
}

const EV_OF: Record<Organization, number> = { Minion: 0.5, Horde: 0.5, Platoon: 1, Elite: 2, Leader: 2, Solo: 6 };
const STAMINA_OF: Record<Organization, number> = { Minion: 0.125, Horde: 0.5, Platoon: 1, Elite: 2, Leader: 2, Solo: 5 };
type Fit = [by: number, plus: number, hard: number, round: (n: number) => number];
const { floor, round } = Math;
const above = (n: number) => floor(n) + 1;
/** Fitted to the creatures in Draw Steel: Monsters: each tier's damage, then the free strike. */
const DAMAGE: Record<Organization, [Fit, Fit, Fit, Fit]> = {
  Minion: [[0.3, 5, 3, floor], [0.5, 2, 3, above], [0.65, 4, 2, round], [0.3, 5, 3, floor]],
  Horde: [[0.3, 5, 3, floor], [0.5, 2, 3, above], [0.45, 8, 2, above], [0.3, 5, 3, floor]],
  Platoon: [[0.6, 4, 1, above], [0.85, 6, 1, above], [1, 7, 1, above], [0.65, 4, 1, round]],
  Elite: [[0.6, 5, 1, above], [0.85, 7, 1, above], [1, 8, 1, above], [0.6, 5, 1, above]],
  Leader: [[0.6, 1, 4, above], [0.85, 3, 4, above], [0.9, 6, 4, above], [0.6, 1, 4, above]],
  Solo: [[0.6, 3, 4, floor], [0.8, 5, 4, above], [0.95, 7, 4, round], [0.6, 3, 4, floor]],
};

/** What published creatures of this kind usually have. Close to the books, not a rule from them. */
export function typical(level: number, organization: Organization, role: string): Typical {
  const l = Math.max(1, Math.min(10, Math.round(level) || 1));
  const alone = organization === 'Leader' || organization === 'Solo';
  const tough = alone || /brute|defender/i.test(role) ? 30 : /artillery|controller|hexer/i.test(role) ? 10 : 20;
  const hard = alone || /brute|ambusher|artillery/i.test(role) ? 1 : 0;
  const best = Math.min(5, (l >= 10 ? 5 : l >= 7 ? 4 : l >= 4 ? 3 : 2) + (alone ? 1 : 0));
  // The small amount keeps 0.3 × 10 from landing just under 3, or just over.
  const at = ([by, plus, more, f]: Fit) => f(Number((by * (l + plus + hard * more)).toFixed(6)));
  const [a, b, c, free] = DAMAGE[organization].map(at);
  // The weakest platoon creatures are a little below the line.
  if (organization === 'Platoon' && l === 1 && !hard) return { ev: 6, stamina: 10 * l + tough, freeStrike: free, best, damage: [5, 7, 9] };
  const plus = organization === 'Minion' ? 0 : best;
  return { ev: Math.ceil((2 * l + 4) * EV_OF[organization]), stamina: Math.ceil((10 * l + tough) * STAMINA_OF[organization]), freeStrike: free, best, damage: [a + plus, b + plus, c + plus] };
}
