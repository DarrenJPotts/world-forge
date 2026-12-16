// Site-wide article search in the top bar.
(() => {
  const input = document.getElementById('wf-search');
  const box = document.getElementById('wf-results');
  const index = window.WF_SEARCH || [];
  if (!input || !box) return;
  let active = -1;

  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  function render() {
    const q = input.value.trim().toLowerCase();
    active = -1;
    if (!q) return void (box.hidden = true);
    const hits = index
      .map((e) => {
        const names = [e.t, ...(e.a || [])].map((s) => s.toLowerCase());
        const score = names.some((s) => s.startsWith(q)) ? 0 : names.some((s) => s.includes(q)) ? 1 : e.k.toLowerCase().includes(q) ? 2 : -1;
        return { e, score };
      })
      .filter((h) => h.score >= 0)
      .sort((a, b) => a.score - b.score || a.e.t.localeCompare(b.e.t))
      .slice(0, 12);
    box.innerHTML = hits.length
      ? hits.map(({ e }) => `<a href="${esc(e.h)}"><small>${esc(e.k)}</small>${esc(e.t)}</a>`).join('')
      : '<div class="none">No articles found</div>';
    box.hidden = false;
  }

  input.addEventListener('input', render);
  input.addEventListener('keydown', (ev) => {
    const links = [...box.querySelectorAll('a')];
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!links.length) return;
      active = (active + (ev.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
      links.forEach((l, i) => l.classList.toggle('active', i === active));
    } else if (ev.key === 'Enter' && links.length) {
      location.href = (links[active] || links[0]).getAttribute('href');
    } else if (ev.key === 'Escape') {
      box.hidden = true;
    }
  });
  document.addEventListener('click', (ev) => {
    if (!box.contains(ev.target) && ev.target !== input) box.hidden = true;
  });
})();

// The category menu scrolls sideways on small screens: fade its edge while there is more.
(() => {
  const menu = document.querySelector('.wf-menu');
  if (!menu) return;
  const update = () => menu.classList.toggle('more', menu.scrollLeft + menu.clientWidth < menu.scrollWidth - 4);
  menu.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  update();
  menu.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
})();
