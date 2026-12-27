/**
 * Charges drawn for Worldforge: the simple shapes of heraldry, and detailed ones in several
 * colours (a tree with its trunk, grapes with their leaf). All in a 512 × 512 box.
 */

/**
 * What a layer is painted with: the charge's first to fourth colour; `dark` and `line` the
 * outline's colour, filled or drawn; `pale` for teeth and eyes; `shade` and `light` darken or
 * lighten what is under them.
 */
export type LayerFill = 'a' | 'b' | 'c' | 'd' | 'pale' | 'dark' | 'line' | 'shade' | 'light';

export interface Layer {
  d: string;
  fill: LayerFill;
  /** Width of its line. */
  w?: number;
  /** What its line is painted with, when that isn't the outline's colour. */
  k?: LayerFill;
  /** Its colour darkened (below 0) or lightened (above 0). */
  s?: number;
  /** How strong a shade or a light is. */
  o?: number;
  /** Where it crosses itself is a hole. */
  e?: number;
}

/** Who made a drawing, where it came from and what it may be used for. */
export interface Credit {
  by: string;
  url: string;
  licence: string;
  /** What they made it from. */
  after?: string;
  afterBy?: string;
  afterUrl?: string;
  afterLicence?: string;
}

export interface Drawing {
  id: string;
  name: string;
  many: string;
  group: string;
  /** Who drew it, for the ones that aren't Worldforge's own. */
  by?: string;
  /** For the ones from heraldicon.org, each with a licence of its own. */
  credit?: Credit;
  /** What each of its colours is for. */
  parts: string[];
  /** The colours it starts with, after the first; `=` for the same as the first. */
  colours?: string[];
  layers: Layer[];
}

const f = (n: number) => String(Math.round(n * 10) / 10);
const P = (x: number, y: number) => `${f(x)} ${f(y)}`;
const circle = (x: number, y: number, r: number) => `M${P(x - r, y)}a${f(r)} ${f(r)} 0 1 1 ${f(r * 2)} 0a${f(r)} ${f(r)} 0 1 1 ${f(-r * 2)} 0Z`;
/** A hole: the same circle the other way round. */
const hole = (x: number, y: number, r: number) => `M${P(x - r, y)}a${f(r)} ${f(r)} 0 1 0 ${f(r * 2)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-r * 2)} 0Z`;
const poly = (pts: [number, number][]) => `M${pts.map(([x, y]) => P(x, y)).join('L')}Z`;
const at = (cx: number, cy: number, r: number, deg: number): [number, number] => [cx + r * Math.sin((deg * Math.PI) / 180), cy - r * Math.cos((deg * Math.PI) / 180)];
const star = (points: number, outer: number, inner: number, cx = 256, cy = 256) => poly(Array.from({ length: points * 2 }, (_, i) => at(cx, cy, i % 2 ? inner : outer, (i * 180) / points)));

