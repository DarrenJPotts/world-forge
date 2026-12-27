/**
 * Turns notes and handouts into pages of a Foundry journal. A handout becomes a picture of its
 * sheet. A note becomes plain HTML that Foundry keeps as it is: our own buttons, classes and
 * links are swapped for Foundry's (page links, dice rolls, secret blocks).
 */
import { api } from './api';
import { handoutPng } from './handoutImage';
import { isHandout } from '../shared/handout';
import { inlineRoll, journalData, journalFileName, journalId, pageLink, type JournalPage } from '../shared/journal';
import { renderHandout, type PageContext } from '../shared/layout';
import { escapeHtml, type RenderEnv } from '../shared/markdown';
import { renderArticle } from '../shared/render';
import { hasStats, renderStatBlock, renderStatFence } from '../shared/statblock';
import type { NoteMeta } from '../shared/types';

export interface ExportItem {
  key: string;
  name: string;
  /** The note to read… */
  meta?: NoteMeta;
  /** …or Markdown to use as it is, written for players. */
  text?: string;
}

export const itemOf = (meta: NoteMeta): ExportItem => ({ key: meta.path, name: meta.title, meta });

interface Options {
  /** Keep what players must not see, in Foundry's secret blocks. */
  gm: boolean;
  pictures: boolean;
}

