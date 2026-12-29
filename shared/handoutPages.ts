/**
 * Runs the text of a handout on paper of a set size (A4, A5) on to as many pages as it needs.
 * Only the browser knows where the lines fall, so this happens once a sheet is on a page: in
 * the editor, on the players' screen and on the player site. Works on the markup of
 * shared/handout.ts, and is safe to call repeatedly.
 */
import { pageHtml, type Paper } from './paper';

/** Past this something is wrong with the text, not with the paper. */
const MOST = 60;
const q = <T extends HTMLElement = HTMLElement>(el: ParentNode, sel: string) => el.querySelector<T>(sel);

/**
 * Sets out every handout in `root` that isn't yet. A `ho-pages` event tells when one got its
 * pages; the promise, when all have, with their own writing and pictures in place.
 */
export function initPages(root: ParentNode): Promise<void> {
  const jobs: Promise<void>[] = [];
  root.querySelectorAll<HTMLElement>('.ho-pages:not([data-ready])').forEach((box) => {
    box.dataset.ready = '1';
    const paper = JSON.parse(box.dataset.paper ?? 'null') as Paper | null;
    if (!paper?.size) return;
    fit(box, paper.size.w);
    const start = box.innerHTML;
    const run = () => {
      const { done, waiting } = setOut(start, paper);
      box.replaceChildren(...done);
      box.dispatchEvent(new CustomEvent('ho-pages', { bubbles: true }));
      return waiting;
    };
    // Lines break elsewhere once the sheet's own writing and pictures have come in.
    jobs.push(
      run().then((again) => {
        if (again && box.isConnected) void run();
      }),
    );
  });
  return Promise.all(jobs).then(() => {});
}

/** The pages, worked out off screen at full size whatever the window's size, and whether to do so again later. */
function setOut(html: string, paper: Paper): { done: HTMLElement[]; waiting: Promise<boolean> } {
  const stage = document.createElement('div');
  stage.setAttribute('aria-hidden', 'true');
  stage.style.cssText = 'position:absolute;left:-99999px;top:0;width:4000px;visibility:hidden;';
  stage.innerHTML = html;
  document.body.append(stage);
  try {
    for (const p of pagesIn(stage)) p.classList.add('ho-set');
    void stage.offsetHeight; // asks for the fonts
    const pictures = [...stage.querySelectorAll('img')].filter((i) => !i.complete);
    const waiting =
      document.fonts.status === 'loading' || pictures.length
        ? Promise.all([document.fonts.ready, ...pictures.map((i) => i.decode().catch(() => {}))]).then(() => true)
        : Promise.resolve(false);
    // Pages the writer began themselves only need to look worn in their own way when others came between.
    for (const first of pagesIn(stage)) flow(first);
    const pages = pagesIn(stage);
    pages.forEach((page, i) => {
      if (pages.length > 1 && page.dataset.page !== String(i + 1)) {
        page.dataset.page = String(i + 1);
        const ink = q(page, '.ho-ink')!;
        page.innerHTML = pageHtml(paper, i, '');
        q(page, '.ho-ink')!.replaceWith(ink);
      }
      page.classList.toggle('ho-verso', i % 2 === 1);
    });
    return { done: pages, waiting };
  } finally {
    stage.remove();
  }
}

const pagesIn = (el: ParentNode) => [...el.querySelectorAll<HTMLElement>('.ho')];

/** Moves what doesn't fit on a page to new ones after it. */
function flow(page: HTMLElement): void {
  const justified = page.classList.contains('ho-newspaper') || page.classList.contains('ho-book');
  for (let n = 0; n < MOST && !fits(page); n++) {
    const next = page.cloneNode(false) as HTMLElement;
    delete next.dataset.page;
    next.innerHTML = '<div class="ho-ink"><div class="ho-body ho-more"></div></div>';
    page.after(next);
    const body = q(page, '.ho-body')!;
    const rest = q(next, '.ho-body')!;
    // The reward, signature and seal come last, wherever that is.
    while (body.nextElementSibling) rest.parentElement!.append(body.nextElementSibling);
    if (fits(page)) {
      // A signature doesn't go on a page alone: the last lines go with it.
      const last = body.lastElementChild as HTMLElement | null;
      const at = last ? breaks(last) : [];
      if (last && at.length > 45 && last.tagName === 'P') {
        const spot = at[at.length - 26];
        const [head, tail] = [part(last, spot, 'head'), part(last, spot, 'tail')];
        if (justified) head.classList.add('ho-cut');
        last.replaceWith(head);
        rest.append(tail);
      } else if (last && body.children.length > 1) rest.append(last);
      keepHeadings(body, rest);
    } else {
      divide(page, body, rest, justified);
    }
    page = next;
  }
}

/** Whether all of a page's ink stays above its lower margin. */
function fits(page: HTMLElement): boolean {
  const ink = q(page, '.ho-ink')!;
  const last = ink.lastElementChild;
  if (!last) return true;
  const css = getComputedStyle(ink);
  return last.getBoundingClientRect().bottom <= ink.getBoundingClientRect().bottom - parseFloat(css.paddingBottom) + 1;
}

