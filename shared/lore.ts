/**
 * People, places, cultures, religions, species and languages: what their makers ask for, and what
 * a place's or a culture's page can say from the notes that point to it (who lives there, what
 * they believe, what they speak).
 */
import { escapeHtml, type Frontmatter } from './markdown';
import type { IdeaKind } from './ideas';
import { parseLinkInner } from './markdown';
import { isSecretKey } from './render';
import { isArchived, type NoteMeta } from './types';

// ---------------------------------------------------------------------------
// The makers' forms
// ---------------------------------------------------------------------------

export type LoreKind = 'person' | 'place' | 'culture' | 'religion' | 'species' | 'language';

/** The kinds of note each maker makes, the usual one first. */
export const LORE_TYPES: Record<LoreKind, string[]> = {
  person: ['character'],
  place: ['settlement', 'location', 'building'],
  culture: ['culture'],
  religion: ['religion', 'deity'],
  species: ['species'],
  language: ['language'],
};
export const loreKind = (type: string | null): LoreKind | null => (Object.keys(LORE_TYPES) as LoreKind[]).find((k) => LORE_TYPES[k].includes(type ?? '')) ?? null;

export interface LoreField {
  key: string;
  label: string;
  hint?: string;
  idea?: IdeaKind;
  long?: boolean;
  /** Several names. */
  many?: boolean;
}

export interface LoreSection {
  title: string;
  hint: string;
  idea?: IdeaKind;
  /** Written as a list, one line for each. */
  rows?: string;
}

export interface LoreForm {
  fields: LoreField[];
  /** What only the game master sees; each key starts gm_. */
  gm: LoreField[];
  sections: LoreSection[];
}

const summary: LoreField = { key: 'summary', label: 'In one sentence', hint: 'Shown on cards and at the top of the page', long: true };
const HISTORY: LoreSection = { title: 'History', hint: 'Where it began, and what shaped it' };