/** Numbers that look random and are always the same. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const simple = (id: string, name: string, many: string, d: string): Drawing => ({ id, name, many, group: 'Shapes', parts: ['Colour'], layers: [{ d, fill: 'a' }] });

const crossArms = (arm: (deg: number) => string) => [0, 90, 180, 270].map(arm).join('');

const SHAPES: Drawing[] = [
  simple('star', 'star', 'stars', star(5, 236, 94, 256, 272)),
  simple('star6', 'six-pointed star', 'six-pointed stars', star(6, 230, 118)),
  simple('star8', 'eight-pointed star', 'eight-pointed stars', star(8, 236, 110)),
  simple('roundel', 'roundel', 'roundels', circle(256, 256, 200)),
  simple('annulet', 'annulet', 'annulets', circle(256, 256, 206) + hole(256, 256, 134)),
  simple('crescent', 'crescent', 'crescents', 'M92 110A212 212 0 1 0 420 110A172 172 0 1 1 92 110Z'),
  simple('decrescent', 'waning moon', 'waning moons', 'M402 92A212 212 0 1 0 402 420A172 172 0 1 1 402 92Z'),
  simple('lozenge', 'lozenge', 'lozenges', 'M256 24L424 256L256 488L88 256Z'),
  simple('mascle', 'mascle', 'mascles', 'M256 24L424 256L256 488L88 256ZM256 130L165 256L256 382L347 256Z'),
  simple('billet', 'billet', 'billets', 'M140 44H372V468H140Z'),
  simple('heart', 'heart', 'hearts', 'M256 470C120 366 36 280 36 176C36 98 92 48 154 48C202 48 238 76 256 118C274 76 310 48 358 48C420 48 476 98 476 176C476 280 392 366 256 470Z'),
  simple('cross', 'cross couped', 'crosses couped', 'M196 36H316V196H476V316H316V476H196V316H36V196H196Z'),
  simple('cross-long', 'long cross', 'long crosses', 'M212 20H300V132H410V220H300V492H212V220H102V132H212Z'),
  simple('cross-patty', 'cross patty', 'crosses patty', crossArms((a) => { const [x1, y1] = at(256, 256, 236, a - 32), [x2, y2] = at(256, 256, 236, a + 32), [i1, j1] = at(256, 256, 40, a + 45), [i2, j2] = at(256, 256, 40, a - 45), [c1, d1] = at(256, 256, 120, a + 14), [c2, d2] = at(256, 256, 120, a - 14); return `M${P(x1, y1)}L${P(x2, y2)}Q${P(c1, d1)} ${P(i1, j1)}L256 256L${P(i2, j2)}Q${P(c2, d2)} ${P(x1, y1)}Z`; })),
  simple('cross-botonny', 'cross botonny', 'crosses botonny', `M222 120H290V222H392V290H290V392H222V290H120V222H222Z${[0, 90, 180, 270].map((a) => { const [x, y] = at(256, 256, 172, a), s = at(0, 0, 36, a + 90); return circle(...at(256, 256, 206, a), 34) + circle(x + s[0], y + s[1], 34) + circle(x - s[0], y - s[1], 34); }).join('')}`),
];

// ---------------------------------------------------------------------------
// In several colours
// ---------------------------------------------------------------------------

/** Rows of masonry between two edges, broken up so it looks laid by hand. */
function stones(top: number, bottom: number, left: (y: number) => number, right: (y: number) => number, seed: number, sag = 12, row = 25): string {
  const rnd = seeded(seed);
  let d = '';
  for (let y = top; y < bottom; y += row) {
    const l = left(y), w = right(y) - l;
    // Each course bows a little, as round a tower.
    const bow = (t: number) => y + sag * 4 * t * (1 - t);
    for (let t = 0.02; t < 0.97; ) {
      const len = 0.08 + rnd() * 0.12;
      const end = Math.min(0.98, t + len);
      if (rnd() > 0.22) d += `M${P(l + w * t, bow(t))}L${P(l + w * end, bow(end))}`;
      if (rnd() > 0.3 && y + row < bottom + 4) d += `M${P(l + w * end, bow(end))}v${f(row)}`;
      t = end;
    }
  }
  return d;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));

function tower(): Layer[] {
  const left = (y: number) => (y < 300 ? lerp(142, 136, (y - 188) / 112) : lerp(136, 82, (y - 300) / 90));
  const right = (y: number) => 512 - left(y);
  const gate = 'M186 494V404C188 350 214 318 256 314C298 318 324 350 326 404V494Q256 503 186 494Z';
  const arch = 'M206 496V406C208 364 226 340 256 336C286 340 304 364 306 406V496Q256 501 206 496Z';
  let bars = '';
  for (const x of [222, 239, 256, 273, 290]) bars += `M${x} ${x === 256 ? 340 : Math.abs(x - 256) < 20 ? 345 : 362}V448l-5 0l5 14l5 -14`;
  for (const y of [372, 398, 424]) bars += `M208 ${y}H304`;
  return [
    { d: 'M142 184Q256 206 370 184L376 300Q386 344 428 372L436 476Q256 512 76 476L84 372Q126 344 136 300Z', fill: 'a' },
    { d: 'M330 192L370 184L376 300Q386 344 428 372L436 476Q392 486 350 491L340 372Q330 330 330 300Z', fill: 'shade' },
    { d: 'M136 300Q256 326 376 300M84 372Q126 344 136 300M428 372Q386 344 376 300M84 372Q134 388 184 392M328 392Q378 388 428 372', fill: 'line', w: 5 },
    { d: stones(214, 300, left, right, 3) + stones(326, 372, left, (y) => 200 - (y - 326) * 0.2, 5, 8) + stones(326, 372, (y) => 312 + (y - 326) * 0.2, right, 8, -8) + stones(398, 476, left, () => 186, 11, 6) + stones(398, 476, () => 326, right, 14, 6), fill: 'line', w: 2.5 },
    { d: 'M92 52L146 42L152 82L188 76L186 32L242 28L244 70H268L270 28L326 32L324 76L360 82L366 42L420 52L406 146Q256 178 106 146Z', fill: 'a' },
    { d: 'M106 146Q256 178 406 146L372 186Q256 208 140 186Z', fill: 'a' },
    { d: 'M106 146Q256 178 406 146L372 186Q256 208 140 186Z', fill: 'shade' },
    { d: 'M98 92Q256 122 414 92M103 122Q256 152 409 122M130 98v28M176 106v27M226 111v28M286 111v28M336 106v27M384 98v28M152 82v18M204 76v32M256 72v38M308 76v32M360 82v18', fill: 'line', w: 3 },
    { d: gate, fill: 'a' },
    { d: 'M190 440h14M188 412h17M192 382l17 5M202 354l14 9M220 332l9 13M322 440h-14M324 412h-17M320 382l-17 5M310 354l-14 9M292 332l-9 13M256 315v20', fill: 'line', w: 3.5 },
    { d: arch, fill: 'b' },
    { d: bars, fill: 'a', w: 2 },
    { d: 'M245 226H267V246H290V268H267V304H245V268H222V246H245Z' + circle(256, 224, 13) + circle(220, 257, 13) + circle(292, 257, 13) + circle(256, 306, 13), fill: 'b', w: 7 },
  ];
}

