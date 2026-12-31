/**
 * A journey by legs: from one named stop to the next, each with how they travel, what the ground is
 * like, how dangerous it is, and the event that finds them on it. A day has two shifts of travel.
 */
export type Point = [x: number, y: number];

export const GOINGS = [
  { id: 'road', name: 'Road', about: 'no roll' },
  { id: 'faint', name: 'Faint trail', about: 'the Guide rolls' },
  { id: 'pathless', name: 'Pathless', about: 'the Guide rolls, with a bane without a map' },
  { id: 'water', name: 'Water', about: 'the Guide rolls, unless a boatman knows it' },
] as const;
/** `upTo`: an event happens when a D6 is this or lower. */
export const DANGERS = [
  { id: 'settled', name: 'Settled', upTo: 2, about: 'event on a D6 of 1–2' },
  { id: 'wild', name: 'Wild', upTo: 4, about: 'event on a D6 of 1–4' },
  { id: 'stricken', name: 'Stricken', upTo: 6, about: 'always an event' },
] as const;
export type Going = (typeof GOINGS)[number]['id'];
export type Danger = (typeof DANGERS)[number]['id'];

export const ROLES = ['Scout', 'Quartermaster', 'Wayfarer'] as const;
export type Role = (typeof ROLES)[number];

/** What can happen, when nothing of your own is written for that role. */
export const EVENTS: Record<Role, string[]> = {
  Scout: [
    'The way is blocked by a flood, a rockfall or a barricade.',
    'Riders ahead, and their banner isn’t clear yet.',
    'Fresh tracks of something large.',
    'Smoke, a light or a ruin that isn’t on the map.',
    'Blackened roots and silent birds: something is wrong with the land here.',
    'Somebody is following them.',
  ],
  Quartermaster: [
    'Food has spoiled or gone missing.',
    'The water here is foul.',
    'The weather turns.',
    'A horse goes lame, a wheel breaks or the boat leaks.',
    'Good hunting, but somebody already claims it.',
    'The only shelter before nightfall is already taken.',
  ],
  Wayfarer: [
    'Refugees on the move, and more of them than the party can help.',
    'A patrol, a toll or a checkpoint.',
    'A lone traveller has news, and wants something for it.',
    'A quarrel on the road, and both sides want them to judge it.',
    'A shrine, a grave or a custom that has to be respected.',
    'An old fear or argument comes up within the party.',
  ],
};

/** What was rolled for a leg. Without `who`, nothing happens on it. */
export interface Rolled {
  /** The D6 against the danger; null where there is always an event. */
  roll: number | null;
  who?: Role;
  text?: string;
}

const d6 = (random: () => number) => Math.floor(random() * 6) + 1;

/** The rolls for one leg: whether something happens, who it falls to, and what it is. */
export function rollEvent(danger: Danger, random: () => number = Math.random): Rolled {
  const { upTo } = DANGERS.find((d) => d.id === danger)!;
  const roll = upTo === 6 ? null : d6(random);
  if (roll !== null && roll > upTo) return { roll };
  const who = ROLES[Math.ceil(d6(random) / 2) - 1];
  return { roll, who, text: EVENTS[who][d6(random) - 1] };
}

/** Whole shifts, two a day. A little over is not another shift. */
export const shiftsFor = (days: number) => Math.max(1, Math.ceil(days * 2 - 0.1));
export const daysOf = (shifts: number) => Math.ceil(shifts / 2);
/** "4 shifts, 2 days" */
export const sayShifts = (n: number) => `${n} shift${n === 1 ? '' : 's'}, ${n === 1 ? 'half a day' : `${Math.floor(n / 2)}${n % 2 ? '½' : ''} day${n === 2 ? '' : 's'}`}`;

/** How one leg is travelled. What happens on it is written in a session prep (shared/legs.ts). */
export interface LegPlan {
  /** One of the paces (shared/travel.ts). */
  by: string;
  slow?: boolean;
  going: Going;
  danger: Danger;
  /** Set by hand; otherwise worked out from the distance. */
  shifts?: number;
  /** They have travelled it, and the calendar went on by so many days. */
  arrived?: number;
}
export const newLeg = (like?: LegPlan): LegPlan => ({ by: like?.by ?? 'foot', going: like?.going ?? 'road', danger: like?.danger ?? 'settled' });

export interface Route {
  points: Point[];
  /** The pin each point is on, or the name it was given. */
  names: (string | null)[];
}
export interface Journey extends Route {
  legs: LegPlan[];
}

export interface Way {
  from: string | null;
  to: string | null;
  points: Point[];
}
/** Where the legs run: a stop with a name ends one and begins the next; other points are bends in the way. */
export function legsOf({ points, names }: Route): Way[] {
  const out: Way[] = [];
  let start = 0;
  for (let i = 1; i < points.length; i++) {
    if (!names[i] && i < points.length - 1) continue;
    out.push({ from: names[start], to: names[i], points: points.slice(start, i + 1) });
    start = i;
  }
  return out;
}

/** A plan for every leg there is, and none for legs that are gone. */
export function plansFor(j: Journey): LegPlan[] {
  const legs = j.legs.slice(0, legsOf(j).length);
  while (legs.length < legsOf(j).length) legs.push(newLeg(legs[legs.length - 1]));
  return legs;
}

/** The same leg, not travelled yet. */
export const unplayed = ({ arrived: _a, ...leg }: LegPlan): LegPlan => leg;