export const LORE_FORMS: Record<string, LoreForm> = {
  character: {
    fields: [
      { key: 'occupation', label: 'What they do', idea: 'work' },
      { key: 'location', label: 'Where they are' },
      { key: 'faction', label: 'Who they belong to' },
      { key: 'species', label: 'Species' },
      { key: 'culture', label: 'Culture' },
      { key: 'religion', label: 'What they believe in' },
      { key: 'age', label: 'Age' },
      { key: 'status', label: 'Alive or dead' },
      summary,
    ],
    gm: [
      { key: 'gm_motive', label: 'What they want', idea: 'want', long: true },
      { key: 'gm_secret', label: 'What they hide', idea: 'secret', long: true },
      { key: 'gm_voice', label: 'How they talk', idea: 'voice', long: true },
    ],
    sections: [
      { title: 'Appearance', hint: 'What people notice first, and what they notice later' },
      { title: 'Personality', hint: 'How they treat people who can do nothing for them' },
      { title: 'History', hint: 'Where they come from, and what shaped them' },
    ],
  },
  settlement: {
    fields: [
      { key: 'settlement_type', label: 'What it is' },
      { key: 'region', label: 'Region' },
      { key: 'ruler', label: 'Who rules' },
      { key: 'population', label: 'How many live there', hint: 'About 2,000' },
      { key: 'trade', label: 'What they trade', idea: 'trade' },
      { key: 'cultures', label: 'Whose people live there', many: true },
      { key: 'religions', label: 'What they believe in', many: true },
      summary,
    ],
    gm: [{ key: 'gm_trouble', label: 'What’s wrong there', idea: 'trouble', long: true }],
    sections: [
      { title: 'Overview', hint: 'What travellers see, hear and smell as they arrive' },
      { title: 'Districts', hint: 'Neighbourhoods, and what each is known for' },
      { title: 'Shops', hint: 'Shops, taverns and workshops', rows: 'shop', idea: 'shop' },
      { title: 'Government', hint: 'Who decides things, and who really does' },
      { title: 'GM: Rumours', hint: 'What people say, true or not', rows: 'rumour', idea: 'rumour' },
      HISTORY,
    ],
  },
  location: {
    fields: [
      { key: 'location_type', label: 'What it is' },
      { key: 'region', label: 'Region' },
      { key: 'ruler', label: 'Who holds it' },
      { key: 'climate', label: 'Climate' },
      { key: 'trade', label: 'What comes from there', idea: 'trade' },
      { key: 'cultures', label: 'Whose people live there', many: true },
      summary,
    ],
    gm: [{ key: 'gm_trouble', label: 'What’s wrong there', idea: 'trouble', long: true }],
    sections: [
      { title: 'Geography', hint: 'The lie of the land, and how one gets through it' },
      { title: 'Ecosystem', hint: 'What grows and hunts there' },
      { title: 'GM: Rumours', hint: 'What people say, true or not', rows: 'rumour', idea: 'rumour' },
      HISTORY,
    ],
  },
  building: {
    fields: [
      { key: 'building_type', label: 'What it is' },
      { key: 'location', label: 'Where it stands' },
      { key: 'owner', label: 'Who owns it' },
      { key: 'built', label: 'When it was built' },
      { key: 'trade', label: 'What it sells or makes' },
      summary,
    ],
    gm: [{ key: 'gm_trouble', label: 'What’s wrong there', idea: 'trouble', long: true }],
    sections: [
      { title: 'Description', hint: 'From the street, and from inside' },
      { title: 'Purpose', hint: 'What goes on there, and who comes' },
      { title: 'GM: Rumours', hint: 'What people say, true or not', rows: 'rumour', idea: 'rumour' },
      HISTORY,
    ],
  },
  culture: {
    fields: [
      { key: 'homeland', label: 'Homeland' },
      { key: 'demonym', label: 'What its people are called' },
      { key: 'languages', label: 'Languages', many: true },
      { key: 'religions', label: 'What they believe in', many: true },
      { key: 'species', label: 'Species' },
      summary,
    ],
    gm: [{ key: 'gm_trouble', label: 'What divides them', long: true }],
    sections: [
      { title: 'Values', hint: 'What they admire, and what they can’t forgive' },
      { title: 'Customs', hint: 'Manners, meals, weddings, funerals', rows: 'custom', idea: 'custom' },
      { title: 'Dress and craft', hint: 'What they wear, build and make' },
      HISTORY,
    ],
  },
  religion: {
    fields: [
      { key: 'deities', label: 'Who they worship', many: true },
      { key: 'leader', label: 'Who leads it' },
      { key: 'headquarters', label: 'Holiest place' },
      { key: 'founded', label: 'Founded' },
      { key: 'enemies', label: 'Who opposes it', many: true },
      summary,
    ],
    gm: [{ key: 'gm_secret', label: 'What it hides', long: true }],
    sections: [
      { title: 'Beliefs', hint: 'What they hold to be true', rows: 'belief', idea: 'belief' },
      { title: 'Practices', hint: 'Rites and holy days', rows: 'rite', idea: 'rite' },
      { title: 'Organization', hint: 'Who may speak for it, and how they are chosen' },
      HISTORY,
    ],
  },
  deity: {
    fields: [
      { key: 'domains', label: 'What they govern' },
      { key: 'symbol', label: 'Sign' },
      { key: 'religion', label: 'Religion' },
      { key: 'worshippers', label: 'Who worships them', many: true },
      summary,
    ],
    gm: [{ key: 'gm_secret', label: 'What they really are', long: true }],
    sections: [
      { title: 'Teachings', hint: 'What they ask of people', rows: 'belief', idea: 'belief' },
      { title: 'Worship', hint: 'Temples, rites and holy days', rows: 'rite', idea: 'rite' },
      { title: 'History', hint: 'The stories told about them' },
    ],
  },
  species: {
    fields: [
      { key: 'homeland', label: 'Homeland' },
      { key: 'lifespan', label: 'How long they live' },
      { key: 'height', label: 'Height' },
      { key: 'languages', label: 'Languages', many: true },
      summary,
    ],
    gm: [{ key: 'gm_secret', label: 'What few people know', long: true }],
    sections: [
      { title: 'Description', hint: 'How to tell one, and how to tell two apart' },
      { title: 'Culture', hint: 'How they live, among themselves and among others' },
      { title: 'History', hint: 'Where they came from' },
    ],
  },
  language: {
    fields: [
      { key: 'speakers', label: 'Who speaks it', many: true },
      { key: 'script', label: 'How it is written' },
      { key: 'family', label: 'Related to' },
      summary,
    ],
    gm: [],
    sections: [{ title: 'Overview', hint: 'How it sounds, and who still speaks it' }],
  },
};

