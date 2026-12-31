/** Journey legs in a session prep: ordinary scenes, with the table of the way shown as fields above them. */
import { blocksInShort, insertBlock, newBlock, readBlocks, writeBlocks, type Block, type BlockOf } from './blocks';
import { DANGERS, EVENTS, GOINGS, ROLES, rollEvent, type Danger, type Going, type Role, type Rolled } from './journey';
import { addPlace, addPrepScene, fresh, headTitle, promptOf, readParts, sameTitle, scenesOf, writeParts, type Part, type PartOf } from './makers';
import { LEG, SCENE_TEMPLATES } from './sceneTemplates';

export interface LegForPrep {
  from: string;
  to: string;
  /** "120 km" */
  distance: string;
  shifts: number;
  /** "By cart" */
  by: string;
  going: Going;
  danger: Danger;
}

const TEMPLATE = SCENE_TEMPLATES.find((t) => t.name === 'Journey leg')!.text;
const isTable = (first: RegExp) => (b: Block): b is BlockOf<'table'> => b.kind === 'table' && first.test(b.head[0] ?? '');
const wayTable = isTable(/^this leg$/i);
const eventTable = isTable(/d6/i);
const trackTable = isTable(/^so far$/i);
const rowOf = (b: BlockOf<'table'> | undefined, name: string) => b?.rows.find((r) => sameTitle(r[0] ?? '', name))?.[1] ?? '';
const templateBlocks = () => readBlocks(TEMPLATE);
/** An event of its own: "Event: Scout", or "Rolled event: Scout" for one the dice chose. */
const ROLLED = new RegExp(`^Rolled event(?::\\s*(${ROLES.join('|')}))?:?$`, 'i');
const isRolled = (b: Block): b is BlockOf<'label'> => b.kind === 'label' && ROLLED.test(b.label.trim());
/** Legs from before were divided into shifts: "Day 1, morning: the ferry". */
const SHIFT = /^Day \d+, (?:morning|afternoon|evening|night)\b\s*[:–—-]?\s*(.*)$/i;
/** What such a shift says as long as nothing is written in it. */
const UNUSED = ['What they see as they set out, and what happens.', 'A landmark, an obstacle or a choice.', 'Where they make camp, what each of them does, and a memory, fear or hope someone might share.', 'Who keeps watch, and what they see or hear.'];
const titled = (b: Block | undefined, name: RegExp) => (b?.kind === 'heading' && name.test(b.text.trim())) || (b?.kind === 'label' && name.test(b.label.replace(/:$/, '').trim()));

/** Whether a scene is a journey leg: it has the table of the way. */
export const isLeg = (text: string) => readBlocks(text).some(wayTable);

/** Nothing written yet: empty, a hint, or still the choices of the template. */
const unwritten = (name: string, value: string) => !value.trim() || promptOf(value) !== null || value.trim() === rowOf(templateBlocks().find(wayTable), name).trim();

const setRows = (b: BlockOf<'table'>, values: Record<string, string>) =>
  fresh(b, { rows: b.rows.map((r) => (values[r[0]] !== undefined && unwritten(r[0], r[1] ?? '') ? [r[0], values[r[0]], ...r.slice(2)] : r)) });

/** The danger chosen for a leg; null while more than one is still there. */
export function dangerOf(text: string): Danger | null {
  return chosen(DANGERS, rowOf(readBlocks(text).find(wayTable), 'Danger'))?.id ?? null;
}

/** What is written for a role in the leg's own table of events. */
function ownEvent(blocks: Block[], who: Role): string | null {
  const row = blocks.find(eventTable)?.rows.find((r) => r.some((c) => sameTitle(c, who)));
  const text = row?.[row.length - 1] ?? '';
  return text.trim() && promptOf(text) === null && !sameTitle(text, who) ? text : null;
}

// ---------------------------------------------------------------------------
// The fields, and the scene under them
// ---------------------------------------------------------------------------

/** The fields of every leg. Others that are in its table are shown too. */
export const LEG_FIELDS = ['Length', 'Travelling', 'Going', 'Danger', 'Travel notes'];
export interface LegField {
  name: string;
  /** Empty while nothing is written. */
  value: string;
  /** What to write there. */
  hint: string;
}

