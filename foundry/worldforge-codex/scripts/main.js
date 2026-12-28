import { collectChanges } from './back.js';
import { CODEX, ID, importSheets, readFile } from './import.js';

const STEPS = { pictures: 'Storing pictures', sheets: 'Making sheets', text: 'Filling them in', links: 'Linking them' };
const esc = (s) => foundry.utils.escapeHTML(String(s));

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
      label: 'Import',
      callback: (_event, button) => {
        const f = button.form.elements;
        return { file: f.file.files[0], share: f.share.checked, hide: !!f.hide?.checked, replace: f.replace.checked };
      },
    },
    rejectClose: false,
  });
  if (!answer?.file) return;
  const bar = ui.notifications.info('Importing from Worldforge…', { progress: true, console: false });
  try {
    const file = readFile(await answer.file.text());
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
    bar.remove?.();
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
