// Draws the app icon: a steel compass over a low red sun and dark pines, as in the theme.
// Writes desktop/resources/icon.ico (every size Windows asks for) and icon.png. Run with:
// npx esbuild desktop/make-icon.ts --bundle --platform=node --format=cjs --external:electron --outfile=desktop/build/make-icon.cjs && npx electron desktop/build/make-icon.cjs
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/** Sizes in the .ico. The small ones use a plainer drawing, which stays clear at that size. */
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const SMALL = 48;

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A line of pines across the icon, standing on the given height. */
function pines(ground: number, tall: number, gap: number): string {
  let d = `M0 512V${ground}`;
  for (let x = -10; x < 512; ) {
    const h = tall * (0.55 + rnd() * 0.6);
    const w = h * 0.42;
    for (const [across, up] of [[0, 0], [0.22, 0.32], [0.13, 0.32], [0.36, 0.64], [0.28, 0.64], [0.5, 1], [0.72, 0.64], [0.64, 0.64], [0.87, 0.32], [0.78, 0.32], [1, 0]])
      d += `L${(x + w * across).toFixed(1)} ${(ground - h * up).toFixed(1)}`;
    x += w + rnd() * gap;
  }
  return `${d}L512 ${ground}V512Z`;
}

/** One compass point, lit on its left side and in shadow on its right. */
const point = (angle: number, middle: number, length: number, waist: number, light: string, dark: string) => {
  const tip = middle - length, side = middle - waist;
  return `<g transform="rotate(${angle} 256 ${middle})"><path d="M256 ${tip}L${256 + waist} ${side}L256 ${middle}L${256 - waist} ${side}Z" fill="${dark}"/><path d="M256 ${tip}L${256 - waist} ${side}L256 ${middle}Z" fill="${light}"/></g>`;
};
const points = (angles: number[], middle: number, length: number, waist: number, light: string, dark: string) => angles.map((a) => point(a, middle, length, waist, light, dark)).join('');

/** A square with its corners cut, like the theme's frames. */
const plate = (inset: number, cut: number) => {
  const a = inset, b = 512 - inset;
  return `M${a + cut} ${a}H${b - cut}L${b} ${a + cut}V${b - cut}L${b - cut} ${b}H${a + cut}L${a} ${b - cut}V${a + cut}Z`;
};

const defs = `<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14181a"/><stop offset=".55" stop-color="#2b3337"/><stop offset="1" stop-color="#4a4544"/></linearGradient>
<linearGradient id="steel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c3ccca"/><stop offset=".5" stop-color="#76817f"/><stop offset="1" stop-color="#59625f"/></linearGradient>
<linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c4553f"/><stop offset="1" stop-color="#8a2f22"/></linearGradient>
<radialGradient id="glow"><stop offset="0" stop-color="#b8513a" stop-opacity=".8"/><stop offset=".5" stop-color="#8a3a2c" stop-opacity=".35"/><stop offset="1" stop-color="#8a3a2c" stop-opacity="0"/></radialGradient>`;
const svg = (body: string, inset: number, cut: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${defs}<clipPath id="in"><path d="${plate(inset, cut)}"/></clipPath></defs>${body}</svg>`;

const large = svg(
  `<g clip-path="url(#in)"><rect width="512" height="512" fill="url(#sky)"/><circle cx="256" cy="244" r="260" fill="url(#glow)"/><circle cx="256" cy="244" r="112" fill="url(#sun)"/>
<path d="${pines(392, 92, 4)}" fill="#262e31"/><path d="${pines(438, 120, 10)}" fill="#1a1f21"/><path d="${pines(486, 128, 34)}" fill="#0f1213"/></g>
<circle cx="256" cy="244" r="131" fill="none" stroke="#0c0e0f" stroke-width="24"/><circle cx="256" cy="244" r="131" fill="none" stroke="url(#steel)" stroke-width="15"/>
${points([45, 135, 225, 315], 244, 118, 22, '#8d9896', '#4d5653')}
<g stroke="#0c0e0f" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${points([0, 90, 180, 270], 244, 196, 33, '#e8ebe5', '#87928f')}</g>
<circle cx="256" cy="244" r="13" fill="#0c0e0f"/><circle cx="256" cy="244" r="8" fill="#c4553f"/>
<path d="${plate(17, 74)}" fill="none" stroke="#0c0e0f" stroke-width="20"/><path d="${plate(14, 74)}" fill="none" stroke="url(#steel)" stroke-width="13"/>`,
  12, 74,
);

const small = svg(
  `<g clip-path="url(#in)"><rect width="512" height="512" fill="#14181a"/><circle cx="256" cy="256" r="176" fill="#b0402f"/></g>
${points([0, 90, 180, 270], 256, 222, 58, '#f0f2ed', '#a3adaa')}
<path d="${plate(16, 84)}" fill="none" stroke="#87928f" stroke-width="32"/>`,
  8, 84,
);

interface Drawn { size: number; png: Buffer; rgba: Buffer }

/** One picture in the .ico: a PNG at 256, and the older bitmap form below that, which every part of Windows reads. */
function icoImage({ size, png, rgba }: Drawn): Buffer {
  if (size >= 256) return png;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // The picture and its mask, one above the other.
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  const maskRow = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskRow * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4;
      const row = size - 1 - y; // Bitmaps start at the bottom.
      const to = (row * size + x) * 4;
      pixels[to] = rgba[from + 2];
      pixels[to + 1] = rgba[from + 1];
      pixels[to + 2] = rgba[from];
      pixels[to + 3] = rgba[from + 3];
      if (rgba[from + 3] === 0) mask[row * maskRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  return Buffer.concat([header, pixels, mask]);
}

function ico(drawn: Drawn[]): Buffer {
  const images = drawn.map(icoImage);
  const head = Buffer.alloc(6 + 16 * drawn.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(drawn.length, 4);
  let offset = head.length;
  drawn.forEach(({ size }, i) => {
    const at = 6 + 16 * i;
    head[at] = head[at + 1] = size % 256; // 256 is written as 0.
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(images[i].length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += images[i].length;
  });
  return Buffer.concat([head, ...images]);
}

void app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<!doctype html>');
  const draw = async (size: number): Promise<Drawn> => {
    const source = `data:image/svg+xml,${encodeURIComponent(size <= SMALL ? small : large)}`;
    const [png, rgba] = (await win.webContents.executeJavaScript(`(async () => {
      const img = new Image(); img.src = ${JSON.stringify(source)}; await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = ${size};
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, ${size}, ${size});
      return [c.toDataURL('image/png').split(',')[1], Array.from(g.getImageData(0, 0, ${size}, ${size}).data)];
    })()`)) as [string, number[]];
    return { size, png: Buffer.from(png, 'base64'), rgba: Buffer.from(rgba) };
  };
  const drawn: Drawn[] = [];
  for (const size of SIZES) drawn.push(await draw(size));
  const out = path.resolve('desktop/resources');
  fs.writeFileSync(path.join(out, 'icon.ico'), ico(drawn));
  fs.writeFileSync(path.join(out, 'icon.png'), (await draw(512)).png);
  console.log('wrote icon.ico and icon.png in', out);
  app.quit();
});