/** What is filled in for a leg: its fields in their usual order, with any others before the notes. */
export function legFields(text: string): LegField[] {
  const rows = readBlocks(text).find(wayTable)?.rows ?? [];
  const usual = templateBlocks().find(wayTable);
  const other = rows.map((r) => r[0] ?? '').filter((n) => n.trim() && !LEG_FIELDS.some((f) => sameTitle(f, n)));
  return [...LEG_FIELDS.slice(0, -1), ...other, ...LEG_FIELDS.slice(-1)].map((name) => {
    const value = rows.find((r) => sameTitle(r[0] ?? '', name))?.[1] ?? '';
    const blank = unwritten(name, value);
    const hint = rowOf(usual, name);
    return { name, value: blank ? '' : value, hint: promptOf(value) ?? promptOf(hint) ?? hint };
  });
}

/** Fills in one field, and leaves the rest of the leg as it is written. */
export function setLegField(text: string, name: string, value: string): string {
  return writeBlocks(readBlocks(text).map((b) => {
    if (!wayTable(b)) return b;
    const there = b.rows.some((r) => sameTitle(r[0] ?? '', name));
    return fresh(b, { rows: there ? b.rows.map((r) => (sameTitle(r[0] ?? '', name) ? [r[0], value, ...r.slice(2)] : r)) : [...b.rows, [name, value]] });
  }));
}

/** The one of these that a field names; null while it names none, or more than one. */
export function chosen<T extends { id: string; name: string }>(list: readonly T[], value: string): T | null {
  const named = list.filter((x) => new RegExp(`\\b${x.name}\\b`, 'i').test(value));
  return named.length === 1 ? named[0] : null;
}

/** The scene without its fields, and without shifts of an older leg that nobody wrote in. */
export function legBody(text: string): string {
  const list = readBlocks(text);
  const out = new Set<Block>(list.filter(wayTable).slice(0, 1));
  list.forEach((b, i) => {
    if (b.kind !== 'heading') return;
    const title = SHIFT.exec(b.text.trim())?.[1].trim();
    if (title === undefined || !/^(travel|spare shift|sleep)?$/i.test(title)) return;
    const end = list.findIndex((x, n) => n > i && x.kind === 'heading');
    const under = list.slice(i + 1, end < 0 ? undefined : end);
    const next = list[end];
    // With smaller headings in it, it is in use.
    if (next?.kind === 'heading' && next.level > b.level) return;
    if (under.every((x) => x.kind === 'text' && UNUSED.includes(promptOf(x.text) ?? ''))) [b, ...under].forEach((x) => out.add(x));
  });
  return writeBlocks(list.flatMap((b, i) => (out.has(b) ? [] : [i > 0 && out.has(list[i - 1]) ? fresh(b) : b]))).trim();
}

/** Puts the scene back under its fields. */
export function withLegBody(text: string, body: string): string {
  const way = readBlocks(text).find(wayTable);
  return way ? writeBlocks([way, ...readBlocks(body).map((b, i) => (i ? b : fresh(b)))]) : body;
}