/** The rows of a section that is nothing but a list; null when there is other writing in it. */
export function listRows(text: string): string[] | null {
  const lines = text.replace(/%%[\s\S]*?%%/g, '').split('\n').filter((l) => l.trim());
  return lines.every((l) => /^[-*+]\s+(?!\[[ x]\])/i.test(l) || /^[-*+]\s*$/.test(l)) ? lines.map((l) => l.replace(/^[-*+]\s*/, '')) : null;
}
export const listText = (rows: string[]) => rows.map((r) => `- ${r.replace(/\s*\n\s*/g, ' ')}`.trimEnd()).join('\n');

/** The rumours written in a place's note, for tables to roll on. */
export function rumoursIn(body: string): string[] {
  const m = /^ {0,3}#{1,6}\s+(?:(?:gm|dm)\s*[:-]\s*)?rumou?rs?\b[^\n]*\n([\s\S]*?)(?=^ {0,3}#{1,6}\s|(?![\s\S]))/im.exec(body.replace(/\r\n/g, '\n'));
  return m ? m[1].split('\n').flatMap((l) => /^\s*[-*+]\s+(.+)$/.exec(l)?.[1].trim() ?? []) : [];
}

// ---------------------------------------------------------------------------
// Whom somebody knows
// ---------------------------------------------------------------------------

export interface Knows {
  who: string;
  how: string;
}

/** `relations: ["[[Bran]] (Rival)"]`, or `{ link: "[[Bran]]", type: Rival }`. */
export function readKnows(data: Frontmatter): Knows[] {
  const v = data.relations;
  return (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).flatMap((x): Knows[] => {
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      const o = x as Record<string, unknown>;
      const who = String(o.link ?? o.target ?? o.name ?? o.who ?? '');
      return who ? [{ who, how: String(o.type ?? o.relation ?? o.as ?? '') }] : [];
    }
    const s = (Array.isArray(x) ? `[[${x.flat().join(', ')}]]` : String(x ?? '')).trim();
    const m = /^(\[\[[^\]]+\]\]|[^(]*?)\s*(?:\(([^)]*)\)|[-–—:]\s*(.+))?$/.exec(s);
    return s ? [{ who: (m?.[1] ?? s).trim(), how: (m?.[2] ?? m?.[3] ?? '').trim() }] : [];
  });
}
export const knowsLine = (k: Knows) => (k.how.trim() ? `${k.who.trim()} (${k.how.replace(/[()]/g, '').trim()})` : k.who.trim());

// ---------------------------------------------------------------------------
// What points to what
// ---------------------------------------------------------------------------

/** `lives`: this note is somewhere. The others name what it follows, speaks, is or belongs in. */
export type TieKind = 'lives' | 'born' | 'within' | 'culture' | 'faith' | 'speaks' | 'spokenBy' | 'species' | 'base' | 'homeland' | 'happened';
export interface Tie {
  kind: TieKind;
  path: string;
  gm?: true;
}

const TIES: Record<string, TieKind> = {
  location: 'lives', home: 'lives', residence: 'lives',
  birthplace: 'born',
  region: 'within', district: 'within', country: 'within',
  culture: 'culture', cultures: 'culture', people: 'culture',
  religion: 'faith', religions: 'faith', faith: 'faith', deity: 'faith', deities: 'faith', worships: 'faith',
  language: 'speaks', languages: 'speaks',
  speakers: 'spokenBy', worshippers: 'spokenBy',
  species: 'species', race: 'species',
  headquarters: 'base', capital: 'base',
  homeland: 'homeland',
};
const HAPPENED = /^(event|conflict|session|quest|encounter)$/;

