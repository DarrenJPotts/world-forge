/**
 * The paper a handout is on: its edges, and what has happened to it. It needs nothing else, as the
 * player site also uses it, for the pages that text runs on to (handoutPages.ts).
 */
export type Edges = 'clean' | 'torn' | 'burnt';

export const EFFECTS = [
  { id: 'blood', name: 'Blood' },
  { id: 'ink', name: 'Ink blots' },
  { id: 'water', name: 'Water damage' },
  { id: 'wax', name: 'Candle wax' },
  { id: 'prints', name: 'Fingerprints' },
  { id: 'mould', name: 'Mould' },
  { id: 'crumpled', name: 'Crumpled' },
  { id: 'faded', name: 'Faded ink' },
  { id: 'nail', name: 'Nail' },
] as const;
export type Effect = (typeof EFFECTS)[number]['id'];

/** Paper as it is cut, in pixels at 96 to the inch, rounded down so that a page prints on one sheet. */
export const SIZES = [
  { id: 'a3', name: 'A3', w: 1122, h: 1587, print: 'A3' },
  { id: 'a4', name: 'A4', w: 793, h: 1122, print: 'A4' },
  { id: 'a5', name: 'A5', w: 559, h: 793, print: 'A5' },
  { id: 'a6', name: 'A6', w: 396, h: 559, print: '105mm 148mm' },
  { id: 'us-letter', name: 'US Letter', w: 816, h: 1056, print: 'letter' },
  { id: 'square', name: 'Square', w: 720, h: 720, print: '720px 720px' },
] as const;
export type SizeId = (typeof SIZES)[number]['id'];

export interface Paper {
  /** Tears and stains come from this, so they stay put between redraws. */
  seed: string;
  edges: Edges;
  stains: boolean;
  folds: boolean;
  border: boolean;
  effects: Effect[];
  /** Null grows with its text. */
  size: { w: number; h: number; print: string } | null;
}

