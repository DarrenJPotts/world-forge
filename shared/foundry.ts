/** What Worldforge and the Worldforge Link module for Foundry tell each other. */

export interface FoundryActor {
  uuid: string;
  name: string;
  /** Full address of the portrait. */
  img: string;
  hp: number | null;
  max: number | null;
  wp?: number | null;
  wpMax?: number | null;
  conditions: string[];
  /** Who plays them. */
  player?: string;
  kin?: string;
  profession?: string;
}

export interface FoundryCombatant extends FoundryActor {
  id: string;
  initiative: number | null;
  hidden: boolean;
  defeated: boolean;
}

export interface FoundryGame {
  world: string;
  system: string;
  scene: string | null;
  party: FoundryActor[];
  combat: { round: number; current: string | null; combatants: FoundryCombatant[] } | null;
}

export interface FoundryStatus {
  connected: boolean;
  key?: string;
  game: FoundryGame | null;
}

export interface SentFoe {
  /** The tracker's id, returned with what was made for it. */
  id: string;
  name: string;
  /** The creature's name without a number, to find its actor by. */
  kind: string;
  hp: number | null;
  wp?: number | null;
  armour?: number;
  ferocity?: number;
  movement?: number;
}

export type FoundryCommand = { id: string } & (
  | { do: 'picture'; key: string; name: string; data: string; show: boolean }
  | { do: 'journal'; key: string; name: string; html: string; show: boolean }
  | { do: 'encounter'; name: string; foes: SentFoe[] }
  | { do: 'set'; uuid: string; hp?: number; wp?: number }
);
export type FoundryRequest = FoundryCommand extends infer C ? (C extends { id: string } ? Omit<C, 'id'> : never) : never;

export interface FoundryResult {
  id: string;
  error?: string;
  /** For an encounter: which actor each foe became. */
  made?: { id: string; uuid: string }[];
  /** Something worth telling the game master. */
  note?: string;
}

/** "Ilsa Varn" and "ilsa  varn" are the same person; so are "Ilsa" and "Ilsa Varn". */
export function sameName(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]+/gu, '').replace(/\s+/g, ' ').trim();
  const [x, y] = [norm(a), norm(b)];
  if (!x || !y) return false;
  return x === y || y.startsWith(`${x} `) || x.startsWith(`${y} `);
}
