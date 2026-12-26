/**
 * Journeys on maps: click the way, and see how far it is and how many days it takes. A map knows
 * its size from `map_width: 900 miles` in its note: the distance from its left edge to its right.
 */
export type Point = [x: number, y: number];

export interface MapScale {
  width: number;
  unit: string;
}

export function readScale(value: unknown): MapScale | null {
  const m = /^\s*(\d[\d\s,']*(?:\.\d+)?)\s*([\p{L}. ]*)$/u.exec(String(value ?? ''));
  const width = m ? Number(m[1].replace(/[\s,']/g, '')) : 0;
  return width > 0 && Number.isFinite(width) ? { width, unit: m![2].trim() || 'miles' } : null;
}

/** Points are in percent of the picture; `aspect` is its width over its height. */
export function routeLength(points: Point[], aspect: number, width: number): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += Math.hypot(points[i][0] - points[i - 1][0], (points[i][1] - points[i - 1][1]) / aspect);
  return (sum / 100) * width;
}

/** How wide the map is, when this way is known to be so long. */
export function widthFrom(points: Point[], aspect: number, distance: number): number {
  const w = distance / routeLength(points, aspect, 1);
  return Number(w.toPrecision(4));
}

/** Distances for one day, in miles; other units are worked out from these. */
export const PACES = [
  { id: 'foot', name: 'On foot', miles: 18 },
  { id: 'horse', name: 'Riding', miles: 36 },
  { id: 'cart', name: 'By cart', miles: 15 },
  { id: 'river', name: 'By river boat', miles: 40 },
  { id: 'ship', name: 'By ship', miles: 90 },
] as const;

const IN_MILES: [RegExp, number][] = [[/^(km|kilomet)/i, 1.609], [/^mi/i, 1], [/^league/i, 1 / 3], [/^met/i, 1609]];
/** A usual day's travel in the map's own unit; units nobody knows count as miles. */
export function dayPace(miles: number, unit: string): number {
  const by = IN_MILES.find(([re]) => re.test(unit))?.[1] ?? 1;
  const n = miles * by;
  return n >= 10 ? Math.round(n) : Math.round(n * 10) / 10;
}

export function travelDays(distance: number, perDay: number, slow: boolean): number {
  return perDay > 0 ? (distance / perDay) * (slow ? 2 : 1) : 0;
}

export const sayNumber = (n: number) => (n >= 100 ? Math.round(n).toLocaleString('en') : String(Math.round(n * 10) / 10));
export function sayDays(days: number): string {
  if (!days) return '';
  if (days < 0.3) return 'a few hours';
  const half = Math.round(days * 2) / 2;
  if (half === 0.5) return 'half a day';
  return `${Math.floor(half)}${half % 1 ? '½' : ''} day${half === 1 ? '' : 's'}`;
}

/** Journeys being planned, and the pace last used, so drawing the page again keeps them. */
const routes = new Map<string, { points: Point[]; names: (string | null)[] }>();
let pace: { id: string; own: Record<string, number>; slow: boolean } = { id: 'foot', own: {}, slow: false };

/** Adds the journey tool to a map. Called once by its map (shared/interactive.ts). */
export function initTravel(fig: HTMLElement): void {
  const canvas = fig.querySelector<HTMLElement>('.wa-map-canvas')!;
  const viewport = fig.querySelector<HTMLElement>('.wa-map-viewport')!;
  const img = canvas.querySelector('img')!;
  const tools = fig.querySelector<HTMLElement>('.wa-map-tools');
  const scale = readScale(fig.dataset.scale);
  /** The map's note, in the GM's editor only. */
  const self = fig.dataset.self;
  if (!tools || (!scale && !self)) return;
  const key = `${self ?? ''}|${fig.dataset.key ?? ''}`;
  const known = routes.get(key);
  let on = !!known;
  let { points, names } = known ?? { points: [] as Point[], names: [] as (string | null)[] };

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const button = el('button');
  button.type = 'button';
  button.title = 'Plan a journey';
  button.setAttribute('aria-label', 'Plan a journey');
  button.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="5" cy="18.5" r="2.2"/><circle cx="19" cy="5.5" r="2.2"/><path d="M7.2 18h7.3a3 3 0 0 0 0-6h-5a3 3 0 0 1 0-6h7.2" stroke-dasharray="2.6 2.4"/></svg>';
  tools.append(button);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'wa-route');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const panel = el('div', 'wa-travel');
  panel.hidden = true;
  const aspect = () => (img.naturalWidth ? img.naturalWidth / img.naturalHeight : 1);
  const tell = (name: string, detail: object) => fig.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
  const act = (text: string, run: () => void, cls = '') => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', run);
    return b;
  };

  function draw() {
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', String(on));
    fig.classList.toggle('routing', on);
    if (on) routes.set(key, { points, names });
    else routes.delete(key);
    svg.replaceChildren();
    canvas.querySelectorAll('.wa-stop').forEach((x) => x.remove());
    panel.hidden = !on;
    if (!on) return;
    const line = points.map((p) => p.join(',')).join(' ');
    for (const cls of ['under', 'over']) {
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      l.setAttribute('points', line);
      l.setAttribute('class', cls);
      svg.append(l);
    }
    for (const [x, y] of points) {
      const dot = el('span', 'wa-stop');
      dot.style.left = `${x}%`;
      dot.style.top = `${y}%`;
      canvas.append(dot);
    }
    show();
  }

  function show() {
    panel.replaceChildren();
    const head = el('header');
    head.append(el('strong', '', 'Journey'));
    const close = act('×', () => ((on = false), (points = []), (names = []), draw()), 'wa-travel-close');
    close.setAttribute('aria-label', 'Stop planning');
    head.append(close);
    panel.append(head);
    const undo = act('Undo last', () => (points.pop(), names.pop(), draw()));
    const again = act('Start again', () => ((points = []), (names = []), draw()));
    const steps = el('div', 'wa-travel-row');
    steps.append(undo, again);

    if (!scale) {
      panel.append(el('p', '', points.length < 2 ? 'This map has no scale yet. Click two places whose distance you know.' : 'How far is that?'));
      if (points.length < 2) return;
      const form = el('form', 'wa-travel-row');
      const far = el('input');
      far.type = 'number';
      far.min = '0';
      far.step = 'any';
      far.required = true;
      far.setAttribute('aria-label', 'Distance');
      const unit = el('input');
      unit.value = 'miles';
      unit.setAttribute('aria-label', 'Unit');
      const ok = el('button', '', 'Set the scale');
      form.append(far, unit, ok);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!(Number(far.value) > 0)) return;
        tell('wf-map-scale', { map: self, width: `${widthFrom(points, aspect(), Number(far.value))} ${unit.value.trim() || 'miles'}` });
      });
      panel.append(form, steps);
      return;
    }

    if (points.length < 2) {
      panel.append(el('p', '', points.length ? 'Now click along the way. Clicking a pin stops there.' : 'Click where they set out.'));
      if (points.length) panel.append(steps);
      return;
    }
    const distance = routeLength(points, aspect(), scale.width);
    const from = names[0];
    const to = names[names.length - 1];
    if (from || to) panel.append(el('p', 'wa-travel-way', `${from ?? 'Here'} to ${to ?? 'there'}`));
    const p = PACES.find((x) => x.id === pace.id) ?? PACES[0];
    const perDay = pace.own[`${p.id}|${scale.unit}`] ?? dayPace(p.miles, scale.unit);
    const days = travelDays(distance, perDay, pace.slow);
    const sum = el('p', 'wa-travel-sum');
    sum.setAttribute('role', 'status');
    sum.append(el('b', '', `${sayNumber(distance)} ${scale.unit}`), `, ${sayDays(days)}`);
    panel.append(sum);
    const how = el('div', 'wa-travel-row');
    const pick = el('select');
    pick.setAttribute('aria-label', 'How they travel');
    for (const x of PACES) {
      const o = el('option', '', x.name);
      o.value = x.id;
      o.selected = x.id === p.id;
      pick.append(o);
    }
    pick.addEventListener('change', () => ((pace = { ...pace, id: pick.value }), show()));
    const each = el('input');
    each.type = 'number';
    each.min = '1';
    each.value = String(perDay);
    each.setAttribute('aria-label', `${scale.unit} a day`);
    each.addEventListener('change', () => {
      if (Number(each.value) > 0) pace = { ...pace, own: { ...pace.own, [`${p.id}|${scale.unit}`]: Number(each.value) } };
      show();
    });
    how.append(pick, each, el('span', '', `${scale.unit} a day`));
    const rough = el('label');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = pace.slow;
    box.addEventListener('change', () => ((pace = { ...pace, slow: box.checked }), show()));
    rough.append(box, ' Rough ground or bad weather (half speed)');
    panel.append(how, rough, steps);
    if (self) {
      const go = el('form', 'wa-travel-row wa-travel-go');
      const n = el('input');
      n.type = 'number';
      n.min = '0';
      n.value = String(Math.max(1, Math.ceil(days - 0.25)));
      n.setAttribute('aria-label', 'Days to move the calendar on');
      go.append('They arrive after', n, 'days', el('button', '', 'Travel'));
      go.title = 'Moves the calendar on, and writes the journey in the session’s quick notes';
      go.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = `Travelled ${from ? `from ${from} ` : ''}${to ? `to ${to} ` : ''}${p.name.charAt(0).toLowerCase()}${p.name.slice(1)}: ${sayNumber(distance)} ${scale.unit}, ${n.value} day${n.value === '1' ? '' : 's'}`;
        tell('wf-travel', { days: Number(n.value), text });
        // They are there now: the next leg starts here.
        points = points.slice(-1);
        names = names.slice(-1);
        draw();
      });
      panel.append(go);
    }
  }

  button.addEventListener('click', (e) => {
    e.stopPropagation();
    on = !on;
    if (!on) (points = []), (names = []);
    draw();
  });
  // Before the pins' own clicks, and the editor's.
  viewport.addEventListener(
    'click',
    (e) => {
      // The buttons and layer switches on the map still work.
      if (!on || (e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      if (fig.dataset.dragged) return;
      const pin = (e.target as HTMLElement).closest<HTMLElement>('.wa-pin');
      const r = canvas.getBoundingClientRect();
      const at: Point = pin ? [parseFloat(pin.style.left), parseFloat(pin.style.top)] : [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100];
      if (at.some((v) => !(v >= 0 && v <= 100))) return;
      points.push([Math.round(at[0] * 100) / 100, Math.round(at[1] * 100) / 100]);
      names.push((e.target as HTMLElement).closest<HTMLElement>('.wa-pin, .wa-region')?.dataset.label ?? null);
      draw();
    },
    true,
  );
  // Two quick clicks are two stops, not a zoom.
  viewport.addEventListener('dblclick', (e) => on && e.stopPropagation(), true);
  panel.addEventListener('click', (e) => e.stopPropagation());
  canvas.append(svg);
  // Under the map, so it hides none of it.
  viewport.after(panel);
  if (img.complete) draw();
  else img.addEventListener('load', draw, { once: true });
}
