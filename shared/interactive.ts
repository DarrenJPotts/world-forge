/**
 * Browser behaviour for maps and timelines, shared by the editor and the
 * player site (bundled to interactive.js there). Works on the markup from
 * shared/maps.ts and shared/layout.ts, and is safe to call repeatedly.
 */

import { initPages } from './handoutPages';
import { initTravel } from './travel';
import { initWeb } from './webview';
import { rollCheck, rollDice, rollPower, rowFor, type PowerRoll } from './dice';

// Zoom/pan per map image survives re-renders while you type in the editor.
const mapViews = new Map<string, { s: number; x: number; y: number }>();
/** The year each map shows, and what is switched off on it: kept the same way. */
const mapYears = new Map<string, number>();
const mapParts = new Map<string, Set<string>>();
/** The year a map was set to; null while it shows the present. */
export const mapYear = (key: string) => mapYears.get(key) ?? null;
export const setMapYear = (key: string, year: number) => void mapYears.set(key, year);

export function initInteractive(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('.wa-map:not([data-ready])').forEach(initMap);
  root.querySelectorAll<HTMLElement>('.wa-tl:not([data-ready])').forEach(initTimeline);
  root.querySelectorAll<HTMLElement>('.wa-cal[data-calendar]:not([data-ready])').forEach(initCalendar);
  root.querySelectorAll<HTMLElement>('.wa-web:not([data-ready])').forEach(initWeb);
  root.querySelectorAll<HTMLElement>('.wa-body:not([data-folds])').forEach(initFolds);
  root.querySelectorAll<HTMLElement>('.wa-stat:not([data-ready]), .wa-stat-table:not([data-ready])').forEach(initPools);
  void initPages(root);
  // On the player site a letter arrives sealed. In the editor it lies open, to work on.
  if ((window as { WF_AUTO_INIT?: boolean }).WF_AUTO_INIT) root.querySelectorAll<HTMLElement>('.ho-mail:not([data-ready])').forEach((m) => initMail(m));
  watchDice();
  watchHash();
}

/** The arrows of a calendar: one month of the year at a time. */
function initCalendar(cal: HTMLElement) {
  cal.dataset.ready = '1';
  const months = [...cal.querySelectorAll<HTMLElement>(':scope > section')];
  cal.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) =>
    b.addEventListener('click', () => {
      const at = Math.max(0, months.findIndex((m) => !m.hidden));
      const next = (at + Number(b.dataset.step) + months.length) % months.length;
      months.forEach((m, i) => (m.hidden = i !== next));
    }),
  );
}

/** Seals a letter in its envelope, until it is clicked. `onOpen` runs once it has been opened. */
export function initMail(mail: HTMLElement, onOpen?: () => void): void {
  mail.dataset.ready = '1';
  const env = mail.querySelector<HTMLButtonElement>('.ho-env');
  const sheet = mail.querySelector<HTMLElement>('.ho-mail-sheet');
  if (!env || !sheet) return;
  mail.classList.add('sealed');
  env.tabIndex = 0;
  // Not readable (or found by a screen reader) before it is opened.
  sheet.inert = true;
  const open = (e: Event) => {
    if (!mail.classList.contains('sealed') || mail.classList.contains('opening')) return;
    e.preventDefault();
    e.stopPropagation();
    const done = () => {
      mail.classList.remove('sealed', 'opening');
      sheet.inert = false;
      env.tabIndex = -1;
      onOpen?.();
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
    mail.classList.add('opening');
    setTimeout(done, 750);
  };
  env.addEventListener('click', open);
}

// ---------------------------------------------------------------------------
// Dice: click "2d6+3", a skill in a stat block, or the die at the head of a table.
// Results collect in a tray in the corner, newest first.
// ---------------------------------------------------------------------------

let diceWatched = false;
let tray: HTMLElement | null = null;

function watchDice() {
  if (diceWatched) return;
  diceWatched = true;
  // Before the page's own click handlers, so a die inside a link or card doesn't also open it.
  document.addEventListener(
    'click',
    (e) => {
      const btn = (e.target as Element).closest?.<HTMLElement>('.wa-dice');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      rollButton(btn, e);
    },
    true,
  );
}

let system = '';
/** Which rules the vault uses, for the tray's own buttons. The player site leaves it alone. */
export function setDiceSystem(id: string) {
  system = id;
  if (tray) quickDice(tray);
}
function quickDice(el: HTMLElement) {
  el.querySelector('.wa-tray-quick')!.innerHTML = `${[4, 6, 8, 10, 12, 20, 100].map((n) => `<button type="button" class="wa-dice" data-roll="d${n}">d${n}</button>`).join('')}${system === 'drawsteel' ? '<button type="button" class="wa-dice" data-roll="2d10" title="2d10, read as a tier">Power roll</button>' : ''}`;
}

/** The tray, made when first needed. */
export function openDiceTray(): HTMLElement {
  if (!tray) {
    tray = document.createElement('section');
    tray.className = 'wa-tray';
    tray.setAttribute('aria-label', 'Dice');
    tray.innerHTML = `<header><strong>Dice</strong><button type="button" data-close aria-label="Close the dice">×</button></header><form><input placeholder="2d6+3" aria-label="Dice to roll" autocomplete="off" spellcheck="false"><button type="submit">Roll</button></form><div class="wa-tray-quick"></div><ol aria-live="polite"></ol>`;
    quickDice(tray);
    tray.addEventListener('click', (e) => {
      if ((e.target as Element).closest('[data-close]')) tray!.hidden = true;
    });
    tray.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = tray!.querySelector('input')!;
      const r = rollDice(input.value);
      if (r) addRoll(input.value.trim(), String(r.total), r.detail);
      input.classList.toggle('bad', !r);
      input.select();
    });
    watchDice();
  }
  // Again each time: the editor may have replaced the page's body.
  if (!tray.isConnected) document.body.append(tray);
  tray.hidden = false;
  return tray;
}

/** Keeps the tray inside `host` in place of floating. Returns what puts it back. */
export function dockDiceTray(host: HTMLElement): () => void {
  const wasOpen = !!tray?.isConnected && !tray.hidden;
  const el = openDiceTray();
  el.classList.add('docked');
  host.append(el);
  return () => {
    el.classList.remove('docked');
    el.hidden = !wasOpen;
    document.body.append(el);
  };
}

