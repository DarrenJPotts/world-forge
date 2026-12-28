/** What a file from Foundry would do to the vault, worked out before anything is done, and then doing it. */
import { codexKind, widePlaces } from './foundryCodex';
import { applyChange, applyChanges, newNote, NOTE_TYPE, SHEET_KEY, sheetChanges, type BackEnv, type BackFile, type BackRef, type BackSheet, type Change, type Fit } from './foundryBack';
import { setFrontmatterField } from './frontmatter';
import { defaultFolder } from './layout';
import { splitFrontmatter } from './markdown';
import { basename, linkFor } from './resolver';
import { applyTemplate, BUILTIN_TEMPLATES, safeFileName } from './templates';
import type { NoteMeta } from './types';

export interface NotePlan {
  sheet: BackSheet;
  note: NoteMeta;
  changes: { change: Change; fit: Exclude<Fit, 'already'> }[];
}
export interface NewPlan {
  id: string;
  sheet: BackSheet;
  /** Where the new article goes. */
  path: string;
  text: string;
  /** An article of the same name and kind, which the sheet is connected to instead. */
  twin: NoteMeta | null;
}
export interface BackPlan {
  env: BackEnv;
  notes: NotePlan[];
  made: NewPlan[];
  /** Sheets whose article isn't here any more. */
  gone: string[];
}
export interface Vault {
  read(path: string): Promise<string>;
  /** Changes a note as it stands on disk now. */
  edit(path: string, change: (raw: string) => string): Promise<void>;
  create(path: string, text: string): Promise<void>;
  rename(from: string, to: string): Promise<unknown>;
}

const nameOf = (path: string) => basename(path).replace(/\.md$/i, '');

export async function planBack(file: BackFile, notes: NoteMeta[], lookup: (target: string) => NoteMeta | null, read: Vault['read']): Promise<BackPlan> {
  const byPath = new Map(notes.map((n) => [n.path, n]));
  const bySheet = new Map(notes.flatMap((n) => (n.sheet ? [[n.sheet, n] as const] : [])));
  const wide = widePlaces(notes);
  const taken = new Set(notes.map((n) => n.path.toLowerCase()));
  const fresh = new Map<string, { path: string; twin: NoteMeta | null }>();
  for (const s of file.sheets) {
    if (!s.made || bySheet.has(s.id)) continue;
    const name = safeFileName(s.name) || 'Unnamed';
    const same = (k: string | null) => k === s.kind || (/^(location|region)$/.test(k ?? '') && /^(location|region)$/.test(s.kind));
    const twin = notes.find((n) => !n.sheet && [n.title, nameOf(n.path)].some((x) => x.toLowerCase() === s.name.toLowerCase()) && same(codexKind(n, wide))) ?? null;
    const usual = BUILTIN_TEMPLATES.find((t) => t.id === NOTE_TYPE[s.kind]) ?? BUILTIN_TEMPLATES.find((t) => t.id === 'location')!;
    const folder = defaultFolder(NOTE_TYPE[s.kind], usual.folder, notes);
    let path = '';
    for (let i = 1; !path || taken.has(path.toLowerCase()); i++) path = `${folder ? `${folder}/` : ''}${name}${i > 1 ? ` ${i}` : ''}.md`;
    if (!twin) taken.add(path.toLowerCase());
    fresh.set(s.id, { path, twin });
  }
  const all = [...notes, ...[...fresh.values()].filter((f) => !f.twin).map((f) => ({ path: f.path }))];
  const pathOf = (ref: BackRef) => (!ref ? null : 'key' in ref ? (byPath.has(ref.key) ? ref.key : null) : bySheet.get(ref.sheet)?.path ?? fresh.get(ref.sheet)?.twin?.path ?? fresh.get(ref.sheet)?.path ?? null);
  const target = (path: string) => linkFor(path, all).slice(2, -2);
  const env: BackEnv = {
    linkTo: (path, label) => (byPath.has(path) ? `[[${target(path)}${label && label !== nameOf(path) ? `|${label}` : ''}]]` : null),
    pathOf: (t) => lookup(t)?.path ?? null,
    nameOf: (sheet) => { const p = pathOf({ sheet }); return p && target(p); },
  };
  const plan: BackPlan = { env, notes: [], made: [], gone: [] };
  for (const s of file.sheets) {
    if (s.made) {
      const f = fresh.get(s.id);
      if (!f) continue;
      const usual = BUILTIN_TEMPLATES.find((t) => t.id === NOTE_TYPE[s.kind]) ?? BUILTIN_TEMPLATES.find((t) => t.id === 'location')!;
      const text = newNote(s, applyTemplate(usual.content, s.name), env, (r) => { const p = pathOf(r); return p && `[[${target(p)}]]`; });
      plan.made.push({ id: s.id, sheet: s, ...f, text });
      continue;
    }
    // Its own sheet first: a note that was renamed since still knows it.
    const note = bySheet.get(s.id) ?? byPath.get(s.key!);
    if (!note) {
      plan.gone.push(s.name);
      continue;
    }
    const raw = await read(note.path);
    const changes = sheetChanges(s, env, note.quest?.state).flatMap((change) => {
      if (change.type === 'name') return change.to === note.title || !safeFileName(change.to!) ? [] : [{ change, fit: 'fits' as const }];
      const { fit } = applyChange(raw, change, env);
      return fit === 'already' ? [] : [{ change, fit }];
    });
    if (changes.length) plan.notes.push({ sheet: s, note, changes });
  }
  return plan;
}

