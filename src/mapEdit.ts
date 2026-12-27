/** Reshaping what is drawn on a map: a handle on every corner, and a fainter one between two corners to add another. */
import { curve, type Corner, type Point } from '../shared/mapshapes';

const pointsOf = (el: Element): Point[] => (el.getAttribute('points') ?? (el as HTMLElement).dataset.points ?? '').trim().split(/\s+/).map((p) => p.split(',').map(Number) as Point);
const shapesOn = (fig: HTMLElement) => [...fig.querySelectorAll<HTMLElement>('.wa-region[data-src]:not([hidden]), .wa-road[data-src]:not([hidden])')];

/** The nearest corner (or, for a road, pin) to a spot, so that borders meet and roads reach their towns. */
export function snap(fig: HTMLElement, x: number, y: number, pins: boolean): Point {
  const box = fig.querySelector('.wa-map-canvas')!.getBoundingClientRect();
  const spots = [
    ...shapesOn(fig).flatMap(pointsOf),
    ...(pins ? [...fig.querySelectorAll<HTMLElement>('.wa-pin:not([hidden])')].map((p) => [parseFloat(p.style.left), parseFloat(p.style.top)] as Point) : []),
  ];
  let best: Point = [x, y];
  let near = 11;
  for (const p of spots) {
    const d = Math.hypot(((p[0] - x) / 100) * box.width, ((p[1] - y) / 100) * box.height);
    if (d < near) [best, near] = [p, d];
  }
  return best;
}

/** Puts the handles on, and gives back a way to take them off. Says 'wf-map-corners': { corners, to }. */
export function startHandles(fig: HTMLElement): () => void {
  const canvas = fig.querySelector<HTMLElement>('.wa-map-canvas')!;
  let drop: (() => void) | null = null;
  const clear = () => canvas.querySelectorAll('.wa-handle').forEach((h) => h.remove());
  const say = (corners: Corner[], to: { x: number; y: number } | null) => fig.dispatchEvent(new CustomEvent('wf-map-corners', { bubbles: true, detail: { corners, to } }));

  const draw = () => {
    if (drop) return;
    clear();
    // Where regions meet, one handle moves the corners of all of them.
    const spots = new Map<string, { at: Point; mid: boolean; corners: (Corner & { el: HTMLElement })[] }>();
    for (const el of shapesOn(fig)) {
      const list = el.dataset.list as Corner['list'];
      const points = pointsOf(el);
      const add = (at: Point, point: number, mid: boolean) => {
        const key = `${mid ? 'm' : 'c'}${at[0].toFixed(2)},${at[1].toFixed(2)}`;
        const spot = spots.get(key) ?? { at, mid, corners: [] };
        spot.corners.push({ list, src: Number(el.dataset.src), point, ...(mid ? { insert: true } : {}), el });
        spots.set(key, spot);
      };
      points.forEach((p, i) => {
        add(p, i, false);
        const next = points[i + 1] ?? (list === 'regions' ? points[0] : null);
        if (next) add([(p[0] + next[0]) / 2, (p[1] + next[1]) / 2], i + 1, true);
      });
    }
    for (const { at, mid, corners } of spots.values()) {
      const h = document.createElement('i');
      h.className = `wa-handle${mid ? ' mid' : ''}`;
      h.title = mid ? 'Drag to add a corner' : 'Drag to move. Double-click to remove.';
      h.style.left = `${at[0]}%`;
      h.style.top = `${at[1]}%`;
      const plain = corners.map(({ el: _el, ...c }) => c);
      const before = corners.map((c) => pointsOf(c.el));
      h.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        h.setPointerCapture(e.pointerId);
        let to: { x: number; y: number } | null = null;
        const start = { x: e.clientX, y: e.clientY };
        const move = (ev: PointerEvent) => {
          if (!to && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 3) return;
          const r = canvas.getBoundingClientRect();
          const pc = (v: number) => Math.min(100, Math.max(0, v * 100));
          to = { x: pc((ev.clientX - r.left) / r.width), y: pc((ev.clientY - r.top) / r.height) };
          h.style.left = `${to.x}%`;
          h.style.top = `${to.y}%`;
          corners.forEach((c, i) => {
            const pts = [...before[i]];
            pts.splice(c.point, mid ? 0 : 1, [to!.x, to!.y]);
            if (c.list === 'regions') c.el.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
            else c.el.querySelectorAll('path').forEach((p) => p.setAttribute('d', curve(pts)));
          });
        };
        drop = () => {
          h.removeEventListener('pointermove', move);
          drop = null;
          if (to) say(plain, to);
        };
        h.addEventListener('pointermove', move);
      });
      const end = () => drop?.();
      h.addEventListener('pointerup', end);
      h.addEventListener('pointercancel', end);
      h.addEventListener('click', (e) => e.stopPropagation());
      h.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        if (!mid) say(plain, null);
      });
      canvas.append(h);
    }
  };
  draw();
  fig.addEventListener('wf-map-year', draw);
  return () => {
    fig.removeEventListener('wf-map-year', draw);
    clear();
  };
}
