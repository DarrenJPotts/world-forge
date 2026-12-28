import { api } from './api';
import { goingOn, withGoingOn } from '../shared/factions';
import { setFrontmatterField } from '../shared/frontmatter';
import { carryOver, isPrep, sessionNumber } from '../shared/prep';
import { linkFor } from '../shared/resolver';
import type { NoteMeta } from '../shared/types';

/** The last session's prep: the first candidate laid out as one. Looks at a handful, not the whole vault. */
export async function findPrep(paths: string[]): Promise<{ path: string; raw: string } | null> {
  for (const path of paths.slice(0, 12)) {
    const raw = await api.read(path).catch(() => '');
    if (isPrep(raw)) return { path, raw };
  }
  return null;
}

/** A new prep at `path`: the filled-in template, what is carried over from the last one, and what the factions did since. */
export async function startPrep(path: string, template: string, candidates: string[], carry: boolean, notes: NoteMeta[]): Promise<string> {
  const last = await findPrep(candidates);
  const number = sessionNumber(path);
  let content = number === null ? template : setFrontmatterField(template, 'session', number);
  if (carry && last) content = carryOver(last.raw, content);
  return withGoingOn(content, goingOn(notes, (p) => linkFor(p, notes), last?.raw ?? null));
}