function castle(): Layer[] {
  const top = (x: number, w: number, y: number, h: number) => {
    const m = w / 5;
    return `M${x} ${y}h${f(m)}v${h}h${f(m)}v${-h}h${f(m)}v${h}h${f(m)}v${-h}h${f(m)}`;
  };
  return [
    { d: `${top(196, 120, 40, 22)}V300H196Z`, fill: 'a' },
    { d: `${top(40, 116, 128, 22)}V480H40Z`, fill: 'a' },
    { d: `${top(356, 116, 128, 22)}V480H356Z`, fill: 'a' },
    { d: `${top(140, 232, 252, 24)}V480H140Z`, fill: 'a' },
    { d: 'M286 62h30V250h-30ZM126 150h30V480h-30ZM442 150h30V480h-30Z', fill: 'shade' },
    { d: stones(92, 248, () => 198, () => 314, 21, 0) + stones(178, 480, () => 42, () => 154, 22, 0) + stones(178, 480, () => 358, () => 470, 23, 0) + stones(304, 480, () => 160, () => 196, 24, 0) + stones(304, 480, () => 316, () => 354, 25, 0), fill: 'line', w: 2.5 },
    { d: 'M198 480V390A58 58 0 0 1 314 390V480Z', fill: 'b' },
    { d: 'M220 350V480M238 340V480M256 336V480M274 340V480M292 350V480M200 386H312M200 416H312M200 446H312', fill: 'line', w: 5 },
    { d: 'M246 120h20v56h-20ZM88 214h20v56h-20ZM404 214h20v56h-20ZM88 340h20v56h-20ZM404 340h20v56h-20Z', fill: 'b', w: 4 },
  ];
}

/** An oak leaf's outline from its stalk at (x, y), pointing `deg` from straight up. */
function oakLeaf(x: number, y: number, size: number, deg: number): string {
  const side: [number, number][] = [[0.1, 0.12], [0.24, 0.2], [0.2, 0.32], [0.36, 0.42], [0.28, 0.54], [0.38, 0.68], [0.24, 0.76], [0.2, 0.92], [0, 1]];
  const a = (deg * Math.PI) / 180;
  const pt = (u: number, v: number): [number, number] => [x + size * (u * Math.cos(a) + v * Math.sin(a)), y + size * (u * Math.sin(a) - v * Math.cos(a))];
  const all = [...side.map(([u, v]) => pt(u, v)), ...side.slice(0, -1).reverse().map(([u, v]) => pt(-u, v))];
  // Round the lobes: curves through the middles.
  let d = `M${P(x, y)}`;
  for (let i = 0; i < all.length; i++) {
    const next = all[i + 1] ?? [x, y];
    d += `Q${P(...all[i])} ${P((all[i][0] + next[0]) / 2, (all[i][1] + next[1]) / 2)}`;
  }
  return `${d}Z`;
}

