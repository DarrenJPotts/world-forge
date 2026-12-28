/** Worldforge's own pages, as the quick switcher lists them. */
import { boardHref } from '../api';
import { boardName } from '../../shared/canvas';

export interface PageEntry {
  label: string;
  detail: string;
  href: string;
  /** Other words that find it. */
  keys: string;
}

export const PAGES: PageEntry[] = [
  { label: 'Home', detail: 'Page', href: '#/world', keys: 'world overview' },
  { label: 'Timeline', detail: 'Page', href: '#/timeline', keys: 'history' },
  { label: 'Calendar', detail: 'Page', href: '#/calendar', keys: 'date today months moon festivals holy days reminders' },
  { label: 'Session log', detail: 'Page', href: '#/sessions', keys: 'recaps sessions' },
  { label: 'Relationships', detail: 'Page', href: '#/graph', keys: 'graph web factions connections brain' },
  { label: 'Family trees', detail: 'Page', href: '#/families', keys: 'family tree lineage house genealogy' },
  { label: 'Vault health', detail: 'Page', href: '#/health', keys: 'broken links orphans' },
  { label: 'Publish', detail: 'Page', href: '#/publish', keys: 'player site upload online website github share' },
  { label: 'Find and replace', detail: 'Page', href: '#/replace', keys: 'change words everywhere vault rename text' },
  { label: 'From Foundry', detail: 'Page', href: '#/foundry', keys: 'campaign codex import changes sync back vtt sheets' },
  { label: 'Backups', detail: 'Page', href: '#/backups', keys: 'history restore daily copy versions undo' },
  { label: 'Run session', detail: 'Page', href: '#/session', keys: 'session screen table prep party fight dice notes play' },
  { label: 'Players’ screen', detail: 'Page', href: '#/screen', keys: 'tv second monitor show handout map picture share' },
  { label: 'Let others in', detail: 'Page', href: '#/guests', keys: 'players phone guests codes journal suggestions share network remote mobile' },
  { label: 'Campaign', detail: 'Page', href: '#/campaign', keys: 'sessions party house rules' },
  { label: 'Planner', detail: 'Page', href: '#/planner', keys: 'board gm screen session' },
  { label: 'Fights', detail: 'Page', href: '#/fight', keys: 'encounter initiative combat hp' },
  { label: 'Rules', detail: 'Page', href: '#/rules', keys: 'game system dragonbane draw steel conditions reference house rules gm screen' },
  { label: 'Quests', detail: 'Page', href: '#/quests', keys: 'quest tracker' },
  { label: 'What’s going on', detail: 'Page', href: '#/factions', keys: 'factions goals progress clocks fronts agenda' },
  { label: 'People', detail: 'Maker', href: '#/make/person', keys: 'person maker character npc want secret voice' },
  { label: 'Places', detail: 'Maker', href: '#/make/place', keys: 'place maker town city settlement region building shops rumours ruler' },
  { label: 'Cultures', detail: 'Maker', href: '#/make/culture', keys: 'culture maker people customs names' },
  { label: 'Religions', detail: 'Maker', href: '#/make/religion', keys: 'religion maker faith god deity church rites' },
  { label: 'Species', detail: 'Maker', href: '#/make/species', keys: 'species maker race kin folk' },
  { label: 'Languages', detail: 'Maker', href: '#/make/language', keys: 'language maker words dictionary conlang' },
  { label: 'Tables', detail: 'Maker', href: '#/make/table', keys: 'random table roll rumours loot treasure' },
  { label: 'Names', detail: 'Page', href: '#/names', keys: 'name generator random npc town' },
  { label: 'What’s missing', detail: 'Page', href: '#/guide', keys: 'guide gaps questions prompts ideas empty unfinished worldbuilding' },
  { label: 'Heroic paths', detail: 'Maker', href: '#/make/path', keys: 'heroic path maker builder abilities novice journeyman master compare' },
  { label: 'Items', detail: 'Maker', href: '#/make/item', keys: 'item maker artifact arcana magic weapon card print' },
  { label: 'Quest builder', detail: 'Maker', href: '#/make/quest', keys: 'quest maker scenes adventure plan' },
  { label: 'Monsters', detail: 'Maker', href: '#/make/creature', keys: 'monster maker creature bestiary beast stat block attacks ferocity compare' },
  { label: 'Encounters', detail: 'Maker', href: '#/make/encounter', keys: 'encounter builder fight battle foes waves reinforcements danger balance' },
  { label: 'Handouts', detail: 'Maker', href: '#/make/handout', keys: 'handout maker letter book page journal wanted poster newspaper decree telegram note prop print' },
  { label: 'Coats of arms', detail: 'Maker', href: '#/arms', keys: 'coat of arms heraldry shield crest banner blazon emblem sigil house maker' },
  { label: 'Whiteboards', detail: 'Page', href: '#/boards', keys: 'canvas board plot mind map' },
];

export const boardPages = (files: string[]): PageEntry[] => files.filter((f) => /\.canvas$/i.test(f)).map((f) => ({ label: boardName(f), detail: 'Whiteboard', href: boardHref(f), keys: f }));
