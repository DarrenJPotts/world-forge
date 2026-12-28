/**
 * Coats of arms: a shield, how its field is cut up and coloured, and the bands and charges on it.
 * Each is one SVG picture in the vault with its design inside, so it shows anywhere a picture
 * does (Obsidian, the player site, Foundry) and can be opened and changed again.
 */
import { DRAWN, seeded, type Drawing, type LayerFill } from './armsDrawn';
import { escapeHtml } from './markdown';

/** A tincture's id, a colour like "#7a1f2b", "counter" (the field's colours swapped), or a pattern in two of those colours: "vair/argent/gules", with "/s" or "/l" after it for small or large. */
export type Paint = string;

export interface Tincture {
  id: string;
  /** In plain words. */
  name: string;
  /** What a herald calls it. */
  blazon: string;
  kind: 'metal' | 'colour' | 'natural' | 'fur';
}

export const TINCTURES: Tincture[] = [
  { id: 'or', name: 'Gold', blazon: 'Or', kind: 'metal' },
  { id: 'argent', name: 'Silver', blazon: 'Argent', kind: 'metal' },
  { id: 'gules', name: 'Red', blazon: 'Gules', kind: 'colour' },
  { id: 'azure', name: 'Blue', blazon: 'Azure', kind: 'colour' },
  { id: 'vert', name: 'Green', blazon: 'Vert', kind: 'colour' },
  { id: 'sable', name: 'Black', blazon: 'Sable', kind: 'colour' },
  { id: 'purpure', name: 'Purple', blazon: 'Purpure', kind: 'colour' },
  { id: 'murrey', name: 'Mulberry', blazon: 'Murrey', kind: 'colour' },
  { id: 'sanguine', name: 'Blood red', blazon: 'Sanguine', kind: 'colour' },
  { id: 'tenne', name: 'Orange', blazon: 'Tenné', kind: 'colour' },
  { id: 'celeste', name: 'Sky blue', blazon: 'Bleu celeste', kind: 'colour' },
  { id: 'wood', name: 'Wood', blazon: 'brown', kind: 'natural' },
  { id: 'stone', name: 'Stone', blazon: 'grey', kind: 'natural' },
  { id: 'ermine', name: 'Ermine', blazon: 'Ermine', kind: 'fur' },
  { id: 'ermines', name: 'Black ermine', blazon: 'Ermines', kind: 'fur' },
  { id: 'erminois', name: 'Gold ermine', blazon: 'Erminois', kind: 'fur' },
  { id: 'vair', name: 'Vair', blazon: 'Vair', kind: 'fur' },
  { id: 'potent', name: 'Potent', blazon: 'Potent', kind: 'fur' },
];
const TINCTURE = new Map(TINCTURES.map((t) => [t.id, t]));

/** Patterns any two colours can go in. `words`: what a herald writes, with A for the colour behind and B for the pattern's. */
export const PATTERNS: { id: string; name: string; words: string; /** Covers about half, so neither colour is the one behind. */ even?: boolean; w: number; h: number; /** B's shapes, or its lines when `stroke` says how thick. */ d: string; stroke?: number; /** A thin dark edge along the lines. */ edged?: boolean }[] = [
  { id: 'ermine', name: 'Ermine spots', words: 'A ermined B', w: 100, h: 130, d: '' },
  { id: 'vair', name: 'Vair', words: 'Vairy A and B', even: true, w: 80, h: 120, d: 'M0 60V54L20 42V18L40 2L60 18V42L80 54V60ZM40 120V114L60 102V78L80 62V120ZM40 120V114L20 102V78L0 62V120Z' },
  { id: 'potent', name: 'Potent', words: 'Potenty A and B', even: true, w: 80, h: 80, d: 'M30 0H50V20H70V40H10V20H30ZM0 40H10V60H30V80H0ZM80 40H70V60H50V80H80Z' },
  { id: 'chequy', name: 'Checks', words: 'chequy A and B', even: true, w: 80, h: 80, d: 'M0 0H40V40H0ZM40 40H80V80H40Z' },
  { id: 'lozengy', name: 'Diamonds', words: 'lozengy A and B', even: true, w: 70, h: 100, d: 'M35 0L70 50L35 100L0 50Z' },
  { id: 'paly', name: 'Upright stripes', words: 'paly A and B', even: true, w: 80, h: 80, d: 'M40 0H80V80H40Z' },
  { id: 'barry', name: 'Level stripes', words: 'barry A and B', even: true, w: 80, h: 80, d: 'M0 40H80V80H0Z' },
  { id: 'bendy', name: 'Slanted stripes', words: 'bendy A and B', even: true, w: 80, h: 80, d: 'M0 0H40L80 40V80ZM0 40L40 80H0Z' },
  { id: 'bendy-sinister', name: 'Back-slanted stripes', words: 'bendy sinister A and B', even: true, w: 80, h: 80, d: 'M80 0H40L0 40V80ZM80 40L40 80H80Z' },
  { id: 'chevronny', name: 'Zigzags', words: 'chevronny A and B', even: true, w: 80, h: 80, d: 'M0 40L40 0L80 40V80L40 40L0 80Z' },
  { id: 'wavy', name: 'Waves', words: 'barry wavy A and B', even: true, w: 80, h: 80, d: 'M0 20Q20 0 40 20T80 20V60Q60 80 40 60T0 60Z' },
  { id: 'fretty', name: 'Lattice', words: 'A fretty B', w: 90, h: 90, d: 'M-20 -20L110 110M110 -20L-20 110', stroke: 13, edged: true },
  { id: 'masoned', name: 'Bricks', words: 'A masoned B', w: 100, h: 80, d: 'M-5 20H105M-5 60H105M25 20V60M75 60V85M75 -5V20', stroke: 6 },
  { id: 'papellony', name: 'Scales', words: 'A papellony B', w: 80, h: 80, d: 'M0 0A40 40 0 0 0 80 0M-40 40A40 40 0 0 0 40 40M40 40A40 40 0 0 0 120 40M-40 -40A40 40 0 0 0 40 -40M40 -40A40 40 0 0 0 120 -40', stroke: 8 },
  { id: 'dots', name: 'Dots', words: 'A semy of roundels B', w: 90, h: 90, d: 'M7 22.5a15.5 15.5 0 1 0 31 0a15.5 15.5 0 1 0 -31 0ZM52 67.5a15.5 15.5 0 1 0 31 0a15.5 15.5 0 1 0 -31 0Z' },
  { id: 'stars', name: 'Stars', words: 'A semy of mullets B', w: 100, h: 100, d: [25, 75].map((c) => `M${c} ${c - 21}l5.2 14.4l15.3 .5l-12.1 9.3l4.3 14.7l-12.7 -8.6l-12.7 8.6l4.3 -14.7l-12.1 -9.3l15.3 -.5Z`).join('') },
  { id: 'crosses', name: 'Crosses', words: 'A crusilly B', w: 100, h: 100, d: [25, 75].map((c) => `M${c - 5} ${c - 19}h10v14h14v10h-14v14h-10v-14h-14v-10h14Z`).join('') },
  { id: 'lilies', name: 'Lilies', words: 'A semy of fleurs-de-lis B', w: 100, h: 120, d: [[25, 30], [75, 90]].map(([x, y]) => `M${x} ${y - 26}c8 9 9 17 4 28c2 -10 8 -17 14 -15c7 3 5 13 -3 13c1 -3 0 -5 -2 -4c-4 2 -6 6 -6 10h6v5h-7c1 6 3 9 7 12c-6 1 -10 0 -13 4c-3 -4 -7 -3 -13 -4c4 -3 6 -6 7 -12h-7v-5h6c0 -4 -2 -8 -6 -10c-2 -1 -3 1 -2 4c-8 0 -10 -10 -3 -13c6 -2 12 5 14 15c-5 -11 -4 -19 4 -28Z`).join('') },
  { id: 'diapered', name: 'Scrollwork', words: 'A diapered B', w: 120, h: 120, d: 'M60 18A42 42 0 1 1 59.9 18M60 60C40 50 46 30 60 34C74 30 80 50 60 60C70 40 90 46 86 60C90 74 70 80 60 60C80 70 74 90 60 86C46 90 40 70 60 60C50 80 30 74 34 60C30 46 50 40 60 60M0 12A12 12 0 0 0 12 0M108 0A12 12 0 0 0 120 12M120 108A12 12 0 0 0 108 120M12 120A12 12 0 0 0 0 108M0 24Q14 24 24 0M120 24Q106 24 96 0M120 96Q106 96 96 120M0 96Q14 96 24 120', stroke: 4 },
];
const PATTERN = new Map(PATTERNS.map((p) => [p.id, p]));
export type PatternSize = 's' | 'm' | 'l';
export interface Patterned {
  pattern: string;
  base: Paint;
  mark: Paint;
  size: PatternSize;
}

/** The furs heralds have a word for, as the pattern and colours they are. */
const FURS = new Map([['ermine', 'ermine/argent/sable'], ['ermines', 'ermine/sable/argent'], ['erminois', 'ermine/or/sable'], ['vair', 'vair/argent/azure'], ['potent', 'potent/argent/azure']]);
const oneColour = (p: string) => /^#[0-9a-f]{6}$/i.test(p) || (TINCTURE.has(p) && !FURS.has(p));

/** The pattern in a paint and its two colours; null for one colour. */
export function patternOf(paint: Paint): Patterned | null {
  const [pattern, base, mark, size = 'm', ...rest] = (FURS.get(paint) ?? paint).split('/');
  return PATTERN.has(pattern) && oneColour(base ?? '') && oneColour(mark ?? '') && /^[sml]$/.test(size) && !rest.length ? { pattern, base, mark, size: size as PatternSize } : null;
}

/** A pattern as a paint: by its own name when it is one of the furs. */
export function patterned({ pattern, base, mark, size }: Patterned): Paint {
  const id = `${pattern}/${base}/${mark}`;
  return size === 'm' ? [...FURS].find(([, f]) => f === id)?.[0] ?? id : `${id}/${size}`;
}

