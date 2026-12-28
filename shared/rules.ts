/**
 * The games Worldforge knows the rules of. Each vault picks one (Rules, under Run the game); the
 * fights, the makers, the dice and the assistant follow it. A stat block is drawn by what is written
 * in it, whichever game is picked, so one page can hold creatures from both.
 */
import { DRAGONBANE } from './dragonbane';
import { DRAW_STEEL } from './drawsteel';

export type SystemId = 'dragonbane' | 'drawsteel';

export interface RuleEntry {
  title: string;
  /** Markdown. */
  text: string;
}
export interface RuleSection {
  title: string;
  entries: RuleEntry[];
}

export interface Rules {
  id: SystemId;
  name: string;
  /** What picking it changes, in a sentence. */
  what: string;
  /** What a creature loses when it is hit. */
  health: string;
  conditions: RuleEntry[];
  /** What else a fighter can be marked with. */
  states: string[];
  reference: RuleSection[];
  /** Where the rules come from, shown under them. */
  credit: string;
  /** For the assistant: what the game's notes look like and how it plays. */
  assistant: string;
}

export const SYSTEMS: Record<SystemId, Rules> = { dragonbane: DRAGONBANE, drawsteel: DRAW_STEEL };

/** What is stored, or Dragonbane, which every vault used before there was a choice. */
export const systemOf = (v: unknown): SystemId => (typeof v === 'string' && Object.hasOwn(SYSTEMS, v) ? (v as SystemId) : 'dragonbane');

/** The entries that have every word of `query`, with a section's title counting for all of it. */
export function findRules(rules: Rules, query: string): RuleSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const all: RuleSection[] = [...rules.reference, { title: 'Conditions', entries: rules.conditions }];
  if (!words.length) return all;
  return all
    .map((s) => ({ ...s, entries: s.entries.filter((e) => words.every((w) => `${s.title} ${e.title} ${e.text}`.toLowerCase().includes(w))) }))
    .filter((s) => s.entries.length);
}
