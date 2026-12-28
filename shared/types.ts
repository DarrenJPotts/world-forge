export interface NoteMeta {
  /** Vault-relative path with forward slashes, e.g. "Characters/Ilsa Varn.md". */
  path: string;
  title: string;
  type: string | null;
  aliases: string[];
  tags: string[];
  summary: string | null;
  /** First lines of player-visible text, for cards when there is no summary. */
  excerpt: string | null;
  /** Portrait / card image target (frontmatter `image`), unresolved. */
  image: string | null;
  /** Coat of arms (frontmatter `arms`, when it is a picture), unresolved. */
  arms?: string;
  /** Banner image target (frontmatter `banner` or `cover`), unresolved. */
  banner: string | null;
  /** In-world date as written (frontmatter `date`). */
  date: string | null;
  /** Sortable year for the timeline (frontmatter `year`, or the first number in `date`). */
  year: number | null;
  /** The day it is set on, by the campaign's calendar (from `date`, or `world_date`). */
  day?: import('./calendar').Day | null;
  /** For `type: calendar`: the calendar itself. */
  calendar?: import('./calendar').Calendar;
  /** For a map (`type: map`, or a note with a Leaflet map): the place it shows (`map_of`) and what its pins link to. */
  map?: { of?: string; pins: { to: string; gm?: true }[] };
  /** For a place: its own map, when written in the note (`map: "[[…]]"`). */
  mapLink?: string;
  /** For eras and long events: the year it ends (frontmatter `end`). */
  endYear: number | null;
  /** Opt-in: only notes with `publish: true` reach the player site. */
  publish: boolean;
  /** `gm: true` keeps a note off the player site even if publish is set. */
  gm: boolean;
  home: boolean;
  /** An Excalidraw drawing stored as Markdown: shown as a placeholder, never published. */
  drawing: boolean;
  /** A whole history written in this note (see shared/chronology.ts): GM view, and with secrets removed. */
  chronology?: import('./chronology').Chronology | null;
  /** Player recap (frontmatter `recap` or a "Recap" section): GM text and the player-safe text. */
  recap?: { gm: string; player: string };
  /** Players this otherwise private note is revealed to (frontmatter `reveal_to`). */
  revealTo?: string[];
  /** Players named in this note's reveal_to or `:::secret for=…` blocks (for the "view as" list). */
  forPlayers?: string[];
  /** Relationships written in this note's frontmatter, resolved (see shared/relations.ts). */
  relations?: import('./relations').Relation[];
  /** For `type: quest`: where it stands (see shared/campaign.ts). */
  quest?: import('./campaign').QuestInfo;
  /** For `type: encounter`: what it is about, reinforcements and clocks. */
  plan?: import('./monsters').EncounterPlan;
  /** For `type: item`: what it is, for its card in the item maker. */
  item?: { kind: string; rarity: string; owner: string };
  /** For a heroic path: its tiers and what each teaches (shared/makers.ts). */
  heroicPath?: import('./makers').PathInfo;
  /** For a character: the heroic paths they follow, and the tiers they have. */
  walks?: { path: string; tiers: import('./makers').Tier[] }[];
  /** For factions: what they are after, how close they are and what they did. GM only (shared/factions.ts). */
  agenda?: import('./factions').Agenda;
  /** Numbers for a fight, from `stats:` or a stat table in the note. GM only. */
  combat?: import('./campaign').CombatStats;
  /** For `type: encounter`: who is in it, as written. */
  foes?: string[];
  /** In the party: `player:` names who plays them, `party: true/false` says so outright. */
  player?: string;
  party?: boolean;
  /** For sessions: who was there, and who died (frontmatter `attended`, `deaths`). */
  attended?: string[];
  deaths?: string[];
  publicChronology?: import('./chronology').Chronology | null;
  /** What its details tie it to: where someone lives, what they believe (shared/lore.ts). */
  ties?: import('./lore').Tie[];
  /** The Campaign Codex sheet in Foundry that is this note's own (frontmatter `foundry_sheet`). */
  sheet?: string;
  /** `status:` says they are dead. */
  dead?: true;
  /** For a culture, language or species: example names and words, to make new names from (shared/names.ts). */
  names?: import('./names').NameBook;
  /** Details with something written in them, in small letters, and how many words the note has. For the guide to what is missing. */
  filled?: string[];
  words?: number;
  /** Who ruled it or held its land, and when; when somebody lived or something stood (shared/history.ts). */
  spans?: import('./history').Span[];
  life?: import('./history').Years;
  /** `color:` of a faction, for its borders on a map and its row on the timeline. */
  color?: string;
  /** For a place: what is said there. */
  rumours?: string[];
  /** Resolved note paths this note links to (GM view, secrets included). */
  links: string[];
  /** Resolved note paths linked from player-visible text only. */
  publicLinks: string[];
  /** Link targets that match no note ("red links"). */
  unresolved: string[];
  mtime: number;
}

