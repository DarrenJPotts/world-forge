/** An item as a card to print or hand over. It is made only from what players may see. */
import { escapeHtml, renderInline, renderMarkdown, splitFrontmatter, stripHidden, type RenderEnv } from './markdown';
import { headTitle, promptOf, readParts, STATS, statOf, type Ability } from './makers';
import { imageTarget } from './render';

const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

const costOf = (a: Ability) => {
  const wp = statOf(a, 'Willpower');
  return [wp && (/^\d+$/.test(wp) ? `${wp} WP` : wp), ...STATS.slice(1, 5).map((s) => statOf(a, s))].filter(Boolean).join(' · ');
};

/** `rules`: the whole text of its powers and consequences, or only their names. */
export function renderItemCard(title: string, raw: string, env: RenderEnv, opts: { rules: boolean; player?: string | null }): string {
  const { data, body } = splitFrontmatter(raw);
  const parts = readParts(stripHidden(body, { secrets: true, player: opts.player }), 'item');
  const plain: RenderEnv = { ...env, dice: false, toggleTasks: false, sourceLines: false };
  const md = (text: string) => (text.trim() && !promptOf(text) ? renderMarkdown(text, plain) : '');
  const kind = [str(data.item_type), str(data.rarity)].filter(Boolean).map((s) => renderInline(s, plain)).join(' · ');
  const image = imageTarget(data.image);
  const url = image ? env.resolveFile(image) : null;
  const summary = str(data.summary);
  const owner = str(data.owner);
  const sections = parts.map((p) => {
    if (p.kind === 'text') {
      // The description, and with the rules on, the item's other sections. Its history is a story for the table.
      if (p.head === null) return opts.rules || !summary ? md(p.text) : '';
      const text = opts.rules && !/^history\b/i.test(headTitle(p.head)) ? md(p.text) : '';
      return text && `<h3>${escapeHtml(headTitle(p.head))}</h3>${text}`;
    }
    if (p.kind === 'abilities') {
      const powers = p.list.map((a) => `<div class="ho-power"><div class="ho-power-head"><strong>${escapeHtml(a.name || a.passive)}</strong>${costOf(a) ? `<span>${escapeHtml(costOf(a))}</span>` : ''}</div>${opts.rules ? md(a.text) : ''}</div>`).join('');
      const pre = opts.rules ? md(p.pre.text) : '';
      return pre || powers ? `<h3>${escapeHtml(headTitle(p.head))}</h3>${pre}${powers}` : '';
    }
    if (p.kind === 'marks' && p.list.length) {
      const marks = p.list.map((m) => {
        const boxes = Array.from({ length: Math.min(12, m.max) }, (_, i) => `<i class="ho-box${i < m.done ? ' done' : ''}"></i>`).join('');
        return `<div class="ho-mark"><span>${boxes}</span><div>${m.name ? `<strong>${escapeHtml(m.name)}</strong>` : ''}${opts.rules || !m.name ? md(m.text) : ''}</div></div>`;
      });
      return `<h3>${escapeHtml(headTitle(p.head))}</h3>${marks.join('')}`;
    }
    return '';
  });
  return `<div class="ho ho-item"><div class="ho-paper"></div><div class="ho-card">${url ? `<img class="ho-item-picture" src="${escapeHtml(url)}" alt="">` : ''}<h2>${escapeHtml(title)}</h2>${kind ? `<p class="ho-kind">${kind}</p>` : ''}${summary ? `<p class="ho-item-summary">${renderInline(summary, plain)}</p>` : ''}${sections.join('')}${owner ? `<p class="ho-holder">Held by ${renderInline(owner, plain)}</p>` : ''}</div></div>`;
}
