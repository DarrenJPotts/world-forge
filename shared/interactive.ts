/**
 * Browser behaviour for maps and timelines, shared by the editor and the
 * player site (bundled to interactive.js there). Works on the markup from
 * shared/maps.ts and shared/layout.ts, and is safe to call repeatedly.
 */

// Zoom/pan per map image survives re-renders while you type in the editor.
const mapViews = new Map<string, { s: number; x: number; y: number }>();

export function initInteractive(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('.wa-map:not([data-ready])').forEach(initMap);
  root.querySelectorAll<HTMLElement>('.wa-tl:not([data-ready])').forEach(initTimeline);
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
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

  function placePopup(pin: HTMLElement) {
    const f = fig.getBoundingClientRect();
    const p = pin.querySelector('.wa-pin-marker')!.getBoundingClientRect();
    const left = Math.min(Math.max(p.left + p.width / 2 - f.left, 150), f.width - 150);
    popup.style.left = `${left}px`;
    const above = p.top - f.top > popup.offsetHeight + 20;
    popup.classList.toggle('below', !above);
    popup.style.top = above ? `${p.top - f.top - 10}px` : `${p.bottom - f.top + 10}px`;
  }

  function openPopup(pin: HTMLElement) {
    openPin = pin;
    const d = pin.dataset;
    const href = pin.getAttribute('href');
    popup.innerHTML =
      (d.img ? `<span class="wa-popup-img" style="background-image:url(&quot;${esc(d.img)}&quot;)"></span>` : '') +
      `<span class="wa-popup-body">${d.kind ? `<span class="wa-kicker">${esc(d.kind)}</span>` : ''}<strong>${esc(d.label ?? '')}</strong>${
        d.gm ? '<span class="wa-popup-gm">GM-only pin</span>' : ''
      }${d.summary ? `<span class="wa-popup-text">${esc(d.summary)}</span>` : ''}${
        href ? `<a class="wa-popup-link" href="${esc(href)}">${pin.classList.contains('wa-pin-submap') ? 'Open this map' : 'Read the article'} →</a>` : ''
      }</span><button type="button" class="wa-popup-close" aria-label="Close">×</button>`;
    popup.hidden = false;
    pins.forEach((p) => p.classList.toggle('active', p === pin));
    placePopup(pin);
  }

  function closePopup() {
    popup.hidden = true;
    openPin = null;
    pins.forEach((p) => p.classList.remove('active'));
  }

  popup.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.wa-popup-close')) closePopup();
  });

  // Pointer pan, pinch zoom, and click-vs-drag detection
  const pointers = new Map<number, { x: number; y: number }>();
  let moved = 0;
  let pinchDist = 0;

  viewport.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('.wa-map-tools')) return;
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
    if ((e.target as HTMLElement).closest('.wa-pin')) return;
    const r = viewport.getBoundingClientRect();
    zoomAt(2, e.clientX - r.left, e.clientY - r.top, true);
  });

  // Pins: first click shows the popup; the popup's link opens the article.
  canvas.addEventListener('click', (e) => {
    const pin = (e.target as HTMLElement).closest<HTMLElement>('.wa-pin');
    if (fig.dataset.dragged === '1') {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (pin) {
      e.preventDefault();
      e.stopPropagation();
      if (openPin === pin) closePopup();
      else openPopup(pin);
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
  search?.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    legend?.querySelectorAll<HTMLElement>('li').forEach((li) => (li.hidden = !!q && !li.textContent!.toLowerCase().includes(q)));
    pins.forEach((p) => p.classList.toggle('dim', !!q && !(p.dataset.label ?? '').toLowerCase().includes(q)));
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
  const ready = () => {
    placeAuto();
    apply();
  };
  if (img.complete) ready();
  else img.addEventListener('load', ready, { once: true });
  new ResizeObserver(() => apply()).observe(viewport);
}

// ---------------------------------------------------------------------------
// Timelines
// ---------------------------------------------------------------------------

function initTimeline(tl: HTMLElement) {
  tl.dataset.ready = '1';
  const items = [...tl.querySelectorAll<HTMLElement>('.wa-tl-item')];
  const eras = [...tl.querySelectorAll<HTMLElement>('.wa-tl-era')];
  const ticks = [...tl.querySelectorAll<HTMLElement>('.wa-tl-tick')];
  const chips = [...tl.querySelectorAll<HTMLElement>('.wa-chip')];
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