function addRoll(what: string, result: string, detail = '', body?: Node, tone = '') {
  const list = openDiceTray().querySelector('ol')!;
  const li = document.createElement('li');
  if (tone) li.className = tone;
  li.innerHTML = `<span class="wa-tray-what">${esc(what)}</span><strong>${esc(result)}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}`;
  if (body) li.append(body);
  list.prepend(li);
  while (list.children.length > 20) list.lastElementChild!.remove();
  list.scrollTop = 0;
}

/** A table's name for the tray: its caption line or the heading above it. */
function tableName(table: Element): string {
  if (table.closest('.wa-stat')) return `${table.closest<HTMLElement>('.wa-stat')!.dataset.stat} attack`;
  for (let el: Element | null = table; el && !el.classList.contains('wa-body'); el = el.parentElement) {
    for (let prev = el.previousElementSibling; prev; prev = prev.previousElementSibling) {
      if (/^H[1-6]$/.test(prev.tagName) || prev.querySelector(':scope > strong:only-child')) return prev.textContent?.trim().replace(/:$/, '') || 'Table';
      if (prev.tagName === 'TABLE') break;
    }
  }
  return 'Table';
}

function rollButton(btn: HTMLElement, e: MouseEvent) {
  // Shift and Alt are quick ways to the buttons under the roll.
  const net = e.shiftKey ? 1 : e.altKey ? -1 : 0;
  if (btn.dataset.check) return rollSkill(btn.dataset.name!, Number(btn.dataset.check), net, !btn.dataset.npc);
  if (btn.dataset.power !== undefined) return rollTiers(btn.dataset.name || 'Power roll', Number(btn.dataset.power) || 0, net, btn.closest('.wa-power'));
  const table = btn.dataset.table ? btn.closest('table') : null;
  if (table) return rollTable(table, btn.dataset.roll!);
  // In Draw Steel, 2d10 in the text is a power roll.
  const power = system === 'drawsteel' && /^2d10([+-]\d+)?$/.exec(btn.dataset.roll!);
  if (power) return rollTiers('Power roll', Number(power[1] ?? 0), net, null);
  const r = rollDice(btn.dataset.roll!);
  if (r) addRoll(btn.textContent!.trim(), String(r.total), r.detail);
}

/** A roll in the tray that can still change: `draw` fills its line, and again after each button. */
function liveRoll(draw: (li: HTMLLIElement) => void) {
  const list = openDiceTray().querySelector('ol')!;
  const li = document.createElement('li');
  draw(li);
  list.prepend(li);
  while (list.children.length > 20) list.lastElementChild!.remove();
  list.scrollTop = 0;
}
const more = (label: string, title: string, act: () => void, disabled = false) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.title = title;
  b.disabled = disabled;
  b.addEventListener('click', act);
  return b;
};
function fillRoll(li: HTMLLIElement, tone: string, what: string, result: string, detail: string, buttons: HTMLElement[]) {
  // Kept on the same button, for whoever is using the keyboard.
  const at = [...li.querySelectorAll('.wa-tray-more button')].indexOf(document.activeElement as Element);
  li.className = tone;
  li.innerHTML = `<span class="wa-tray-what">${esc(what)}</span><strong>${esc(result)}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}`;
  const row = document.createElement('div');
  row.className = 'wa-tray-more';
  row.append(...buttons);
  li.append(row);
  if (at >= 0) (row.children[at] as HTMLElement | undefined)?.focus();
}
const times = (n: number, one: string) => (Math.abs(n) === 1 ? one : `${Math.abs(n)} ${one}s`);

/** Dragonbane: a skill roll, with boons and banes to add and one push. */
function rollSkill(name: string, target: number, net: number, canPush: boolean) {
  let r = rollCheck(target, net);
  let pushed = false;
  const said = { dragon: 'Dragon!', success: 'Success', failure: 'Failure', demon: 'Demon!' };
  liveRoll(function draw(li) {
    const change = (n: number) => () => ((r = rollCheck(target, n, Math.random, r.rolls)), draw(li));
    const used = r.rolls.slice(0, 1 + Math.abs(r.net));
    fillRoll(li, r.outcome, `${name} ${target}${r.net ? ` (${times(r.net, r.net > 0 ? 'boon' : 'bane')})` : ''}${pushed ? ', pushed' : ''}`, `${r.value} · ${said[r.outcome]}`, `${used.length > 1 ? used.join(', ') : ''}${pushed ? `${used.length > 1 ? '. ' : ''}Take a condition.` : ''}`, [
      more('+ Boon', 'One more boon on this roll', change(r.net + 1), r.net >= 5),
      more('+ Bane', 'One more bane on this roll', change(r.net - 1), r.net <= -5),
      ...(r.outcome === 'failure' && !pushed && canPush ? [more('Push', 'Roll again and take a condition. The new roll stands.', () => ((pushed = true), (r = rollCheck(target, r.net)), draw(li)))] : []),
    ]);
  });
}

/** Draw Steel: a power roll. In an ability, the row it lands on lights up. */
function rollTiers(name: string, bonus: number, net: number, ability: Element | null) {
  let r: PowerRoll = rollPower(bonus, net);
  const said = ['', 'edge', 'double edge'];
  liveRoll(function draw(li) {
    const change = (n: number) => () => ((r = rollPower(bonus, n, Math.random, r.dice)), draw(li));
    const mode = r.net ? ` (${r.net > 0 ? said[r.net] : said[-r.net].replace('edge', 'bane')})` : '';
    const row = ability?.querySelector(`[data-tier="${r.tier}"]`);
    ability?.querySelectorAll('.wa-rolled').forEach((x) => x.classList.remove('wa-rolled'));
    row?.classList.add('wa-rolled');
    fillRoll(li, `tier${r.tier}`, `${name}${mode}`, `${r.total} · Tier ${r.tier}`, `${r.dice.join(' + ')}${bonus ? ` ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)}` : ''}${Math.abs(r.net) === 1 ? ` ${r.net < 0 ? '−' : '+'} 2` : ''}${r.natural ? `. Natural ${r.dice[0] + r.dice[1]}!` : ''}`, [
      more('+ Edge', 'One more edge on this roll', change(r.net + 1), r.net >= 2),
      more('+ Bane', 'One more bane on this roll', change(r.net - 1), r.net <= -2),
    ]);
    const text = row?.querySelector('dd')?.textContent?.trim();
    if (text) {
      const p = document.createElement('div');
      p.className = 'wa-tray-row';
      p.textContent = text;
      li.querySelector('.wa-tray-more')!.before(p);
    }
  });
}