export interface VaultIndex {
  notes: NoteMeta[];
  /** Every file in the vault (notes and attachments), vault-relative. */
  files: string[];
  /** Eye-toggle overrides and the site's folder rules, for drawing folder states. */
  visibility: import('./visibility').VisibilityInfo;
  /** Cover images chosen in the editor, by category slug path. */
  categoryImages: Record<string, string>;
}

/** An earlier version of a note. */
export interface NoteVersion {
  hash: string;
  /** When it was written. */
  at: number;
  /** Who wrote over it. */
  before: 'you' | 'player' | 'assistant' | 'rename' | 'replace' | 'restore' | 'outside';
  size: number;
}

/** A daily copy of the vault. */
export interface BackupInfo {
  /** "2024-05-31" */
  day: string;
  at: number;
  files: number;
  bytes: number;
  skipped: number;
}

/** A file that differs from a daily copy, or has gone since. */
export interface BackupChange {
  path: string;
  state: 'changed' | 'gone';
}

export interface VaultInfo {
  name: string;
  root: string;
  templatesFolder: string;
  /** Players from the config, for "view as" and per-player site editions. */
  players: string[];
  /** Opened from another device, where some things can't be done. */
  remote?: true;
}

/** Who has been let in, and where they come in (server/guests.ts). */
export interface GuestState {
  on: boolean;
  /** Whether it answers right now, and if not, why. */
  open: boolean;
  problem: string | null;
  port: number;
  outside: boolean;
  /** This computer's addresses on the home network, the likeliest first. */
  addresses: string[];
  /** The GM's own code, for a phone. */
  gm: string | null;
  devices: number;
  players: { name: string; code: string; journal: string | null; devices: number }[];
  /** Players the notes and settings name, who have no code yet. */
  known: string[];
}

/** The desktop app's build, and a newer one waiting for a restart (build numbers are build times). */
export interface DesktopStatus {
  build: number;
  /** Running a quick update rather than the copy that came with the installer. */
  staged: boolean;
  /** A newer build that a restart would run, or null. */
  ready: number | null;
}