/** What a note's details tie it to. A name without brackets counts when it is exactly a note's. */
export function tiesOf(data: Frontmatter, type: string | null, resolve: (target: string) => string | null): Tie[] {
  const out: Tie[] = [];
  for (const [key, value] of Object.entries(data)) {
    const kind = TIES[key.toLowerCase().replace(/^(gm|secret)[_\- ]/, '')];
    if (!kind) continue;
    const gm = isSecretKey(key);
    for (const v of (Array.isArray(value) ? value.flat(2) : [value]).filter((x) => typeof x === 'string' && x.trim()) as string[]) {
      const links = [...v.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => parseLinkInner(m[1]).target);
      for (const t of links.length ? links : v.split(',').map((s) => s.trim())) {
        const path = t ? resolve(t) : null;
        if (path && !out.some((o) => o.kind === kind && o.path === path)) out.push({ kind: kind === 'lives' && HAPPENED.test(type ?? '') ? 'happened' : kind, path, ...(gm ? { gm: true as const } : {}) });
      }
    }
  }
  return out;
}

const PLACE = /^(settlement|location|building|region|country|city|town|village)$/;
const FAITH = /^(religion|deity)$/;

export interface LifeRow {
  label: string;
  items: { path: string; note?: string }[];
}

/**
 * What the rest of the world says about a place, culture, religion, species or language, for its
 * page. `notes` are the ones the viewer may see; ties kept in gm_ fields are left out for players.
 */