/** Rolls on a table, then on any table on the same page that the result links to ("[[#Casualties]]"). */
function rollTable(table: Element, expr: string, depth = 0) {
  const r = rollDice(expr);
  if (!r) return;
  const rows = [...table.querySelectorAll<HTMLElement>('tbody > tr')];
  const row = rows[rowFor(r.total, rows.map((x) => x.children[0]?.textContent ?? ''))] as HTMLTableRowElement | undefined;
  table.querySelectorAll('.wa-rolled').forEach((x) => x.classList.remove('wa-rolled'));
  const body = document.createElement('div');
  body.className = 'wa-tray-row';
  if (row) {
    row.classList.add('wa-rolled');
    [...row.cells].slice(1).forEach((c) => {
      const p = document.createElement('p');
      p.append(...[...c.cloneNode(true).childNodes]);
      if (p.textContent?.trim() || p.querySelector('img')) body.append(p);
    });
  } else body.textContent = 'No row for this roll.';
  addRoll(tableName(table), String(r.total), r.detail, body);
  if (!row || depth > 4) return;
  for (const a of row.querySelectorAll<HTMLElement>('a[data-toc]')) {
    const next = tableUnder(table.closest('.wa-body'), a.dataset.toc!);
    const die = next?.querySelector<HTMLElement>('.wa-dice[data-table]');
    if (next && die && next !== table) rollTable(next, die.dataset.roll!, depth + 1);
  }
}

