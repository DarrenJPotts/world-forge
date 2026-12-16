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
    ['species', 'gender', 'age', 'occupation', 'location', 'faction', 'status: Alive', 'parents: []', 'spouse:', 'allies: []', 'enemies: []', 'gm_motive'],
    [['Appearance', 'Build, features, clothing, how they carry themselves.'], ['Personality', 'Mannerisms, virtues, flaws, what they want.'], ['History', 'Where they come from and what shaped them.'], ['Relationships', 'Allies, rivals, family.']],
    'True motives, secrets, plot hooks.'),
  tpl('settlement', 'Settlement', 'Locations',
    ['settlement_type: Town', 'region', 'population', 'ruler', 'founded', 'demonym'],
    [['Overview', 'First impressions as travellers arrive.'], ['Districts', 'Neighbourhoods and what they are known for.'], ['Government', 'Who rules, and how.'], ['Points of interest', 'Taverns, temples, markets, landmarks.'], ['History', 'How the settlement came to be.']],
    'Hidden power players, secret passages, what is really going on.'),
  tpl('location', 'Geographic location', 'Locations',
    ['location_type: Forest', 'region', 'climate'],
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
    [['Overview', 'Who speaks it and where.'], ['Phrases', 'Common words and sayings.']],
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
    id: 'map',
    name: 'Map',
    folder: 'Maps',
    content: `---\ntype: map\npublish: false\nsummary:\nimage:\npins: []\n---\n\n%% Set image: to a map picture, e.g. "[[My Map.png]]", then use “+ Add map pin” in the Read view. %%\n`,
  },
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
