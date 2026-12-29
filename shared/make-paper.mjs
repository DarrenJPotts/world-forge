// Draws the paper that handouts and the quest board are made of, and writes shared/paper.css. Run: node shared/make-paper.mjs
// Everything is worked out by the browser from a few numbers, so it stays sharp at any size and in saved pictures.
import fs from 'node:fs';

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const uri = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' ')).replace(/'/g, '%27').replace(/%20/g, ' ').replace(/%3D/g, '=').replace(/%2F/g, '/').replace(/%3A/g, ':').replace(/%2C/g, ',').replace(/%22/g, "'")}")`;
const tile = (size, filter, inside = `<rect width="100%" height="100%" filter="url(#f)"/>`) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><filter id="f" x="-20" y="-20" width="${size + 40}" height="${size + 40}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">${filter}</filter>${inside}</svg>`;

/** Noise that meets itself at the tile's edges. It is repeated past them, so that what is worked out from it has no seam. */
const noise = (size, name, frequency, octaves, s) =>
  `<feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="${octaves}" seed="${s}" stitchTiles="stitch" x="0" y="0" width="${size}" height="${size}"/><feTile result="${name}"/>`;
/** One channel of the noise as how high the paper stands, smoothed, with light falling across it from the upper left. */
const lit = (from, name, smooth, scale) =>
  `<feColorMatrix in="${from}" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0"/><feGaussianBlur stdDeviation="${smooth}"/><feDiffuseLighting surfaceScale="${scale}" diffuseConstant="1.13" lighting-color="#fff" result="${name}"><feDistantLight azimuth="235" elevation="60"/></feDiffuseLighting>`;

// The surface: slow cockling, small dents, and the tooth of the pulp. What lies in shadow is brown, not grey.
const relief = tile(
  640,
  noise(640, 'a', '.0065 .008', 2, 3) + lit('a', 'A', 5, 13) +
    noise(640, 'b', '.03 .038', 3, 8) + lit('b', 'B', 1.6, 2.2) +
    noise(640, 'c', '.5 .62', 3, 5) + lit('c', 'C', 0.35, 0.42) +
    `<feBlend in="A" in2="B" mode="multiply" result="AB"/><feBlend in="AB" in2="C" mode="multiply"/>
<feColorMatrix values=".66 0 0 0 .39 0 .78 0 0 .265 0 0 .95 0 .09 0 0 0 0 1"/>`,
);

// Age: broad, faint yellowing, and foxing, the small rusty specks that come in clusters.
const age = tile(
  900,
  noise(900, 'a', '.0045 .006', 4, 21) + `<feColorMatrix in="a" values="0 0 0 0 .55 0 0 0 0 .36 0 0 0 0 .14 .55 0 0 0 -.2" result="tone"/>` +
    noise(900, 'b', '.055', 2, 34) + `<feColorMatrix in="b" values="0 0 0 0 .45 0 0 0 0 .25 0 0 0 0 .09 0 9 0 0 -6.6" result="specks"/>` +
    noise(900, 'c', '.007', 2, 13) + `<feColorMatrix in="c" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 5 0 -2.3" result="where"/>` +
    `<feComposite in="specks" in2="where" operator="in" result="s"/><feGaussianBlur in="s" stdDeviation=".7" result="t"/><feColorMatrix in="t" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 .4 0" result="foxing"/>
<feMerge><feMergeNode in="tone"/><feMergeNode in="foxing"/></feMerge>`,
);

// Fibres in the pulp: short curled hairs, some dark and some pale. One that crosses the tile's edge comes in on the other side.
const F = 520;
const hairs = (count, colour, alpha, width) => {
  let d = '';
  for (let i = 0; i < count; i++) {
    const x = rnd() * F, y = rnd() * F, a = rnd() * 6.283, l = 5 + rnd() * 17, bend = (rnd() - 0.5) * l * 0.9;
    const dx = Math.cos(a) * l, dy = Math.sin(a) * l;
    const at = (n) => +n.toFixed(1);
    for (const ox of x < 24 ? [0, F] : x > F - 24 ? [0, -F] : [0])
      for (const oy of y < 24 ? [0, F] : y > F - 24 ? [0, -F] : [0]) d += `M${at(x + ox)} ${at(y + oy)}q${at(dx / 2 - Math.sin(a) * bend)} ${at(dy / 2 + Math.cos(a) * bend)} ${at(dx)} ${at(dy)}`;
  }
  return `<path d="${d}" stroke="${colour}" stroke-opacity="${alpha}" stroke-width="${width}"/>`;
};
const fibres = `<svg xmlns="http://www.w3.org/2000/svg" width="${F}" height="${F}"><g fill="none" stroke-linecap="round">${hairs(70, '#5b3a18', 0.2, 0.6)}${hairs(16, '#4a2c10', 0.34, 0.7)}${hairs(80, '#fffbea', 0.42, 0.8)}</g></svg>`;