/** The first rollable table in a heading's section. */
function tableUnder(body: Element | null, id: string): Element | null {
  const h = body?.querySelector(`#${CSS.escape(id)}`);
  if (!h) return null;
  for (let el = h.nextElementSibling; el; el = el.nextElementSibling) {
    if (levelOf(el) && levelOf(el) <= levelOf(h)) return null;
    const hit = el.matches('.wa-roll-table') ? el : el.querySelector('.wa-roll-table');
    if (hit) return hit;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Stat blocks: HP and WP with − and + to keep count in a fight. Remembered in this
// browser, never written to the note.
// ---------------------------------------------------------------------------

const POOLS_KEY = 'wf.pools';

function initPools(block: HTMLElement) {
  block.dataset.ready = '1';
  // Players on the published site have no use for a monster's running count.
  if ((window as { WF_AUTO_INIT?: boolean }).WF_AUTO_INIT || block.closest('.preview-pane.player')) return;
  const cells: [string, HTMLElement][] = block.matches('table')
    ? [...block.querySelectorAll('tr')].flatMap((tr): [string, HTMLElement][] => {
        const name = tr.children[0]?.textContent?.trim().toUpperCase() ?? '';
        return (name === 'HP' || name === 'WP' || name === 'STAMINA') && tr.children[1] ? [[name, tr.children[1] as HTMLElement]] : [];
      })
    : [...block.querySelectorAll<HTMLElement>('[data-pool]')].map((d) => [d.dataset.pool!, d.querySelector('dd')!]);
  const page = `${block.closest<HTMLElement>('[data-page]')?.dataset.page ?? foldPage()}#${block.dataset.stat ?? 'table'}`;
  const read = (): Record<string, number> => {
    try {
      return JSON.parse(localStorage.getItem(POOLS_KEY) ?? '{}') ?? {};
    } catch {
      return {};
    }
  };
  for (const [name, cell] of cells) {
    const max = Number(/\d+/.exec(cell.textContent ?? '')?.[0]);
    if (!max) continue;
    const key = `${page}:${name}`;
    const box = document.createElement('span');
    box.className = 'wa-pool';
    box.innerHTML = '<button type="button" data-by="-1" aria-label="Lose 1">−</button><output></output><button type="button" data-by="1" aria-label="Gain 1">+</button>';
    const show = (n: number) => {
      box.querySelector('output')!.textContent = `${n} / ${max}`;
      box.classList.toggle('low', n <= max / 2);
      box.classList.toggle('out', n <= 0);
    };
    box.title = `${name} left. Shift+click: 5 at a time. Double-click the number to reset.`;
    show(read()[key] ?? max);
    const set = (n: number) => {
      const all = read();
      const next = Math.max(0, Math.min(max, n));
      if (next === max) delete all[key];
      else all[key] = next;
      try {
        localStorage.setItem(POOLS_KEY, JSON.stringify(all));
      } catch {
        // Storage blocked: the count lasts until the page is redrawn.
      }
      show(next);
    };
    box.addEventListener('click', (e) => {
      const by = Number((e.target as HTMLElement).dataset.by);
      e.preventDefault();
      e.stopPropagation();
      if (by) set((read()[key] ?? max) + by * (e.shiftKey ? 5 : 1));
    });
    box.querySelector('output')!.addEventListener('dblclick', () => set(max));
    cell.append(' ', box);
  }
}

// ---------------------------------------------------------------------------
// Collapsible sections: each heading in an article gets an arrow that folds
// away everything under it, up to the next heading of the same or a higher
// level. Folded sections are remembered per page in this browser.
// ---------------------------------------------------------------------------

const FOLDS_KEY = 'wf.folds';
const HEADING_RE = /^H([1-6])$/;

/** The page folds are remembered for: the note's address in the editor, the page's on the site. */
const foldPage = () => (location.hash.startsWith('#/') ? decodeURIComponent(location.hash) : location.pathname);

function readFolds(): Record<string, string[]> {
  try {
    const all = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? '{}');
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}

function saveFolds(body: HTMLElement) {
  try {
    const all = readFolds();
    const ids = [...body.querySelectorAll<HTMLElement>(':scope > .wa-collapsed')].map((h) => h.id).filter(Boolean);
    if (ids.length) all[foldPage()] = ids;
    else delete all[foldPage()];
    localStorage.setItem(FOLDS_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: folds just aren't remembered.
  }
}

const levelOf = (el: Element) => Number(HEADING_RE.exec(el.tagName)?.[1] ?? 0);

/** Hide what is under folded headings (a folded section hides its subsections too). */
function applyFolds(body: HTMLElement) {
  const open: { level: number; collapsed: boolean }[] = [];
  for (const el of body.children) {
    const level = levelOf(el);
    if (level) while (open.length && open[open.length - 1].level >= level) open.pop();
    el.classList.toggle('wa-folded', open.some((s) => s.collapsed));
    if (level) {
      const collapsed = el.classList.contains('wa-collapsed');
      open.push({ level, collapsed });
      const btn = el.querySelector(':scope > .wa-fold');
      btn?.setAttribute('aria-expanded', String(!collapsed));
      btn?.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} “${el.textContent?.trim() ?? ''}”`);
    }
  }
}

function initFolds(body: HTMLElement) {
  body.dataset.folds = '1';
  const headings = [...body.children].filter((el): el is HTMLElement => levelOf(el) > 0);
  if (!headings.length) return;
  const saved = new Set(readFolds()[foldPage()] ?? []);
  for (const h of headings) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wa-fold';
    btn.title = 'Collapse or expand this section (Alt+click: every section at this level)';
    h.prepend(btn);
    h.classList.add('wa-foldable');
    if (h.id && saved.has(h.id)) h.classList.add('wa-collapsed');
  }
  applyFolds(body);
  body.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest('.wa-fold');
    const h = btn?.parentElement;
    if (!btn || !h || h.parentElement !== body) return;
    e.preventDefault();
    e.stopPropagation();
    const fold = !h.classList.contains('wa-collapsed');
    // Alt+click: fold or unfold every heading of this level.
    const level = levelOf(h);
    const targets = (e as MouseEvent).altKey ? headings.filter((x) => levelOf(x) === level) : [h];
    for (const t of targets) t.classList.toggle('wa-collapsed', fold);
    applyFolds(body);
    saveFolds(body);
  });
}

/** Unfold the sections around an element (a contents link or #address leading into one). */
export function revealSection(el: Element | null) {
  const body = el?.closest<HTMLElement>('.wa-body[data-folds]');
  if (!el || !body) return;
  let item: Element | null = el;
  while (item && item.parentElement !== body) item = item.parentElement;
  if (!item) return;
  // Every heading above it whose section contains it.
  let level = levelOf(item) || 7;
  let changed = false;
  for (let prev = item.previousElementSibling; prev && level > 1; prev = prev.previousElementSibling) {
    const l = levelOf(prev);
    if (!l || l >= level) continue;
    level = l;
    if (prev.classList.contains('wa-collapsed')) {
      prev.classList.remove('wa-collapsed');
      changed = true;
    }
  }
  if (changed) {
    applyFolds(body);
    saveFolds(body);
  }
}

let hashWatched = false;
function watchHash() {
  if (hashWatched || typeof window === 'undefined') return;
  hashWatched = true;
  // On the site, contents links are plain #anchors.
  const reveal = () => {
    const id = location.hash.slice(1);
    if (id && !id.startsWith('/')) revealSection(document.getElementById(decodeURIComponent(id)));
  };
  window.addEventListener('hashchange', reveal);
  reveal();
}

// ---------------------------------------------------------------------------
// Maps
// ---------------------------------------------------------------------------

function initMap(fig: HTMLElement) {
  fig.dataset.ready = '1';
  const viewport = fig.querySelector<HTMLElement>('.wa-map-viewport')!;
  const canvas = fig.querySelector<HTMLElement>('.wa-map-canvas')!;
  const img = canvas.querySelector('img')!;
  const popup = fig.querySelector<HTMLElement>('.wa-map-popup')!;
  const key = fig.dataset.key ?? '';
  const pins = [...canvas.querySelectorAll<HTMLElement>('.wa-pin')];
  const regions = [...canvas.querySelectorAll<HTMLElement>('.wa-region, .wa-road, .wa-map-text')];

  let { s, x, y } = mapViews.get(key) ?? { s: 1, x: 0, y: 0 };
  const MAX = 8;

  const size = () => ({ vw: viewport.clientWidth, vh: viewport.clientHeight, cw: canvas.offsetWidth, ch: canvas.offsetHeight });

  function clamp() {
    const { vw, vh, cw, ch } = size();
    s = Math.min(MAX, Math.max(1, s));
    const w = cw * s;
    const h = ch * s;
    x = w <= vw ? (vw - w) / 2 : Math.min(0, Math.max(vw - w, x));
    y = h <= vh ? (vh - h) / 2 : Math.min(0, Math.max(vh - h, y));
  }

  function apply(animate = false) {
    clamp();
    canvas.style.transition = animate ? 'transform 0.35s ease' : '';
    canvas.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    canvas.style.setProperty('--inv', String(1 / s));
    fig.classList.toggle('zoomed', s > 1.01);
    mapViews.set(key, { s, x, y });
    if (!popup.hidden && openPin) placePopup(openPin);
  }

  /** Zoom by `factor` keeping the viewport point (px, py) fixed. */
  function zoomAt(factor: number, px: number, py: number, animate = false) {
    const ns = Math.min(MAX, Math.max(1, s * factor));
    const k = ns / s;
    x = px - (px - x) * k;
    y = py - (py - y) * k;
    s = ns;
    apply(animate);
  }

  function flyTo(pin: HTMLElement) {
    const { vw, vh, cw, ch } = size();
    const px = (parseFloat(pin.style.left) / 100) * cw;
    const py = (parseFloat(pin.style.top) / 100) * ch;
    s = Math.max(s, 2.5);
    x = vw / 2 - px * s;
    y = vh / 2 - py * s;
    apply(true);
    setTimeout(() => openPopup(pin), 360);
  }

  // Popups
  let openPin: HTMLElement | null = null;
  /** Where on the map it was clicked, in percent: a border or road can be far longer than the view. */
  let openAt: { x: number; y: number } | null = null;
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

  function placePopup(pin: HTMLElement) {
    const f = fig.getBoundingClientRect();
    const c = canvas.getBoundingClientRect();
    const p = openAt ? new DOMRect(c.left + (openAt.x / 100) * c.width, c.top + (openAt.y / 100) * c.height, 0, 0) : (pin.querySelector('.wa-pin-marker') ?? pin).getBoundingClientRect();
    const left = Math.min(Math.max(p.left + p.width / 2 - f.left, 150), f.width - 150);
    popup.style.left = `${left}px`;
    const above = p.top - f.top > popup.offsetHeight + 20;
    popup.classList.toggle('below', !above);
    popup.style.top = above ? `${p.top - f.top - 10}px` : `${p.bottom - f.top + 10}px`;
  }

  /** For the GM, in the editor: whether players see this pin or region, and a button to change it. */
  function showButton(pin: HTMLElement): string {
    const d = pin.dataset;
    if (!fig.dataset.path || d.src === undefined) return '';
    const hidden = d.gm || d.private || d.fogged;
    return `<button type="button" class="wa-popup-edit">Change or remove</button>` + `<button type="button" class="wa-popup-show" data-show="${hidden ? 1 : 0}">${hidden ? (d.private ? 'Show players this and its article' : 'Show players') : 'Hide from players'}</button>`;
  }

  function openPopup(pin: HTMLElement, at: { x: number; y: number } | null = null) {
    openPin = pin;
    openAt = pin.classList.contains('wa-pin') ? null : at;
    const d = pin.dataset;
    const href = pin.getAttribute('href') ?? pin.dataset.href ?? null;
    popup.innerHTML =
      (d.img ? `<span class="wa-popup-img" style="background-image:url(&quot;${esc(d.img)}&quot;)"></span>` : '') +
      `<span class="wa-popup-body">${d.kind ? `<span class="wa-kicker">${esc(d.kind)}</span>` : ''}<strong>${esc(d.label ?? '')}</strong>${
        d.gm ? '<span class="wa-popup-gm">Only you see this</span>' : ''
      }${d.held ? `<span class="wa-popup-text">${esc(d.held)}</span>` : ''}${d.summary ? `<span class="wa-popup-text">${esc(d.summary)}</span>` : ''}${
        d.map ? `<a class="wa-popup-link wa-popup-map" href="${esc(d.map)}">Go into its map →</a>` : ''
      }${
        href && href !== d.map ? `<a class="wa-popup-link" href="${esc(href)}">${!d.map && pin.classList.contains('wa-pin-submap') ? 'Open this map' : 'Read the article'} →</a>` : ''
      }${showButton(pin)}</span><button type="button" class="wa-popup-close" aria-label="Close">×</button>`;
    popup.hidden = false;
    pins.forEach((p) => p.classList.toggle('active', p === pin));
    regions.forEach((r) => r.classList.toggle('active', r === pin));
    placePopup(pin);
  }

  function closePopup() {
    popup.hidden = true;
    openPin = null;
    pins.forEach((p) => p.classList.remove('active'));
    regions.forEach((r) => r.classList.remove('active'));
  }

  popup.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.wa-popup-edit') && openPin) {
      fig.dispatchEvent(new CustomEvent('wf-map-change', { bubbles: true, detail: { list: openPin.dataset.list ?? 'pins', src: Number(openPin.dataset.src) } }));
      return closePopup();
    }
    if ((e.target as HTMLElement).closest('.wa-popup-close')) closePopup();
    const show = (e.target as HTMLElement).closest<HTMLElement>('.wa-popup-show');
    if (show && openPin) {
      const d = openPin.dataset;
      fig.dispatchEvent(new CustomEvent('wf-map-reveal', { bubbles: true, detail: { map: fig.dataset.path, kind: d.list ?? 'pins', src: Number(d.src), label: d.label ?? '', note: d.note ?? null, show: show.dataset.show === '1' } }));
      closePopup();
    }
  });

  // Pointer pan, pinch zoom, and click-vs-drag detection
  const pointers = new Map<number, { x: number; y: number }>();
  let moved = 0;
  let pinchDist = 0;

  // Editor only: drag frontmatter pins to move them (the pane adds .pins-movable).
  // The new spot is announced with a 'wf-pin-move' event: { src, x, y } in percent.
  let draggingPin: HTMLElement | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    const pin = (e.target as HTMLElement).closest<HTMLElement>('.wa-pin[data-src], .wa-map-text[data-src]');
    if (!pin || !fig.closest('.pins-movable') || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    draggingPin = pin;
    moved = 0;
    pin.setPointerCapture(e.pointerId);
    pin.classList.add('moving');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!draggingPin) return;
    const r = canvas.getBoundingClientRect();
    const px = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100));
    const py = Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100));
    moved += Math.abs(e.movementX) + Math.abs(e.movementY);
    draggingPin.style.left = `${px}%`;
    draggingPin.style.top = `${py}%`;
    if (openPin === draggingPin) placePopup(draggingPin);
  });
  const dropPin = () => {
    const pin = draggingPin;
    if (!pin) return;
    draggingPin = null;
    pin.classList.remove('moving');
    fig.dataset.dragged = moved > 2 ? '1' : '';
    if (moved <= 2) return;
    fig.dispatchEvent(
      new CustomEvent('wf-pin-move', { bubbles: true, detail: { list: pin.dataset.list ?? 'pins', src: Number(pin.dataset.src), x: parseFloat(pin.style.left), y: parseFloat(pin.style.top) } }),
    );
  };
  canvas.addEventListener('pointerup', dropPin);
  canvas.addEventListener('pointercancel', dropPin);

  viewport.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('.wa-map-tools, .wa-map-layers')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = 0;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  viewport.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const r = viewport.getBoundingClientRect();
      if (pinchDist) zoomAt(dist / pinchDist, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      pinchDist = dist;
      moved += 10;
      return;
    }
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 4 && s > 1) {
      if (!viewport.hasPointerCapture(e.pointerId)) viewport.setPointerCapture(e.pointerId);
      viewport.classList.add('dragging');
      x += dx;
      y += dy;
      apply();
    }
  });
  const end = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    viewport.classList.remove('dragging');
    // Tell click handlers (pins, the editor's pin placement) that this was a drag.
    fig.dataset.dragged = moved > 4 ? '1' : '';
  };
  viewport.addEventListener('pointerup', end);
  viewport.addEventListener('pointercancel', end);

  viewport.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && s === 1 && e.deltaY > 0) return; // let the page scroll past an unzoomed map
      e.preventDefault();
      const r = viewport.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false },
  );
  viewport.addEventListener('dblclick', (e) => {
    // A place with a map of its own: double-click goes straight in.
    const pin = (e.target as HTMLElement).closest<HTMLElement>('.wa-pin, .wa-region, .wa-road');
    if (pin && (pin.dataset.map || pin.classList.contains('wa-pin-submap'))) {
      openPopup(pin);
      popup.querySelector<HTMLAnchorElement>('.wa-popup-link')?.click();
      return;
    }
    if (pin?.classList.contains('wa-pin')) return;
    const r = viewport.getBoundingClientRect();
    zoomAt(2, e.clientX - r.left, e.clientY - r.top, true);
  });

  // Pins: first click shows the popup; the popup's link opens the article.
  canvas.addEventListener('click', (e) => {
    const pin = (e.target as HTMLElement).closest<HTMLElement>('.wa-pin, .wa-region, .wa-road, .wa-map-text');
    if (fig.dataset.dragged === '1') {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (pin) {
      e.preventDefault();
      e.stopPropagation();
      if (openPin === pin) closePopup();
      else {
        const r = canvas.getBoundingClientRect();
        openPopup(pin, { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
      }
    } else if (!fig.classList.contains('placing')) closePopup();
  });
  canvas.addEventListener('keydown', (e) => {
    const pin = (e.target as HTMLElement).closest<HTMLElement>('.wa-pin');
    if (pin && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openPopup(pin);
    }
  });
  fig.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePopup();
  });

  // Toolbar
  fig.querySelector('.wa-map-tools')?.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    const { vw, vh } = size();
    if (act === 'in') zoomAt(1.5, vw / 2, vh / 2, true);
    else if (act === 'out') zoomAt(1 / 1.5, vw / 2, vh / 2, true);
    else if (act === 'reset') {
      s = 1;
      apply(true);
      closePopup();
    } else if (act === 'full') {
      if (document.fullscreenElement) document.exitFullscreen();
      else fig.requestFullscreen?.();
    }
  });
  document.addEventListener('fullscreenchange', () => requestAnimationFrame(() => apply()));

  // Legend and search
  const legend = fig.querySelector('.wa-map-legend');
  legend?.addEventListener('click', (e) => {
    const i = (e.target as HTMLElement).closest<HTMLElement>('[data-goto]')?.dataset.goto;
    const pin = pins.find((p) => p.dataset.i === i);
    if (pin) flyTo(pin);
  });
  const search = fig.querySelector<HTMLInputElement>('.wa-map-search');
  // Category filters: chips in the legend switch groups of pins on and off.
  const hiddenCats = new Set<string>();
  const filterPins = () => {
    const q = search?.value.trim().toLowerCase() ?? '';
    legend?.querySelectorAll<HTMLElement>('li').forEach((li) => (li.hidden = hiddenCats.has(li.dataset.cat ?? '') || (!!q && !li.textContent!.toLowerCase().includes(q))));
    pins.forEach((p) => {
      p.hidden = hiddenCats.has(p.dataset.cat ?? '');
      p.classList.toggle('dim', !!q && !(p.dataset.label ?? '').toLowerCase().includes(q));
    });
    if (openPin?.hidden) closePopup();
  };
  fig.querySelector('.wa-map-filters')?.addEventListener('click', (e) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-cat]');
    if (!chip) return;
    const cat = chip.dataset.cat!;
    const chips = [...fig.querySelectorAll<HTMLElement>('.wa-map-filters [data-cat]')];
    // A click toggles one category; a double-click shows only that one.
    if ((e as MouseEvent).detail === 2) {
      chips.forEach((c) => (c.dataset.cat === cat ? hiddenCats.delete(c.dataset.cat!) : hiddenCats.add(c.dataset.cat!)));
    } else if (hiddenCats.has(cat)) hiddenCats.delete(cat);
    else hiddenCats.add(cat);
    chips.forEach((c) => {
      const on = !hiddenCats.has(c.dataset.cat!);
      c.classList.toggle('active', on);
      c.setAttribute('aria-pressed', String(on));
    });
    filterPins();
  });
  search?.addEventListener('input', filterPins);

  // Borders, roads, names and places can each be switched off.
  const off = mapParts.get(key) ?? new Set<string>();
  const showParts = () => fig.querySelectorAll<HTMLElement>('.wa-map-show [data-part]').forEach((b) => {
    const on = !off.has(b.dataset.part!);
    fig.classList.toggle(`no-${b.dataset.part}`, !on);
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  fig.querySelector('.wa-map-show')?.addEventListener('click', (e) => {
    const part = (e.target as HTMLElement).closest<HTMLElement>('[data-part]')?.dataset.part;
    if (!part) return;
    if (!off.delete(part)) off.add(part);
    mapParts.set(key, off);
    closePopup();
    showParts();
  });
  showParts();

  // The year: what wasn't there then is hidden, and land is in the colours of whoever held it.
  const yearBox = fig.querySelector<HTMLElement>('.wa-map-years');
  if (yearBox) {
    const range = yearBox.querySelector<HTMLInputElement>('input[type=range]')!;
    const typed = yearBox.querySelector<HTMLInputElement>('input[type=number]')!;
    const [min, max, now] = [yearBox.dataset.min, yearBox.dataset.max, yearBox.dataset.now].map(Number);
    const all = [...canvas.querySelectorAll<HTMLElement>('[data-from]')].map((el) => ({ el, from: el.dataset.from ? Number(el.dataset.from) : -Infinity, to: el.dataset.to ? Number(el.dataset.to) : Infinity }));
    const changes = [...new Set(all.flatMap((a) => [a.from, a.to + 1]))].filter((c) => Number.isFinite(c) && c <= max).sort((a, b) => a - b);
    let year = now;
    const set = (v: number, keep = true) => {
      year = Math.max(min, Math.min(max, Math.round(v)));
      if (keep) mapYears.set(key, year);
      range.value = String(year);
      if (document.activeElement !== typed) typed.value = String(year);
      for (const { el, from, to } of all) el.toggleAttribute('hidden', year < from || year > to);
      const holders = new Set([...canvas.querySelectorAll<HTMLElement>('[data-who]:not([hidden])')].map((el) => el.dataset.who));
      fig.querySelectorAll<HTMLElement>('.wa-map-key li').forEach((li) => (li.hidden = !holders.has(li.dataset.who)));
      yearBox.querySelector<HTMLButtonElement>('[data-step="-1"]')!.disabled = year <= min;
      yearBox.querySelector<HTMLButtonElement>('[data-step="1"]')!.disabled = year >= max;
      if (openPin?.hasAttribute('hidden')) closePopup();
      fig.dispatchEvent(new CustomEvent('wf-map-year'));
    };
    range.addEventListener('input', () => set(Number(range.value)));
    typed.addEventListener('input', () => /^-?\d+$/.test(typed.value) && set(Number(typed.value)));
    typed.addEventListener('blur', () => (typed.value = String(year)));
    yearBox.addEventListener('click', (e) => {
      const step = (e.target as HTMLElement).closest<HTMLElement>('[data-step]')?.dataset.step;
      if (step === '1') set(changes.find((c) => c > year) ?? max);
      else if (step) set([...changes].reverse().find((c) => c < year) ?? min);
    });
    set(mapYears.get(key) ?? now, false);
  }

  // Image layers (e.g. day/night, surface/underground) share the pins.
  fig.querySelector('.wa-map-layers')?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-layer]');
    if (!btn || img.getAttribute('src') === btn.dataset.layer) return;
    img.src = btn.dataset.layer!;
    img.addEventListener('load', ready, { once: true });
    fig.querySelectorAll<HTMLElement>('.wa-map-layers [data-layer]').forEach((b) => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-pressed', String(b === btn));
    });
  });
  search?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const first = legend?.querySelector<HTMLElement>('li:not([hidden]) [data-goto]');
    if (first) first.click();
  });

  // Leaflet blocks without `bounds`: the image's pixel size is the coordinate space
  // (lat up from the bottom edge, long right from the left edge).
  const placeAuto = () => {
    if (fig.dataset.bounds !== 'auto' || !img.naturalWidth) return;
    for (const p of pins) {
      const lat = Number(p.dataset.lat);
      const lng = Number(p.dataset.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      p.style.left = `${(lng / img.naturalWidth) * 100}%`;
      p.style.top = `${(1 - lat / img.naturalHeight) * 100}%`;
    }
  };
  // Fog circles are stored with r in percent of the width; fix their height to the real image shape.
  const fixFog = () => {
    if (!img.naturalWidth) return;
    const aspect = img.naturalWidth / img.naturalHeight;
    fig.dataset.aspect = String(aspect);
    fig.querySelectorAll<SVGEllipseElement>('.wa-map-fog ellipse[data-r]').forEach((el) => el.setAttribute('ry', String(Number(el.dataset.r) * aspect)));
  };
  // The name of a road runs along it, and never upside down.
  const turnNames = () => {
    if (!img.naturalWidth) return;
    canvas.querySelectorAll<HTMLElement>('.wa-road-name').forEach((n) => {
      const turn = (Math.atan2((Number(n.dataset.dy) * img.naturalHeight) / img.naturalWidth, Number(n.dataset.dx)) * 180) / Math.PI;
      n.style.setProperty('--turn', `${turn > 90 ? turn - 180 : turn <= -90 ? turn + 180 : turn}deg`);
    });
  };
  const ready = () => {
    placeAuto();
    turnNames();
    fixFog();
    apply();
  };
  if (img.complete) ready();
  else img.addEventListener('load', ready, { once: true });
  new ResizeObserver(() => apply()).observe(viewport);
  initTravel(fig);
}

// ---------------------------------------------------------------------------
// Timelines
// ---------------------------------------------------------------------------

/** Which view of history was open, and at what year: kept while the page is drawn again after a change. */
const history_: { view: string; year: number | null } = { view: 'story', year: null };
export const yearShown = () => (history_.view === 'year' ? history_.year : null);

/** One year of history: the slider shows what held then, and hides the rest. */
function initYear(box: HTMLElement) {
  const range = box.querySelector<HTMLInputElement>('input[type=range]')!;
  const typed = box.querySelector<HTMLInputElement>('input[type=number]')!;
  const min = Number(box.dataset.min);
  const max = Number(box.dataset.max);
  const all = [...box.querySelectorAll<HTMLElement>('[data-from]')].map((el) => ({ el, from: el.dataset.from ? Number(el.dataset.from) : -Infinity, to: el.dataset.to ? Number(el.dataset.to) : Infinity }));
  const changes = [...new Set(all.flatMap((x) => [x.from, x.to]))].filter(Number.isFinite).sort((a, b) => a - b);
  const events = box.querySelector<HTMLElement>('.wa-year-events');
  const before = document.createElement('ul');
  before.className = 'wa-year-before';
  events?.append(before);
  const set = (value: number) => {
    const y = Math.max(min, Math.min(max, Math.round(value)));
    history_.year = y;
    range.value = String(y);
    if (document.activeElement !== typed) typed.value = String(y);
    for (const { el, from, to } of all) {
      el.hidden = y < from || y > to;
      const age = el.dataset.born ? el.querySelector('small') : null;
      if (age) age.textContent = y === from ? 'born this year' : y === to ? `died this year, at ${y - from}` : String(y - from);
    }
    box.querySelectorAll('section').forEach((s) => {
      const none = s.querySelector<HTMLElement>('.wa-year-none');
      if (none) none.hidden = !!s.querySelector('li[data-from]:not([hidden])');
    });
    // The last things to have happened by then.
    const past = all.filter((x) => events?.contains(x.el) && x.to < y).sort((a, b) => b.to - a.to).slice(0, 4);
    before.replaceChildren(...past.map(({ el }) => {
      const copy = document.createElement('li');
      copy.innerHTML = el.innerHTML;
      return copy;
    }));
    box.querySelector<HTMLButtonElement>('[data-step="-1"]')!.disabled = !changes.some((c) => c < y);
    box.querySelector<HTMLButtonElement>('[data-step="1"]')!.disabled = !changes.some((c) => c > y);
  };
  const at = () => history_.year ?? Number(box.dataset.now);
  range.addEventListener('input', () => set(Number(range.value)));
  typed.addEventListener('input', () => typed.value.trim() && set(Number(typed.value)));
  typed.addEventListener('blur', () => (typed.value = String(at())));
  box.querySelector('[data-step="-1"]')!.addEventListener('click', () => set(changes.findLast((c) => c < at()) ?? min));
  box.querySelector('[data-step="1"]')!.addEventListener('click', () => set(changes.find((c) => c > at()) ?? max));
  set(at());
}

function initTimeline(tl: HTMLElement) {
  tl.dataset.ready = '1';
  const items = [...tl.querySelectorAll<HTMLElement>('.wa-tl-item')];
  const eras = [...tl.querySelectorAll<HTMLElement>('.wa-tl-era')];
  const ticks = [...tl.querySelectorAll<HTMLElement>('.wa-tl-tick')];
  const chips = [...tl.querySelectorAll<HTMLElement>('[data-filter]')];
  const search = tl.querySelector<HTMLInputElement>('.wa-tl-search');
  const none = tl.querySelector<HTMLElement>('.wa-tl-none');
  let filter = 'all';

  const scrollTo = (el: Element | null) => {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('flash');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('flash');
  };

  function update() {
    const q = search?.value.trim().toLowerCase() ?? '';
    let shown = 0;
    items.forEach((li, i) => {
      const ok = (filter === 'all' || li.dataset.cat === filter) && (!q || (li.dataset.text ?? '').includes(q));
      li.hidden = !ok;
      ticks[i]?.classList.toggle('off', !ok);
      if (ok) shown++;
    });
    // Hide era headers that have no visible events (unless nothing is filtered).
    const filtered = filter !== 'all' || !!q;
    eras.forEach((era) => {
      let el = era.nextElementSibling as HTMLElement | null;
      let any = false;
      while (el && !el.classList.contains('wa-tl-era')) {
        if (el.classList.contains('wa-tl-item') && !el.hidden) any = true;
        el = el.nextElementSibling as HTMLElement | null;
      }
      era.hidden = filtered && !any;
    });
    if (none) none.hidden = shown > 0;
  }

  chips.forEach((c) =>
    c.addEventListener('click', () => {
      filter = c.dataset.filter ?? 'all';
      chips.forEach((x) => x.classList.toggle('active', x === c));
      update();
    }),
  );
  search?.addEventListener('input', update);
  ticks.forEach((t) => t.addEventListener('click', () => scrollTo(tl.querySelector(`#${CSS.escape(t.dataset.target!)}`))));
  tl.querySelectorAll<HTMLElement>('[data-era]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      scrollTo(tl.querySelector(`#${CSS.escape(a.dataset.era!)}`));
    }),
  );
  tl.querySelectorAll<HTMLElement>('.wa-tl-band').forEach((b, i) => b.addEventListener('click', () => scrollTo(tl.querySelector(`#era-${i}`))));

  const layout = tl.closest('.wa-layout');
  const show = (view: string) => {
    const pane = tl.querySelector<HTMLElement>(`[data-pane="${view}"]`);
    if (!pane) return;
    history_.view = view;
    tl.querySelectorAll<HTMLElement>('[data-pane]').forEach((p) => (p.hidden = p !== pane));
    tl.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => (b.classList.toggle('active', b.dataset.view === view), b.setAttribute('aria-pressed', String(b.dataset.view === view))));
    layout?.classList.toggle('wa-wide', view !== 'story');
  };
  tl.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => b.addEventListener('click', () => show(b.dataset.view!)));
  tl.querySelectorAll<HTMLElement>('[data-year]').forEach(initYear);
  show(history_.view);

  // Highlight the ribbon tick for events in view.
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const i = items.indexOf(en.target as HTMLElement);
        ticks[i]?.classList.toggle('seen', en.isIntersecting);
      }
    });
    items.forEach((li) => io.observe(li));
  }
}