const METALS = new Set(['or', 'argent']);
/** Whether it counts as gold or silver to someone choosing what to put on it. */
export function isMetal(paint: Paint): boolean {
  const p = patternOf(paint);
  return p ? METALS.has(p.base) && (!PATTERN.get(p.pattern)!.even || METALS.has(p.mark)) : METALS.has(paint);
}

/** Puts a pattern on a paint, in a second colour that shows up; one that has a pattern already keeps its colours. */
export function withPattern(paint: Paint, pattern: string): Paint {
  const had = patternOf(paint);
  if (had) return patterned({ ...had, pattern });
  const base = oneColour(paint) ? paint : 'argent';
  const fur = pattern === 'vair' || pattern === 'potent', dark = pattern === 'ermine' || pattern === 'masoned';
  const light = METALS.has(base) || (base[0] === '#' && brightness(base) > 140);
  return patterned({ pattern, base, mark: light ? (fur ? 'azure' : dark ? 'sable' : 'gules') : pattern === 'masoned' && base !== 'sable' ? 'sable' : fur || dark ? 'argent' : 'or', size: 'm' });
}
const brightness = (hex: string) => [0.3, 0.59, 0.11].reduce((sum, k, i) => sum + k * parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16), 0);

type Colours = Record<string, string>;
export const PALETTES: { id: string; name: string; line: string; colours: Colours }[] = [
  { id: 'worn', name: 'Worn', line: '#1c1918', colours: { or: '#c79a3c', argent: '#bdbbba', gules: '#8f1518', azure: '#0b5680', vert: '#3c7a2c', sable: '#262322', purpure: '#66347a', murrey: '#93265f', sanguine: '#641a20', tenne: '#b0632b', celeste: '#6b9db6', wood: '#9c8350', stone: '#8d8c88' } },
  { id: 'bright', name: 'Bright', line: '#14110f', colours: { or: '#f4c430', argent: '#f8f8f5', gules: '#d0202e', azure: '#1d5fb8', vert: '#1e8a3c', sable: '#1b1b1d', purpure: '#8039a0', murrey: '#b0246c', sanguine: '#8a1420', tenne: '#d9762b', celeste: '#7cc3ea', wood: '#a47a45', stone: '#a2a29e' } },
  { id: 'ink', name: 'Ink', line: '#2a221b', colours: Object.fromEntries(['or', 'argent', 'gules', 'azure', 'vert', 'sable', 'purpure', 'murrey', 'sanguine', 'tenne', 'celeste', 'wood', 'stone'].map((k) => [k, '#efe5cf'])) },
];

export const SHAPES: { id: string; name: string; d: string; /** Where the middle of the design sits. */ cy: number; /** How much room there is, next to a heater. */ room: number }[] = [
  { id: 'heater', name: 'Knight’s shield', d: 'M0 0H600V236C600 440 486 612 300 720C114 612 0 440 0 236Z', cy: 310, room: 1 },
  { id: 'square', name: 'Square', d: 'M0 0H600V590C600 640 572 660 526 660H390C340 660 314 684 300 720C286 684 260 660 210 660H74C28 660 0 640 0 590Z', cy: 335, room: 1.08 },
  { id: 'round', name: 'Round foot', d: 'M0 0H600V420A300 300 0 0 1 0 420Z', cy: 335, room: 1.06 },
  { id: 'eared', name: 'Eared', d: 'M0 34C70 60 126 40 150 0C200 40 260 46 300 14C340 46 400 40 450 0C474 40 530 60 600 34C570 150 600 210 600 330C600 520 440 640 300 720C160 640 0 520 0 330C0 210 30 150 0 34Z', cy: 335, room: 0.94 },
  { id: 'kite', name: 'Kite', d: 'M300 0C480 0 580 80 580 212C580 420 420 610 300 720C180 610 20 420 20 212C20 80 120 0 300 0Z', cy: 290, room: 0.86 },
  { id: 'oval', name: 'Oval', d: 'M300 0A290 360 0 0 1 300 720A290 360 0 0 1 300 0Z', cy: 360, room: 0.84 },
  { id: 'lozenge', name: 'Lozenge', d: 'M300 0L600 360L300 720L0 360Z', cy: 360, room: 0.62 },
  { id: 'banner', name: 'Banner', d: 'M0 0H600V720H0Z', cy: 360, room: 1.12 },
];

export const FINISHES = [{ id: 'smooth', name: 'Smooth' }, { id: 'battered', name: 'Battered' }, { id: 'cloth', name: 'Cloth' }] as const;

export type LineId = 'straight' | 'wavy' | 'engrailed' | 'invected' | 'indented' | 'dancetty' | 'embattled';
export const LINES: { id: LineId; name: string }[] = [
  { id: 'straight', name: 'Straight' },
  { id: 'wavy', name: 'Wavy' },
  { id: 'engrailed', name: 'Scalloped, points out' },
  { id: 'invected', name: 'Scalloped, points in' },
  { id: 'indented', name: 'Saw-toothed' },
  { id: 'dancetty', name: 'Zigzag' },
  { id: 'embattled', name: 'Battlements' },
];

/** The ways to divide a field. `lines`: whether its edges can be wavy and so on. `count`: how many pieces, and the choices. */
export const CUTS: { id: string; name: string; blazon: string; paints: number; lines?: boolean; count?: [number, ...number[]] }[] = [
  { id: 'plain', name: 'One colour', blazon: '', paints: 1 },
  { id: 'pale', name: 'Left and right', blazon: 'Per pale', paints: 2, lines: true },
  { id: 'fess', name: 'Top and bottom', blazon: 'Per fess', paints: 2, lines: true },
  { id: 'bend', name: 'Diagonal', blazon: 'Per bend', paints: 2, lines: true },
  { id: 'bend-sinister', name: 'Other diagonal', blazon: 'Per bend sinister', paints: 2, lines: true },
  { id: 'chevron', name: 'Peak', blazon: 'Per chevron', paints: 2, lines: true },
  { id: 'quarterly', name: 'Quarters', blazon: 'Quarterly', paints: 2 },
  { id: 'saltire', name: 'Crossed', blazon: 'Per saltire', paints: 2 },
  { id: 'gyronny', name: 'Pinwheel', blazon: 'Gyronny', paints: 2, count: [8, 6, 10, 12] },
  { id: 'tierced', name: 'Three upright', blazon: 'Tierced per pale', paints: 3 },
  { id: 'tierced-fess', name: 'Three across', blazon: 'Tierced per fess', paints: 3 },
  { id: 'four', name: 'Four colours', blazon: 'Quarterly', paints: 4 },
  { id: 'paly', name: 'Upright stripes', blazon: 'Paly', paints: 2, count: [6, 4, 8, 10], lines: true },
  { id: 'barry', name: 'Level stripes', blazon: 'Barry', paints: 2, count: [6, 4, 8, 10], lines: true },
  { id: 'bendy', name: 'Slanted stripes', blazon: 'Bendy', paints: 2, count: [6, 8, 10], lines: true },
  { id: 'chevronny', name: 'Peaked stripes', blazon: 'Chevronny', paints: 2, count: [6, 4, 8] },
  { id: 'chequy', name: 'Checks', blazon: 'Chequy', paints: 2, count: [6, 4, 8, 10] },
  { id: 'lozengy', name: 'Diamonds', blazon: 'Lozengy', paints: 2, count: [6, 4, 8] },
];
const CUT = new Map(CUTS.map((c) => [c.id, c]));

export const BANDS: { id: string; name: string; blazon: string; many?: string; lines?: boolean; /** Charges it can carry, when more than one makes sense. */ holds?: number }[] = [
  { id: 'chief', name: 'Top band', blazon: 'chief', lines: true, holds: 5 },
  { id: 'base', name: 'Foot', blazon: 'base', lines: true, holds: 3 },
  { id: 'fess', name: 'Middle band', blazon: 'fess', many: 'bars', lines: true, holds: 5 },
  { id: 'pale', name: 'Upright band', blazon: 'pale', many: 'pallets', lines: true, holds: 5 },
  { id: 'bend', name: 'Diagonal band', blazon: 'bend', many: 'bendlets', lines: true, holds: 5 },
  { id: 'bend-sinister', name: 'Other diagonal', blazon: 'bend sinister', many: 'bendlets sinister', lines: true, holds: 5 },
  { id: 'chevron', name: 'Chevron', blazon: 'chevron', many: 'chevronels', lines: true, holds: 5 },
  { id: 'cross', name: 'Cross', blazon: 'cross', lines: true, holds: 5 },
  { id: 'saltire', name: 'Diagonal cross', blazon: 'saltire', lines: true, holds: 5 },
  { id: 'pall', name: 'Y shape', blazon: 'pall', lines: true, holds: 4 },
  { id: 'pile', name: 'Wedge', blazon: 'pile', lines: true, holds: 3 },
  { id: 'bordure', name: 'Border', blazon: 'bordure', holds: 12 },
  { id: 'orle', name: 'Inner border', blazon: 'orle' },
  { id: 'canton', name: 'Corner square', blazon: 'canton', holds: 1 },
  { id: 'flaunches', name: 'Curved sides', blazon: 'flaunches', holds: 2 },
  { id: 'escutcheon', name: 'Little shield', blazon: 'inescutcheon', holds: 1 },
];
const BAND = new Map(BANDS.map((b) => [b.id, b]));

export const PLACES: { id: string; name: string; blazon: string }[] = [
  { id: 'field', name: 'On the field', blazon: '' },
  { id: 'over', name: 'Over everything', blazon: 'overall' },
  { id: 'left', name: 'Left half', blazon: 'to dexter' },
  { id: 'right', name: 'Right half', blazon: 'to sinister' },
  { id: 'top', name: 'Top', blazon: 'in chief' },
  { id: 'bottom', name: 'Bottom', blazon: 'in base' },
  { id: 'q14', name: 'Quarters 1 and 4', blazon: 'in the first and fourth quarters' },
  { id: 'q23', name: 'Quarters 2 and 3', blazon: 'in the second and third quarters' },
  { id: 'q1', name: 'Top left', blazon: 'in dexter chief' },
  { id: 'q2', name: 'Top right', blazon: 'in sinister chief' },
  { id: 'q3', name: 'Bottom left', blazon: 'in dexter base' },
  { id: 'q4', name: 'Bottom right', blazon: 'in sinister base' },
];
const PLACE = new Map(PLACES.map((p) => [p.id, p]));