export interface BackResult {
  changes: number;
  notes: number;
  made: number;
  joined: number;
  problems: string[];
}

/** Does what was chosen: the ids of changes, and of sheets to make notes from. */
export async function runBack(plan: BackPlan, chosen: Set<string>, vault: Vault): Promise<BackResult> {
  const out: BackResult = { changes: 0, notes: 0, made: 0, joined: 0, problems: [] };
  const attempt = async (what: string, job: () => Promise<void>) => {
    try {
      await job();
    } catch (e) {
      out.problems.push(`${what}: ${(e as Error).message}`);
    }
  };
  const touched = new Set<string>();
  for (const p of plan.notes) {
    const list = p.changes.filter((c) => c.fit !== 'lost' && c.change.type !== 'name' && chosen.has(c.change.id)).map((c) => c.change);
    if (!list.length) continue;
    await attempt(p.note.title, async () => {
      let lost = 0;
      await vault.edit(p.note.path, (raw) => {
        const r = applyChanges(raw, list, plan.env);
        lost = r.lost.length;
        return r.raw;
      });
      if (lost < list.length) touched.add(p.note.path);
      out.changes += list.length - lost;
      if (lost) out.problems.push(`${p.note.title}: ${lost === 1 ? 'one change' : `${lost} changes`} no longer had a place in the article.`);
    });
  }
  for (const m of plan.made.filter((x) => chosen.has(x.id))) {
    await attempt(m.sheet.name, async () => {
      if (m.twin) {
        await vault.edit(m.twin.path, (raw) => setFrontmatterField(raw, SHEET_KEY, m.id));
        out.joined++;
      } else {
        await vault.create(m.path, m.text);
        out.made++;
      }
    });
  }
  // Last, because it changes where notes are, and the links to them.
  for (const p of plan.notes) {
    const to = p.changes.find((c) => c.change.type === 'name' && chosen.has(c.change.id))?.change.to;
    if (!to) continue;
    await attempt(p.note.title, async () => {
      let titled = false;
      await vault.edit(p.note.path, (raw) => {
        const { title } = splitFrontmatter(raw).data;
        titled = typeof title === 'string' && !!title.trim();
        const next = titled ? setFrontmatterField(raw, 'title', to) : raw;
        // The path is how Foundry knows it: the sheet's own id still does after this.
        return titled ? next : setFrontmatterField(next, SHEET_KEY, p.sheet.id);
      });
      if (!titled) await vault.rename(p.note.path, `${p.note.path.slice(0, p.note.path.length - basename(p.note.path).length)}${safeFileName(to)}.md`);
      out.changes++;
      touched.add(p.note.path);
    });
  }
  out.notes = touched.size;
  return out;
}
