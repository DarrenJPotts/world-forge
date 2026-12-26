/** Draws the web of the world (shared/web.ts) in the browser, and lets you drill into it. */
import { factionTies, memberships, REVERSE, type WebData, type WebEdge, type WebGroup } from './web';

type View = 'all' | 'factions' | 'people';
interface Point { x: number; y: number; vx: number; vy: number; held?: boolean }
interface State { view: View; trail: number[]; depth: number; open: Set<number>; picked: number | null; colour: 'cat' | 'faction'; offGroups: Set<WebGroup>; cats: Map<string, boolean>; hubs: boolean; loose: boolean; cam: { x: number; y: number; s: number } | null }

/** Where things were, so the web stays put when the page is drawn again after an edit. */
const places = new Map<string, { x: number; y: number }>();
let last: State | null = null;
/** The note the address asked for, once shown: drawing the page again must not go back to it. */
let asked: string | null = null;
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => (asked = null));

const COLOURS = ['#b5654a', '#7f9fb0', '#8fa37a', '#c2a25c', '#9a84b8', '#5f9e95', '#b87a94', '#a39a86', '#6f86c4', '#c08552', '#79a35f', '#8d8d95'];
const WORDS: Partial<Record<WebGroup, string>> = { family: 'Family', ally: 'Allies', enemy: 'Enemies', mentor: 'Mentors and students', faction: 'Membership', other: 'Other relations', tie: 'Tied to', link: 'Linked notes' };
const ORDER: WebGroup[] = ['faction', 'family', 'ally', 'enemy', 'mentor', 'other', 'tie', 'link'];
const CONNECT: [string, string][] = [['faction', 'is a member of'], ['leads', 'leads'], ['allies', 'is an ally of'], ['enemies', 'is an enemy of'], ['parents', 'is a child of'], ['children', 'is a parent of'], ['spouse', 'is married to'], ['siblings', 'is a sibling of'], ['mentor', 'is taught by'], ['students', 'teaches']];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export function initWeb(root: HTMLElement): void {
  root.dataset.ready = '1';
  const d = JSON.parse(root.querySelector('script')!.textContent!) as WebData;
  const canvas = root.querySelector('canvas')!;
  const g = canvas.getContext('2d')!;
  const panel = root.querySelector<HTMLElement>('.wa-web-panel')!;
  const trailBar = root.querySelector<HTMLElement>('.wa-web-trail')!;
  const hint = root.querySelector<HTMLElement>('.wa-g-hint')!;
  const search = root.querySelector<HTMLInputElement>('.wa-g-search')!;
  const css = getComputedStyle(root);
  const colour = (name: string, or: string) => css.getPropertyValue(name).trim() || or;
  const lines: Record<WebGroup, string> = { family: colour('--g-family', '#d8b66a'), ally: colour('--g-ally', '#6fbf73'), enemy: colour('--g-enemy', '#e0756a'), mentor: colour('--g-mentor', '#a98be0'), faction: colour('--g-faction', '#5fa8d3'), other: colour('--g-other', '#8f9896'), tie: colour('--g-faction', '#5fa8d3'), link: colour('--paper-edge', '#3b4447') };
  const ink = colour('--ink', '#dad5c7');
  const soft = colour('--ink-soft', '#a0a7a3');
  const paper = colour('--paper', '#121517');
  const amber = colour('--gm-ink', '#d6a452');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const n = d.nodes.length;
  const key = (i: number) => d.nodes[i].p ?? d.nodes[i].u;
  const touching: WebEdge[][] = d.nodes.map(() => []);
  for (const e of d.edges) {
    touching[e[0]].push(e);
    touching[e[1]].push(e);
  }
  const other = (e: WebEdge, i: number) => (e[0] === i ? e[1] : e[0]);
  const factionsOf = memberships(d);
  const ties = factionTies(d);
  const factionList = d.nodes.map((_, i) => i).filter((i) => d.nodes[i].f);

  const state: State = last ?? { view: 'all', trail: [], depth: 1, open: new Set(), picked: null, colour: 'cat', offGroups: new Set(), cats: new Map(), hubs: false, loose: false, cam: null };
  // Notes come and go between drawings, and with them the numbers they go by.
  const again = (last as (State & { keys?: string[] }) | null)?.keys;
  if (again) {
    const now = new Map(d.nodes.map((_, i) => [key(i), i]));
    const move = (i: number) => now.get(again[i]);
    const known = (list: Iterable<number>) => [...list].map(move).filter((i): i is number => i !== undefined);
    state.trail = known(state.trail);
    state.open = new Set(known(state.open));
    state.picked = state.picked === null ? null : move(state.picked) ?? null;
  }
  // On the player site an article's link to the web names it in the address.
  const link = /^#web=(.+)$/.exec(location.hash)?.[1];
  if (link && d.focus === undefined) {
    const i = d.nodes.findIndex((x) => x.u === decodeURIComponent(link));
    if (i >= 0) d.focus = i;
  }
  if (d.focus !== undefined && asked !== key(d.focus)) {
    asked = key(d.focus);
    if (state.trail[state.trail.length - 1] !== d.focus) {
      state.trail = [d.focus];
      state.open.clear();
      state.view = 'all';
      state.cam = null;
    }
    state.picked = d.focus;
  }
  last = state;
  (last as State & { keys?: string[] }).keys = d.nodes.map((_, i) => key(i));
  const catOn = (c: number) => state.cats.get(d.cats[c].label) ?? !d.cats[c].off;

  // ---- What is shown ----
  let shown: number[] = [];
  let edges: { a: number; b: number; group: WebGroup; word: string; gm: boolean; weight: number }[] = [];
  let hidden = new Map<number, number>();
  let hulls: { f: number; of: number[] }[] = [];
  const point: Point[] = d.nodes.map((_, i) => {
    const p = places.get(key(i));
    const a = i * 2.399963; // spread evenly, the same each time
    const r = 26 * Math.sqrt(i + 1);
    return { x: p?.x ?? Math.cos(a) * r, y: p?.y ?? Math.sin(a) * r, vx: 0, vy: 0 };
  });
  const focus = () => (state.trail.length ? state.trail[state.trail.length - 1] : null);
  const allowed = (e: WebEdge) => !state.offGroups.has(e[2]) && !(state.view === 'people' && e[2] === 'link');
  const noteOn = (i: number) => (catOn(d.nodes[i].c) || !!d.nodes[i].f) && (state.hubs || !d.nodes[i].h);

  function work() {
    const f = focus();
    hidden = new Map();
    if (f === null && state.view === 'factions') {
      const use = ties.filter((t) => !state.offGroups.has(t.group));
      shown = factionList;
      edges = use.map((t) => ({ a: t.a, b: t.b, group: t.group, word: t.through.length === 1 ? t.through[0][3] : `${t.through.length} ties`, gm: false, weight: t.through.length }));
      hulls = [];
    } else {
      const set = new Set<number>();
      if (f !== null) {
        set.add(f);
        const from = (list: Iterable<number>, typedOnly: boolean) => {
          for (const i of [...list]) for (const e of touching[i]) if (allowed(e) && noteOn(other(e, i)) && (!typedOnly || (e[2] !== 'link' && !(e[2] === 'tie' && e[3] === 'linked')))) set.add(other(e, i));
        };
        for (let k = 0; k < state.depth; k++) from(set, false);
        // One step further along real relationships: a member's family, a friend's enemies.
        from(set, true);
        from([...state.open].filter((i) => set.has(i)), false);
      } else for (let i = 0; i < n; i++) if (noteOn(i) && (state.loose || touching[i].some((e) => allowed(e) && noteOn(other(e, i))))) set.add(i);
      shown = [...set];
      edges = d.edges.filter((e) => allowed(e) && set.has(e[0]) && set.has(e[1])).map(([a, b, group, word, gm]) => ({ a, b, group, word, gm: !!gm, weight: 1 }));
      if (f !== null)
        for (const i of shown) {
          const more = new Set(touching[i].filter((e) => allowed(e) && noteOn(other(e, i)) && !set.has(other(e, i))).map((e) => other(e, i))).size;
          if (more) hidden.set(i, more);
        }
      hulls = factionList.filter((x) => set.has(x)).map((x) => ({ f: x, of: shown.filter((i) => factionsOf[i][0] === x) })).filter((h) => h.of.length);
    }
    alpha = Math.max(alpha, 0.6);
    // Settle most of the way before showing it, so it doesn't fly apart on screen.
    for (let k = 0; k < (still ? 300 : 90); k++) step();
    if (still) alpha = 0;
    draw();
    run();
    controls();
  }

  // ---- Forces ----
  let alpha = 1;
  const degree = (i: number) => touching[i].length;
  const radius = (i: number) => (state.view === 'factions' && focus() === null ? 13 + Math.min(12, d.nodes.filter((_, j) => factionsOf[j].includes(i)).length * 1.6) : (d.nodes[i].f ? 9 : 5) + Math.min(9, Math.sqrt(degree(i)) * 1.5) + (i === focus() ? 5 : 0));
  function step() {
    if (alpha < 0.004) return;
    alpha *= 0.975;
    const few = shown.length < 40 ? 1.6 : 1;
    const push = 1500 * few;
    for (let i = 0; i < shown.length; i++) {
      const p = point[shown[i]];
      for (let j = i + 1; j < shown.length; j++) {
        const q = point[shown[j]];
        let dx = p.x - q.x;
        let dy = p.y - q.y;
        let dd = dx * dx + dy * dy;
        if (dd > 360_000) continue;
        if (dd < 1) {
          dx = (i % 7) - 3 + 0.5;
          dy = (j % 5) - 2 + 0.5;
          dd = 25;
        }
        const k = (push * alpha) / Math.max(dd, 60);
        p.vx += (dx / Math.sqrt(dd)) * k * 4;
        p.vy += (dy / Math.sqrt(dd)) * k * 4;
        q.vx -= (dx / Math.sqrt(dd)) * k * 4;
        q.vy -= (dy / Math.sqrt(dd)) * k * 4;
      }
    }
    const count = new Map<number, number>();
    for (const e of edges) {
      count.set(e.a, (count.get(e.a) ?? 0) + 1);
      count.set(e.b, (count.get(e.b) ?? 0) + 1);
    }
    for (const e of edges) {
      const p = point[e.a];
      const q = point[e.b];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const dist = Math.hypot(dx, dy) || 1;
      const rest = (e.group === 'link' ? 90 : e.group === 'enemy' ? 130 : 70) * few * (state.view === 'factions' && focus() === null ? 1.7 : 1);
      const [ca, cb] = [count.get(e.a)!, count.get(e.b)!];
      const k = (((dist - rest) / dist) * alpha * (e.group === 'link' ? 0.35 : 0.7)) / Math.min(ca, cb);
      const lean = ca / (ca + cb);
      q.vx -= dx * k * lean;
      q.vy -= dy * k * lean;
      p.vx += dx * k * (1 - lean);
      p.vy += dy * k * (1 - lean);
    }
    const f = focus();
    for (const i of shown) {
      const p = point[i];
      const home = factionsOf[i][0];
      if (home !== undefined && f === null && state.view !== 'factions') {
        p.vx += (point[home].x - p.x) * 0.02 * alpha;
        p.vy += (point[home].y - p.y) * 0.02 * alpha;
      }
      const pull = i === f ? 0.2 : 0.035;
      p.vx -= p.x * pull * alpha;
      p.vy -= p.y * pull * alpha;
      p.vx *= 0.6;
      p.vy *= 0.6;
      if (!p.held) {
        p.x += p.vx;
        p.y += p.vy;
      }
    }
  }
  let frame = 0;
  function run() {
    if (frame || still) return;
    const tick = () => {
      frame = 0;
      if (!root.isConnected) return;
      step();
      draw();
      if (alpha > 0.004) frame = requestAnimationFrame(tick);
      else for (const i of shown) places.set(key(i), { x: point[i].x, y: point[i].y });
    };
    frame = requestAnimationFrame(tick);
  }

  // ---- Drawing ----
  const pictures = new Map<string, HTMLImageElement>();
  const picture = (src: string) => {
    let img = pictures.get(src);
    if (!img) {
      img = new Image();
      img.onload = () => draw();
      img.src = src;
      pictures.set(src, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  };
  let cam = state.cam ?? { x: 0, y: 0, s: 1 };
  let userMoved = !!state.cam;
  let size = { w: 0, h: 0 };
  let hover: number | null = null;
  const factionColour = (i: number) => {
    const f = d.nodes[i].f ? i : factionsOf[i][0];
    return f === undefined ? '#5c6664' : COLOURS[factionList.indexOf(f) % COLOURS.length];
  };
  const colourOf = (i: number) => (state.colour === 'faction' ? factionColour(i) : COLOURS[d.nodes[i].c % COLOURS.length]);
  function fit() {
    if (!shown.length || !size.w) return;
    const xs = shown.map((i) => point[i].x);
    const ys = shown.map((i) => point[i].y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const side = panel.hidden || size.w < 700 ? 0 : panel.offsetWidth;
    const s = Math.min(1.8, Math.max(0.08, Math.min((size.w - side - 90) / Math.max(60, x1 - x0), (size.h - 90) / Math.max(60, y1 - y0))));
    cam = { x: (x0 + x1) / 2 + side / 2 / s, y: (y0 + y1) / 2, s };
  }
  const screen = (i: number) => ({ x: (point[i].x - cam.x) * cam.s + size.w / 2, y: (point[i].y - cam.y) * cam.s + size.h / 2 });

  function hullOf(ids: number[]): [number, number][] {
    // Round every point, so one person still makes a shape.
    const pts = ids.flatMap((i) => Array.from({ length: 8 }, (_, k): [number, number] => {
      const s = screen(i);
      const r = (radius(i) + 16) * cam.s;
      return [s.x + Math.cos((k * Math.PI) / 4) * r, s.y + Math.sin((k * Math.PI) / 4) * r];
    })).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list: [number, number][]) => {
      const out: [number, number][] = [];
      for (const p of list) {
        while (out.length > 1 && (out[out.length - 1][0] - out[out.length - 2][0]) * (p[1] - out[out.length - 2][1]) - (out[out.length - 1][1] - out[out.length - 2][1]) * (p[0] - out[out.length - 2][0]) <= 0) out.pop();
        out.push(p);
      }
      return out.slice(0, -1);
    };
    return [...half(pts), ...half([...pts].reverse())];
  }

  function draw() {
    const dpr = devicePixelRatio || 1;
    if (!size.w) return;
    if (!userMoved) fit();
    state.cam = userMoved ? cam : null;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    const lit = hover ?? state.picked;
    const near = new Set<number>();
    if (lit !== null) {
      near.add(lit);
      for (const e of edges) if (e.a === lit || e.b === lit) near.add(e.a).add(e.b);
    }
    const strong = hover !== null || (lit !== null && lit !== focus() && near.size > 1);
    const q = search.value.trim().toLowerCase();
    const found = (i: number) => !q || d.nodes[i].t.toLowerCase().includes(q);
    for (const h of hulls) {
      const c = COLOURS[factionList.indexOf(h.f) % COLOURS.length];
      g.beginPath();
      hullOf([h.f, ...h.of]).forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.globalAlpha = strong && !near.has(h.f) ? 0.03 : 0.09;
      g.fillStyle = c;
      g.fill();
      g.globalAlpha *= 2.6;
      g.strokeStyle = c;
      g.lineWidth = 1;
      g.stroke();
    }
    for (const e of edges) {
      const a = screen(e.a);
      const b = screen(e.b);
      const on = lit !== null && (e.a === lit || e.b === lit);
      g.globalAlpha = on ? 1 : strong ? 0.12 : e.group === 'link' ? 0.75 : e.group === 'tie' ? 0.45 : 0.85;
      g.strokeStyle = on && e.group === 'link' ? soft : lines[e.group];
      g.lineWidth = (e.group === 'link' || e.group === 'tie' ? 1 : 1.8) * (on ? 1.5 : 1) + (e.weight > 1 ? Math.min(6, e.weight * 0.6) : 0);
      g.setLineDash(e.group === 'tie' ? [3, 4] : e.group === 'enemy' ? [7, 4] : []);
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
      if (on && e.word !== 'linked' && Math.hypot(a.x - b.x, a.y - b.y) > 70) {
        const word = lit === e.a ? e.word : REVERSE[e.word] ?? e.word;
        g.setLineDash([]);
        g.font = `italic 12px ${css.getPropertyValue('--wa-serif') || 'serif'}`;
        g.textAlign = 'center';
        g.lineWidth = 4;
        g.strokeStyle = paper;
        g.strokeText(word, (a.x + b.x) / 2, (a.y + b.y) / 2 + 4);
        g.fillStyle = e.gm ? amber : lines[e.group];
        g.fillText(word, (a.x + b.x) / 2, (a.y + b.y) / 2 + 4);
      }
    }
    g.setLineDash([]);
    const labels: { i: number; x: number; y: number; w: number; r: number }[] = [];
    for (const i of shown) {
      const { x, y } = screen(i);
      const r = Math.max(2.5, radius(i) * Math.min(1.6, Math.max(0.45, cam.s)));
      if (x < -80 || y < -40 || x > size.w + 80 || y > size.h + 40) continue;
      const node = d.nodes[i];
      g.globalAlpha = (strong && !near.has(i)) || !found(i) ? 0.18 : 1;
      const shape = () => {
        g.beginPath();
        if (node.f) {
          // A shield for a faction.
          g.moveTo(x - r, y - r * 0.9);
          g.lineTo(x + r, y - r * 0.9);
          g.lineTo(x + r, y + r * 0.15);
          g.quadraticCurveTo(x + r * 0.8, y + r * 0.9, x, y + r * 1.25);
          g.quadraticCurveTo(x - r * 0.8, y + r * 0.9, x - r, y + r * 0.15);
          g.closePath();
        } else g.arc(x, y, r, 0, Math.PI * 2);
      };
      shape();
      g.fillStyle = colourOf(i);
      g.fill();
      const img = node.i && r > 11 ? picture(node.i) : null;
      if (img) {
        g.save();
        shape();
        g.clip();
        const k = Math.max((r * 2) / img.naturalWidth, (r * 2.3) / img.naturalHeight);
        g.drawImage(img, x - (img.naturalWidth * k) / 2, y - r, img.naturalWidth * k, img.naturalHeight * k);
        g.restore();
        shape();
      }
      const on = i === lit || i === focus();
      g.lineWidth = on ? 3 : img || node.f ? 1.6 : 0.8;
      g.strokeStyle = on ? ink : node.f ? '#c9cfca' : 'rgba(220,224,218,.55)';
      g.stroke();
      const more = hidden.get(i);
      if (more && cam.s > 0.5) {
        g.font = `600 10px ${css.getPropertyValue('--wa-heading') || 'sans-serif'}`;
        g.textAlign = 'left';
        g.fillStyle = soft;
        g.fillText(`+${more}`, x + r + 3, y - r + 4);
      }
      labels.push({ i, x, y: y + r * (node.f ? 1.25 : 1) + 13, w: 0, r });
    }
    // Names: the picked and most joined first, and none over another.
    const taken: [number, number, number, number][] = [];
    const first = (l: { i: number }) => (l.i === lit ? 1e6 : 0) + (near.has(l.i) ? 1e4 : 0) + (q && found(l.i) ? 1e5 : 0) + (d.nodes[l.i].f ? 500 : 0) + degree(l.i);
    for (const l of labels.sort((a, b) => first(b) - first(a))) {
      const node = d.nodes[l.i];
      if ((strong && !near.has(l.i)) || !found(l.i)) continue;
      g.font = `${node.f ? 700 : 600} ${node.f ? 14 : 12.5}px ${css.getPropertyValue('--wa-heading') || 'sans-serif'}`;
      const text = node.t.length > 30 ? `${node.t.slice(0, 28)}…` : node.t;
      const w = g.measureText(text).width;
      const box: [number, number, number, number] = [l.x - w / 2 - 3, l.y - 12, l.x + w / 2 + 3, l.y + 4];
      if (l.i !== lit && taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
      taken.push(box);
      g.globalAlpha = 1;
      g.textAlign = 'center';
      g.lineWidth = 4;
      g.lineJoin = 'round';
      g.strokeStyle = paper;
      g.strokeText(text, l.x, l.y);
      g.fillStyle = node.g ? '#b9bdb6' : ink;
      g.fillText(text, l.x, l.y);
    }
    g.globalAlpha = 1;
  }

  // ---- The panel beside it ----
  const name = (i: number, cls = '') => {
    const b = el('button', `wa-web-name ${cls}`, d.nodes[i].t);
    b.type = 'button';
    b.addEventListener('click', () => pick(i));
    b.addEventListener('mouseenter', () => ((hover = shown.includes(i) ? i : null), draw()));
    b.addEventListener('mouseleave', () => ((hover = null), draw()));
    return b;
  };
  function controls() {
    root.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => {
      const on = state.view === b.dataset.view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    root.querySelectorAll<HTMLInputElement>('[data-group]').forEach((b) => (b.checked = !state.offGroups.has(b.dataset.group as WebGroup)));
    root.querySelectorAll<HTMLInputElement>('[data-cat]').forEach((b) => (b.checked = catOn(Number(b.dataset.cat))));
    root.querySelectorAll<HTMLInputElement>('[name=wa-web-colour]').forEach((b) => (b.checked = b.value === state.colour));
    root.querySelector<HTMLInputElement>('[data-hubs]')!.checked = state.hubs;
    root.querySelector<HTMLInputElement>('[data-loose]')!.checked = state.loose;
    trailBar.hidden = !state.trail.length;
    trailBar.replaceChildren();
    if (state.trail.length) {
      const back = (to: number) => () => {
        state.trail = state.trail.slice(0, to);
        state.open.clear();
        state.picked = focus();
        userMoved = false;
        work();
        show();
      };
      const all = el('button', 'wa-web-crumb', state.view === 'factions' ? 'Factions' : state.view === 'people' ? 'Relationships' : 'Everything');
      all.type = 'button';
      all.addEventListener('click', back(0));
      trailBar.append(all);
      state.trail.forEach((i, k) => {
        const b = el('button', 'wa-web-crumb', d.nodes[i].t);
        b.type = 'button';
        if (k === state.trail.length - 1) b.setAttribute('aria-current', 'true');
        else b.addEventListener('click', back(k + 1));
        trailBar.append(' › ', b);
      });
      const label = el('label', 'wa-web-depth', 'Steps out');
      const range = el('input');
      range.type = 'range';
      range.min = '1';
      range.max = '4';
      range.value = String(state.depth);
      range.addEventListener('input', () => {
        state.depth = Number(range.value);
        out.textContent = range.value;
        userMoved = false;
        work();
      });
      const out = el('output', '', String(state.depth));
      label.append(range, out);
      trailBar.append(label);
    }
    const loose = d.nodes.filter((_, i) => noteOn(i) && !touching[i].length).length;
    const what = state.view === 'factions' && !state.trail.length ? ['faction', 'factions'] : ['note', 'notes'];
    hint.textContent = `${shown.length} ${what[shown.length === 1 ? 0 : 1]}, ${edges.length} ${edges.length === 1 ? 'connection' : 'connections'}. Click to see what something is joined to; double-click to look closer.${loose && !state.loose && !state.trail.length && state.view === 'all' ? ` ${loose} with no links ${loose === 1 ? 'is' : 'are'} left out.` : ''}`;
  }

  function show() {
    const i = state.picked;
    panel.hidden = i === null;
    panel.replaceChildren();
    if (i === null) return;
    const node = d.nodes[i];
    const head = el('header');
    const h = el('h3');
    const a = el('a', '', node.t);
    a.href = node.u;
    h.append(a);
    const close = el('button', 'wa-web-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => pick(null));
    head.append(h, close);
    panel.append(head, el('p', 'wa-web-kind', `${node.k}${node.g ? ' · only you see it' : ''}`));
    if (node.s) panel.append(el('p', 'wa-web-about', node.s));
    const acts = el('div', 'wa-web-acts');
    const act = (text: string, run: () => void) => {
      const b = el('button', 'wa-chip', text);
      b.type = 'button';
      b.addEventListener('click', run);
      acts.append(b);
    };
    if (focus() !== i) act('Look closer', () => drill(i));
    if (state.trail.length && hidden.has(i)) act(`Show ${hidden.get(i)} more`, () => {
      state.open.add(i);
      userMoved = false;
      work();
      show();
    });
    const open = el('a', 'wa-chip', 'Open the article');
    open.href = node.u;
    acts.append(open);
    panel.append(acts);

    const section = (title: string, group: WebGroup, items: (string | Node)[][]) => {
      const s = el('section', `g-${group}`);
      s.append(el('h4', '', title));
      const ul = el('ul');
      for (const parts of items) {
        const li = el('li');
        li.append(...parts);
        ul.append(li);
      }
      s.append(ul);
      panel.append(s);
    };
    const mine = (gr: WebGroup) => touching[i].filter((e) => e[2] === gr).sort((x, y) => d.nodes[other(x, i)].t.localeCompare(d.nodes[other(y, i)].t));
    if (node.f) {
      const inside = d.nodes.map((_, j) => j).filter((j) => factionsOf[j].includes(i));
      const wordOf = (j: number) => touching[j].find((e) => other(e, j) === i && e[2] === 'faction');
      if (inside.length) section(`Members (${inside.length})`, 'faction', inside.map((j) => {
        const e = wordOf(j);
        const word = e ? (e[0] === i ? e[3] : REVERSE[e[3]] ?? e[3]) : 'kept in its folder';
        return [name(j), word === 'member' ? '' : el('small', '', ` ${word}`)];
      }));
      const joined = ties.filter((t) => t.a === i || t.b === i);
      if (joined.length) section('Ties to other factions', 'tie', joined.map((t) => {
        const why = el('small', 'wa-web-why');
        t.through.slice(0, 4).forEach((e, k) => {
          if (k) why.append('; ');
          if (e[3] === 'in both') why.append(d.nodes[e[0]].t, ' is in both');
          else if (d.nodes[e[0]].f && d.nodes[e[1]].f) why.append(e[2] === 'tie' ? 'linked with each other' : `${d.nodes[e[1]].t}: ${e[3]} of ${d.nodes[e[0]].t}`);
          else why.append(d.nodes[e[0]].t, e[2] === 'link' || e[2] === 'tie' ? ' is linked with ' : `${/s$/.test(d.nodes[e[0]].t) ? '’' : '’s'} ${e[3]}: `, d.nodes[e[1]].t);
        });
        if (t.through.length > 4) why.append(`; and ${t.through.length - 4} more`);
        return [name(t.a === i ? t.b : t.a, `g-${t.group}`), why];
      }));
    }
    for (const gr of ORDER) {
      const list = mine(gr).filter((e) => !node.f || (gr === 'faction' || (gr === 'tie' && e[3] !== 'linked') ? !factionsOf[other(e, i)].includes(i) : true));
      if (!list.length) continue;
      section(WORDS[gr]!, gr, list.map((e) => {
        const word = e[0] === i ? e[3] : REVERSE[e[3]] ?? e[3];
        const small = el('small', e[4] ? 'gm' : '', word === 'linked' ? '' : ` ${word}${e[4] ? ' (only you know)' : ''}`);
        return [name(other(e, i)), small];
      }));
    }
    if (d.edit && node.p) panel.append(connectForm(i));
  }

  /** Joins this note to another: the editor writes it in the note's details. */
  function connectForm(i: number) {
    const form = el('form', 'wa-web-connect');
    form.append(el('h4', '', 'Add a relationship'));
    const how = el('select');
    how.setAttribute('aria-label', 'Relationship');
    for (const [k, text] of CONNECT) {
      const o = el('option', '', text);
      o.value = k;
      how.append(o);
    }
    const who = el('input');
    who.setAttribute('list', 'wa-web-names');
    who.placeholder = 'Name…';
    who.setAttribute('aria-label', 'Who');
    const secret = el('label');
    const box = el('input');
    box.type = 'checkbox';
    secret.append(box, ' Only I know');
    const add = el('button', 'wa-chip', 'Add');
    const msg = el('p', 'wa-web-msg');
    msg.setAttribute('role', 'status');
    form.append(el('span', 'wa-web-who', d.nodes[i].t), how, who, secret, add, msg);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const to = byName(who.value);
      if (to === null || to === i) return void (msg.textContent = 'Choose a note from the list.');
      msg.textContent = 'Saving…';
      root.dispatchEvent(new CustomEvent('wf-connect', { bubbles: true, detail: { from: d.nodes[i].p, to: d.nodes[to].p, key: `${box.checked ? 'gm_' : ''}${how.value}`, done: (text: string) => (msg.textContent = text) } }));
    });
    return form;
  }

  const byName = (text: string): number | null => {
    const q = text.trim().toLowerCase();
    if (!q) return null;
    const exact = d.nodes.findIndex((x) => x.t.toLowerCase() === q);
    if (exact >= 0) return exact;
    const starts = d.nodes.findIndex((x) => x.t.toLowerCase().startsWith(q));
    const within = starts >= 0 ? starts : d.nodes.findIndex((x) => x.t.toLowerCase().includes(q));
    return within >= 0 ? within : null;
  };
  function pick(i: number | null) {
    state.picked = i;
    hover = null;
    show();
    // Something out of view (or filtered out) is drilled into, so it can be seen.
    if (i !== null && !shown.includes(i)) return drill(i);
    if (i !== null && userMoved) {
      const s = screen(i);
      const side = size.w < 700 ? 0 : panel.offsetWidth;
      if (s.x < 30 || s.y < 30 || s.x > size.w - side - 30 || s.y > size.h - 30) cam = { ...cam, x: point[i].x + side / 2 / cam.s, y: point[i].y };
    }
    draw();
  }
  function drill(i: number) {
    if (focus() === i) return;
    const back = state.trail.indexOf(i);
    state.trail = back >= 0 ? state.trail.slice(0, back + 1) : [...state.trail, i];
    state.open.clear();
    state.picked = i;
    hover = null;
    userMoved = false;
    work();
    show();
  }

  // ---- Mouse, touch, keys ----
  const hit = (e: { clientX: number; clientY: number }): number | null => {
    const box = canvas.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    let best: number | null = null;
    let near = Infinity;
    for (const i of shown) {
      const s = screen(i);
      const dist = Math.hypot(s.x - x, s.y - y);
      const r = Math.max(9, radius(i) * Math.min(1.6, Math.max(0.45, cam.s)) + 4);
      if (dist < r && dist < near) {
        near = dist;
        best = i;
      }
    }
    return best;
  };
  const zoom = (k: number, cx = size.w / 2, cy = size.h / 2) => {
    const s = Math.min(5, Math.max(0.06, cam.s * k));
    cam = { x: cam.x + (cx - size.w / 2) * (1 / cam.s - 1 / s), y: cam.y + (cy - size.h / 2) * (1 / cam.s - 1 / s), s };
    userMoved = true;
    draw();
  };
  const down = new Map<number, { x: number; y: number }>();
  let grabbed: number | null = null;
  let moved = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = 0;
    if (down.size === 1) grabbed = hit(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    const was = down.get(e.pointerId);
    if (!was) {
      const h = hit(e);
      canvas.style.cursor = h === null ? 'grab' : 'pointer';
      if (h !== hover) {
        hover = h;
        draw();
      }
      return;
    }
    const dx = e.clientX - was.x;
    const dy = e.clientY - was.y;
    if (down.size === 2) {
      const [o] = [...down.entries()].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
      const box = canvas.getBoundingClientRect();
      const before = Math.hypot(was.x - o.x, was.y - o.y);
      const after = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      if (before > 5) zoom(after / before, (o.x + e.clientX) / 2 - box.left, (o.y + e.clientY) / 2 - box.top);
      moved += 10;
    } else {
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 5) {
        userMoved = true;
        if (grabbed !== null) {
          const p = point[grabbed];
          p.held = true;
          p.x += dx / cam.s;
          p.y += dy / cam.s;
          alpha = Math.max(alpha, 0.25);
          run();
        } else cam = { ...cam, x: cam.x - dx / cam.s, y: cam.y - dy / cam.s };
        draw();
      }
    }
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  const up = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    if (grabbed !== null) point[grabbed].held = false;
    if (moved <= 5 && e.type === 'pointerup') pick(hit(e));
    grabbed = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => {
    if (hover !== null) {
      hover = null;
      draw();
    }
  });
  canvas.addEventListener('dblclick', (e) => {
    const h = hit(e);
    if (h !== null) drill(h);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const box = canvas.getBoundingClientRect();
    zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004), e.clientX - box.left, e.clientY - box.top);
  }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const go: Record<string, [number, number]> = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60] };
    if (go[e.key]) {
      cam = { ...cam, x: cam.x + go[e.key][0] / cam.s, y: cam.y + go[e.key][1] / cam.s };
      userMoved = true;
      draw();
    } else if (e.key === '+' || e.key === '=') zoom(1.3);
    else if (e.key === '-') zoom(1 / 1.3);
    else if (e.key === 'Enter' && state.picked !== null) drill(state.picked);
    else if (e.key === 'Escape' && state.picked !== null) pick(null);
    else return;
    e.preventDefault();
  });
  root.querySelector('.wa-map-tools')!.addEventListener('click', (e) => {
    const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'in') zoom(1.4);
    if (act === 'out') zoom(1 / 1.4);
    if (act === 'fit') {
      userMoved = false;
      draw();
    }
    if (act === 'full') void (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen?.().catch(() => undefined));
  });
  root.querySelector('.wa-web-views')!.addEventListener('click', (e) => {
    const view = (e.target as Element).closest<HTMLElement>('[data-view]')?.dataset.view as View | undefined;
    if (!view) return;
    state.view = view;
    state.trail = [];
    state.open.clear();
    if (state.picked !== null && view === 'factions' && !d.nodes[state.picked].f) state.picked = null;
    userMoved = false;
    alpha = 1;
    work();
    show();
  });
  root.querySelector('.wa-web-options')!.addEventListener('change', (e) => {
    const box = e.target as HTMLInputElement;
    if (box.dataset.group) state.offGroups[box.checked ? 'delete' : 'add'](box.dataset.group as WebGroup);
    else if (box.dataset.cat) state.cats.set(d.cats[Number(box.dataset.cat)].label, box.checked);
    else if ('hubs' in box.dataset) state.hubs = box.checked;
    else if ('loose' in box.dataset) state.loose = box.checked;
    else if (box.name === 'wa-web-colour') state.colour = box.value as State['colour'];
    work();
    show();
  });
  const names = root.querySelector('datalist')!;
  names.append(...[...new Set(d.nodes.map((x) => x.t))].sort((a, b) => a.localeCompare(b)).map((t) => {
    const o = el('option');
    o.value = t;
    return o;
  }));
  const choose = () => {
    const i = byName(search.value);
    if (i === null) return;
    search.value = '';
    pick(i);
    if (focus() !== i) drill(i);
  };
  search.addEventListener('input', () => {
    // Chosen from the list.
    if (d.nodes.some((x) => x.t === search.value)) choose();
    else draw();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    choose();
  });
  root.querySelectorAll<HTMLElement>('[data-dot]').forEach((b) => (b.style.background = COLOURS[Number(b.dataset.dot) % COLOURS.length]));

  const measure = () => {
    const box = canvas.parentElement!.getBoundingClientRect();
    if (!box.width || (box.width === size.w && box.height === size.h)) return;
    size = { w: box.width, h: box.height };
    const dpr = devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    draw();
  };
  new ResizeObserver(measure).observe(canvas.parentElement!);
  measure();
  show();
  work();
  void document.fonts?.ready.then(() => draw());
}