function tree(): Layer[] {
  const rnd = seeded(9);
  const cx = 256, cy = 172;
  const inside: string[] = [], edge: string[] = [], veins: string[] = [];
  const leaf = (r: number, deg: number, size: number, into: string[]) => {
    const t = (deg * Math.PI) / 180;
    const x = cx + r * 214 * Math.sin(t), y = cy - r * 150 * Math.cos(t);
    // Leaves point outwards, a little this way and that.
    const way = (Math.atan2(214 * Math.sin(t), 150 * Math.cos(t)) * 180) / Math.PI + (rnd() - 0.5) * 34;
    into.push(oakLeaf(x, y, size, way));
    const [tx, ty] = at(x, y, size * 0.72, way);
    veins.push(`M${P(x, y)}L${P(tx, ty)}`);
  };
  for (let i = 0; i < 21; i++) leaf(0.72, i * (360 / 21), 86, edge);
  for (let i = 0; i < 15; i++) leaf(0.44, i * 24 + 6, 88, inside);
  for (let i = 0; i < 8; i++) leaf(0.12, i * 45 + 3, 80, inside);
  const body = `M${P(cx - 172, cy)}a172 118 0 1 1 344 0a172 118 0 1 1 -344 0Z`;
  const trunk =
    'M228 420C240 380 240 338 227 306C212 284 184 270 146 268L145 254C180 252 208 258 230 272C228 246 218 224 200 206L212 196C234 214 248 236 254 262C258 238 268 218 286 200L298 211C284 230 278 248 278 272C300 256 332 246 368 246L369 260C332 266 300 282 288 308C276 340 276 382 288 420' +
    'C320 412 366 414 394 440C400 446 404 452 410 452C398 462 382 454 366 446C350 438 334 438 324 442C346 452 356 470 344 494C340 502 330 506 324 502C334 492 332 474 316 464C304 456 290 454 280 456C282 474 276 494 258 508C240 494 234 474 236 456C226 454 212 456 200 464C184 474 182 492 192 502C186 506 176 502 172 494C160 470 170 452 192 442C182 438 166 438 150 446C134 454 118 462 106 452C112 452 116 446 122 440C150 414 196 412 228 420Z';
  return [
    { d: edge.join(''), fill: 'a', w: 4 },
    { d: body, fill: 'a', w: 0 },
    // One at a time, so each leaf's outline shows on the ones below.
    ...inside.map((d): Layer => ({ d, fill: 'a', w: 3 })),
    { d: `M${P(cx - 150, cy + 30)}a150 80 0 0 0 300 0a170 70 0 0 1 -300 0Z`, fill: 'shade' },
    { d: veins.join(''), fill: 'line', w: 2 },
    { d: trunk, fill: 'b' },
    { d: 'M270 278C262 320 262 380 270 430C264 440 262 452 264 470C276 462 280 456 280 456C290 454 304 456 316 464C310 450 298 438 288 420C276 382 276 340 288 308C296 292 320 274 352 264C320 264 296 268 278 278Z', fill: 'shade' },
    { d: 'M244 300C252 340 250 380 244 416M262 330C258 350 258 372 260 392M240 432C232 436 214 438 204 446M276 434C288 438 302 440 312 448M256 440V488', fill: 'line', w: 3 },
  ];
}

function grapes(): Layer[] {
  const rows: [number, number][] = [[4, 214], [5, 258], [4, 302], [4, 346], [3, 390], [2, 432], [1, 470]];
  const berries: [number, number][] = rows.flatMap(([n, y], r) => Array.from({ length: n }, (_, i): [number, number] => [276 + (i - (n - 1) / 2) * 58 + (r === 3 ? 6 : 0), y]));
  return [
    { d: 'M262 176C262 130 278 96 312 58L326 68C298 104 284 136 282 178Z', fill: 'b' },
    { d: 'M296 92C340 82 368 104 366 136C364 158 338 160 336 142C336 132 346 130 350 136', fill: 'line', w: 7 },
    ...berries.map(([x, y]): Layer => ({ d: circle(x, y, 32), fill: 'a', w: 5 })),
    { d: berries.map(([x, y]) => `M${P(x - 20, y + 12)}a24 24 0 0 0 42 -4a32 32 0 0 1 -42 4Z`).join(''), fill: 'shade' },
    { d: berries.map(([x, y]) => `M${P(x - 20, y - 6)}a22 22 0 0 1 18 -15l3 6a18 18 0 0 0 -14 12Z`).join(''), fill: 'light' },
    { d: 'M270 176C244 190 224 184 210 204C196 190 176 196 160 226C152 204 134 196 106 206C116 182 108 166 78 158C104 146 110 128 98 100C126 108 146 100 154 72C172 94 192 96 212 76C214 102 230 112 256 104C250 128 256 150 270 176Z', fill: 'b' },
    { d: 'M266 172C222 150 178 144 104 152M208 148L156 92M212 149L252 114M196 146L164 206M150 146L112 112', fill: 'line', w: 4 },
  ];
}