/** Category name (plural) and article kind (singular) for each article type. */
export const TYPES: Record<string, { category: string; singular: string }> = {
  character: { category: 'Characters', singular: 'Character' },
  location: { category: 'Locations', singular: 'Location' },
  settlement: { category: 'Settlements', singular: 'Settlement' },
  building: { category: 'Buildings & Landmarks', singular: 'Landmark' },
  faction: { category: 'Organizations', singular: 'Organization' },
  organization: { category: 'Organizations', singular: 'Organization' },
  species: { category: 'Species', singular: 'Species' },
  culture: { category: 'Cultures', singular: 'Culture' },
  creature: { category: 'Bestiary', singular: 'Creature' },
  item: { category: 'Items', singular: 'Item' },
  event: { category: 'History', singular: 'Historical event' },
  conflict: { category: 'Conflicts', singular: 'Military conflict' },
  deity: { category: 'Religions & Deities', singular: 'Deity' },
  religion: { category: 'Religions & Deities', singular: 'Religion' },
  myth: { category: 'Myths & Legends', singular: 'Myth' },
  spell: { category: 'Magic', singular: 'Spell' },
  condition: { category: 'Conditions & Diseases', singular: 'Condition' },
  language: { category: 'Languages', singular: 'Language' },
  document: { category: 'Documents', singular: 'Document' },
  profession: { category: 'Professions', singular: 'Profession' },
  vehicle: { category: 'Vehicles', singular: 'Vehicle' },
  handout: { category: 'Handouts', singular: 'Handout' },
  map: { category: 'Maps', singular: 'Map' },
  era: { category: 'Eras', singular: 'Era' },
  lore: { category: 'Lore', singular: 'Lore' },
  quest: { category: 'Quests', singular: 'Quest' },
  'heroic-path': { category: 'Heroic Paths', singular: 'Heroic path' },
  encounter: { category: 'Encounters', singular: 'Encounter' },
  table: { category: 'Tables', singular: 'Table to roll on' },
  rule: { category: 'House Rules', singular: 'House rule' },
  calendar: { category: 'Calendars', singular: 'Calendar' },
  session: { category: 'Sessions', singular: 'Session report' },
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function typeLabel(type: string | null): string {
  if (!type) return 'Articles';
  return TYPES[type]?.category ?? capitalize(type) + 's';
}

export function typeSingular(type: string | null): string {
  if (!type) return 'Article';
  return TYPES[type]?.singular ?? capitalize(type);
}

const slugText = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'articles';

/** "Heroic Paths" → "Heroic Path", "NPCs" → "NPC", "Atlas" stays. */
function singularize(label: string): string {
  return label.replace(/([^\s]{2,}?[^aiousAIOUS])s$/, '$1');
}

export interface CategoryInfo {
  slug: string;
  label: string;
  /** Singular kind shown above titles, e.g. "Character". */
  kind: string;
  /** Sort key: the raw folder name keeps "01 - …, 02 - …" vault order. */
  sort: string;
  /** True when the category is a top-level folder; false for a loose note, filed by its `type`. */
  fromFolder: boolean;
}

/** A folder's name without its numbering: "02 - Sessions" is "Sessions". */
export const folderLabel = (name: string) => name.replace(/^\d+\s*[-.)]\s*/, '').trim();

/**
 * An article's category is the folder it is kept in, so moving a note (to an Archive folder,
 * say) moves it everywhere. Its `type` only says what kind of article it is, and stands in for
 * a folder when the note is in none: a loose session is listed with the Sessions.
 */
export function categoryOf(n: { type: string | null; path: string }): CategoryInfo {
  const top = n.path.includes('/') ? n.path.slice(0, n.path.indexOf('/')) : '';
  const label = folderLabel(top);
  if (label) return { slug: slugText(label), label, kind: n.type ? typeSingular(n.type) : singularize(label), sort: top, fromFolder: true };
  if (n.type) {
    const label = typeLabel(n.type);
    return { slug: slugText(label), label, kind: typeSingular(n.type), sort: label, fromFolder: false };
  }
  return { slug: 'articles', label: 'Articles', kind: 'Article', sort: '\uffff', fromFolder: false };
}

/** Whether a note was put away: any folder around it is called Archive (or "99 - Archived"). */
export const isArchived = (path: string) => path.split('/').slice(0, -1).some((f) => /^_?archived?s?$/i.test(folderLabel(f)));

/** Values of `type` that make a note a faction. */
export const FACTION_TYPE = /^(faction|organi[sz]ation|guild|house|noble house|clan|order|company|cult|gang|tribe)$/i;

/** A note find and replace would change. */
export interface ReplaceHit {
  path: string;
  title: string;
  count: number;
  /** Matches left alone inside links and property names. */
  kept: number;
  sample: string;
  mtime: number;
}

/** A page that would be different for players if the site were published now. */
export interface PublishChange {
  /** The note; null for pages made from many, like the session log. */
  path: string | null;
  title: string;
  /** `hidden`: still in the vault, but no longer for players. `gone`: deleted or moved. */
  how: 'new' | 'changed' | 'hidden' | 'gone';
}

export interface PublishState {
  title: string;
  folder: string;
  canOpen: boolean;
  built: boolean;
  repo: string;
  branch: string;
  url: string;
  hostSettings: string | null;
  locked: boolean;
  lastAt: number | null;
  total: number;
  changes: PublishChange[];
  /** Stands for this list; publishing is refused when it is out of date. */
  digest: string;
}