export const WAYS: { id: string; name: string; blazon: string }[] = [
  { id: 'auto', name: 'Usual', blazon: '' },
  { id: 'row', name: 'In a row', blazon: 'in fess' },
  { id: 'column', name: 'In a column', blazon: 'in pale' },
  { id: 'bend', name: 'Slanted', blazon: 'in bend' },
  { id: 'ring', name: 'In a ring', blazon: 'in annulo' },
];

export interface OnBand {
  charge: string;
  paints: Paint[];
  count: number;
}

export interface Band {
  kind: 'band';
  id: string;
  band: string;
  paint: Paint;
  line: LineId;
  size: number;
  count: number;
  on?: OnBand;
}

export interface Charge {
  kind: 'charge';
  id: string;
  /** A drawing's id, or "own" for a picture of your own (in `art`). */
  charge: string;
  paints: Paint[];
  count: number;
  way: string;
  place: string;
  size: number;
  /** Moved from its usual place, in hundredths of the shield's width. */
  x: number;
  y: number;
  turn: number;
  flip: boolean;
  art?: string;
}

export type Mark = Band | Charge;

export interface Arms {
  v: 1;
  shape: string;
  palette: string;
  finish: string;
  field: { cut: string; paints: Paint[]; line: LineId; count: number; strewn?: { charge: string; paints: Paint[] } };
  marks: Mark[];
  above?: { charge: string; paints: Paint[] };
  motto?: string;
}

export type Lookup = (id: string) => Drawing | undefined;

const drawn = new Map(DRAWN.map((d) => [d.id, d]));
/** Finds a drawing by its id: Worldforge's own, and any others given. */
export const lookupIn = (icons: Drawing[] = []): Lookup => {
  const more = new Map(icons.map((i) => [i.id, i]));
  return (id) => drawn.get(id) ?? more.get(id);
};

let ids = 0;
export const markId = () => `m${Date.now().toString(36)}${(ids++).toString(36)}`;

export const newArms = (): Arms => ({ v: 1, shape: 'heater', palette: 'worn', finish: 'battered', field: { cut: 'plain', paints: ['azure'], line: 'straight', count: 6 }, marks: [] });
export const newBand = (band: string, paint: Paint = 'or'): Band => ({ kind: 'band', id: markId(), band, paint, line: 'straight', size: 1, count: 1 });
export const newCharge = (charge: string, paints: Paint[] = ['or'], place = 'field'): Charge => ({ kind: 'charge', id: markId(), charge, paints, count: 1, way: 'auto', place, size: 1, x: 0, y: 0, turn: 0, flip: false });

/** What stands out on a charge that is already in a part's usual colour: a gold lion's claws are red, a red one's blue. */
const INSTEAD: Record<string, Paint> = { or: 'gules', gules: 'azure', sable: 'argent', argent: 'sable', wood: 'or' };
/** A charge's colours when it is first picked: the first kept, the rest as it is usually drawn. */
export const startPaints = (d: Drawing | undefined, first: Paint): Paint[] => [first, ...(d?.colours ?? []).map((c) => (c === '=' ? first : c === (patternOf(first)?.base ?? first) ? INSTEAD[c] ?? c : c))];

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

const W = 600;
const H = 720;
const CX = 300;
const FAR = 760;
type Pt = [number, number];
const n = (v: number) => String(Math.round(v * 10) / 10);
const at = ([x, y]: Pt) => `${n(x)} ${n(y)}`;

/** Path commands from one point to the next along a wavy, scalloped… line. Pieces go round clockwise, so outward is to the left. */
function edge(a: Pt, b: Pt, line: LineId): string {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (line === 'straight' || len < 40) return `L${at(b)}`;
  const ux = dx / len, uy = dy / len;
  const p = (along: number, out: number): Pt => [a[0] + ux * along + uy * out, a[1] + uy * along - ux * out];
  const pieces = (size: number) => Math.max(1, Math.round(len / size));
  let d = '';
  if (line === 'wavy') {
    const k = pieces(120), h = len / k;
    for (let i = 0; i < k; i++) d += `Q${at(p(h * (i + 0.25), 38))} ${at(p(h * (i + 0.5), 0))}Q${at(p(h * (i + 0.75), -38))} ${at(p(h * (i + 1), 0))}`;
  } else if (line === 'engrailed' || line === 'invected') {
    const k = pieces(66), h = len / k, r = n(h * 0.6);
    for (let i = 1; i <= k; i++) d += `A${r} ${r} 0 0 ${line === 'invected' ? 1 : 0} ${at(p(h * i, 0))}`;
  } else if (line === 'indented' || line === 'dancetty') {
    // The far edge of a zigzag band runs level with the near one.
    const big = line === 'dancetty';
    const k = pieces(big ? 170 : 50), h = len / k, out = big ? (dx < -1 || (Math.abs(dx) <= 1 && dy < 0) ? -62 : 62) : 27;
    for (let i = 0; i < k; i++) d += `L${at(p(h * (i + 0.5), out))}L${at(p(h * (i + 1), 0))}`;
  } else {
    const k = pieces(96), h = len / k;
    for (let i = 0; i < k; i++) d += `L${at(p(h * (i + 0.25), 0))}L${at(p(h * (i + 0.25), 36))}L${at(p(h * (i + 0.75), 36))}L${at(p(h * (i + 0.75), 0))}`;
    d += `L${at(b)}`;
  }
  return d;
}

/** A closed shape; `styled` says which of its sides follow the line. */
const shape = (pts: Pt[], line: LineId = 'straight', styled: number[] = []) =>
  `M${at(pts[0])}${pts.map((p, i) => edge(p, pts[(i + 1) % pts.length], styled.includes(i) ? line : 'straight')).join('')}Z`;