const LINK = 'wf-note:';
const KEEP = new Set(
  'p br strong b em i u s del ins mark sub sup small code pre ul ol li blockquote h1 h2 h3 h4 h5 h6 table thead tbody tr th td hr figure figcaption details summary dl dt dd'.split(' '),
);
const DROP = new Set('script style template iframe object embed svg video audio form select textarea link meta'.split(' '));
const PORTRAIT = 'float: right; max-width: 40%; margin: 0 0 1em 1em; border: none;';
const MAX_SIDE = 1600;

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/** A vault picture as text, made smaller when it is big. Pictures on other sites stay links. */
async function picture(src: string): Promise<string> {
  const url = new URL(src, document.baseURI);
  if (url.protocol === 'data:') return src;
  if (url.origin !== window.location.origin) return url.href;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not read ${src}`);
  const blob = await res.blob();
  if (blob.size <= 300_000 && /^image\/(png|jpeg|webp|gif)$/.test(blob.type)) return dataUrl(blob);
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  try {
    await img.decode();
    const [w, h] = [img.naturalWidth || 1000, img.naturalHeight || 1000];
    const k = Math.min(1, MAX_SIDE / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.86);
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

/** Puts each GM-only heading and what is under it in a secret block, as players' pages leave it out. */
function wrapSecretSections(root: HTMLElement) {
  for (const h of [...root.querySelectorAll<HTMLElement>('.gm-heading')]) {
    if (h.closest('.secret')) continue;
    const box = document.createElement('aside');
    box.className = 'secret';
    h.before(box);
    const level = Number(h.tagName[1]);
    for (let next: ChildNode | null = h; next; ) {
      const node: ChildNode = next;
      next = node.nextSibling;
      if (node !== h && node instanceof HTMLElement && /^H[1-6]$/.test(node.tagName) && Number(node.tagName[1]) <= level) break;
      box.append(node);
    }
  }
}

/** Copies the page into plain HTML that Foundry understands. */
async function foundryHtml(html: string, key: string, inside: Set<string>, opts: Options, missed: string[]): Promise<string> {
  const from = document.implementation.createHTMLDocument('');
  const root = from.createElement('div');
  root.innerHTML = html;
  wrapSecretSections(root);
  const doc = document.implementation.createHTMLDocument('');
  let secrets = 0;

  const walk = async (node: Node, parent: HTMLElement, secret: boolean): Promise<void> => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        parent.append(child.textContent ?? '');
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (DROP.has(tag) || el.matches('.plugin-block, .secret-label')) continue;
      if (el.matches('.secret')) {
        // The page is made without these for players. This is only a second lock on that door.
        if (!opts.gm) continue;
        const box = doc.createElement('section');
        if (!secret) {
          box.className = 'secret';
          box.id = `secret-${journalId(`${key}#${secrets++}`)}`;
        }
        const title = el.querySelector(':scope > .secret-label .secret-title')?.textContent;
        if (title) box.append(Object.assign(doc.createElement('h4'), { textContent: title }));
        await walk(el, box, true);
        parent.append(box);
      } else if (el.matches('input[type=checkbox]')) {
        parent.append((el as HTMLInputElement).hasAttribute('checked') ? '☑' : '☐');
      } else if (tag === 'input') {
        continue;
      } else if (tag === 'button') {
        const roll = el.dataset.check ? null : inlineRoll(el.dataset.roll ?? '');
        parent.append(roll ?? el.textContent ?? '');
      } else if (tag === 'a') {
        const href = el.getAttribute('href') ?? '';
        const note = href.startsWith(LINK) ? href.slice(LINK.length) : null;
        if (note && inside.has(note)) parent.append(pageLink(note, el.textContent ?? ''));
        else if (/^(https?:|mailto:)/i.test(href)) {
          const a = doc.createElement('a');
          a.setAttribute('href', href);
          await walk(el, a, secret);
          parent.append(a);
        } else await walk(el, parent, secret);
      } else if (tag === 'img') {
        if (!opts.pictures) continue;
        try {
          const img = doc.createElement('img');
          img.setAttribute('src', await picture(el.getAttribute('src') ?? ''));
          img.setAttribute('alt', el.getAttribute('alt') ?? '');
          for (const k of ['width', 'height']) if (/^\d+$/.test(el.getAttribute(k) ?? '')) img.setAttribute(k, el.getAttribute(k)!);
          if (el.dataset.portrait) img.setAttribute('style', PORTRAIT);
          parent.append(img);
        } catch {
          missed.push(el.getAttribute('alt') || 'a picture');
        }
      } else if (el.matches('.callout-title, .wa-panel-title')) {
        const p = doc.createElement('p');
        const strong = doc.createElement('strong');
        await walk(el, strong, secret);
        p.append(strong);
        parent.append(p);
      } else if (KEEP.has(tag)) {
        const copy = doc.createElement(tag);
        for (const k of ['colspan', 'rowspan', 'start']) if (el.hasAttribute(k)) copy.setAttribute(k, el.getAttribute(k)!);
        if (tag === 'details' && el.hasAttribute('open')) copy.setAttribute('open', '');
        await walk(el, copy, secret);
        parent.append(copy);
      } else {
        await walk(el, parent, secret);
        // Things that were side by side in their own boxes shouldn't run together.
        if (tag === 'div' || tag === 'section') parent.append('\n');
      }
    }
  };
  const out = doc.createElement('div');
  await walk(root, out, false);
  return out.innerHTML.trim();
}

/** The details beside an article, as a table. GM-only ones go in a table of their own. */
function detailsTable(rows: string): string {
  const box = document.implementation.createHTMLDocument('').createElement('div');
  box.innerHTML = rows;
  const table = (list: Element[]) =>
    list.length
      ? `<table><tbody>${list
          .map((r) => {
            r.querySelector('.wa-gm-tag')?.remove();
            return `<tr><th>${r.querySelector('dt')!.innerHTML.trim()}</th><td>${r.querySelector('dd')!.innerHTML}</td></tr>`;
          })
          .join('')}</tbody></table>`
      : '';
  const all = [...box.querySelectorAll(':scope > .wa-row')];
  const hidden = table(all.filter((r) => r.classList.contains('wa-secret-row')));
  return table(all.filter((r) => !r.classList.contains('wa-secret-row'))) + (hidden ? `<aside class="secret">${hidden}</aside>` : '');
}

async function notePage(item: ExportItem, raw: string, ctx: PageContext, inside: Set<string>, opts: Options, missed: string[]): Promise<string> {
  const player = !opts.gm;
  const env: RenderEnv = {
    resolveNote: (target) => {
      const n = ctx.lookup(target);
      return n ? { href: LINK + n.path, title: n.title } : null;
    },
    resolveFile: ctx.env.resolveFile,
    dice: true,
    renderBlock: (lang, source) => (lang === 'statblock' ? renderStatFence(source, item.name, env, player) : null),
  };
  const a = renderArticle(raw, env, { player, name: item.name });
  const parts: string[] = [];
  const isMap = item.meta?.type === 'map';
  // The picture of a map has no fog on it, so players would get all of it.
  const fogged = isMap && a.data.fog === true;
  if (a.imageUrl && !(fogged && player)) {
    const img = `<img src="${escapeHtml(a.imageUrl)}" alt="${escapeHtml(item.name)}"${isMap ? '' : ' data-portrait="1"'}>`;
    parts.push(fogged ? `<aside class="secret"><p>${img}</p></aside>` : isMap ? `<p>${img}</p>` : img);
  }
  if (a.armsUrl) parts.push(`<img src="${escapeHtml(a.armsUrl)}" alt="Coat of arms"${a.imageUrl ? '' : ' data-portrait="1"'}>`);
  if (a.quote) parts.push(`<blockquote><p>${a.quote.text}</p>${a.quote.author ? `<p><em>${a.quote.author}</em></p>` : ''}</blockquote>`);
  if (a.summary) parts.push(`<p><em>${a.summary}</em></p>`);
  parts.push(detailsTable(a.rows));
  // Players only get a stat block that says `public: true`.
  if (hasStats(a.data.stats)) {
    const open = a.data.stats.public === true;
    if (open || opts.gm) parts.push(`${open ? '' : '<aside class="secret">'}${renderStatBlock(item.name, a.data.stats, env)}${open ? '' : '</aside>'}`);
  }
  parts.push(a.html);
  const html = parts.join('\n');
  // A note players can't see at all is a secret from top to bottom.
  const hidden = opts.gm && item.meta && (!item.meta.publish || item.meta.gm);
  return foundryHtml(hidden ? `<aside class="secret">${html}</aside>` : html, item.key, inside, opts, missed);
}

async function handoutPicture(meta: NoteMeta, raw: string, ctx: PageContext): Promise<string> {
  const stage = document.createElement('div');
  stage.style.cssText = 'position:absolute;left:-99999px;top:0;width:1200px;';
  stage.innerHTML = renderHandout(meta, raw, ctx);
  document.body.append(stage);
  try {
    const sheet = stage.querySelector<HTMLElement>('.ho')!;
    // The Table Companion takes pictures up to 4 MB.
    for (const scale of [2, 1.5, 1]) {
      const blob = await handoutPng(sheet, scale, 'image/webp');
      if (blob.size < 3_900_000 || scale === 1) return await dataUrl(blob);
    }
    throw new Error('The picture could not be made.');
  } finally {
    stage.remove();
  }
}

export interface Exported {
  pages: JournalPage[];
  /** Pictures that couldn't be read. */
  missed: string[];
}

export async function exportPages(items: ExportItem[], ctx: PageContext, opts: Options, onStep?: (done: number) => void): Promise<Exported> {
  const inside = new Set(items.map((i) => i.key));
  const missed: string[] = [];
  const pages: JournalPage[] = [];
  for (const item of items) {
    onStep?.(pages.length);
    const raw = item.text ?? (await api.read(item.key));
    pages.push(
      item.meta && isHandout(item.meta.type)
        ? { key: item.key, name: item.name, image: await handoutPicture(item.meta, raw, ctx) }
        : { key: item.key, name: item.name, html: await notePage(item, raw, ctx, inside, opts, missed) },
    );
  }
  return { pages, missed };
}

export function saveJournal(name: string, pages: JournalPage[]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(journalData(name, pages), null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = journalFileName(name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** For pasting: into the page as it looks, or into its source as HTML. */
export async function copyJournalHtml(html: Promise<string>) {
  // The clipboard takes promises, so the click still counts as asking for it.
  await navigator.clipboard.write([
    new ClipboardItem({
      'text/html': html.then((h) => new Blob([h], { type: 'text/html' })),
      'text/plain': html.then((h) => new Blob([h], { type: 'text/plain' })),
    }),
  ]);
}