function openCrown(): Layer[] {
  // Three leaves on a stalk.
  const fleuron = (x: number, y: number, s: number) => `M${P(x - 9 * s, y + 44 * s)}L${P(x - 5 * s, y + 8 * s)}H${P(x + 5 * s, y + 8 * s).replace(/ .*/, '')}L${P(x + 9 * s, y + 44 * s)}Z${oakLeaf(x, y + 8 * s, 72 * s, 0)}${oakLeaf(x + 2 * s, y + 14 * s, 50 * s, 74)}${oakLeaf(x - 2 * s, y + 14 * s, 50 * s, -74)}`;
  const heads: [number, number, number][] = [[48, 196, 0.86], [152, 178, 1], [256, 170, 1.08], [360, 178, 1], [464, 196, 0.86]];
  const pearls: [number, number][] = [[100, 214], [204, 202], [308, 202], [412, 214]];
  return [
    { d: heads.map(([x, y, s]) => fleuron(x, y, s)).join('') + pearls.map(([x, y]) => `M${P(x - 5, y + 44)}V${y + 6}h10V${y + 44}Z${circle(x, y, 13)}`).join(''), fill: 'a', w: 6 },
    // The rim, dipping between one leaf and the next.
    { d: 'M36 236Q74 288 100 252Q124 284 152 218Q180 272 204 240Q230 270 256 212Q282 270 308 240Q332 272 360 218Q388 284 412 252Q438 288 476 236L456 344Q256 384 56 344Z', fill: 'a', w: 6 },
    { d: 'M49 304Q256 344 463 304L456 344Q256 384 56 344Z', fill: 'shade' },
    { d: 'M49 304Q256 344 463 304M54 334Q256 374 458 334', fill: 'line', w: 4 },
    { d: [[104, 327], [180, 338], [256, 342], [332, 338], [408, 327]].map(([x, y], i) => (i % 2 ? circle(x, y, 10) : `M${x - 15} ${y}L${x} ${y - 12}L${x + 15} ${y}L${x} ${y + 12}Z`)).join(''), fill: 'b', w: 3 },
  ];
}

function heraldicRose(): Layer[] {
  const petal = (r: number, w: number, deg: number, inner = 30) => {
    const p = (rr: number, dd: number) => P(...at(256, 256, rr, deg + dd));
    return `M${p(inner, 0)}C${p(r * 0.5, -w * 1.1)} ${p(r * 0.98, -w * 1.15)} ${p(r, -w * 0.42)}Q${p(r * 0.9, 0)} ${p(r, w * 0.42)}C${p(r * 0.98, w * 1.15)} ${p(r * 0.5, w * 1.1)} ${p(inner, 0)}Z`;
  };
  const turn = [0, 72, 144, 216, 288];
  return [
    { d: turn.map((a) => { const [x, y] = at(256, 256, 240, a + 36), [l, m] = at(256, 256, 150, a + 20), [n, o] = at(256, 256, 150, a + 52); return `M${P(l, m)}L${P(x, y)}L${P(n, o)}Z`; }).join(''), fill: 'c' },
    ...turn.map((a): Layer => ({ d: petal(222, 36, a), fill: 'a' })),
    ...turn.map((a): Layer => ({ d: petal(132, 36, a + 36), fill: 'a', w: 5 })),
    { d: turn.map((a) => petal(118, 22, a + 36, 40)).join(''), fill: 'shade' },
    { d: circle(256, 256, 46), fill: 'b' },
    { d: [0, 60, 120, 180, 240, 300].map((a) => circle(...at(256, 256, 24, a), 6)).join('') + circle(256, 256, 6), fill: 'dark', w: 0 },
  ];
}

