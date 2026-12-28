import { newHandout } from './handout';
import { NEW_NOTE } from './makers';

export interface ArticleTemplate {
  id: string;
  name: string;
  folder: string;
  content: string;
}

/**
 * Builds an article template: frontmatter (banner, epigraph, infobox fields),
 * body sections with prompts, and a GM-only secrets section.
 */
function tpl(
  id: string,
  name: string,
  folder: string,
  fields: string[],
  sections: [heading: string, prompt: string][],
  secret: string,
): ArticleTemplate {
  const fm = [
    '---',
    `type: ${id}`,
    'publish: false',
    'summary:',
    'quote:',
    'quote_author:',
    'image:',
    'banner:',
    ...fields.map((f) => (f.includes(':') ? f : `${f}:`)),
    'tags: []',
    '---',
  ].join('\n');
  const body = sections.map(([h, p]) => `## ${h}\n\n%% ${p} %%\n`).join('\n');
  return { id, name, folder, content: `${fm}\n\n${body}\n## GM Notes\n\n%% ${secret} Players never see this section. %%\n` };
}

export const BUILTIN_TEMPLATES: ArticleTemplate[] = [
  { id: 'blank', name: 'Blank article', folder: '', content: `---\npublish: false\nsummary:\n---\n\n` },
  tpl('character', 'Character', 'Characters',
    ['species', 'culture', 'gender', 'age', 'occupation', 'location', 'faction', 'religion', 'status: Alive', 'parents: []', 'spouse:', 'allies: []', 'enemies: []', 'gm_motive', 'gm_secret', 'gm_voice'],
    [['Appearance', 'Build, features, clothing, how they carry themselves.'], ['Personality', 'Mannerisms, virtues, flaws, what they want.'], ['History', 'Where they come from and what shaped them.'], ['Relationships', 'Allies, rivals, family.']],
    'True motives, secrets, plot hooks.'),
  tpl('settlement', 'Settlement', 'Locations',
    ['settlement_type: Town', 'region', 'population', 'ruler', 'trade', 'cultures: []', 'religions: []', 'founded', 'demonym', 'gm_trouble'],
    [['Overview', 'First impressions as travellers arrive.'], ['Districts', 'Neighbourhoods and what they are known for.'], ['Government', 'Who rules, and how.'], ['Points of interest', 'Taverns, temples, markets, landmarks.'], ['Shops', 'Who sells what.'], ['GM: Rumours', 'What people say, true or not.'], ['History', 'How the settlement came to be.']],
    'Hidden power players, secret passages, what is really going on.'),
  tpl('location', 'Geographic location', 'Locations',
    ['location_type: Forest', 'region', 'climate', 'ruler', 'cultures: []', 'gm_trouble'],
    [['Geography', 'Terrain, climate, notable features.'], ['Ecosystem', 'Flora, fauna, dangers.'], ['History', 'What happened here.']],
    'Hidden dangers and secrets of the land.'),
  tpl('building', 'Building / landmark', 'Locations',
    ['building_type', 'location', 'owner', 'built'],
    [['Description', 'Architecture and atmosphere.'], ['Purpose', 'What it is used for.'], ['History', 'Who built it and why.']],
    'Secret rooms, hidden residents.'),
  tpl('organization', 'Organization', 'Organizations',
    ['org_type: Guild', 'leader', 'headquarters', 'founded', 'allies', 'enemies', 'gm_goal'],
    [['Overview', 'What the organization is and does.'], ['Structure', 'Ranks, roles, leadership.'], ['Agenda', 'Public goals.'], ['History', 'Origins and key moments.']],
    'Hidden agenda and the next move.'),
  tpl('species', 'Species', 'Species',
    ['lifespan', 'height', 'homeland', 'languages'],
    [['Description', 'Physical traits.'], ['Culture', 'Customs, beliefs, society.'], ['History', 'Origins and migrations.']],
    'Secrets of their origin.'),
  tpl('culture', 'Culture', 'Cultures',
    ['homeland', 'demonym', 'languages: []', 'religions: []', 'species'],
    [['Values', 'What they admire, and what they can’t forgive.'], ['Customs', 'Manners, meals, weddings, funerals.'], ['Dress and craft', 'What they wear, build and make.'], ['Names', 'Names of people, families and places, for new ones to sound like.'], ['History', 'Where they came from.']],
    'What divides them.'),
  tpl('creature', 'Creature', 'Bestiary',
    ['habitat', 'diet', 'danger_level'],
    [['Description', 'Appearance and behaviour.'], ['Habitat', 'Where it lives.'], ['Lore', 'What people believe about it.']],
    'Weaknesses and true nature.'),
  tpl('item', 'Item', 'Items',
    ['item_type', 'owner', 'rarity', 'creator'],
    [['Description', 'What it looks like.'], ['Properties', 'What it does.'], ['History', 'Where it has been.']],
    'True properties and curses.'),
  tpl('event', 'Historical event', 'History',
    ['date', 'year', 'location', 'participants'],
    [['What happened', 'The event as historians tell it.'], ['Aftermath', 'How it changed the world.']],
    'What really happened.'),
  tpl('era', 'Era / age', 'History',
    ['date', 'year', 'end'],
    [['Overview', 'What defines this age? How do people remember it?'], ['Key events', 'Link the events that happened in this era.']],
    'What the histories leave out.'),
  tpl('conflict', 'Military conflict', 'History',
    ['date', 'year', 'location', 'belligerents', 'result'],
    [['Background', 'What led to the war.'], ['The conflict', 'Battles and turning points.'], ['Aftermath', 'Who won, who lost, what changed.']],
    'Hidden causes and betrayals.'),
  tpl('deity', 'Deity', 'Religions',
    ['domains', 'symbol', 'alignment', 'worshippers'],
    [['Divine domains', 'What the god governs.'], ['Teachings', 'Doctrine and commandments.'], ['Worship', 'Temples, rites, holy days.']],
    "The god's true nature."),
  tpl('religion', 'Religion', 'Religions',
    ['deities', 'founded', 'headquarters', 'leader'],
    [['Beliefs', 'Core tenets.'], ['Practices', 'Rituals and holy days.'], ['Organization', 'Clergy and hierarchy.']],
    'Schisms and heresies.'),
  tpl('myth', 'Myth / legend', 'Lore',
    ['origin', 'date', 'related'],
    [['The tale', 'The legend as it is told.'], ['Variations', 'How different peoples tell it.'], ['In the world today', 'Where its echoes are felt.']],
    'How much of the myth is true.'),
  tpl('spell', 'Spell', 'Magic',
    ['school', 'rank', 'casting_time', 'range', 'duration'],
    [['Effect', 'What the spell does.'], ['Casting', 'Components and gestures.'], ['History', 'Who created it.']],
    'Hidden costs and side effects.'),
  tpl('condition', 'Condition / disease', 'Lore',
    ['transmission', 'symptoms', 'cure'],
    [['Description', 'Symptoms and progression.'], ['Treatment', 'Known cures.'], ['History', 'Outbreaks.']],
    'Its true source.'),
  tpl('language', 'Language', 'Lore',
    ['speakers', 'script', 'family'],
    [['Overview', 'Who speaks it and where.'], ['Words', 'Words and what they mean. New names can be made from them.'], ['Phrases', 'Common sayings.']],
    'Lost words of power.'),
  tpl('document', 'Document', 'Documents',
    ['author', 'date', 'location'],
    [['Text', 'The document itself, as players would read it.'], ['Context', 'Who wrote it and why.']],
    'What the document hides.'),
  tpl('vehicle', 'Vehicle / ship', 'Items',
    ['vehicle_type', 'owner', 'crew', 'home_port'],
    [['Description', 'Appearance and capabilities.'], ['History', 'Notable voyages.']],
    'Hidden cargo, mutinies brewing.'),
  {
    id: 'encounter',
    name: 'Encounter',
    folder: 'Encounters',
    content: `---\ntype: encounter\npublish: false\nlocation:\nfoes:\n  - 3 Bandits (10 HP)\n---\n\n%% List who is in the fight under foes: above, one on each line: "[[Creature]] x3" takes its numbers from that note, "2 Guards (12 HP)" gives them here. Then press Start this fight. %%\n\n## The ground\n\n%% Where it happens, cover, light, things to climb, break or fall off. %%\n\n## What they want\n\n%% How they fight, and when they run. %%\n\n## Loot\n\n- \n`,
  },
  { id: 'heroic-path', name: 'Heroic path', folder: 'Heroic Paths', content: NEW_NOTE.path },
  { id: 'table', name: 'Table to roll on', folder: 'Tables', content: NEW_NOTE.table },
  {
    id: 'rule',
    name: 'House rule',
    folder: 'House Rules',
    content: '---\ntype: rule\npublish: true\nsummary:\n---\n\n%% How it works at your table, short enough to look up mid-game. %%\n',
  },
  { id: 'handout', name: 'Handout (letter, poster, book page…)', folder: 'Handouts', content: newHandout('letter') },
  {
    id: 'map',
    name: 'Map',
    folder: 'Maps',
    content: `---\ntype: map\npublish: false\nsummary:\nimage:\npins: []\n---\n\n%% Set image: to a map picture, e.g. "[[My Map.png]]", then use “+ Add map pin” in the Read view. %%\n`,
  },
  {
    // Numbered sections: characters, strong start, scenes by place, secrets and clues.
    id: 'session-prep',
    name: 'Session prep',
    folder: 'Sessions',
    content: [
      '---',
      'type: session',
      'publish: false',
      'session:',
      'date: {{date}}',
      'location:',
      'summary:',
      'recap:',
      '---',
      '',
      '# Session Info',
      '**Where we left off:**',
      '',
      '%% What happened last time, as you will read it out. Put a short version in recap: above to show it in the Session log. %%',
      '',
      '# Strong Start',
      '',
      '%% Drop the party into the moment: where they are, what they feel, what has just happened. %%',
      '',
      '> [!example] Read aloud',
      '> What do you do?',
      '',
      '# The Characters',
      '',
      '%% One line each: what they want right now, and what this session has for them. %%',
      '',
      '# Scenes',
      '',
      '## Likely tonight',
      '',
      '#### Scene 1',
      '- [ ] Scene complete',
      '',
      '%% Who it is for, who turns up, and what they really want. %%',
      '',
      '## If they go there',
      '',
      '## Waiting for later',
      '',
      '# Clues to Drop',
      '',
      '%% Up to ten, one line each, not tied to a place. Delete them once they are found. %%',
      '',
      '# At Hand',
      '',
      '%% Loot, rules to look up, stat blocks to have ready. What will matter for longer goes in its own note. %%',
      '',
      '# Session Notes',
      '',
      '%% Jot down what happens at the table, and what to fix or follow up afterwards. %%',
      '',
    ].join('\n'),
  },
  tpl('quest', 'Quest', 'Quests',
    ['status: Active', 'quest_giver', 'location', 'started', 'reward', 'related: []'],
    [
      ['The hook', 'How the party hears of it, and why they should care.'],
      ['Objective', 'What they are asked to do, as they understand it.'],
      ['Steps', 'The situations along the way. Situations, not a fixed path.'],
      ['Complications', 'What goes wrong, who gets in the way, the clock that is ticking.'],
      ['Rewards', 'Pay, favours, items, knowledge, reputation.'],
      ['Outcome', 'What happened, once it is over.'],
    ],
    'What is really going on, the twist, and what happens if the party never comes.'),
  {
    id: 'session',
    name: 'Session report',
    folder: 'Sessions',
    content: `---\ntype: session\npublish: false\ndate: {{date}}\nsummary:\n---\n\n## Recap\n\n## What the party learned\n\n## Loose threads\n\n## GM Notes\n\n%% Prep for next session. %%\n`,
  },
];

/** Fills Obsidian-style template variables: {{title}}, {{date}}, {{time}}, {{date:FORMAT}}. */
export function applyTemplate(content: string, title: string, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return content
    .replace(/\{\{\s*title\s*\}\}/gi, title)
    .replace(/\{\{\s*date(?::[^}]*)?\s*\}\}/gi, date)
    .replace(/\{\{\s*time(?::[^}]*)?\s*\}\}/gi, time);
}

/** Strips characters Obsidian doesn't allow in note file names. */
export function safeFileName(title: string): string {
  return title.replace(/[\\/:*?"<>|#^[\]]/g, '').replace(/\s+/g, ' ').trim();
}