// ---------------------------------------------------------------------------
// Hover previews for article links
// ---------------------------------------------------------------------------

/** What a hover card shows: title, kind, summary, image URL. */
export interface PreviewData {
  t: string;
  k?: string;
  s?: string;
  i?: string;
}

let previewSource: ((href: string) => PreviewData | null) | null = null;
let previewsReady = false;

/** Sets how a link's href maps to its preview (the editor and site differ). */
export function setPreviewSource(fn: (href: string) => PreviewData | null): void {
  previewSource = fn;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * Shows a small card when hovering or focusing a link to another article.
 * Installed once per page, with delegated listeners.
 */
export function initPreviews(): void {
  if (previewsReady || typeof document === 'undefined') return;
  previewsReady = true;
  const card = document.createElement('div');
  card.className = 'wa-hovercard';
  card.hidden = true;
  card.setAttribute('role', 'tooltip');
  document.body.appendChild(card);

  let showTimer = 0;
  let hideTimer = 0;
  let current: HTMLAnchorElement | null = null;

  const target = (el: EventTarget | null): HTMLAnchorElement | null => {
    const a = (el as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || !a.closest('.wa-article')) return null;
    if (a.closest('.wa-card, .wa-tile, .wa-pin, .wa-crumbs, .wa-map, .wa-toc, .wa-tl-card, .wa-tl-eras, .wa-hovercard')) return null;
    return a;
  };

  const hide = () => {
    clearTimeout(showTimer);
    card.hidden = true;
    current = null;
  };

  const show = (a: HTMLAnchorElement) => {
    const data = previewSource?.(a.getAttribute('href') ?? '');
    if (!data) return;
    current = a;
    card.innerHTML =
      (data.i ? `<div class="wa-hovercard-img" style="background-image:url('${esc(data.i).replace(/'/g, '%27')}')"></div>` : '') +
      `<div class="wa-hovercard-text">${data.k ? `<small>${esc(data.k)}</small>` : ''}<strong>${esc(data.t)}</strong>${data.s ? `<p>${esc(data.s)}</p>` : ''}</div>`;
    card.classList.toggle('has-img', !!data.i);
    card.hidden = false;
    const r = a.getBoundingClientRect();
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const below = r.bottom + 8 + h < window.innerHeight || r.top - 8 - h < 0;
    card.style.left = `${left}px`;
    card.style.top = `${below ? r.bottom + 8 : r.top - 8 - h}px`;
  };

  const enter = (e: Event) => {
    const a = target(e.target);
    if (!a) return;
    clearTimeout(hideTimer);
    if (a === current) return;
    clearTimeout(showTimer);
    showTimer = window.setTimeout(() => show(a), e.type === 'focusin' ? 0 : 280);
  };
  const leave = (e: Event) => {
    const a = target(e.target);
    if (!a && !(e.target as HTMLElement)?.closest?.('.wa-hovercard')) return;
    clearTimeout(showTimer);
    hideTimer = window.setTimeout(hide, 180);
  };

  // Hover only where there is a real pointer; on touch, a tap just follows the link.
  if (window.matchMedia?.('(hover: hover)').matches !== false) {
    document.addEventListener('mouseover', enter);
    document.addEventListener('mouseout', leave);
  }
  document.addEventListener('focusin', enter);
  document.addEventListener('focusout', leave);
  card.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  card.addEventListener('mouseleave', () => (hideTimer = window.setTimeout(hide, 180)));
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hide());
  // In the editor, pages change without a reload: the link under the card can vanish.
  window.addEventListener('hashchange', hide);
  document.addEventListener('mousemove', () => current && !current.isConnected && hide(), { passive: true });
  window.addEventListener('scroll', hide, true);
  document.addEventListener('click', hide);
}

// On the player site, run automatically.
if (typeof window !== 'undefined' && (window as unknown as { WF_AUTO_INIT?: boolean }).WF_AUTO_INIT) {
  const start = () => {
    initInteractive();
    // The search index doubles as preview data: { t, k, s, i, h } per published article.
    const entries = ((window as unknown as { WF_SEARCH?: (PreviewData & { h: string })[] }).WF_SEARCH ?? []);
    const byHref = new Map(entries.map((e) => [e.h, e]));
    setPreviewSource((href) => byHref.get(href.split('#')[0]) ?? null);
    initPreviews();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}