/** Repeatable random numbers, so a sheet's tears and stains stay put between redraws. */
function seeded(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How far in the edge runs along each side, from corner to corner: slow waves, smaller ones on them, and a little tooth. */
function edgeDepths(edges: Edges, seed: string): number[][] {
  const rnd = seeded(seed + edges);
  const burnt = edges === 'burnt';
  const waves = (n: number, every: number) => {
    const at = Array.from({ length: Math.ceil(n / every) + 2 }, rnd);
    return (i: number) => {
      const k = Math.floor(i / every);
      const t = i / every - k;
      const s = t * t * (3 - 2 * t);
      return at[k] * (1 - s) + at[k + 1] * s;
    };
  };
  return [120, 150, 120, 150].map((n) => {
    const [slow, mid, small] = [waves(n, 17), waves(n, 5), waves(n, 2)];
    // Bites out of a burnt edge, and a nick or two in a torn one.
    const bites = Array.from({ length: burnt ? 4 : 2 }, () => ({ at: rnd() * n, wide: burnt ? 4 + rnd() * 8 : 1.2 + rnd() * 1.6, deep: burnt ? 6 + rnd() * 20 : rnd() * 9 }));
    return Array.from({ length: n + 1 }, (_, i) => {
      const bite = Math.max(0, ...bites.map((b) => b.deep * Math.max(0, 1 - ((i - b.at) / b.wide) ** 2)));
      return burnt ? 7 + slow(i) * 11 + mid(i) * 5 + small(i) * 2 + rnd() * 1.4 + bite : 4 + slow(i) * 6 + mid(i) * 3 + small(i) * 1.6 + rnd() * 1.1 + bite;
    });
  });
}

/** The points of an edge that runs `by` pixels further in than `depths`, taking every `step`th of them. `long` is how long each side is at least. */
function edgePoints(depths: number[][], long: number[], by: (side: number, i: number) => number, step = 1): string {
  const px = (n: number) => `${Math.round(n * 10) / 10}px`;
  const near = (d: number) => px(d);
  const far = (d: number) => `calc(100% - ${px(d)})`;
  const sides = depths.map((list, side) => {
    const n = list.length - 1;
    const inset = (i: number) => Math.max(0, list[i] + by(side, i));
    // The corners wear round instead of crossing: each side stops where the next one runs.
    const round = Math.max(inset(0), inset(n)) + 3;
    const out: string[] = [];
    for (let i = 0; i <= n; i += step) {
      const across = (i / n) * 100;
      if ((across / 100) * long[side] < round || (1 - across / 100) * long[side] < round) continue;
      const along = `${Math.round((side < 2 ? across : 100 - across) * 100) / 100}%`;
      const d = inset(i);
      out.push(side === 0 ? `${along} ${near(d)}` : side === 1 ? `${far(d)} ${along}` : side === 2 ? `${along} ${far(d)}` : `${near(d)} ${along}`);
    }
    return out;
  });
  return sides.flat().join(',');
}

/** The paper's own outline, what shows past it (the pale core of a tear, or char), and the darkening that follows it inwards. */
function edgeStyles(edges: Edges, seed: string, size: Paper['size']): { sheet: string; under: string; shades: string[] } {
  const depths = edgeDepths(edges, seed);
  // Sheets that grow with their text are 460 pixels wide or more.
  const [w, h] = size ? [size.w, size.h] : [460, 460];
  const long = [w, h, w, h];
  const rnd = seeded(`${seed}core`);
  // A tear leaves more of the core in some places than in others.
  const core = depths.map((list) => {
    let now = rnd() * 3;
    return list.map(() => (now = Math.min(edges === 'burnt' ? 5.5 : 3.6, Math.max(edges === 'burnt' ? 1.5 : 0.2, now + (rnd() - 0.5) * 2.2))));
  });
  const around = (by: number) => {
    const inner = edgePoints(depths, long, () => by, 3);
    const first = inner.slice(0, inner.indexOf(','));
    // The frame between a box outside the sheet and the line inside it.
    return `polygon(evenodd,-40px -40px,calc(100% + 40px) -40px,calc(100% + 40px) calc(100% + 40px),-40px calc(100% + 40px),-40px -40px,${inner},${first},-40px -40px)`;
  };
  return {
    sheet: `polygon(${edgePoints(depths, long, () => 0)})`,
    under: `polygon(${edgePoints(depths, long, (side, i) => -core[side][i])})`,
    shades: (edges === 'burnt' ? [16, 5] : [4]).map(around),
  };
}

/** `count` marks of `least` to `most` pixels wide, strewn over a part of the page: left, right, top and bottom in percent. */
function strewn(seed: string, cls: string, least: number, most: number, count: number, box = [4, 84, 4, 88]): string {
  const rnd = seeded(seed + cls);
  const n = (min: number, max: number) => Math.round(min + rnd() * (max - min));
  return Array.from({ length: count }, (_, i) => {
    // The first is the biggest.
    const width = i ? n(least, (least + most) / 2) : n((least + most) / 2, most);
    return `<i class="ho-spill ${cls}" style="left:${n(box[0], box[1])}%;top:${n(box[2], box[3])}%;width:${width}px;transform:rotate(${n(0, 360)}deg)"></i>`;
  }).join('');
}

/** Marks along the edges of the page, partly off it, so that no words are lost under them; `inward` percent further in. */
function around(seed: string, cls: string, least: number, most: number, count: number, inward: number): string {
  const rnd = seeded(seed + cls);
  const n = (min: number, max: number) => Math.round(min + rnd() * (max - min));
  const [near, far] = [(d: number) => d + inward, (d: number) => d - inward];
  const from = n(0, 3);
  return Array.from({ length: count }, (_, i) => {
    const width = i ? n(least, (least + most) / 2) : n((least + most) / 2, most);
    // The biggest goes to a lower corner, the others to one side after another.
    const [x, y] = i ? [[near(n(1, 5)), n(20, 90)], [far(n(95, 99)), n(12, 90)], [n(10, 90), far(n(96, 99))], [n(10, 90), near(n(1, 4))]][(from + i) % 4] : [rnd() < 0.5 ? near(n(2, 9)) : far(n(91, 98)), far(n(90, 97))];
    return `<i class="ho-spill ${cls}" style="left:${x}%;top:${y}%;width:${width}px;transform:translate(-50%,-50%) rotate(${n(0, 360)}deg)"></i>`;
  }).join('');
}

/** Everything on a page: the paper, the ink, and what was spilt on it afterwards. Pages of one handout are each worn in their own way. */
export function pageHtml(p: Paper, page: number, ink: string): string {
  const seed = page ? `${p.seed} ${page + 1}` : p.seed;
  const edge = p.edges === 'clean' ? null : edgeStyles(p.edges, seed, p.size);
  const has = (e: Effect) => p.effects.includes(e);
  const cover = (e: Effect) => (has(e) ? `<i class="ho-${e}"></i>` : '');
  const under = [
    ...(edge?.shades.map((s) => `<i class="ho-shade"><i style="clip-path:${s}"></i></i>`) ?? []),
    cover('crumpled'),
    has('water') ? strewn(seed, 'ho-water', 320, 620, 2, [-20, 55, -10, 70]) : '',
    cover('mould'),
    p.stains ? strewn(seed, 'ho-ring', 110, 150, 1, [48, 78, 8, 70]) + strewn(seed, 'ho-spot', 14, 100, 5, [2, 92, 2, 94]) : '',
    has('prints') ? strewn(seed, 'ho-prints', 58, 74, 4) : '',
    p.folds ? '<i class="ho-folds"></i>' : '',
  ].join('');
  // What a burnt edge would swallow lies further in, and wax is never cut through.
  const inward = p.edges === 'burnt' ? 4 : 0;
  const soaked = [
    has('ink') ? around(seed, 'ho-ink-blot', 60, 190, 4, inward) : '',
    has('blood') ? around(seed, 'ho-blood', 110, 330, 4, inward) : '',
  ].join('');
  const upon = [has('wax') ? around(seed, 'ho-wax', 44, 110, 5, inward + 4) : '', cover('nail')].join('');
  // Nothing lies past a torn edge.
  const clip = edge ? ` style="clip-path:${edge.sheet}"` : '';
  const over = (cls: string, html: string) => (html ? `<div class="ho-over${cls}"${clip} aria-hidden="true">${html}</div>` : '');
  return `${edge ? `<div class="ho-under" style="clip-path:${edge.under}"></div>` : ''}<div class="ho-paper"${clip}>${under}</div>${p.border ? '<i class="ho-border"></i>' : ''}<div class="ho-ink">${ink}</div>${over(' ho-soaked', soaked)}${over('', upon)}`;
}

/** The paper a handout is cut to. */
export function paperSize(id: SizeId | null, landscape: boolean): Paper['size'] {
  const cut = SIZES.find((s) => s.id === id);
  if (!cut) return null;
  const { w, h, print } = cut;
  return landscape ? { w: h, h: w, print: print.includes(' ') ? print.split(' ').reverse().join(' ') : `${print} landscape` } : { w, h, print };
}
