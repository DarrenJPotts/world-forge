/**
 * Turns a handout sheet on the page into a picture, or prints it. The sheet is copied, drawn
 * at its full size with only its own styles, fonts and pictures, and saved as a PNG with the
 * torn edges left transparent (so it can be dropped straight onto a Foundry scene or journal).
 */
import handoutCss from '../shared/handout.css?raw';
import paperCss from '../shared/paper.css?raw';
import { rangeCovers } from '../shared/handout';
import type { Paper } from '../shared/paper';

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
const fetchData = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not read ${url}`);
  return dataUrl(await res.blob());
};

/** A copy of the sheet off screen, at its full width whatever the window's size. */
function copySheet(sheet: HTMLElement): { copy: HTMLElement; remove: () => void } {
  const stage = document.createElement('div');
  stage.style.cssText = 'position:absolute;left:-99999px;top:0;width:2000px;';
  const copy = sheet.cloneNode(true) as HTMLElement;
  stage.append(copy);
  document.body.append(stage);
  return { copy, remove: () => stage.remove() };
}

/** @font-face rules for the fonts this sheet uses, with the font files inside them. */
async function fontRules(sheet: HTMLElement): Promise<string> {
  const chars = new Set(sheet.textContent + (getComputedStyle(sheet).textTransform ? sheet.textContent!.toUpperCase() : ''));
  const families = new Set<string>();
  for (const el of sheet.querySelectorAll('*')) {
    for (const pseudo of [undefined, '::first-letter']) for (const f of getComputedStyle(el, pseudo).fontFamily.split(',')) families.add(f.trim().replace(/^["']|["']$/g, ''));
  }
  const jobs: Promise<string>[] = [];
  for (const css of document.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = css.cssRules;
    } catch {
      continue; // another site's stylesheet
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const get = (p: string) => rule.style.getPropertyValue(p);
      const family = get('font-family').replace(/^["']|["']$/g, '');
      const url = /url\(["']?([^"')]+\.woff2[^"')]*)["']?\)/.exec(get('src'))?.[1] ?? /url\(["']?(data:[^"')]+)["']?\)/.exec(get('src'))?.[1];
      if (!url || !families.has(family) || !rangeCovers(get('unicode-range'), chars)) continue;
      jobs.push(
        fetchData(new URL(url, css.href ?? document.baseURI).href).then(
          (data) => `@font-face{font-family:'${family}';font-weight:${get('font-weight') || 400};font-style:${get('font-style') || 'normal'};src:url(${data}) format('woff2');${get('unicode-range') ? `unicode-range:${get('unicode-range')};` : ''}}`,
        ),
      );
    }
  }
  return (await Promise.all(jobs)).join('\n');
}

/** The pages of a handout, or its one sheet. */
export const handoutPages = (sheet: HTMLElement) => (sheet.matches('.ho-pages') ? [...sheet.querySelectorAll<HTMLElement>('.ho')] : [sheet]);

async function toBlob(canvas: HTMLCanvasElement, type: 'image/png' | 'image/webp'): Promise<Blob> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.9));
  if (!blob) throw new Error('The picture could not be made.');
  return blob;
}

/** One page as a picture, at twice its size on screen so it stays sharp when zoomed. */
export async function handoutPng(page: HTMLElement, scale = 2, type: 'image/png' | 'image/webp' = 'image/png'): Promise<Blob> {
  return toBlob(await drawPage(page, scale), type);
}

/** All pages in one picture, one under the other. */
async function handoutStrip(sheet: HTMLElement): Promise<Blob> {
  const pages = handoutPages(sheet);
  if (pages.length === 1) return handoutPng(pages[0]);
  const gap = 24;
  const tall = pages.reduce((sum, p) => sum + (parseFloat(getComputedStyle(p).height) || 0) + gap, 0);
  const scale = Math.min(2, 16000 / tall);
  const drawn: HTMLCanvasElement[] = [];
  for (const p of pages) drawn.push(await drawPage(p, scale));
  const canvas = document.createElement('canvas');
  const space = Math.round(gap * scale);
  canvas.width = Math.max(...drawn.map((d) => d.width));
  canvas.height = drawn.reduce((sum, d) => sum + d.height + space, -space);
  const g = canvas.getContext('2d')!;
  let y = 0;
  for (const d of drawn) {
    g.drawImage(d, Math.round((canvas.width - d.width) / 2), y);
    y += d.height + space;
  }
  return toBlob(canvas, 'image/png');
}

async function drawPage(sheet: HTMLElement, scale: number): Promise<HTMLCanvasElement> {
  const { copy, remove } = copySheet(sheet);
  try {
    void copy.offsetHeight; // asks for the sheet's fonts, when it wasn't on screen yet
    await document.fonts.ready;
    const fonts = await fontRules(copy);
    await Promise.all(
      [...copy.querySelectorAll('img')].map(async (img) => {
        try {
          img.src = await fetchData(img.src);
          await img.decode();
        } catch {
          img.remove();
        }
      }),
    );
    const width = copy.offsetWidth;
    const height = Math.ceil(copy.getBoundingClientRect().height);
    copy.style.width = `${width}px`;
    copy.style.margin = '0';
    const style = document.createElement('style');
    style.textContent = [fonts, paperCss, handoutCss].join('\n');
    const root = document.createElement('div');
    root.append(style, copy);
    const xml = new XMLSerializer().serializeToString(root);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="100%" height="100%">${xml}</foreignObject></svg>`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    // Very long sheets: stay within what a canvas can hold.
    const k = Math.min(scale, 16000 / height);
    canvas.width = Math.round(width * k);
    canvas.height = Math.round(height * k);
    const g = canvas.getContext('2d')!;
    // The fonts inside the picture can arrive a moment after it does; the first drawing asks for them.
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    await new Promise((r) => setTimeout(r, 250));
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    remove();
  }
}

export async function saveHandoutPng(sheet: HTMLElement, name: string) {
  const pages = handoutPages(sheet);
  for (const [i, page] of pages.entries()) save(await handoutPng(page), pages.length > 1 ? `${name || 'Handout'} ${i + 1}` : name);
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[\\/:*?"<>|]/g, '').trim() || 'Handout'}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function copyHandoutPng(sheet: HTMLElement) {
  // The clipboard takes the promise, so the click still counts as asking for it.
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': handoutStrip(sheet) })]);
}

/** Opens the print window with only the sheet in it ("Save as PDF" is one of the printers). */
export function printHandout(sheet: HTMLElement, name: string) {
  const box = document.createElement('div');
  box.id = 'ho-print';
  const copy = sheet.cloneNode(true) as HTMLElement;
  copy.style.zoom = '';
  box.append(copy);
  // Paper of a set size fills the page it is printed on.
  const cut = (JSON.parse(sheet.dataset.paper ?? 'null') as Paper | null)?.size;
  if (cut) {
    const style = document.createElement('style');
    style.textContent = `@page { size: ${cut.print}; margin: 0; }`;
    box.append(style);
  }
  document.body.append(box);
  document.body.classList.add('ho-printing');
  const title = document.title;
  document.title = name; // the PDF's suggested file name
  const done = () => {
    window.removeEventListener('afterprint', done);
    document.title = title;
    document.body.classList.remove('ho-printing');
    box.remove();
  };
  window.addEventListener('afterprint', done);
  const pictures = [...box.querySelectorAll('img')].map((i) => i.decode().catch(() => {}));
  void Promise.all([document.fonts.ready, ...pictures]).then(() => window.print());
}
