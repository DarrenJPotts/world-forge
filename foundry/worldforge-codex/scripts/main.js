import { collectChanges } from './back.js';
import { CODEX, ID, importSheets, readFile } from './import.js';
import { groupsOf, only, survey } from './plan.js';

const STEPS = { pictures: 'Storing pictures', sheets: 'Making sheets', text: 'Filling them in', links: 'Linking them' };
const KINDS = { npc: 'NPC', tag: 'Faction', location: 'Location', region: 'Region', shop: 'Entry', quest: 'Quest' };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const esc = (s) => foundry.utils.escapeHTML(String(s));

/** An element with attributes and what is in it. Text goes in as text, so names can't be read as HTML. */
function el(tag, attrs = {}, ...inside) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'style') node.style.cssText = v;
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...inside.filter((x) => x !== null && x !== ''));
  return node;
}

const HEADS = {
  open: ['New here, players can read them', (share) => (share ? 'Players will be able to open these sheets.' : 'The sheets stay closed to players until you open them.')],
  hidden: ['New here, hidden from players', () => 'Only you will be able to open these.'],
  changed: ['Here already, changed in Worldforge', () => 'These sheets are updated. What you changed on them here stays, unless you chose to replace it.'],
  twin: ['You made a sheet with this name', () => 'Tick one to connect it to its article, so there is no second sheet. What you wrote on it stays, unless you chose to replace it.'],
  rest: ['Nothing to do', () => ''],
};

/** What is said after a name in the overview. */
function about(r) {
  const said = [KINDS[r.kind]];
  if (r.state === 'other') said.push('another kind of article now: delete this sheet to get the new kind');
  if (r.parts.length) said.push(`changes: ${r.parts.join(', ')}`);
  if (r.mine.length) said.push(`stays as you have it here: ${r.mine.join(', ')}`);
  if (r.like) said.push(`you also have a ${KINDS[r.like]?.toLowerCase() ?? r.like} with this name, which stays`);
  return said.join(' · ');
}

