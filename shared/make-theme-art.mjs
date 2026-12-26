// Draws the theme's own artwork and writes shared/theme-art.css. Run: node shared/make-theme-art.mjs
import fs from 'node:fs';

const STEEL = '#76817f';
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const uri = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' ')).replace(/'/g, '%27').replace(/%20/g, ' ').replace(/%3D/g, '=').replace(/%2F/g, '/').replace(/%3A/g, ':').replace(/%22/g, "'")}")`;

const W = 1600, H = 460;
/** A line of pines: ground that rises and falls, with trees of uneven height on it. */
function ridge(base, sway, tree, gap) {
  const ground = (x) => base + Math.sin(x / 210 + base) * sway + Math.sin(x / 83 + base * 2) * sway * 0.4;
  let d = `M0 ${H}L0 ${ground(0).toFixed(0)}`;
  for (let x = 0; x < W; ) {
    const h = tree * (0.45 + rnd() * 0.75), w = h * (0.26 + rnd() * 0.1), y = ground(x + w / 2);
    // Each pair is how far across the tree and how far up it.
    for (const [across, up] of [[0, 0], [0.2, 0.3], [0.12, 0.3], [0.34, 0.62], [0.28, 0.62], [0.5, 1], [0.72, 0.62], [0.66, 0.62], [0.88, 0.3], [0.8, 0.3], [1, 0]])
      d += `L${(x + w * across).toFixed(0)} ${(y - h * up).toFixed(0)}`;
    x += w + rnd() * gap;
  }
  return `${d}L${W} ${H}Z`;
}

const scene = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice"><defs>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#121517"/><stop offset=".45" stop-color="#232b2f"/><stop offset=".72" stop-color="#4a4544"/><stop offset="1" stop-color="#2a2e30"/></linearGradient>
<radialGradient id="g"><stop offset="0" stop-color="#b8513a" stop-opacity=".75"/><stop offset=".35" stop-color="#8a3a2c" stop-opacity=".28"/><stop offset="1" stop-color="#8a3a2c" stop-opacity="0"/></radialGradient>
<linearGradient id="m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b9699" stop-opacity="0"/><stop offset="1" stop-color="#8b9699" stop-opacity=".22"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#s)"/><circle cx="1180" cy="300" r="300" fill="url(#g)"/><circle cx="1180" cy="300" r="34" fill="#c9654a"/>
<path d="M0 330L160 262 270 300 430 214 560 286 700 240 880 306 1010 262 1130 318 1330 236 1470 292 1600 256V460H0Z" fill="#30393d"/>
<rect y="200" width="${W}" height="150" fill="url(#m)"/><path d="${ridge(356, 12, 62, 5)}" fill="#22292c"/>
<rect y="270" width="${W}" height="130" fill="url(#m)"/><path d="${ridge(402, 14, 104, 8)}" fill="#191e20"/><path d="${ridge(446, 9, 150, 46)}" fill="#121517"/></svg>`;

/** Cloudy noise in one colour; the last row of numbers says how much of it shows. */
const noise = (frequency, alpha, [r, g, b]) => `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420"><filter id="n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="4" seed="4" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} ${alpha}"/></filter><rect width="420" height="420" filter="url(#n)"/></svg>`;

const corner = `<path d="M3 22V12L12 3H22" stroke-width="2.4"/><path d="M9 26V15L15 9H26"/><circle cx="12.6" cy="12.6" r="2.3" fill="${STEEL}" stroke="none"/>`;
const frame = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><g fill="none" stroke="${STEEL}" stroke-linecap="square">${[0, 90, 180, 270].map((a) => `<g transform="rotate(${a} 48 48)">${corner}</g>`).join('')}<path d="M22 3H74M22 93H74M3 22V74M93 22V74" stroke-width="1.4"/></g></svg>`;
const thin = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><path d="M1.5 9L9 1.5H39L46.5 9V39L39 46.5H9L1.5 39Z" fill="none" stroke="${STEEL}" stroke-width="1.5"/></svg>`;
const sword = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 14"><circle cx="11" cy="7" r="3.6" fill="#a63a2c"/><circle cx="11" cy="7" r="4.6" fill="none" stroke="#aeb8b7" stroke-width="1.2"/><path d="M16 5.6H52V8.4H16Z" fill="#6e5a48"/><path d="M52 .5L56 2.4V11.6L52 13.5Z" fill="#aeb8b7"/><path d="M56 4.4H270L296 7L270 9.6H56Z" fill="#aeb8b7"/><path d="M56 6.6H262V7.4H56Z" fill="#59625f"/></svg>`;
const rule = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 12"><path d="M20 6H119M141 6H240" stroke="${STEEL}" stroke-width="1.1"/><path d="M130 1L135 6L130 11L125 6Z" fill="#a63a2c"/></svg>`;

const art = {
  'hero-scene': scene,
  'paper-grain': noise('0.9', '0 0 0 0.16 -0.05', [0.75, 0.8, 0.8]),
  'frame-gold': frame,
  'frame-thin': thin,
  divider: sword,
  'divider-small': rule,
  'wood-grain': noise('0.006 0.22', '0 0 0 0.9 -0.12', [0.07, 0.05, 0.035]),
  'parchment-stain': noise('0.03', '0 0 0 0.55 -0.12', [0.42, 0.3, 0.16]),
};
fs.writeFileSync(
  new URL('./theme-art.css', import.meta.url),
  `/* The theme's drawings, made by shared/make-theme-art.mjs. Change them there and run it again. */\n:root {\n${Object.entries(art).map(([name, svg]) => `  --${name}: ${uri(svg)};\n`).join('')}}\n`,
);