/** Shapes with the wandering edge of something spilt. */
const spilt = (size, s, wobble, blur, inside) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><filter id="f" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".018" numOctaves="4" seed="${s}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="${wobble}" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="${blur}" result="b"/><feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="3" seed="${s + 4}"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 3.2 0 0 -.75"/><feComposite in="b" operator="in"/></filter><g filter="url(#f)">${inside}</g></svg>`;
const ring = spilt(300, 6, 9, 0.7, `<g fill="none" stroke="#5e3610"><circle cx="150" cy="150" r="121" stroke-width="13" stroke-opacity=".2"/><circle cx="150" cy="150" r="127" stroke-width="3" stroke-opacity=".62"/><circle cx="150" cy="150" r="115" stroke-width="1.6" stroke-opacity=".34"/></g><circle cx="150" cy="150" r="114" fill="#5e3610" fill-opacity=".05"/>`);
const spot = spilt(200, 15, 46, 0.6, `<circle cx="100" cy="100" r="72" fill="#5e3610" fill-opacity=".15"/><circle cx="100" cy="100" r="72" fill="none" stroke="#5e3610" stroke-width="2.6" stroke-opacity=".5"/>`);

// Water dries with a dark tide line at its edge, and a fainter one where it stood before.
const water = spilt(600, 41, 120, 1.1, `<g fill="#6b4a1c"><circle cx="300" cy="300" r="205" fill-opacity=".1"/><circle cx="310" cy="290" r="150" fill-opacity=".07"/></g><g fill="none" stroke="#5e3a10"><circle cx="300" cy="300" r="205" stroke-width="5" stroke-opacity=".5"/><circle cx="300" cy="300" r="198" stroke-width="16" stroke-opacity=".12"/><circle cx="310" cy="290" r="150" stroke-width="3" stroke-opacity=".26"/></g>`);

/** A drop that hit the page: a blob, with what flew off it lying further out the smaller it is. */
const splash = (r, drops, lean) => {
  let d = `<circle cx="200" cy="200" r="${r}"/>`;
  for (let i = 0; i < drops; i++) {
    const a = rnd() * 6.283, far = r * 1.02 + rnd() ** 1.7 * (185 - r), size = Math.max(1.2, (rnd() ** 2 * 13 + 2) * (1.25 - far / 200));
    const [x, y] = [200 + Math.cos(a) * far, 200 + Math.sin(a) * far].map((n) => +n.toFixed(1));
    d += `<ellipse cx="${x}" cy="${y}" rx="${(size * (1 + rnd() * lean)).toFixed(1)}" ry="${size.toFixed(1)}" transform="rotate(${Math.round((a * 180) / Math.PI)} ${x} ${y})"/>`;
    // Some leave a trail on the way out.
    if (rnd() < 0.16) d += `<path d="M200 200L${x} ${y}" stroke-width="${(size * 0.8).toFixed(1)}"/>`;
  }
  return d;
};
/** Something soaked in: dark where it pooled at the rim, thinner in the middle. */
const soaked = (s, wobble, rim, middle, thin, inside) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><filter id="f" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".022" numOctaves="3" seed="${s}" result="n"/><feDisplacementMap in="SourceAlpha" in2="n" scale="${wobble}" xChannelSelector="R" yChannelSelector="G"/><feGaussianBlur stdDeviation=".8"/><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 3 -1" result="d"/><feMorphology in="d" operator="erode" radius="3"/><feGaussianBlur stdDeviation="5" result="in"/><feFlood flood-color="${rim}"/><feComposite in2="d" operator="in" result="whole"/><feFlood flood-color="${middle}" flood-opacity="${thin}"/><feComposite in2="in" operator="in" result="pool"/><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="3" seed="${s + 2}"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.4 0 0 .25"/><feComposite in="pool" operator="in" result="patchy"/><feMerge result="all"><feMergeNode in="whole"/><feMergeNode in="patchy"/></feMerge><feComposite in="all" in2="d" operator="in"/></filter><g filter="url(#f)" stroke="#000" stroke-width="0" stroke-linecap="round">${inside}</g></svg>`;
const blood = soaked(23, 34, '#4d0705', '#94201a', 0.8, splash(62, 46, 1.1));
const ink = soaked(37, 22, '#16130f', '#2c2723', 0.55, splash(74, 22, 0.4));