/** Shows what the file would do here, and gives the notes the GM ticked. Null when it was closed. */
async function choose(rows, opts) {
  const chosen = new Set();
  const groups = groupsOf(rows);
  for (const g of groups) if (g.on) for (const r of g.rows) chosen.add(r.key);

  const fillIn = (root) => {
    const button = root.querySelector('button[data-action="ok"]');
    const place = root.querySelector('.worldforge-plan');
    if (!place || place.childElementCount) return;
    const heads = [];
    const count = () => {
      const n = chosen.size;
      button.disabled = !n;
      (button.querySelector('span') ?? button).textContent = n ? `Import ${plural(n, 'sheet')}` : 'Nothing ticked';
      for (const { box, tally, g } of heads) {
        const on = g.rows.filter((r) => chosen.has(r.key)).length;
        box.checked = on === g.rows.length;
        box.indeterminate = on > 0 && on < g.rows.length;
        tally.textContent = `${on} of ${g.rows.length}`;
      }
    };
    const list = el('div', { style: 'max-height: min(55vh, 520px); overflow-y: auto; padding-right: 6px;' });
    const lines = [];
    for (const g of groups) {
      const [title, hint] = HEADS[g.id];
      const pickable = g.on !== null;
      const ticks = [];
      const tally = el('span', { style: 'margin-left: auto; opacity: 0.75; white-space: nowrap;' }, pickable ? '' : String(g.rows.length));
      const summary = el('summary', { style: 'display: flex; align-items: center; gap: 6px; cursor: pointer; padding: 4px 0;' });
      if (pickable) {
        const box = el('input', { type: 'checkbox', ariaLabel: `All: ${title}`, style: 'flex: none; margin: 0;' });
        box.addEventListener('click', (e) => e.stopPropagation());
        box.addEventListener('change', () => {
          // Only what the search shows: nothing out of sight is ticked.
          for (const t of ticks) if (!t.line.hidden) (t.input.checked = box.checked) ? chosen.add(t.key) : chosen.delete(t.key);
          count();
        });
        heads.push({ box, tally, g });
        summary.append(box);
      }
      summary.append(el('strong', {}, title), tally);
      const section = el('details', { open: pickable, style: 'border-top: 1px solid var(--color-border, #7774);' }, summary);
      if (hint(opts.share)) section.append(el('p', { className: 'hint', style: 'margin: 0 0 4px;' }, hint(opts.share)));
      for (const r of g.rows) {
        const input = pickable ? el('input', { type: 'checkbox', checked: chosen.has(r.key), style: 'flex: none; margin: 2px 0 0;' }) : null;
        const line = el('label', { title: r.key, style: `display: flex; align-items: flex-start; gap: 6px; padding: 2px 0 2px ${pickable ? 20 : 0}px; line-height: 1.35;${pickable ? ' cursor: pointer;' : ''}` }, input, el('span', { style: 'min-width: 0; overflow-wrap: anywhere;' }, r.name, ' ', el('small', { style: 'opacity: 0.75;' }, about(r))));
        if (input) {
          input.addEventListener('change', () => (input.checked ? chosen.add(r.key) : chosen.delete(r.key), count()));
          ticks.push({ key: r.key, input, line });
        }
        lines.push({ line, section, text: `${r.name} ${KINDS[r.kind]} ${r.key}`.toLowerCase() });
        section.append(line);
      }
      list.append(section);
    }
    const search = el('input', { type: 'search', placeholder: 'Find by name, kind or folder', ariaLabel: 'Find by name, kind or folder' });
    search.addEventListener('input', () => {
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
      for (const l of lines) {
        l.line.hidden = !words.every((w) => l.text.includes(w));
        l.line.style.display = l.line.hidden ? 'none' : 'flex';
      }
      for (const section of new Set(lines.map((l) => l.section))) section.hidden = lines.every((l) => l.section !== section || l.line.hidden);
    });
    // Enter in the search box looks for something. It must not start the import.
    search.addEventListener('keydown', (e) => e.key === 'Enter' && e.preventDefault());
    place.append(search, list);
    count();
  };

  const { DialogV2 } = foundry.applications.api;
  const total = (id) => groups.find((g) => g.id === id)?.rows.length ?? 0;
  const sum = [
    [total('open') + total('hidden'), 'new'], [total('changed'), 'changed'], [total('twin'), 'to connect'], [total('rest'), 'with nothing to do'],
  ].filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(', ');
  const ok = await DialogV2.prompt({
    window: { title: 'What to import from Worldforge', resizable: true },
    position: { width: 560 },
    content: `<p>${plural(rows.length, 'article')} in this file: ${sum}. Nothing is imported until you say so.</p><div class="worldforge-plan"></div>`,
    ok: { label: 'Import', callback: () => true },
    render: (_event, dialog) => fillIn(dialog.element),
    rejectClose: false,
  });
  return ok === true && chosen.size ? chosen : null;
}

