import { api } from '../../api';
import { HANDOUT_STYLES, newHandout } from '../../../shared/handout';
import { defaultFolder } from '../../../shared/layout';
import { LORE_TYPES, loreKind, type LoreKind } from '../../../shared/lore';
import { NEW_NOTE, type Maker } from '../../../shared/makers';
import { applyTemplate, BUILTIN_TEMPLATES, safeFileName } from '../../../shared/templates';
import { isArchived, type NoteMeta } from '../../../shared/types';

const LORE = Object.keys(LORE_TYPES);
export const isLore = (m: Maker): m is LoreKind => LORE.includes(m);

export const MAKER_NAMES: Record<Maker, { one: string; many: string; blurb: string; folder: string; type: string }> = {
  session: { one: 'Session prep', many: 'Session prep', blurb: 'What you need for the next session: scenes, tables, clues and fights, in the order you want them.', folder: 'Sessions', type: 'session' },
  person: { one: 'Person', many: 'People', blurb: 'What they want, what they hide, how they talk and who they know.', folder: 'Characters', type: 'character' },
  place: { one: 'Place', many: 'Places', blurb: 'Who rules, what they trade, what’s wrong there, and what people say.', folder: 'Locations', type: 'settlement' },
  culture: { one: 'Culture', many: 'Cultures', blurb: 'Peoples and their customs, and the names their children get.', folder: 'Cultures', type: 'culture' },
  religion: { one: 'Religion', many: 'Religions', blurb: 'Faiths and gods, and who follows them.', folder: 'Religions', type: 'religion' },
  species: { one: 'Species', many: 'Species', blurb: 'Who shares the world, and where they are found.', folder: 'Species', type: 'species' },
  language: { one: 'Language', many: 'Languages', blurb: 'Who speaks it, and a list of words that new place names are made from.', folder: 'Languages', type: 'language' },
  table: { one: 'Table', many: 'Tables', blurb: 'Rumours, loot and anything else to roll for.', folder: 'Tables', type: 'table' },
  path: { one: 'Heroic path', many: 'Heroic paths', blurb: 'What each path teaches at each tier, and who follows it.', folder: 'Heroic Paths', type: 'heroic-path' },
  item: { one: 'Item', many: 'Items', blurb: 'Relics, weapons and curiosities: their powers, what they cost, and a card to hand over.', folder: 'Items', type: 'item' },
  quest: { one: 'Quest', many: 'Quest builder', blurb: 'A quest as scenes, and what leads to what.', folder: 'Quests', type: 'quest' },
  creature: { one: 'Creature', many: 'Monsters', blurb: 'Creatures and their numbers, traits and attacks, ready for a fight.', folder: 'Bestiary', type: 'creature' },
  encounter: { one: 'Encounter', many: 'Encounters', blurb: 'Fights prepared ahead: who is there, who comes later, what is at stake, and roughly how hard it will be.', folder: 'Encounters', type: 'encounter' },
  handout: { one: 'Handout', many: 'Handouts', blurb: 'Letters, book pages, wanted posters and other things to hand over, drawn as the thing itself.', folder: 'Handouts', type: 'handout' },
};

/** The text a new note of this kind starts with. `type`: which of the kind's types; `style`: a handout's. */
export function startOf(maker: Maker, title: string, type = MAKER_NAMES[maker].type, style = HANDOUT_STYLES[0].id): string {
  if (maker === 'handout') return newHandout(style);
  if (maker === 'session') return applyTemplate(BUILTIN_TEMPLATES.find((t) => t.id === 'session-prep')!.content, title);
  return isLore(maker) ? BUILTIN_TEMPLATES.find((t) => t.id === type)!.content : NEW_NOTE[maker];
}

/** The notes of a kind that are in use, by name. */
export const notesOf = (maker: Maker, notes: NoteMeta[]) =>
  notes.filter((n) => !n.drawing && !isArchived(n.path) && (maker === 'path' ? !!n.heroicPath : isLore(maker) ? loreKind(n.type) === maker : n.type === maker)).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));

/** Makes a note of this kind where the others are kept. Gives its path. */
export async function makeNote(maker: Maker, name: string, notes: NoteMeta[]): Promise<string> {
  const file = safeFileName(name);
  if (!file) throw new Error('Give it a name first.');
  const { type, folder } = MAKER_NAMES[maker];
  const where = defaultFolder(type, folder, notes);
  const path = `${where ? `${where}/` : ''}${file}.md`;
  await api.create(path, startOf(maker, file));
  return path;
}