/** A leg in a few words, for when it is folded. */
export function legInShort(text: string): string {
  const [length, travelling] = legFields(text);
  return [length.value, travelling.value, blocksInShort(legBody(text))].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------------------
// Rolling for an event
// ---------------------------------------------------------------------------

/** Takes out what the dice chose. One that was rewritten since stays, as an event of your own. */
function withoutRolls(text: string): string {
  const list = readBlocks(text);
  if (!list.some(isRolled)) return text;
  const out = new Set(list.filter((b) => {
    if (!isRolled(b)) return false;
    const who = ROLES.find((r) => sameTitle(r, ROLLED.exec(b.label.trim())![1] ?? ''));
    const said = b.text.trim();
    return !said || (!!who && (EVENTS[who].includes(said) || ownEvent(list, who)?.trim() === said));
  }));
  return writeBlocks(list.flatMap((b, i): Block[] => {
    if (out.has(b)) return [];
    if (isRolled(b)) return [fresh(b, { label: b.label.trim().replace(/^rolled event/i, 'Event') })];
    return [out.has(list[i - 1]) || out.has(list[i + 1]) ? fresh(b) : b];
  }));
}

/** A ground or a danger as it is written in the table. */
export const inWords = (x: { name: string; about: string }) => `${x.name} (${x.about})`;

/** Fills in what is known of a leg, and leaves what is written in it. */
export function fillLeg(text: string, leg: LegForPrep): string {
  const going = GOINGS.find((g) => g.id === leg.going)!;
  const danger = DANGERS.find((d) => d.id === leg.danger)!;
  return writeBlocks(
    readBlocks(text).map((b) =>
      wayTable(b) ? setRows(b, { Length: `${leg.distance}, ${leg.shifts} shift${leg.shifts === 1 ? '' : 's'} (two a day)`, Travelling: leg.by, Going: inWords(going), Danger: inWords(danger) }) : b,
    ),
  );
}

const plain = (t: string) => t.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').trim();

const legTitle = (from: string, to: string) => `${LEG} ${from} → ${to}`;
const legIn = (parts: Part[], from: string, to: string) => scenesOf(parts).find((s) => sameTitle(plain(headTitle(s.head)), legTitle(from, to)));

/** Puts the legs of a journey in a session prep. Legs that are there already are filled in where nothing is written. */
export function putLegs(raw: string, legs: LegForPrep[]): { raw: string; added: number; filled: number } {
  let parts = readParts(raw, 'session');
  let added = 0;
  let filled = 0;
  const isJourney = (s: PartOf<'scene'>) => plain(headTitle(s.head)).toLowerCase().startsWith(LEG.toLowerCase());
  for (const leg of legs) {
    const title = legTitle(leg.from, leg.to);
    const there = legIn(parts, leg.from, leg.to);
    if (there) {
      const text = fillLeg(there.text, leg);
      if (text.trim() === there.text.trim()) continue;
      parts = parts.map((p) => (p.id === there.id ? fresh(there, { text }) : p));
      filled++;
      continue;
    }
    // With the other legs, or in a group of its own.
    const last = parts.findLastIndex((p) => p.kind === 'scene' && isJourney(p));
    let place = last < 0 ? undefined : parts.slice(0, last).findLast((p) => p.kind === 'text')?.id;
    if (place === undefined) {
      const name = `The journey to ${legs[legs.length - 1].to}`;
      parts = addPlace(parts, name);
      place = parts.findLast((p) => p.kind === 'text' && p.head !== null && headTitle(p.head) === name)!.id;
    }
    parts = addPrepScene(parts, title, place, fillLeg(TEMPLATE, leg));
    added++;
  }
  return { raw: added || filled ? writeParts(raw, parts) : raw, added, filled };
}

/** Rolls for a leg's event and puts it with the others, in place of what was rolled before. */
export function rollInLeg(text: string, danger: Danger, random: () => number = Math.random): { text: string; rolled: Rolled } {
  const bare = withoutRolls(text);
  const rolled = rollEvent(danger, random);
  if (!rolled.who) return { text: bare, rolled };
  const list = readBlocks(bare);
  const said = ownEvent(list, rolled.who) ?? rolled.text!;
  // Under "Events", else before the arrival, else at the end.
  const events = list.findIndex((b) => titled(b, /^events?$/i));
  const next = list.findIndex((b, i) => i > events && (b.kind === 'heading' || (events >= 0 && list[events].kind === 'label' && b.kind === 'label')));
  const arrival = list.findIndex((b) => titled(b, /^arrival$/i));
  const at = events >= 0 ? next : arrival;
  const made = newBlock({ kind: 'label', label: `Rolled event: ${rolled.who}`, text: said });
  return { text: writeBlocks(insertBlock(list, at < 0 ? list.length : at, made)), rolled: { ...rolled, text: said } };
}

/** Only a count, "3" or "2 of 6": words beside it were prepared. */
const COUNT = /^\s*[+−-]?\d+(\s*(\/|of)\s*\d+)?\s*$/i;

/** A leg from the start again: no event rolled, nothing ticked or counted. What was prepared stays. */
export function resetLeg(text: string): string {
  return writeBlocks(
    readBlocks(withoutRolls(text)).map((b) => {
      if (b.kind === 'tasks' && b.items.some((t) => t.done)) return fresh(b, { items: b.items.map((t) => ({ ...t, done: false })) });
      if (!trackTable(b) || !b.rows.some((r) => COUNT.test(r[1] ?? ''))) return b;
      return fresh(b, { rows: b.rows.map((r) => (COUNT.test(r[1] ?? '') ? [r[0], '', ...r.slice(2)] : r)) });
    }),
  );
}

/** The scene of a prep that is the leg between two places. */
export const findLeg = (raw: string, from: string, to: string): PartOf<'scene'> | undefined => legIn(readParts(raw, 'session'), from, to);

/** Changes a leg where it is written in a prep. */
export function changeLeg(raw: string, from: string, to: string, change: (text: string) => string): string {
  const parts = readParts(raw, 'session');
  const scene = legIn(parts, from, to);
  const text = scene && change(scene.text);
  return !scene || text === scene.text ? raw : writeParts(raw, parts.map((p) => (p.id === scene.id ? fresh(scene, { text: text! }) : p)));
}

/** The parts of a leg that Waymarks knows by name. The others are scenes on the way. */
const NAMED = /^(before (they set|setting) out|events?|on the way|arrival|keeping track)$/i;
const PARTS = ['morning', 'afternoon', 'evening', 'night'];

/**
 * A leg to paste into Foundry: under its own heading, without the hints. Waymarks wants a day for every scene, so its
 * subheadings are spread over the days of the leg, in their order.
 */
export function legForFoundry(title: string, text: string): string {
  const said = text.replace(/%%[\s\S]*?%%/g, '');
  const done = (t: string) => `#### ${plain(title)}\n\n${t.replace(/\n{3,}/g, '\n\n').trim()}\n`;
  const list = readBlocks(said);
  if (list.some((b) => b.kind === 'heading' && SHIFT.test(b.text.trim()))) return done(said);
  const way = list.find(wayTable);
  const body = list.filter((b) => b !== way);
  const level = Math.min(...body.flatMap((b) => (b.kind === 'heading' ? [b.level] : [])));
  const parts: { title: string; blocks: Block[] }[] = [{ title: '', blocks: [] }];
  for (const b of body) {
    if (b.kind === 'heading' && b.level === level) parts.push({ title: b.text.trim(), blocks: [] });
    else if (b.kind === 'label' && titled(b, /^arrival$/i)) parts.push({ title: 'Arrival', blocks: b.text.trim() ? [newBlock({ kind: 'text', text: b.text })] : [] });
    else parts[parts.length - 1].blocks.push(b);
  }
  const used = parts.filter((p) => p.title || writeBlocks(p.blocks).replace(/^\s*(>.*|\*\*[^*]+\*\*:?)\s*$/gm, (line) => (/^\s*>\s*(\[!.*)?$|^\s*\*\*/.test(line) ? '' : line)).trim());
  const scenes = used.filter((p) => !NAMED.test(p.title));
  const length = rowOf(way, 'Length');
  const long = Number(/(\d+)\s*(?:travel\s+)?shifts?\b/i.exec(length)?.[1] ?? 2 * Number(/(\d+)\s*days?\b/i.exec(length)?.[1] ?? 0));
  let last = -1;
  const heads = used.map((p) => {
    if (NAMED.test(p.title)) return p.title;
    const shift = Math.floor((scenes.indexOf(p) * Math.max(long, scenes.length)) / scenes.length);
    const camp = /\b(camp|camps|night|sleep|shelter)\b/i.test(p.title);
    last = Math.max(last + 1, Math.floor(shift / 2) * 4 + (camp ? 2 : shift % 2));
    return `Day ${Math.floor(last / 4) + 1}, ${PARTS[last % 4]}: ${p.title || 'travel'}`;
  });
  return done([...(way ? [writeBlocks([fresh(way)])] : []), ...used.map((p, i) => `##### ${heads[i]}\n\n${writeBlocks(p.blocks.map((b) => fresh(b)))}`)].join('\n\n'));
}

/** What was rolled, in a sentence. */
export function sayRolled(r: Rolled): string {
  const first = r.roll === null ? 'There is always an event here' : `Rolled ${r.roll}`;
  return r.who ? `${first}: something happens to the ${r.who}.` : `${first}: a quiet leg.`;
}