/** The largest `n` up to `max` for which `ok(n)` holds, or 0. Whatever fits, less of it fits too. */
function most(max: number, ok: (n: number) => boolean): number {
  let [lo, hi] = [0, max];
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ok(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Leaves in `body` what fits on its page and puts the rest in `rest`, dividing a paragraph where the page ends. */
function divide(page: HTMLElement, body: HTMLElement, rest: HTMLElement, justified: boolean): void {
  const kids = [...body.childNodes].filter((k) => k.nodeType === 1 || k.textContent?.trim());
  const show = (n: number, more?: Node) => body.replaceChildren(...kids.slice(0, n), ...(more ? [more] : []));
  let n = most(kids.length, (i) => (show(i), fits(page)));
  let head: Node | null = null;
  let tail: Node | null = null;
  const over = kids[n];
  if (over instanceof HTMLElement) {
    const at = breaks(over);
    // Not a word or two alone at the foot of one page or the head of the next.
    const lone = over.tagName === 'TABLE' ? 1 : 7;
    const cut = Math.min(most(at.length, (i) => (show(n, part(over, at[i - 1], 'head')), fits(page))), at.length - lone);
    if (cut >= lone) {
      head = part(over, at[cut - 1], 'head');
      tail = part(over, at[cut - 1], 'tail');
      if (justified && over.tagName === 'P') (head as HTMLElement).classList.add('ho-cut');
    }
  }
  // Something too big for any page goes on one all the same, as there is nowhere else for it.
  if (!n && !head && !q(page, '.ho-head, .ho-picture')) n = 1;
  show(n, head ?? undefined);
  rest.replaceChildren(...(tail ? [tail] : []), ...kids.slice(tail ? n + 1 : n));
  if (!head) keepHeadings(body, rest);
}

/** A heading goes along with the text under it. */
function keepHeadings(body: HTMLElement, rest: HTMLElement): void {
  while (body.children.length > 1 && /^H[1-6]$/.test(body.lastElementChild!.tagName)) rest.prepend(body.lastElementChild!);
}

type Spot = [node: Node, offset: number];

/** Where something can be divided: after each word, or after each row of a table. */
function breaks(el: HTMLElement): Spot[] {
  if (el.tagName === 'TABLE') return [...el.querySelectorAll('tbody > tr')].map((tr) => [tr.parentNode!, [...tr.parentNode!.childNodes].indexOf(tr) + 1]);
  if (!/^(P|UL|OL|BLOCKQUOTE|DIV)$/.test(el.tagName) || el.querySelector('table, pre, img')) return [];
  const out: Spot[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const t = walk.currentNode as Text;
    // The line ends between the items of a list are no words.
    if (!t.data.trim()) continue;
    for (const m of t.data.matchAll(/\S+\s*/g)) out.push([t, m.index + m[0].length]);
  }
  return out;
}

function part(el: HTMLElement, [node, offset]: Spot, which: 'head' | 'tail'): HTMLElement {
  const range = document.createRange();
  range.selectNodeContents(el);
  if (which === 'head') range.setEnd(node, offset);
  else range.setStart(node, offset);
  const out = el.cloneNode(false) as HTMLElement;
  out.append(range.cloneContents());
  if (which === 'head') return out;
  if (el.tagName === 'TABLE') {
    const top = el.querySelector('thead');
    if (top) out.prepend(top.cloneNode(true));
  } else if (/^[UO]L$/.test(el.tagName)) {
    // An item that began on the page before gets no second bullet, unless nothing is left of it.
    const items = [...el.children];
    let at = items.findIndex((li) => li.contains(node));
    const first = out.querySelector<HTMLElement>(':scope > li');
    if (first && !first.textContent?.trim()) {
      first.remove();
      at++;
    } else first?.classList.add('ho-on');
    if (el.tagName === 'OL') (out as HTMLOListElement).start = (el as HTMLOListElement).start + at;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Fitting: a sheet wider than its place on the page is drawn smaller, as a whole. On a phone the
// text would be too small to read, so there the words run to the screen's width (handout.css).
// ---------------------------------------------------------------------------

const places = new WeakMap<Element, { el: HTMLElement; w: number }>();
let watcher: ResizeObserver | null = null;

function fit(box: HTMLElement, w: number): void {
  const place = box.closest<HTMLElement>('.ho-page, .mk-sheet > div');
  if (!place) return;
  // An envelope shrinks along with its letter.
  places.set(place, { el: box.closest<HTMLElement>('.ho-mail') ?? box, w });
  shrink(place);
  watcher ??= new ResizeObserver((entries) => entries.forEach((e) => shrink(e.target)));
  watcher.observe(place);
}

function shrink(place: Element): void {
  const it = places.get(place);
  const css = getComputedStyle(place);
  const room = parseFloat(css.width) - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
  if (!it || !(room > 0)) return;
  const narrow = place.classList.contains('ho-page') && room <= 480;
  it.el.style.zoom = narrow || room >= it.w ? '' : String(Math.floor((room / it.w) * 1000) / 1000);
}