const sword = (): Layer[] => [
  { d: 'M256 12L280 56L276 356H236L232 56Z', fill: 'a' },
  { d: 'M256 12L280 56L276 356H256Z', fill: 'shade' },
  { d: 'M256 60V320', fill: 'line', w: 4 },
  { d: 'M150 350Q256 372 362 350Q378 346 382 362Q384 380 366 382Q256 392 146 382Q128 380 130 362Q134 346 150 350ZM240 386H272L268 460H244Z' + circle(256, 480, 26), fill: 'b' },
  { d: 'M241 402L271 412M242 420L270 430M243 438L269 448', fill: 'line', w: 4 },
];

const shield = (): Layer[] => [
  { d: 'M66 40H446V230C446 350 360 440 256 486C152 440 66 350 66 230Z', fill: 'b' },
  { d: 'M100 74H412V230C412 326 344 402 256 444C168 402 100 326 100 230Z', fill: 'a' },
];

function sunInSplendour(): Layer[] {
  let rays = '';
  for (let i = 0; i < 16; i++) {
    const a = i * 22.5;
    const p = (r: number, d: number) => P(...at(256, 256, r, a + d));
    rays += i % 2 ? `M${p(110, -9)}C${p(160, -14)} ${p(180, 8)} ${p(232, 0)}C${p(190, 16)} ${p(150, 0)} ${p(110, 9)}Z` : `M${p(110, -9)}L${p(246, 0)}L${p(110, 9)}Z`;
  }
  return [
    { d: rays, fill: 'a' },
    { d: circle(256, 256, 116), fill: 'a' },
    { d: 'M206 226Q222 212 240 226Q222 236 206 226ZM272 226Q290 212 306 226Q290 236 272 226Z', fill: 'b', w: 3 },
    { d: 'M200 206Q222 190 242 206M270 206Q290 190 312 206M258 228Q250 262 244 276Q254 286 268 278M218 306Q256 332 294 306M226 314Q256 306 286 314', fill: 'line', w: 6 },
  ];
}

const DETAILED: Drawing[] = [
  { id: 'fine-tower', name: 'tower', many: 'towers', parts: ['Stone', 'Gate and window'], colours: ['sable'], layers: tower() },
  { id: 'fine-castle', name: 'castle', many: 'castles', parts: ['Stone', 'Gate and windows'], colours: ['sable'], layers: castle() },
  { id: 'fine-tree', name: 'uprooted tree', many: 'uprooted trees', parts: ['Leaves', 'Trunk and roots'], colours: ['wood'], layers: tree() },
  { id: 'fine-grapes', name: 'bunch of grapes', many: 'bunches of grapes', parts: ['Grapes', 'Leaf and stalk'], colours: ['vert'], layers: grapes() },
  { id: 'fine-crown', name: 'open crown', many: 'open crowns', parts: ['Crown', 'Jewels'], colours: ['argent'], layers: openCrown() },
  { id: 'fine-rose', name: 'heraldic rose', many: 'heraldic roses', parts: ['Petals', 'Centre', 'Barbs'], colours: ['or', 'vert'], layers: heraldicRose() },
  { id: 'fine-sword', name: 'sword erect', many: 'swords erect', parts: ['Blade', 'Hilt'], colours: ['or'], layers: sword() },
  { id: 'fine-shield', name: 'escutcheon', many: 'escutcheons', parts: ['Inside', 'Rim'], colours: ['sable'], layers: shield() },
  { id: 'fine-sun', name: 'sun with a face', many: 'suns with faces', parts: ['Sun', 'Eyes'], colours: ['sable'], layers: sunInSplendour() },
].map((d) => ({ ...d, group: 'Detailed' }));

export const DRAWN: Drawing[] = [...DETAILED, ...SHAPES];

let borrowed: Promise<Drawing[]> | null = null;
/** The drawings other people made: from heraldicon.org, then game-icons.net. Large, so only read when needed. */
export const loadBorrowed = (): Promise<Drawing[]> =>
  (borrowed ??= Promise.all([import('./armsHeraldicon.json'), import('./armsIcons.json')]).then(
    ([h, i]) => [...(h.default as Drawing[]), ...i.default.map(fromIcon)],
    (e) => ((borrowed = null), Promise.reject(e)),
  ));

/** The drawings from game-icons.net (armsIcons.json) in the same form. */
export const fromIcon = (i: { id: string; name: string; many: string; group: string; by: string; d: string }): Drawing => ({ id: i.id, name: i.name, many: i.many, group: i.group, by: i.by, parts: ['Colour'], layers: [{ d: i.d, fill: 'a' }] });
