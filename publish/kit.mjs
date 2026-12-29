// Everything a player site needs besides the vault: its styles, scripts and fonts, in one
// folder. `npm run site:build` and `npm run dev` make it on the spot; the desktop app
// carries one made by desktop/bundle.mjs, as it has no build tools of its own.
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @type {[string, string, number, string][]} */
const FONTS = [
  ['im-fell-english/files/im-fell-english-latin-400-normal.woff2', 'IM Fell English', 400, 'normal'],
  ['eb-garamond/files/eb-garamond-latin-500-italic.woff2', 'EB Garamond', 500, 'italic'],
  ['eb-garamond/files/eb-garamond-latin-600-italic.woff2', 'EB Garamond', 600, 'italic'],
  ['eb-garamond/files/eb-garamond-latin-400-normal.woff2', 'EB Garamond', 400, 'normal'],
  ['eb-garamond/files/eb-garamond-latin-400-italic.woff2', 'EB Garamond', 400, 'italic'],
  ['eb-garamond/files/eb-garamond-latin-600-normal.woff2', 'EB Garamond', 600, 'normal'],
];

/** Only for sites that show a handout. @type {[string, string, number, string][]} */
const HANDOUT_FONTS = [
  ['im-fell-english/files/im-fell-english-latin-400-italic.woff2', 'IM Fell English', 400, 'italic'],
  ['tangerine/files/tangerine-latin-700-normal.woff2', 'Tangerine', 700, 'normal'],
  ['caveat/files/caveat-latin-500-normal.woff2', 'Caveat', 500, 'normal'],
  ['homemade-apple/files/homemade-apple-latin-400-normal.woff2', 'Homemade Apple', 400, 'normal'],
  ['reenie-beanie/files/reenie-beanie-latin-400-normal.woff2', 'Reenie Beanie', 400, 'normal'],
  ['special-elite/files/special-elite-latin-400-normal.woff2', 'Special Elite', 400, 'normal'],
  ['rye/files/rye-latin-400-normal.woff2', 'Rye', 400, 'normal'],
  ['unifrakturcook/files/unifrakturcook-latin-700-normal.woff2', 'UnifrakturCook', 700, 'normal'],
  ['noto-sans-runic/files/noto-sans-runic-runic-400-normal.woff2', 'Noto Sans Runic', 400, 'normal'],
  ['noto-sans-ogham/files/noto-sans-ogham-ogham-400-normal.woff2', 'Noto Sans Ogham', 400, 'normal'],
  ['shared/fonts/AlcarinTengwar-Regular.woff2', 'Alcarin Tengwar', 400, 'normal'],
];

/** Makes the kit in `dir` and returns it. @param {string} dir */
export async function makeKit(dir) {
  await fs.mkdir(path.join(dir, 'fonts'), { recursive: true });
  /** @param {[string, string, number, string][]} fonts */
  const fontCss = async (fonts) => {
    let css = '';
    for (const [src, family, weight, style] of fonts) {
      const file = path.posix.basename(src);
      await fs.copyFile(src.startsWith('shared/') ? path.join(root, src) : path.join(root, 'node_modules', '@fontsource', src), path.join(dir, 'fonts', file));
      css += `@font-face{font-family:'${family}';font-weight:${weight};font-style:${style};font-display:swap;src:url(fonts/${file}) format('woff2')}\n`;
    }
    return css;
  };
  /** @param {string[]} names */
  const sheets = async (...names) => (await Promise.all(names.map((f) => fs.readFile(path.join(root, 'shared', f), 'utf8')))).join('\n');
  await fs.writeFile(path.join(dir, 'theme.css'), (await fontCss(FONTS)) + (await sheets('theme-art.css', 'theme.css')));
  await fs.writeFile(path.join(dir, 'handout.css'), (await fontCss(HANDOUT_FONTS)) + (await sheets('paper.css', 'handout.css')));
  for (const f of ['site.css', 'site.js', 'lock.js']) await fs.copyFile(path.join(root, 'publish', f), path.join(dir, f));
  await build({
    entryPoints: [path.join(root, 'shared', 'interactive.ts')],
    outfile: path.join(dir, 'interactive.js'),
    bundle: true,
    format: 'iife',
    minify: true,
    target: 'es2019',
    logLevel: 'warning',
  });
  return dir;
}