export function lifeOf(meta: NoteMeta, notes: NoteMeta[], player: boolean): LifeRow[] {
  const type = meta.type ?? '';
  const isPlace = PLACE.test(type);
  if (!isPlace && !FAITH.test(type) && !/^(culture|species|language)$/.test(type)) return [];
  const byPath = new Map(notes.map((n) => [n.path, n]));
  const live = notes.filter((n) => !n.drawing && !isArchived(n.path) && n.path !== meta.path);
  const ties = (n: NoteMeta, kind: TieKind) => (n.ties ?? []).filter((t) => t.kind === kind && !(t.gm && player) && byPath.has(t.path)).map((t) => t.path);
  const to = (kind: TieKind, path = meta.path) => live.filter((n) => ties(n, kind).includes(path));
  const isPerson = (n: NoteMeta) => n.type === 'character';
  const rows: LifeRow[] = [];
  const add = (label: string, items: LifeRow['items']) => {
    if (items.length) rows.push({ label, items: items.filter((x, i) => items.findIndex((y) => y.path === x.path) === i) });
  };
  const plain = (list: NoteMeta[]) => [...list].sort((a, b) => a.title.localeCompare(b.title)).map((n) => ({ path: n.path }));
  const own = (kind: TieKind) => ties(meta, kind).map((path) => ({ path }));

  if (isPlace) {
    const within = [...to('within'), ...to('lives').filter((n) => PLACE.test(n.type ?? ''))];
    // Someone at the inn lives in the town.
    const spots = new Map([[meta.path, ''], ...within.map((n) => [n.path, n.title] as [string, string])]);
    const people = live.filter((n) => isPerson(n) && !n.dead).flatMap((n) => {
      const at = ties(n, 'lives').find((p) => spots.has(p));
      return at === undefined ? [] : [{ n, at: spots.get(at)! }];
    }).sort((a, b) => a.n.title.localeCompare(b.n.title));
    add('Who lives here', people.map(({ n, at }) => ({ path: n.path, ...(at ? { note: at } : {}) })));
    // The place's own answer first, then what its people say, most common first.
    const shared = (kind: TieKind) => {
      const count = new Map<string, number>();
      for (const { n } of people) for (const p of ties(n, kind)) count.set(p, (count.get(p) ?? 0) + 1);
      const said = ties(meta, kind);
      return [...said.map((path) => ({ path })), ...[...count].filter(([p]) => !said.includes(p)).sort((a, b) => b[1] - a[1]).map(([path, n]) => ({ path, note: n === 1 ? 'one of them' : `${n} of them` }))];
    };
    add('Cultures', shared('culture'));
    add('What they believe', [...shared('faith'), ...to('base').filter((n) => FAITH.test(n.type ?? '')).map((n) => ({ path: n.path, note: 'holy place' }))]);
    add('Languages', shared('speaks'));
    add('Based here', plain(to('base').filter((n) => !FAITH.test(n.type ?? ''))));
    add('Places here', plain(within));
    add('Homeland of', plain(to('homeland')));
    add('Happened here', [...to('happened')].filter((n) => /^(event|conflict)$/.test(n.type ?? '')).sort((a, b) => (a.year ?? 0) - (b.year ?? 0)).map((n) => ({ path: n.path, ...(n.date ? { note: n.date } : {}) })));
    return rows;
  }
  const kind: TieKind = type === 'culture' ? 'culture' : type === 'species' ? 'species' : type === 'language' ? 'speaks' : 'faith';
  const mine = to(kind);
  const named = type === 'language' || FAITH.test(type) ? own('spokenBy') : [];
  add(type === 'language' ? 'Who speaks it' : FAITH.test(type) ? 'Who follows it' : 'Its people', [...named.filter((x) => isPerson(byPath.get(x.path)!)), ...plain(mine.filter((n) => isPerson(n) && !n.dead))]);
  add('Cultures', [...named.filter((x) => byPath.get(x.path)!.type === 'culture'), ...plain(mine.filter((n) => n.type === 'culture'))]);
  add('Species', [...named.filter((x) => byPath.get(x.path)!.type === 'species'), ...plain(mine.filter((n) => n.type === 'species'))]);
  add('Where', plain(mine.filter((n) => PLACE.test(n.type ?? ''))));
  if (FAITH.test(type)) add(type === 'deity' ? 'Religions' : 'Gods and saints', plain(mine.filter((n) => FAITH.test(n.type ?? ''))));
  if (type === 'culture' || type === 'species') {
    const count = (k: TieKind) => {
      const tally = new Map<string, number>();
      for (const n of mine.filter(isPerson)) for (const p of ties(n, k)) if (!ties(meta, k).includes(p)) tally.set(p, (tally.get(p) ?? 0) + 1);
      return [...tally].sort((a, b) => b[1] - a[1]).map(([path, n]) => ({ path, note: n === 1 ? 'one of them' : `${n} of them` }));
    };
    add('What they believe', [...own('faith'), ...count('faith')]);
    add('Languages', [...own('speaks'), ...count('speaks')]);
  }
  add('The dead', plain(mine.filter((n) => isPerson(n) && n.dead)));
  return rows;
}

/** The rows on a page. Names the viewer can't open are left out. */
export function renderLife(meta: NoteMeta, notes: NoteMeta[], noteHref: (path: string) => string | null, player: boolean): string {
  const titles = new Map(notes.map((n) => [n.path, n.title]));
  const rows = lifeOf(meta, notes, player).flatMap((r) => {
    const items = r.items.flatMap((i) => {
      const href = noteHref(i.path);
      return href ? [`<li><a href="${escapeHtml(href)}">${escapeHtml(titles.get(i.path) ?? i.path)}</a>${i.note ? ` <small>${escapeHtml(i.note)}</small>` : ''}</li>`] : [];
    });
    return items.length ? [`<div><dt>${escapeHtml(r.label)}</dt><dd><ul>${items.join('')}</ul></dd></div>`] : [];
  });
  return rows.length ? `<section class="wa-life"><h2 class="wa-section-title">${PLACE.test(meta.type ?? '') ? 'Life here' : 'In the world'}</h2><dl>${rows.join('')}</dl></section>` : '';
}