const turned = (p: Pt, deg: number): Pt => {
  const a = (deg * Math.PI) / 180;
  return [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
};
/** A straight band through (cx, cy), `half` thick each way. */
const strip = (cx: number, cy: number, half: number, deg: number, line: LineId = 'straight', off = 0, from = -FAR) =>
  shape(([[from, off - half], [FAR, off - half], [FAR, off + half], [from, off + half]] as Pt[]).map((p) => turned(p, deg)).map(([x, y]): Pt => [x + cx, y + cy]), line, [0, 2]);

interface Defs {
  /** Goes before every id, so two shields on one page don't share any. */
  key: string;
  palette: (typeof PALETTES)[number];
  items: Map<string, string>;
}

const HATCH: Record<string, string> = {
  or: '<circle cx="6" cy="6" r="1.8"/><circle cx="18" cy="18" r="1.8"/>',
  gules: '<path d="M4 0V24M12 0V24M20 0V24"/>',
  azure: '<path d="M0 4H24M0 12H24M0 20H24"/>',
  sable: '<path d="M4 0V24M12 0V24M20 0V24M0 4H24M0 12H24M0 20H24"/>',
  vert: '<path d="M-2 -2L26 26M-2 10L14 26M10 -2L26 14"/>',
  purpure: '<path d="M26 -2L-2 26M14 -2L-2 14M26 10L10 26"/>',
  murrey: '<path d="M26 -2L-2 26M14 -2L-2 14M26 10L10 26M-2 -2L26 26M-2 10L14 26M10 -2L26 14"/>',
  sanguine: '<path d="M0 6H24M0 18H24M26 -2L-2 26M14 -2L-2 14M26 10L10 26"/>',
  tenne: '<path d="M6 0V24M18 0V24M26 -2L-2 26"/>',
  celeste: '<path d="M0 4H24M0 16H24" stroke-dasharray="8 4"/>',
  wood: '<path d="M4 0V10M12 6V24M20 0V8M20 14V24"/>',
  stone: '<path d="M0 6H10M14 18H24"/>',
};
const SPOT = 'M0 -24C5 -12 12 6 17 22C10 17 6 19 0 27C-6 19 -10 17 -17 22C-12 6 -5 -12 0 -24ZM0 -40l5 7l-5 7l-5 -7ZM-12 -29l5 7l-5 7l-5 -7ZM12 -29l5 7l-5 7l-5 -7Z';

/** What to put in `fill` for a paint, with any pattern it needs. */
function fillOf(paint: Paint, defs: Defs): string {
  if (/^#[0-9a-f]{6}$/i.test(paint)) return paint;
  const { palette, items, key } = defs;
  const ink = palette.id === 'ink';
  const id = `${key}-${paint.replace(/[^\w-]+/g, '-')}`;
  const pattern = (size: string, inner: string) => (items.set(id, `<pattern id="${id}" patternUnits="userSpaceOnUse" ${size}>${inner}</pattern>`), `url(#${id})`);
  const p = patternOf(paint);
  if (p) {
    const { w, h, d, stroke, edged } = PATTERN.get(p.pattern)!;
    // In ink there is only paper and line, and a grey when both colours would come out the same.
    const shown = (c: Paint) => (c[0] === '#' ? c : !ink ? palette.colours[c] : METALS.has(c) ? palette.colours[c] : palette.line);
    const base = shown(p.base);
    const mark = shown(p.mark) === base && p.mark !== p.base ? '#9b8a6e' : shown(p.mark);
    const lines = (colour: string, width: number) => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}"/>`;
    const inner = p.pattern === 'ermine' ? `<g fill="${mark}"><path transform="translate(25 42)" d="${SPOT}"/><path transform="translate(75 107)" d="${SPOT}"/></g>`
      : stroke ? `${edged ? lines(palette.line, stroke + 4) : ''}${lines(mark, stroke)}` : `<path fill="${mark}" d="${d}"/>`;
    return pattern(`width="${w}" height="${h}"${p.size === 'm' ? '' : ` patternTransform="scale(${p.size === 's' ? 0.6 : 1.7})"`}`, `<path fill="${base}" d="M0 0H${w}V${h}H0Z"/>${inner}`);
  }
  const colour = palette.colours[paint] ?? palette.colours.argent;
  if (!ink || !HATCH[paint]) return colour;
  return pattern('width="24" height="24"', `<path fill="${colour}" d="M0 0H24V24H0Z"/><g stroke="${palette.line}" stroke-width="1.6" fill="${paint === 'or' ? palette.line : 'none'}">${HATCH[paint]}</g>`);
}

const paintAt = (paints: Paint[], i: number): Paint => paints[i] ?? paints[0] ?? 'argent';

/** The field: the first colour behind, the others over it. */
function fieldSvg(field: Arms['field'], cy: number, defs: Defs, paints = field.paints): string {
  const { cut, line } = field;
  const out = [`<path d="M-20 -20H620V740H-20Z" fill="${fillOf(paintAt(paints, 0), defs)}"/>`];
  const add = (d: string, i: number) => d && out.push(`<path d="${d}" fill="${fillOf(paintAt(paints, i), defs)}" stroke="${defs.palette.line}" stroke-width="2.5"/>`);
  const count = field.count;
  const box = (x: number, y: number, w: number, h: number) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`;
  /** Every other stripe across, turned `deg`. */
  const stripes = (width: number, deg: number, y: number) => {
    const h = width / count;
    let d = '';
    for (let i = -count; i < count * 2; i++) if ((((i % 2) + 2) % 2) === 1) d += strip(CX, y, h / 2, deg, line, (i + 0.5) * h - width / 2);
    return d;
  };
  if (cut === 'pale') add(strip(CX, cy, FAR / 2, 90, line, -FAR / 2), 1);
  else if (cut === 'fess') add(strip(CX, cy, FAR / 2, 0, line, FAR / 2), 1);
  else if (cut === 'bend') add(strip(CX, CX, FAR / 2, 45, line, FAR / 2), 1);
  else if (cut === 'bend-sinister') add(strip(CX, CX, FAR / 2, -45, line, FAR / 2), 1);
  else if (cut === 'chevron') add(shape([[CX - FAR, cy - 60 + FAR * 0.8], [CX, cy - 60], [CX + FAR, cy - 60 + FAR * 0.8]], line, [0, 1]), 1);
  else if (cut === 'quarterly') add(box(CX, -20, 400, cy + 20) + box(-20, cy, CX + 20, 500), 1);
  else if (cut === 'four') {
    add(box(CX, -20, 400, cy + 20), 1);
    add(box(-20, cy, CX + 20, 500), 2);
    add(box(CX, cy, 400, 500), 3);
  } else if (cut === 'saltire') add(shape([[CX, CX], [-FAR + CX, CX - FAR], [-FAR + CX, CX + FAR]]) + shape([[CX, CX], [CX + FAR, CX + FAR], [CX + FAR, CX - FAR]]), 1);
  else if (cut === 'gyronny') {
    let d = '';
    for (let i = 0; i < count; i += 2) d += shape([[CX, cy], ...[i, i + 1].map((k): Pt => { const [x, y] = turned([0, -FAR * 1.3], (k * 360) / count); return [x + CX, y + cy]; })]);
    add(d, 1);
  } else if (cut === 'tierced') {
    add(box(200, -20, 200, 800), 1);
    add(box(400, -20, 300, 800), 2);
  } else if (cut === 'tierced-fess') {
    add(box(-20, 210, 700, 215), 1);
    add(box(-20, 425, 700, 400), 2);
  } else if (cut === 'paly') add(stripes(W, 90, 360), 1);
  else if (cut === 'barry') add(stripes(H * 0.94, 0, 338), 1);
  else if (cut === 'bendy') add(stripes(W * 1.41, 45, CX), 1);
  else if (cut === 'chevronny') {
    const h = (H * 1.3) / count;
    let d = '';
    for (let i = -count; i < count * 2; i += 2) {
      const y = i * h - 60;
      d += shape([[CX - FAR, y + FAR * 0.8], [CX, y], [CX + FAR, y + FAR * 0.8], [CX + FAR, y + h + FAR * 0.8], [CX, y + h], [CX - FAR, y + h + FAR * 0.8]]);
    }
    add(d, 1);
  } else if (cut === 'chequy') {
    const s = W / count;
    let d = '';
    for (let r = 0; r * s < H; r++) for (let c = 0; c < count; c++) if ((r + c) % 2) d += box(c * s, r * s, s, s);
    add(d, 1);
  } else if (cut === 'lozengy') {
    const w = W / count, h = w * 1.5;
    let d = '';
    for (let r = 0; r * h < H + h; r++) for (let c = 0; c <= count; c++) d += shape([[c * w, r * h - h / 2], [c * w + w / 2, r * h], [c * w, r * h + h / 2], [c * w - w / 2, r * h]]);
    add(d, 1);
  }
  return out.join('');
}

const OUTLINE = 3;

/** A colour darkened (below 0) or lightened (above 0). */
const toned = (hex: string, s: number) => `#${[1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(s < 0 ? v * (1 + s) : v + (255 - v) * s).toString(16).padStart(2, '0'); }).join('')}`;

/** One drawing, `size` wide, centred on a point. */
function drawingSvg(d: Drawing | undefined, art: string | undefined, paints: Paint[], x: number, y: number, size: number, turn: number, flip: boolean, defs: Defs, flat?: 'mask' | 'ink'): string {
  const k = size / 512;
  const place = `translate(${n(x)} ${n(y)})${turn ? ` rotate(${n(turn)})` : ''} scale(${Math.round((flip ? -k : k) * 10000) / 10000} ${Math.round(k * 10000) / 10000}) translate(-256 -256)`;
  if (art) return `<image transform="${place}" width="512" height="512" href="${escapeHtml(art)}"/>`;
  if (!d) return '';
  const line = defs.palette.line;
  const detailed = d.layers.length > 1;
  // Its shape, for showing something else through it: all in ink to go behind, and a mask that is
  // white where it is coloured, darker where that is shaded and black along its lines.
  if (flat === 'ink') return `<g transform="${place}" fill="${line}" stroke="${line}" stroke-width="${n((OUTLINE * 1.6) / k)}" stroke-linejoin="round">${d.layers.filter((l) => /^([abcd]|pale|dark)$/.test(l.fill)).map((l) => `<path d="${l.d}"${l.e ? ' fill-rule="evenodd"' : ''}/>`).join('')}</g>`;
  if (flat === 'mask') return `<g transform="${place}">${d.layers.filter((l) => l.fill !== 'light').map((l) => {
    const w = l.fill === 'shade' ? 0 : l.w ?? (d.credit || !detailed ? 0 : l.fill === 'line' ? 4 : 5);
    const fill = l.fill === 'line' ? 'none' : /^[abcd]$/.test(l.fill) ? toned('#ffffff', Math.min(0, l.s ?? 0)) : '#000';
    return `<path d="${l.d}"${l.e ? ' fill-rule="evenodd"' : ''} fill="${fill}"${l.fill === 'shade' ? ` fill-opacity="${l.o ?? 0.2}"` : ''}${w ? ` stroke="${/^[abcd]$/.test(l.k ?? '') ? '#fff' : '#000'}" stroke-width="${w}" stroke-linejoin="round"` : ''}/>`;
  }).join('')}</g>`;
  // Icons keep their thin gaps: their outline goes behind the colour.
  const paintOf = (f: LayerFill) => (f === 'dark' || f === 'line' ? line : f === 'pale' ? toned(defs.palette.colours.argent, 0.45) : fillOf(paintAt(paints, 'abcd'.indexOf(f)), defs));
  const body = d.layers.map((l) => {
    const rule = l.e ? ' fill-rule="evenodd"' : '';
    if (l.fill === 'line') return `<path d="${l.d}" fill="none" stroke="${paintOf(l.k ?? 'line')}" stroke-width="${l.w ?? 4}" stroke-linecap="round"/>`;
    if (l.fill === 'shade' || l.fill === 'light') return `<path d="${l.d}"${rule} fill="${l.fill === 'shade' ? '#000' : '#fff'}" fill-opacity="${l.o ?? (l.fill === 'shade' ? 0.2 : 0.35)}"/>`;
    const own = paintOf(l.fill);
    // A fur can't be mixed with a shade, so that goes over it.
    const fill = l.s && own[0] === '#' ? toned(own, l.s) : own;
    const over = l.s && own.startsWith('url') ? `<path d="${l.d}"${rule} fill="${l.s < 0 ? '#000' : '#fff'}" fill-opacity="${Math.abs(l.s)}"/>` : '';
    if (d.credit) return `<path d="${l.d}"${rule} fill="${fill}"${l.w ? ` stroke="${paintOf(l.k ?? 'line')}" stroke-width="${l.w}" stroke-linejoin="round"` : ''}/>${over}`;
    const w = detailed ? (l.w ?? 5) : (OUTLINE * 1.6) / k;
    return `<path d="${l.d}"${rule} fill="${fill}"${w ? ` stroke="${line}" stroke-width="${n(w)}" stroke-linejoin="round"${detailed ? '' : ' paint-order="stroke"'}` : ''}/>`;
  }).join('');
  return `<g transform="${place}">${body}</g>`;
}

interface Spot {
  x: number;
  y: number;
  size: number;
  turn?: number;
}

/** How many go in each row: three as two over one, five as two, one, two. */
const ROWS: Record<number, number[]> = { 1: [1], 2: [2], 3: [2, 1], 4: [2, 2], 5: [2, 1, 2], 6: [3, 2, 1], 7: [3, 3, 1], 8: [3, 3, 2], 9: [3, 3, 3], 10: [4, 3, 2, 1], 11: [4, 4, 3], 12: [4, 4, 4] };

interface Room {
  x: number;
  y: number;
  w: number;
  h: number;
}

function arrange(count: number, way: string, r: Room): Spot[] {
  if (count > 1 && way === 'ring') {
    const rad = 0.39;
    const size = Math.min(r.w, r.h) * Math.min(0.42, (2.1 * rad) / count);
    return Array.from({ length: count }, (_, i) => { const [x, y] = turned([0, -1], (i * 360) / count); return { x: r.x + x * r.w * rad, y: r.y + y * r.h * rad, size }; });
  }
  if (count > 1 && way === 'bend') {
    const s = Math.min(r.w, r.h);
    return Array.from({ length: count }, (_, i) => { const t = (i / (count - 1) - 0.5) * 0.72 * s; return { x: r.x + t, y: r.y + t, size: Math.min(0.46 * s, (s * 0.95) / count) }; });
  }
  const rows = way === 'row' ? [count] : way === 'column' ? Array<number>(count).fill(1) : count === 2 && r.h > r.w * 1.5 ? [1, 1] : ROWS[count] ?? [4, 4, 4];
  const cols = Math.max(...rows);
  const cell = Math.min(r.w / cols, r.h / rows.length);
  const dx = Math.min(r.w / cols, cell * 1.25), dy = Math.min(r.h / rows.length, cell * 1.2);
  return rows.flatMap((k, row) => Array.from({ length: k }, (_, i) => ({ x: r.x + (i - (k - 1) / 2) * dx, y: r.y + (row - (rows.length - 1) / 2) * dy, size: cell * (count === 1 ? 1 : 0.9) })));
}

/** Around a band in the middle: above and below a fess, in the angles of a cross. */
function around(band: string, count: number, r: Room): Spot[] | null {
  const s = Math.min(r.w, r.h) * 0.36;
  const spot = (x: number, y: number, k = 1): Spot => ({ x: r.x + x * r.w, y: r.y + y * r.h, size: s * k });
  if (band === 'fess' || band === 'chevron') {
    const low = band === 'chevron' ? 0.36 : 0.35, up = band === 'chevron' ? -0.3 : -0.35;
    if (count === 1) return [spot(0, low, 1.1)];
    if (count === 2) return [spot(0, -0.38), spot(0, low)];
    if (count === 3) return [spot(-0.31, up), spot(0.31, up), spot(0, low)];
    const top = Math.ceil(count * 0.6);
    return Array.from({ length: count }, (_, i) => (i < top ? spot((i - (top - 1) / 2) * (0.96 / top), -0.38, 2.6 / Math.max(3, top)) : spot((i - top - (count - top - 1) / 2) * (0.56 / (count - top)), low, 0.7)));
  }
  if (band === 'pale') return count === 1 ? null : Array.from({ length: count }, (_, i) => spot(i % 2 ? 0.36 : -0.36, (Math.floor(i / 2) - (Math.ceil(count / 2) - 1) / 2) * (0.8 / Math.ceil(count / 2)), 2 / Math.max(2, Math.ceil(count / 2))));
  if (band === 'bend' || band === 'bend-sinister') {
    const m = band === 'bend' ? 1 : -1;
    const top = Math.ceil(count / 2);
    if (count <= 2) return [spot(0.27 * m, -0.27), spot(-0.24 * m, 0.25)].slice(0, count);
    return Array.from({ length: count }, (_, i) => { const up = i < top, k = up ? top : count - top, t = ((up ? i : i - top) - (k - 1) / 2) * 0.24; return spot(((up ? 0.27 : -0.25) + t) * m, (up ? -0.27 : 0.23) + t, 0.62); });
  }
  if (band === 'cross') return count > 4 ? null : ([[-0.33, -0.32], [0.33, -0.32], [-0.27, 0.27], [0.27, 0.27]] as Pt[]).slice(0, count).map(([x, y]) => spot(x, y, 0.95));
  if (band === 'saltire' || band === 'pall') return count > 4 ? null : ([[0, -0.38], [-0.36, -0.04], [0.36, -0.04], [0, 0.34]] as Pt[]).slice(0, count).map(([x, y]) => spot(x, y, 0.85));
  return null;
}

interface Layout {
  cy: number;
  room: Room;
}

/** Bands along the top, foot and rim leave less room; the rest of the design moves into it. */
function layoutOf(arms: Arms): Layout {
  const s = SHAPES.find((x) => x.id === arms.shape) ?? SHAPES[0];
  const band = (id: string) => arms.marks.find((m): m is Band => m.kind === 'band' && m.band === id);
  const chief = band('chief'), base = band('base'), rim = band('bordure') ?? band('orle');
  let top = s.cy - 270 * s.room, bottom = s.cy + 270 * s.room, w = 500 * s.room;
  if (chief) top = Math.max(top, chiefHeight(chief) + 14);
  if (base) bottom = Math.min(bottom, baseTop(base) - 10);
  if (rim) (top += 44 * rim.size), (bottom -= 70 * rim.size), (w -= 130 * rim.size);
  const cy = (top + bottom) / 2;
  return { cy, room: { x: CX, y: cy, w, h: bottom - top } };
}
const chiefHeight = (b: Band) => 195 * b.size;
const baseTop = (b: Band) => 560 - 60 * b.size;

function placeRoom(place: string, l: Layout, arms: Arms): Room[] {
  const { room: r, cy } = l;
  // A quarter's middle: towards the outside at the top, and in where the shield narrows.
  const q = (i: number): Room => ({ x: CX + (i % 2 ? 1 : -1) * (i > 2 ? r.w * 0.23 : r.w * 0.27), y: cy + (i > 2 ? r.h * 0.22 : -r.h * 0.25), w: r.w * (i > 2 ? 0.38 : 0.46), h: r.h * 0.46 });
  const quarter = (k: number) => ({ ...q(k), x: CX + (k === 1 || k === 3 ? -1 : 1) * r.w * (k > 2 ? 0.22 : 0.27) });
  if (place === 'left' || place === 'right') return [{ x: CX + (place === 'left' ? -1 : 1) * r.w * (arms.shape === 'heater' ? 0.265 : 0.25), y: cy - r.h * 0.06, w: r.w * 0.47, h: r.h * 0.84 }];
  if (place === 'top') return [{ x: CX, y: cy - r.h * 0.34, w: r.w * 0.96, h: r.h * 0.3 }];
  if (place === 'bottom') return [{ x: CX, y: cy + r.h * 0.33, w: r.w * 0.6, h: r.h * 0.32 }];
  if (place === 'q14') return [quarter(1), quarter(4)];
  if (place === 'q23') return [quarter(2), quarter(3)];
  if (/^q[1-4]$/.test(place)) return [quarter(Number(place[1]))];
  return [r];
}

const LEVEL = new Set(['fess', 'chevron', 'pale', 'bend', 'bend-sinister', 'cross', 'saltire', 'pall']);

function chargeSpots(c: Charge, arms: Arms, l: Layout): Spot[] {
  const middle = arms.marks.find((m): m is Band => m.kind === 'band' && LEVEL.has(m.band));
  const between = c.place === 'field' && c.way === 'auto' && middle ? around(middle.band, c.count, l.room) : null;
  const spots = between ?? placeRoom(c.place, l, arms).flatMap((r) => arrange(c.count, c.way, r));
  return spots.map((s) => ({ x: s.x + c.x * 6, y: s.y + c.y * 6, size: s.size * c.size, turn: c.turn }));
}

const thickness = (b: Band) => (b.band === 'cross' || b.band === 'saltire' || b.band === 'pall' ? 58 : 80) * b.size;

/** Where a band's own charges go. */
function bandSpots(b: Band, l: Layout, arms: Arms): Spot[] {
  const count = Math.max(1, b.on!.count);
  const half = thickness(b);
  const along = (len: number, k = 1.62) => Math.min(half * k, (len / count) * 0.86);
  const step = (len: number) => (i: number) => (i - (count - 1) / 2) * (len / count);
  const list = (f: (i: number) => Spot) => Array.from({ length: count }, (_, i) => f(i));
  const { cy } = l;
  if (b.band === 'chief') {
    const h = chiefHeight(b), s = step(540);
    return list((i) => ({ x: CX + s(i), y: h * 0.5, size: Math.min(h * 0.78, (540 / count) * 0.86) }));
  }
  if (b.band === 'base') { const s = step(300); return list((i) => ({ x: CX + s(i), y: baseTop(b) + 66, size: Math.min(96, (300 / count) * 0.9) })); }
  if (b.band === 'fess') { const s = step(540); return list((i) => ({ x: CX + s(i), y: cy, size: along(540) })); }
  if (b.band === 'pale') { const s = step(l.room.h * 0.98); return list((i) => ({ x: CX, y: cy + s(i), size: along(l.room.h) })); }
  if (b.band === 'bend' || b.band === 'bend-sinister') { const m = b.band === 'bend' ? 1 : -1, s = step(430); return list((i) => ({ x: CX + s(i) * m, y: cy + s(i), size: along(610), turn: 45 * m })); }
  if (b.band === 'chevron') return list((i) => { const t = (i - (count - 1) / 2) * (430 / Math.max(count, 2)); return { x: CX + t, y: cy - 50 + 6 + Math.abs(t) * 0.8, size: along(640, 1.3) }; });
  if (b.band === 'cross' || b.band === 'saltire' || b.band === 'pall') {
    const arms4: Pt[] = b.band === 'cross' ? [[0, 0], [0, -200], [-200, 0], [200, 0], [0, 215]] : b.band === 'saltire' ? [[0, 0], [-155, -155], [155, -155], [-145, 145], [145, 145]] : [[0, 0], [-165, -165], [165, -165], [0, 200]];
    return arms4.slice(0, count).map(([x, y]) => ({ x: CX + x, y: cy + y, size: half * 1.6 }));
  }
  if (b.band === 'pile') return arrange(count, count === 3 ? 'auto' : 'column', { x: CX, y: 150, w: 230 * b.size, h: 230 });
  if (b.band === 'canton') return [{ x: 105 * b.size, y: 105 * b.size, size: 165 * b.size }];
  if (b.band === 'escutcheon') return [{ x: CX, y: cy - 12, size: 130 * b.size }];
  if (b.band === 'flaunches') return ([[54, cy], [546, cy]] as Pt[]).slice(0, count).map(([x, y]) => ({ x, y, size: 92 * b.size }));
  if (b.band === 'bordure') {
    const w = 62 * b.size;
    return ringOf(arms.shape, count, w / 2).map(([x, y]) => ({ x, y, size: Math.min(w * 0.86, 1500 / count) }));
  }
  return [];
}

/** Points spread evenly just inside the shield's edge, the first at the top. */
function ringOf(shapeId: string, count: number, inset: number): Pt[] {
  const pts = outline((SHAPES.find((s) => s.id === shapeId) ?? SHAPES[0]).d);
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = dist[dist.length - 1];
  // Start from the middle of the top.
  const start = dist[pts.reduce((b, p, i) => (p[1] + Math.abs(p[0] - CX) * 0.2 < pts[b][1] + Math.abs(pts[b][0] - CX) * 0.2 ? i : b), 0)];
  return Array.from({ length: count }, (_, i): Pt => {
    const want = (start + (i * total) / count) % total;
    const k = Math.max(1, dist.findIndex((d) => d >= want));
    const [a, b] = [pts[k - 1], pts[k]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t = (want - dist[k - 1]) / len;
    return [a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / len) * inset, a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / len) * inset];
  });
}

/** A path made of M, H, V, L, C and A (half ellipses) as points close together. */
export function outline(d: string): Pt[] {
  const out: Pt[] = [];
  let x = 0, y = 0, sx = 0, sy = 0;
  const line = (tx: number, ty: number) => {
    const k = Math.max(1, Math.round(Math.hypot(tx - x, ty - y) / 8));
    for (let i = 1; i <= k; i++) out.push([x + ((tx - x) * i) / k, y + ((ty - y) * i) / k]);
    [x, y] = [tx, ty];
  };
  for (const [, c, args] of d.matchAll(/([A-Z])([^A-Z]*)/g)) {
    const v = (args.match(/-?[\d.]+/g) ?? []).map(Number);
    if (c === 'M') ([x, y] = [v[0], v[1]]), ([sx, sy] = [x, y]), out.push([x, y]);
    else if (c === 'H') line(v[0], y);
    else if (c === 'V') line(x, v[0]);
    else if (c === 'L') line(v[0], v[1]);
    else if (c === 'Z') line(sx, sy);
    else if (c === 'C') {
      const p = [x, y, ...v];
      for (let i = 1; i <= 40; i++) {
        const t = i / 40, u = 1 - t;
        const f = (o: number) => u ** 3 * p[o] + 3 * u * u * t * p[o + 2] + 3 * u * t * t * p[o + 4] + t ** 3 * p[o + 6];
        out.push([f(0), f(1)]);
      }
      [x, y] = [v[4], v[5]];
    } else if (c === 'A') {
      const [rx, ry] = v, [tx, ty] = [v[5], v[6]];
      const cx = (x + tx) / 2, cy = (y + ty) / 2;
      const a0 = Math.atan2((y - cy) / ry, (x - cx) / rx);
      for (let i = 1; i <= 60; i++) out.push([cx + rx * Math.cos(a0 + (Math.PI * i) / 60), cy + ry * Math.sin(a0 + (Math.PI * i) / 60)]);
      [x, y] = [tx, ty];
    }
  }
  return out;
}

function bandSvg(b: Band, l: Layout, arms: Arms, lookup: Lookup, defs: Defs): string {
  const fill = fillOf(b.paint, defs);
  const line = defs.palette.line;
  const edgeOf = `stroke="${line}" stroke-width="${OUTLINE * 2}" stroke-linejoin="round"`;
  const { cy } = l;
  const t = b.size;
  const half = thickness(b);
  const many = Math.max(1, b.count);
  /** Several pieces as one, outlined around the whole. */
  const joined = (ds: string[]) => `<g fill="${fill}" ${edgeOf}>${ds.map((d) => `<path d="${d}"/>`).join('')}</g><g fill="${fill}">${ds.map((d) => `<path d="${d}"/>`).join('')}</g>`;
  const single = (d: string) => `<path d="${d}" fill="${fill}" ${edgeOf} paint-order="stroke"/>`;
  const strips = (deg: number) => {
    const h = many === 1 ? half : (half * 1.35) / many;
    const pitch = h * (many === 1 ? 0 : 3.4);
    return Array.from({ length: many }, (_, i) => single(strip(CX, cy, h, deg, b.line, (i - (many - 1) / 2) * pitch))).join('');
  };
  const s = SHAPES.find((x) => x.id === arms.shape) ?? SHAPES[0];
  let body = '';
  if (b.band === 'chief') body = single(shape([[-40, -40], [640, -40], [640, chiefHeight(b)], [-40, chiefHeight(b)]], b.line, [2]));
  else if (b.band === 'base') body = single(shape([[-40, baseTop(b)], [640, baseTop(b)], [640, 780], [-40, 780]], b.line, [0]));
  else if (b.band === 'fess') body = strips(0);
  else if (b.band === 'pale') body = strips(90);
  else if (b.band === 'bend') body = strips(45);
  else if (b.band === 'bend-sinister') body = strips(-45);
  else if (b.band === 'chevron') {
    const thick = many === 1 ? half * 1.9 : (half * 2.6) / many;
    const pitch = many === 1 ? 0 : thick * 1.75;
    for (let i = 0; i < many; i++) {
      const y = cy - 50 - thick / 2 + (i - (many - 1) / 2) * pitch;
      body += single(shape([[CX - FAR, y + FAR * 0.8], [CX, y], [CX + FAR, y + FAR * 0.8], [CX + FAR, y + thick + FAR * 0.8], [CX, y + thick], [CX - FAR, y + thick + FAR * 0.8]], b.line, [0, 1, 3, 4]));
    }
  } else if (b.band === 'cross') body = joined([strip(CX, cy, half, 0, b.line), strip(CX, cy, half, 90, b.line)]);
  else if (b.band === 'saltire') body = joined([strip(CX, cy, half, 45, b.line), strip(CX, cy, half, -45, b.line)]);
  else if (b.band === 'pall') body = joined([-135, -45, 90].map((a) => strip(CX, cy, half, a, b.line, 0, -half * 0.42)));
  else if (b.band === 'pile') body = single(shape([[CX - 200 * t, -30], [CX + 200 * t, -30], [CX, 560]], b.line, [1, 2]));
  else if (b.band === 'canton') body = single(`M-20 -20H${n(210 * t)}V${n(210 * t)}H-20Z`);
  else if (b.band === 'flaunches') body = [-1, 1].map((m) => single(`M${CX + m * 300} ${n(cy - 330)}A${n(420 / t)} ${n(420 / t)} 0 0 ${m < 0 ? 1 : 0} ${CX + m * 300} ${n(cy + 300)}Z`)).join('');
  else if (b.band === 'escutcheon') body = `<g transform="translate(${CX} ${n(cy)}) scale(${n(3.4 * t)}e-1) translate(-300 -340)"><path d="${s.d}" fill="${fill}" stroke="${line}" stroke-width="${n((OUTLINE * 2) / (0.34 * t))}" paint-order="stroke"/></g>`;
  else if (b.band === 'bordure') body = `<path d="${s.d}" fill="none" stroke="${line}" stroke-width="${n(124 * t + OUTLINE * 2)}"/><path d="${s.d}" fill="none" stroke="${fill}" stroke-width="${n(124 * t)}"/>`;
  else if (b.band === 'orle') {
    const g = (w: number, c: string) => `<path d="${s.d}" fill="none" stroke="${c}" stroke-width="${n(w)}" stroke-linejoin="round"/>`;
    body = `<g transform="translate(${CX} ${n(s.cy)}) scale(.78) translate(-300 ${n(-s.cy)})">${g(44 * t + OUTLINE * 2.6, line)}${g(44 * t, fill)}</g>`;
  }
  if (b.on && BAND.get(b.band)?.holds) body += bandSpots(b, l, arms).map((p) => drawingSvg(lookup(b.on!.charge), undefined, b.on!.paints, p.x, p.y, p.size, p.turn ?? 0, false, defs)).join('');
  return body;
}

function strewnSvg(s: NonNullable<Arms['field']['strewn']>, lookup: Lookup, defs: Defs): string {
  let out = '';
  for (let r = 0; r < 7; r++) for (let c = 0; c < (r % 2 ? 4 : 5); c++) out += drawingSvg(lookup(s.charge), undefined, s.paints, 40 + c * 130 + (r % 2 ? 65 : 0), 52 + r * 104, 62, 0, false, defs);
  return out;
}

/** Scratches, stains and a darker rim: a shield that has been used. */
function finishSvg(finish: string, d: string, defs: Defs): string {
  const { key, items } = defs;
  if (finish === 'cloth') {
    items.set('weave', `<pattern id="${key}-weave" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 1.5H6M0 4.5H6" stroke="#fff" stroke-opacity=".1"/><path d="M1.5 0V6M4.5 0V6" stroke="#000" stroke-opacity=".16"/></pattern>`);
    items.set('folds', `<linearGradient id="${key}-folds" x1="0" x2="1" y1="0" y2=".12">${[0, 0.16, 0.3, 0.46, 0.62, 0.78, 1].map((o, i) => `<stop offset="${o}" stop-color="${i % 2 ? '#fff' : '#000'}" stop-opacity="${i % 2 ? 0.1 : 0.2}"/>`).join('')}</linearGradient>`);
    return `<path d="M0 0H600V720H0Z" fill="url(#${key}-weave)"/><path d="M0 0H600V720H0Z" fill="url(#${key}-folds)"/>`;
  }
  if (finish !== 'battered') return '';
  const rnd = seeded(41);
  const scratches = (count: number, long: number) => {
    let out = '';
    for (let i = 0; i < count; i++) {
      const x = rnd() * W, y = rnd() * H, a = rnd() * Math.PI, len = 14 + rnd() * rnd() * long;
      const dx = Math.cos(a) * len, dy = Math.sin(a) * len;
      out += `M${n(x)} ${n(y)}q${n(dx / 2 + (rnd() - 0.5) * 5)} ${n(dy / 2 + (rnd() - 0.5) * 5)} ${n(dx)} ${n(dy)}`;
    }
    return out;
  };
  let pits = '';
  for (let i = 0; i < 170; i++) pits += `M${n(rnd() * W)} ${n(rnd() * H)}l${n(rnd() * 4)} ${n(rnd() * 3)}`;
  const noise = (id: string, freq: string, seed: number, alpha: string) => items.set(id, `<filter id="${key}-${id}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="4" seed="${seed}"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${alpha}"/></filter>`);
  noise('stain', '.009 .013', 7, '.85 0 0 0 -.38');
  noise('grain', '.55 .7', 3, '1.1 0 0 0 -.42');
  items.set('rim', `<radialGradient id="${key}-rim" cx=".44" cy=".34" r=".78"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></radialGradient>`);
  const all = 'd="M0 0H600V720H0Z"';
  return `<path ${all} filter="url(#${key}-stain)"/><path ${all} filter="url(#${key}-grain)" opacity=".34"/><g fill="none" stroke-linecap="round"><path d="${scratches(190, 330)}" stroke="#000" stroke-opacity=".3" stroke-width=".9"/><path d="${scratches(120, 300)}" stroke="#fff" stroke-opacity=".17" stroke-width=".8"/><path d="${pits}" stroke="#000" stroke-opacity=".45" stroke-width="1.8"/></g><path ${all} fill="url(#${key}-rim)"/><path d="${d}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="12"/>`;
}

const ROOM_ABOVE = 176;
const ROOM_MOTTO = 118;

/** The picture. `design: false` leaves the design out (for a thumbnail). */
export function renderArms(arms: Arms, lookup: Lookup, opts: { design?: boolean; key?: string } = {}): string {
  const defs: Defs = { key: opts.key ?? 'a', palette: PALETTES.find((p) => p.id === arms.palette) ?? PALETTES[0], items: new Map() };
  const s = SHAPES.find((x) => x.id === arms.shape) ?? SHAPES[0];
  const l = layoutOf(arms);
  const { key } = defs;
  // The field is cut where the design's middle is, except that a border doesn't move it.
  const cy = arms.marks.some((m) => m.kind === 'band' && (m.band === 'chief' || m.band === 'base')) ? l.cy : s.cy;
  const field = fieldSvg(arms.field, cy, defs);
  let marks = '';
  // "Over everything" is drawn last, whatever its place in the list.
  const order = [...arms.marks.filter((m) => m.kind === 'band' || m.place !== 'over'), ...arms.marks.filter((m) => m.kind === 'charge' && m.place === 'over')];
  for (const m of order) {
    if (m.kind === 'band') marks += bandSvg(m, l, arms, lookup, defs);
    else {
      const d = lookup(m.charge);
      const spots = chargeSpots(m, arms, l);
      const swap = m.paints[0] === 'counter' && d && arms.field.paints.length > 1;
      if (swap) {
        // The field again with its first two colours the other way round, showing only through the charge.
        const id = `${key}-c${defs.items.size}`;
        const flat = (how: 'mask' | 'ink') => spots.map((p) => drawingSvg(d, undefined, [], p.x, p.y, p.size, p.turn ?? 0, m.flip, defs, how)).join('');
        const [a, b, ...rest] = arms.field.paints;
        defs.items.set(id, `<mask id="${id}">${flat('mask')}</mask>`);
        marks += `${flat('ink')}<g mask="url(#${id})">${fieldSvg(arms.field, cy, defs, [b, a, ...rest])}</g>`;
      } else marks += spots.map((p) => drawingSvg(d, m.charge === 'own' ? m.art : undefined, m.paints, p.x, p.y, p.size, p.turn ?? 0, m.flip, defs)).join('');
    }
  }
  const strewn = arms.field.strewn ? strewnSvg(arms.field.strewn, lookup, defs) : '';
  const finish = finishSvg(arms.finish, s.d, defs);
  const above = arms.above ? drawingSvg(lookup(arms.above.charge), undefined, arms.above.paints, CX, -84, 176, 0, false, defs) : '';
  const motto = arms.motto?.trim() ? mottoSvg(arms.motto.trim(), defs) : '';
  const y0 = -10 - (above ? ROOM_ABOVE : 0);
  const h = H + 20 + (above ? ROOM_ABOVE : 0) + (motto ? ROOM_MOTTO : 0);
  const clip = `<clipPath id="${key}-shield"><path d="${s.d}"/></clipPath>`;
  const words = blazon(arms, lookup);
  const about = opts.design === false ? '' : `<title>${escapeHtml(words)}</title><desc>${escapeHtml(creditsOf(arms, lookup) || 'Made with Worldforge.')}</desc><metadata id="worldforge-arms">${escapeHtml(JSON.stringify(arms))}</metadata>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" ${MARK} viewBox="-10 ${y0} 620 ${h}" width="620" height="${h}">${about}<defs>${clip}${[...defs.items.values()].join('')}</defs>${above}<g clip-path="url(#${key}-shield)">${field}${strewn}${marks}${finish}</g><path d="${s.d}" fill="none" stroke="${defs.palette.line}" stroke-width="7" stroke-linejoin="round"/>${motto}</svg>`;
}

function mottoSvg(text: string, defs: Defs): string {
  const line = defs.palette.line;
  const size = Math.min(34, 860 / Math.max(10, text.length));
  const scroll = defs.palette.id === 'worn' ? '#d8cba8' : '#f4ead0';
  return `<g stroke="${line}" stroke-width="4" stroke-linejoin="round"><path fill="#a8976c" d="M96 752L20 736L44 772L14 806L96 806ZM504 752L580 736L556 772L586 806L504 806Z"/><path fill="${scroll}" d="M66 762Q300 716 534 762L534 822Q300 776 66 822Z"/></g><path id="${defs.key}-motto" d="M76 ${n(806 - (34 - size) / 2.6)}Q300 ${n(760 - (34 - size) / 2.6)} 524 ${n(806 - (34 - size) / 2.6)}" fill="none"/><text font-family="'EB Garamond',Garamond,Georgia,serif" font-size="${n(size)}" fill="${line}" text-anchor="middle"><textPath href="#${defs.key}-motto" startOffset="50%">${escapeHtml(text)}</textPath></text>`;
}

// ---------------------------------------------------------------------------
// In words
// ---------------------------------------------------------------------------

const NUMBER = ['no', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const an = (word: string) => (/^[aeiou]/i.test(word) ? 'an' : 'a');
export function paintName(p: Paint, plain = false): string {
  if (p === 'counter') return plain ? 'Swapped with the field' : 'counterchanged';
  const known = TINCTURE.get(p), pat = known ? null : patternOf(p);
  if (!pat) return known?.[plain ? 'name' : 'blazon'] ?? (plain ? 'Your own colour' : 'proper');
  const [a, b] = [pat.base, pat.mark].map((c) => paintName(c, plain));
  const { name, words } = PATTERN.get(pat.pattern)!;
  return plain ? `${name}, ${a.toLowerCase()} and ${b.toLowerCase()}` : words.replace(/\b[AB]\b/g, (m) => (m === 'A' ? a : b));
}
/** With a comma before the last when one has an "and" of its own. */
const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')}${items.some((i) => / and /.test(i)) ? ',' : ''} and ${items[items.length - 1]}`);
const lineWord = (l: LineId) => (l === 'straight' ? '' : ` ${l}`);

function chargeWords(c: { charge: string; paints: Paint[]; count: number }, lookup: Lookup): string {
  const d = lookup(c.charge);
  if (!d) return c.charge === 'own' ? 'a device proper' : '';
  const [first, ...rest] = d.parts.map((_, i) => paintName(paintAt(c.paints, i)));
  // Parts in the charge's own colour go without saying.
  const more = rest.flatMap((m, i) => (m === first ? [] : [`${d.parts[i + 1].toLowerCase()} ${m}`]));
  const detail = more.length ? `, ${more.join(', ')}` : '';
  return `${c.count === 1 ? an(d.name) : NUMBER[c.count] ?? c.count} ${c.count === 1 ? d.name : d.many} ${first}${detail}`;
}

/** The arms as a herald would write them. */
export function blazon(arms: Arms, lookup: Lookup): string {
  const { field } = arms;
  const cut = CUT.get(field.cut) ?? CUTS[0];
  const names = Array.from({ length: cut.paints }, (_, i) => paintName(paintAt(field.paints, i)));
  const pieces = cut.count ? ` of ${NUMBER[field.count] ?? field.count}` : '';
  let words = cut.id === 'plain' ? names[0] : `${cut.blazon}${cut.lines ? lineWord(field.line) : ''}${cut.id === 'chequy' || cut.id === 'lozengy' ? '' : pieces} ${list(names)}`;
  if (field.strewn) { const d = lookup(field.strewn.charge); if (d) words += `, strewn with ${d.many} ${paintName(paintAt(field.strewn.paints, 0))}`; }
  const middle = arms.marks.find((m): m is Band => m.kind === 'band' && LEVEL.has(m.band));
  const between = middle ? arms.marks.filter((m): m is Charge => m.kind === 'charge' && m.place === 'field' && m.way === 'auto') : [];
  for (const m of arms.marks) {
    if (m.kind === 'charge') {
      if (between.includes(m)) continue;
      const place = PLACE.get(m.place)?.blazon, way = m.count > 1 ? WAYS.find((w) => w.id === m.way)?.blazon : '';
      const what = chargeWords(m, lookup);
      if (what) words += `, ${[place, what].filter(Boolean).join(' ')}${way ? ` ${way}` : ''}`;
      continue;
    }
    const b = BAND.get(m.band);
    if (!b) continue;
    const name = m.count > 1 && b.many ? `${NUMBER[m.count]} ${b.many}` : b.id === 'flaunches' ? 'flaunches' : `${an(b.blazon)} ${b.blazon}`;
    const own = `${name}${b.lines ? lineWord(m.line) : ''} ${paintName(m.paint)}`;
    const on = m.on && b.holds ? chargeWords(m.on, lookup) : '';
    words += on ? `, on ${own} ${on}` : `, ${own}`;
    if (m === middle && between.length) words += ` between ${list(between.map((c) => chargeWords(c, lookup)).filter(Boolean))}`;
  }
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}

/** Everything a design draws that someone else made. */
export function creditsOf(arms: Arms, lookup: Lookup): string {
  const ids = [arms.field.strewn?.charge, arms.above?.charge, ...arms.marks.flatMap((m) => (m.kind === 'charge' ? [m.charge] : [m.on?.charge]))];
  const used = [...new Set(ids)].map((id) => (id ? lookup(id) : undefined)).filter((d): d is Drawing => !!d);
  const icons = people(used), others = used.flatMap((d) => (d.credit ? [creditOf(d)] : []));
  const alike = [...new Set(used.map((d) => d.credit?.licence ?? '').filter((l) => /-SA/.test(l)))].sort().pop();
  return [...others, icons, alike && `If you share this picture, share it under ${alike} too.`].filter(Boolean).join(' ');
}

/** The deed a licence is read at. */
const deed = (l: string) => { const m = /^CC (BY(?:-SA)?) (\d\.\d)$/.exec(l); return m ? `${l} (creativecommons.org/licenses/${m[1].toLowerCase()}/${m[2]})` : l; };
function creditOf({ name, credit: c }: Drawing): string {
  const after = c!.after || c!.afterBy || c!.afterUrl;
  const from = after ? `, after ${[c!.after && `“${c!.after}”`, c!.afterBy && `by ${c!.afterBy}`].filter(Boolean).join(' ') || 'a drawing'}${c!.afterUrl ? ` (${c!.afterUrl.replace(/^https?:\/\//, '')})` : ''}${c!.afterLicence ? `, ${c!.afterLicence}` : ''}` : '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} by ${c!.by}, ${deed(c!.licence)}, ${c!.url.replace(/^https?:\/\//, '')}${from}; recoloured and simplified.`;
}

/** The plain drawings, by who drew them. */
function people(all: Drawing[]): string {
  const used = all.filter((d) => d.by);
  if (!used.length) return '';
  const people = new Map<string, string[]>();
  for (const d of used) people.set(d.by!, [...(people.get(d.by!) ?? []), d.name]);
  return `${[...people].map(([by, names]) => `${names.join(', ')} by ${artist(by)}`).join('; ')}. From game-icons.net, CC BY 3.0 (creativecommons.org/licenses/by/3.0), recoloured.`;
}
const artist = (by: string) => by.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** Said when it would be hard to make out from across a field. */
export function hardToSee(arms: Arms, lookup: Lookup): string | null {
  const kind = (p: Paint | undefined) => { const k = p ? TINCTURE.get(p)?.kind : undefined; return k === 'metal' || k === 'colour' ? k : null; };
  const { cut, paints } = arms.field;
  const under = (m: Mark): Paint | undefined => {
    if (cut === 'plain') return paints[0];
    if (m.kind === 'band') return undefined;
    if (cut === 'pale') return m.place === 'left' ? paints[0] : m.place === 'right' ? paints[1] : undefined;
    if (cut === 'fess') return m.place === 'top' ? paints[0] : m.place === 'bottom' ? paints[1] : undefined;
    return undefined;
  };
  for (const m of arms.marks) {
    const own = m.kind === 'band' ? m.paint : m.charge === 'own' ? undefined : m.paints[0];
    const ground = under(m);
    const a = kind(own), b = kind(ground);
    if (a && a === b && own !== undefined) {
      const what = m.kind === 'band' ? BAND.get(m.band)?.name.toLowerCase() : lookup(m.charge)?.name;
      return own === ground
        ? `The ${what} is the same colour as what’s behind it.`
        : `${paintName(own, true)} on ${paintName(ground!, true).toLowerCase()} (the ${what}) is hard to make out from far away. Heralds put gold or silver next to a colour.`;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Reading one back, and making one up
// ---------------------------------------------------------------------------

/** On the picture's first tag, so one of these can be told from any other SVG. */
export const MARK = 'data-made-with="worldforge-arms"';
export const isArms = (svg: string) => svg.slice(0, 400).includes(MARK);

const num = (v: unknown, low: number, high: number, usual: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(low, Math.min(high, v)) : usual);
const oneOf = (v: unknown, ids: { id: string }[], usual: string) => (typeof v === 'string' && ids.some((x) => x.id === v) ? v : usual);
const paint = (v: unknown): Paint => (typeof v === 'string' && (TINCTURE.has(v) || v === 'counter' || /^#[0-9a-f]{6}$/i.test(v) || patternOf(v)) ? v : 'argent');
const paintsOf = (v: unknown): Paint[] => (Array.isArray(v) && v.length ? v.slice(0, 4).map(paint) : ['argent']);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** The design inside a picture made here; null for any other. */
export function readArms(svg: string): Arms | null {
  const m = /<metadata id="worldforge-arms">([\s\S]*?)<\/metadata>/.exec(svg);
  if (!m) return null;
  try {
    return makeArms(JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')));
  } catch {
    return null;
  }
}

/** A design from anywhere, with anything unexpected in it put right; null when it isn't one. */
export function makeArms(raw: any): Arms | null {
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return null;
  const field = raw.field ?? {};
  const cut = CUT.get(field.cut) ?? CUTS[0];
  const seen = new Set<string>();
  const idOf = (v: unknown) => { let id = text(v, 40); if (!id || seen.has(id)) id = markId(); seen.add(id); return id; };
  const on = (v: any): { charge: string; paints: Paint[] } | undefined => (v && typeof v.charge === 'string' ? { charge: text(v.charge, 60), paints: paintsOf(v.paints) } : undefined);
  const marks = (Array.isArray(raw.marks) ? raw.marks : []).slice(0, 40).flatMap((x: any): Mark[] => {
    if (x?.kind === 'band' && BAND.has(x.band)) {
      const top = on(x.on);
      return [{ kind: 'band', id: idOf(x.id), band: x.band, paint: paint(x.paint), line: oneOf(x.line, LINES, 'straight') as LineId, size: num(x.size, 0.4, 1.8, 1), count: Math.round(num(x.count, 1, 5, 1)), ...(top ? { on: { ...top, count: Math.round(num(x.on.count, 1, 12, 1)) } } : {}) }];
    }
    if (x?.kind === 'charge' && typeof x.charge === 'string') {
      const art = typeof x.art === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(x.art) ? x.art : undefined;
      return [{ kind: 'charge', id: idOf(x.id), charge: text(x.charge, 60), paints: paintsOf(x.paints), count: Math.round(num(x.count, 1, 12, 1)), way: oneOf(x.way, WAYS, 'auto'), place: oneOf(x.place, PLACES, 'field'), size: num(x.size, 0.1, 3, 1), x: num(x.x, -60, 60, 0), y: num(x.y, -70, 70, 0), turn: num(x.turn, -180, 180, 0), flip: x.flip === true, ...(art ? { art } : {}) }];
    }
    return [];
  });
  const strewn = on(field.strewn), above = on(raw.above), motto = text(raw.motto, 120);
  return {
    v: 1,
    shape: oneOf(raw.shape, SHAPES, 'heater'),
    palette: oneOf(raw.palette, PALETTES, 'worn'),
    finish: oneOf(raw.finish, [...FINISHES], 'smooth'),
    field: { cut: cut.id, paints: paintsOf(field.paints), line: oneOf(field.line, LINES, 'straight') as LineId, count: cut.count ? (cut.count.includes(field.count) ? field.count : cut.count[0]) : 6, ...(strewn ? { strewn } : {}) },
    marks,
    ...(above ? { above } : {}),
    ...(motto ? { motto } : {}),
  };
}

/** Arms that keep the heralds' rule: metal on colour, or colour on metal. Keeps the shield's shape and look. */
export function surprise(from: Arms, charges: Drawing[], random: () => number = Math.random): Arms {
  const pick = <T>(l: readonly T[]): T => l[Math.floor(random() * l.length)];
  const metals = ['or', 'argent'], colours = ['gules', 'azure', 'vert', 'sable', 'purpure', 'gules', 'azure'];
  const [ground, other] = random() < 0.65 ? [colours, metals] : [metals, colours];
  const a = pick(ground), b = pick(other);
  const second = pick(ground.filter((x) => x !== a)) ?? a;
  // Mostly the detailed ones: they make the better shield.
  const rich = charges.filter((d) => d.layers.length > 1);
  const c = pick(rich.length && random() < 0.8 ? rich : charges);
  const plan = random();
  const next: Arms = { ...from, field: { cut: 'plain', paints: [a], line: 'straight', count: 6 }, marks: [] };
  const line = (): LineId => (random() < 0.6 ? 'straight' : pick(LINES).id);
  const charge = (p: Paint, count = 1, place = 'field'): Charge => ({ ...newCharge(c.id, startPaints(c, p), place), count });
  if (plan < 0.3) next.marks = [charge(b)];
  else if (plan < 0.5) next.marks = [{ ...newBand(pick(['fess', 'chevron', 'bend']), b), line: line() }, charge(b, 3)];
  else if (plan < 0.68) next.marks = [{ ...newBand('chief', b), line: line(), on: { charge: 'star', paints: [a], count: 3 } }, charge(b)];
  else if (plan < 0.84) {
    // Both halves of one kind, and the charge of the other, shows on either.
    next.field = { cut: pick(['pale', 'fess', 'bend', 'chevron', 'quarterly']), paints: [a, second], line: 'straight', count: 6 };
    next.marks = [charge(b)];
  } else next.marks = [newBand('bordure', b), charge(b)];
  return next;
}

/** One drawing by itself, for choosing from. */
export function renderDrawing(d: Drawing, paints: Paint[], paletteId = 'worn'): string {
  const defs: Defs = { key: 'd', palette: PALETTES.find((p) => p.id === paletteId) ?? PALETTES[0], items: new Map() };
  const body = drawingSvg(d, undefined, paints, 256, 256, 480, 0, false, defs);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="128" height="128"><defs>${[...defs.items.values()].join('')}</defs>${body}</svg>`;
}

/** The size of the whole picture, in the units the shield is drawn in. */
export function pictureBox(arms: Arms): { x: number; y: number; w: number; h: number } {
  const above = arms.above ? ROOM_ABOVE : 0;
  return { x: -10, y: -10 - above, w: 620, h: H + 20 + above + (arms.motto?.trim() ? ROOM_MOTTO : 0) };
}

/** The charge at a point on the shield, the topmost first. */
export function chargeAt(arms: Arms, x: number, y: number): Charge | null {
  const l = layoutOf(arms);
  const charges = arms.marks.filter((m): m is Charge => m.kind === 'charge');
  const top = [...charges.filter((c) => c.place !== 'over'), ...charges.filter((c) => c.place === 'over')].reverse();
  return top.find((c) => chargeSpots(c, arms, l).some((s) => Math.abs(x - s.x) < s.size * 0.48 && Math.abs(y - s.y) < s.size * 0.48)) ?? null;
}

/** A plain field to start from: a colour of its own for each name. */
export function armsColours(name: string): Arms['field'] {
  const colours = ['azure', 'gules', 'vert', 'sable', 'purpure'];
  const at = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7);
  return { cut: 'plain', paints: [colours[at % colours.length]], line: 'straight', count: 6 };
}