async function start() {
  const { DialogV2 } = foundry.applications.api;
  const leaky = game.settings.get(CODEX, 'hideByPermission') === false;
  const answer = await DialogV2.prompt({
    window: { title: 'Import from Worldforge' },
    content: `
      <p>Pick the file you saved with <strong>Export to Foundry → Campaign Codex sheets</strong>.</p>
      <div class="form-group"><label>File</label><input type="file" name="file" accept=".json,application/json" required></div>
      <div class="form-group"><label>Let players open the sheets of articles they can read in Worldforge</label><input type="checkbox" name="share"></div>
      ${leaky ? '<div class="form-group"><label>Don’t show players links to sheets they can’t open (turns on that setting in Campaign Codex)</label><input type="checkbox" name="hide" checked></div><p class="hint">Without it, players see the names of hidden people and places that a sheet links to.</p>' : ''}
      <div class="form-group"><label>Replace what I changed in Foundry</label><input type="checkbox" name="replace"></div>`,
    ok: {
      label: 'See what is in it',
      callback: (_event, button) => {
        const f = button.form.elements;
        return { file: f.file.files[0], share: f.share.checked, hide: !!f.hide?.checked, replace: f.replace.checked };
      },
    },
    rejectClose: false,
  });
  if (!answer?.file) return;
  let bar;
  try {
    const all = readFile(await answer.file.text());
    if (!all.sheets.length) return void ui.notifications.info('There are no sheets in this file.');
    const rows = survey(all, answer);
    const chosen = await choose(rows, answer);
    if (!chosen) return;
    const file = only(all, rows, chosen);
    bar = ui.notifications.info('Importing from Worldforge…', { progress: true, console: false });
    // Before any sheet is opened to players, not after.
    if (answer.share && answer.hide) await game.settings.set(CODEX, 'hideByPermission', true);
    const order = Object.keys(STEPS);
    const r = await importSheets(file, answer, (what, done, of) =>
      bar.update({ pct: (order.indexOf(what) + done / Math.max(1, of)) / order.length, message: `${STEPS[what]}: ${done + 1} of ${of}` }));
    bar.update({ pct: 1, message: 'Imported from Worldforge.' });
    const list = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    await DialogV2.prompt({
      window: { title: 'Imported from Worldforge' },
      content: `<p>${r.made} new, ${r.updated} updated, ${r.same} unchanged.</p>
        ${r.kept.length ? `<p>Left as you changed them here:</p>${list(r.kept)}` : ''}
        ${r.failed.length ? `<p>Could not be imported (the browser’s console, F12, says why):</p>${list(r.failed)}` : ''}
        ${r.pictures ? `<p>${r.pictures} pictures could not be stored.</p>` : ''}`,
      ok: { label: 'Close' },
      rejectClose: false,
    });
  } catch (e) {
    bar?.remove?.();
    console.error(`${ID} |`, e);
    ui.notifications.error(e.message);
  }
}

/** Saves what was changed here, for Worldforge to show and the GM to choose from. */
async function save() {
  const { DialogV2 } = foundry.applications.api;
  try {
    const { changed, made, unsure } = collectChanges();
    if (!changed && !made && !unsure.length) return void ui.notifications.info('Nothing has changed here since the last import from Worldforge.');
    const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
    const answer = await DialogV2.prompt({
      window: { title: 'Save for Worldforge' },
      content: `
        <p>${changed ? `${n(changed, 'sheet', 'sheets')} changed here since the last import.` : 'No imported sheets changed here since the last import.'}</p>
        ${made ? `<div class="form-group"><label>Also save ${n(made, 'sheet that was made here, as a new note', 'sheets that were made here, as new notes')}</label><input type="checkbox" name="made" checked></div>` : ''}
        ${unsure.length ? `<p>Changed, but imported before this add-on could tell what:</p><ul>${unsure.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        <p class="hint">In Worldforge, open <strong>From Foundry</strong> and pick the file. You choose there what goes into your notes. Pictures, stock and rewards stay here.</p>`,
      ok: { label: 'Save the file', callback: (_event, button) => ({ made: !!button.form.elements.made?.checked }) },
      rejectClose: false,
    });
    if (!answer) return;
    const { file } = collectChanges(answer);
    if (!file.sheets.length) return void ui.notifications.info('There was nothing to save.');
    foundry.utils.saveDataToFile(JSON.stringify(file), 'application/json', `worldforge-changes-${game.world.id}.json`);
  } catch (e) {
    console.error(`${ID} |`, e);
    ui.notifications.error(e.message);
  }
}

Hooks.on('renderJournalDirectory', (_app, html) => {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html[0];
  const header = root?.querySelector('.directory-header');
  if (!header || header.querySelector('.worldforge-import')) return;
  for (const [name, icon, label, run] of [['worldforge-import', 'fa-file-import', 'Import from Worldforge', start], ['worldforge-save', 'fa-file-export', 'Save for Worldforge', save]]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = name;
    button.innerHTML = `<i class="fa-solid ${icon}"></i> ${label}`;
    button.addEventListener('click', () => void run());
    header.append(button);
  }
});
