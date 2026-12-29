/**
 * What importing a file would do, before anything is done: which sheets are new here, which would
 * change, and which stay as they are. It reads this world and writes nothing.
 */
import { CODEX, ID, decide, fill, isKind, knownSheets, lastOf, linkBetween, namedSheet, opens, pictureDir, questFor, questPart, readPage } from './import.js';

const fold = (s) => String(s).normalize('NFKC').replace(/[’‘]/g, '\'').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * @typedef {object} Row
 * @property {string} key
 * @property {string} name
 * @property {string} kind
 * @property {boolean} visible players can read the article in Worldforge
 * @property {'new' | 'twin' | 'changed' | 'same' | 'kept' | 'other'} state twin: a sheet made here has its name. kept: only what
 *   the GM changed here is different. other: it is another kind of article now.
 * @property {string[]} parts what would be written
 * @property {string[]} mine what was changed here, and stays
 * @property {string | null} sheet the twin's id
 * @property {string | null} like the kind of another sheet here with this name, which would stay beside it
 */

/**
 * @param {ReturnType<typeof import('./import.js').readFile>} file
 * @param {{ share: boolean, replace: boolean }} opts
 * @returns {Row[]}
 */
export function survey(file, opts) {
  const known = knownSheets();
  const keys = new Set(file.sheets.map((s) => s.key));
  // Pictures always go to the same place, so where one will be is known before it is there.
  const at = new Map([...file.pictures.keys()].map((name) => [name, `${pictureDir()}/${name}`]));
  // Sheets a note already names as its own are not up for another note of that name.
  const taken = new Set(file.sheets.map((s) => s.sheet).filter(Boolean));
  const loose = [...game.journal].filter((j) => j.getFlag(CODEX, 'type') && !j.getFlag(ID, 'key') && !taken.has(j.id));

  return file.sheets.map((s) => {
    const row = { key: s.key, name: s.name, kind: s.kind, visible: s.visible, state: 'new', parts: [], mine: [], sheet: null, like: null };
    let old = known.get(s.key) ?? namedSheet(s, keys);
    if (!old) {
      const alike = loose.filter((j) => fold(j.name) === fold(s.name));
      const twin = alike.find((j) => j.getFlag(CODEX, 'type') === s.kind && !taken.has(j.id));
      if (!twin) return { ...row, like: alike.length ? String(alike[0].getFlag(CODEX, 'type')) : null };
      taken.add(twin.id);
      old = { doc: twin, kind: s.kind };
      row.state = 'twin';
      row.sheet = twin.id;
    }
    if (old.kind !== s.kind) return { ...row, state: 'other' };

    const { doc } = old;
    const last = lastOf(doc, false);
    const open = opens(s, last, opts.share);
    if (open !== !!last.open) row.parts.push(open ? 'opens to players' : 'closes to players');
    const look = (name, label, value, here) => {
      const what = decide(name, value, here, last[name], { fresh: false, replace: opts.replace });
      if (what === 'write') row.parts.push(label);
      else if (what === 'keep') row.mine.push(label);
    };
    look('name', 'name', s.name, doc.name);
    look('info', 'text', fill(s.info, known, at), readPage(doc, 'info'));
    look('notes', 'GM notes', fill(s.notes, known, at), readPage(doc, 'notes'));
    if (s.image && at.has(s.image)) look('image', 'picture', at.get(s.image), doc.getFlag(CODEX, 'image') ?? '');
    if (s.quest) look('quest', 'quest', questFor(s, open), questPart((doc.getFlag(CODEX, 'data.quests') ?? [])[0]));
    const made = new Set(doc.getFlag(ID, 'links') ?? []);
    if (s.links.some((l) => {
      const other = known.get(l.to);
      return other && isKind(other.kind) && other.doc.uuid !== doc.uuid && !made.has(`${l.how}:${l.to}`) && linkBetween(s.kind, other.kind, l.how);
    })) row.parts.push('links');
    if (row.state !== 'twin') row.state = row.parts.length ? 'changed' : row.mine.length ? 'kept' : 'same';
    return row;
  });
}

/** The parts of the overview, in order. `on`: ticked to begin with. */
export function groupsOf(rows) {
  const pick = (f) => rows.filter(f).sort((a, b) => a.name.localeCompare(b.name));
  return [
    { id: 'open', on: true, rows: pick((r) => r.state === 'new' && r.visible) },
    { id: 'hidden', on: false, rows: pick((r) => r.state === 'new' && !r.visible) },
    { id: 'changed', on: false, rows: pick((r) => r.state === 'changed') },
    { id: 'twin', on: false, rows: pick((r) => r.state === 'twin') },
    { id: 'rest', on: null, rows: pick((r) => ['same', 'kept', 'other'].includes(r.state)) },
  ].filter((g) => g.rows.length);
}

/** The file with only the chosen sheets, and only the pictures those need. */
export function only(file, rows, chosen) {
  const twins = new Map(rows.filter((r) => r.sheet).map((r) => [r.key, r.sheet]));
  const sheets = file.sheets.filter((s) => chosen.has(s.key)).map((s) => (twins.has(s.key) ? { ...s, sheet: twins.get(s.key) } : s));
  const used = new Set(sheets.flatMap((s) => [s.image, ...[...`${s.info}${s.notes}`.matchAll(/worldforge-picture:([a-z0-9]+\.[a-z]+)/g)].map((m) => m[1])]));
  return { ...file, sheets, pictures: new Map([...file.pictures].filter(([name]) => used.has(name))), keys: new Set(file.sheets.map((s) => s.key)) };
}