// A drop of candle wax: thick, smooth and shiny, with light from the upper left.
const wax = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><filter id="f" x="-10%" y="-10%" width="130%" height="130%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".014" numOctaves="2" seed="9" result="n"/><feDisplacementMap in="SourceAlpha" in2="n" scale="34" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="7" result="h"/><feDiffuseLighting in="h" surfaceScale="9" diffuseConstant="1.06" lighting-color="#e8d3a2" result="l"><feDistantLight azimuth="235" elevation="58"/></feDiffuseLighting><feSpecularLighting in="h" surfaceScale="8" specularConstant=".55" specularExponent="70" lighting-color="#fffdf4" result="s"><feDistantLight azimuth="235" elevation="48"/></feSpecularLighting><feComposite in="s" in2="l" operator="arithmetic" k2="1" k3="1"/><feComposite in2="d" operator="in" result="w"/><feGaussianBlur in="d" stdDeviation="3"/><feOffset dx="3" dy="4"/><feColorMatrix values="0 0 0 0 .22 0 0 0 0 .13 0 0 0 0 .04 0 0 0 .5 0" result="shade"/><feMerge><feMergeNode in="shade"/><feMergeNode in="w"/></feMerge></filter><g filter="url(#f)"><circle cx="100" cy="100" r="62"/><circle cx="150" cy="138" r="20"/></g></svg>`;

// A fingerprint: ridges around a whorl, fading where the finger pressed less.
let ridges = '';
for (let i = 0; i < 13; i++) ridges += `<ellipse cx="${100 + i * 0.6}" cy="${118 - i * 1.6}" rx="${4 + i * 7.4}" ry="${5 + i * 9.8}"/>`;
const prints = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 270"><defs><clipPath id="c"><ellipse cx="100" cy="135" rx="76" ry="112"/></clipPath><filter id="f" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".012" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="26" xChannelSelector="R" yChannelSelector="G" result="d"/><feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="4" seed="8"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 3.4 0 0 -.95"/><feComposite in="d" operator="in"/><feGaussianBlur stdDeviation=".6"/></filter></defs><g clip-path="url(#c)"><g filter="url(#f)"><rect width="200" height="270" fill="#3a2812" fill-opacity=".07"/><g fill="none" stroke="#33210e" stroke-width="4" stroke-opacity=".42">${ridges}</g></g></g></svg>`;

// Mould: grey-green bloom with darker specks in it, laid at the corners in handout.css.
const mould = tile(
  600,
  noise(600, 'a', '.012', 4, 17) + `<feColorMatrix in="a" values="0 0 0 0 .27 0 0 0 0 .3 0 0 0 0 .17 0 3.4 0 0 -1.35" result="bloom"/>` +
    noise(600, 'b', '.21', 4, 6) + `<feColorMatrix in="b" values="0 0 0 0 .1 0 0 0 0 .12 0 0 0 0 .06 0 0 9 0 -4.9" result="specks"/>` +
    `<feMerge><feMergeNode in="bloom"/><feMergeNode in="specks"/></feMerge>`,
);

// Where faded ink is still there, as a mask.
const fade = tile(700, noise(700, 'a', '.009 .012', 4, 29) + `<feColorMatrix in="a" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.7 0 0 -.12"/>`);

// Crumpled and smoothed out again: flat facets that each catch the light differently, with worn ridges between them.
const [CW, CH, N, M] = [600, 800, 6, 8];
const at = Array.from({ length: M + 3 }, (_, y) => Array.from({ length: N + 3 }, (_, x) => [(x - 1 + (rnd() - 0.5) * 0.95) * (CW / N), (y - 1 + (rnd() - 0.5) * 0.95) * (CH / M)].map((n) => Math.round(n))));
let facets = '', worn = '';
for (let y = 0; y < M + 2; y++)
  for (let x = 0; x < N + 2; x++) {
    const [a, b, c, d] = [at[y][x], at[y][x + 1], at[y + 1][x + 1], at[y + 1][x]];
    for (const three of rnd() < 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]) {
      const light = rnd() - 0.55;
      facets += `<path d="M${three.map((p) => p.join(' ')).join('L')}Z" fill="${light > 0 ? '#fffaf0' : '#3f270c'}" fill-opacity="${(Math.abs(light) * (light > 0 ? 0.42 : 0.31)).toFixed(3)}"/>`;
      if (rnd() < 0.75) worn += `M${three[0].join(' ')}L${three[1].join(' ')}`;
      if (rnd() < 0.6) worn += `M${three[1].join(' ')}L${three[2].join(' ')}`;
    }
  }
const crumpled = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CW} ${CH}" preserveAspectRatio="none"><filter id="f" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".02" numOctaves="4" seed="12" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="26" xChannelSelector="R" yChannelSelector="G"/><feGaussianBlur stdDeviation="1.1"/></filter><g filter="url(#f)"><g>${facets}</g><path d="${worn}" transform="translate(1.6 1.8)" fill="none" stroke="#4a2e10" stroke-width="1.8" stroke-opacity=".3"/><path d="${worn}" fill="none" stroke="#fffdf2" stroke-width="1.5" stroke-opacity=".4"/></g></svg>`;

const art = { relief, age, fibres, ring, spot, water, blood, ink, wax, prints, mould, worn: fade, crumpled };
fs.writeFileSync(
  new URL('./paper.css', import.meta.url),
  `/* The paper of handouts and the quest board, made by shared/make-paper.mjs. Change it there and run it again. */\n:root {\n${Object.entries(art).map(([name, svg]) => `  --paper-${name}: ${uri(svg)};\n`).join('')}}\n`,
);
