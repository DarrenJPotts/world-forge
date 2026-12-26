/**
 * What factions are up to: each has a goal and a track that fills as they get closer to it. Kept
 * in the note's own properties, all starting gm_, so players never see them:
 *
 *   gm_goal: Take the river tolls
 *   gm_progress: 3/8
 *   gm_moves:
 *     - "2026-04-12: Bribed the lock keeper (3 of 8)"
 */
import * as YAML from 'yaml';
import { editFrontmatter } from './frontmatter';
import { escapeHtml, renderInline, type Frontmatter, type RenderEnv } from './markdown';
import { FACTION_TYPE, isArchived, type NoteMeta } from './types';

export interface Agenda {
  goal: string;
  done: number;
  size: number;
  /** Oldest first. */
  moves: string[];
}

export const TRACKS = [4, 6, 8, 10, 12];

/** The faction's goal and progress; undefined for notes that aren't factions and have no goal being tracked. */
export function agendaOf(data: Frontmatter): Agenda | undefined {
  const at = /^\s*(\d+)\s*(?:\/|of)\s*(\d+)/i.exec(String(data.gm_progress ?? ''));
  if (!at && !FACTION_TYPE.test(String(data.type ?? '').trim())) return undefined;
  const size = Math.min(20, Math.max(1, Number(at?.[2] ?? 6)));
  const moves = Array.isArray(data.gm_moves) ? data.gm_moves : data.gm_moves ? [data.gm_moves] : [];
  return { goal: typeof data.gm_goal === 'string' ? data.gm_goal.trim() : '', done: Math.min(size, Number(at?.[1] ?? 0)), size, moves: moves.filter((m) => m != null && typeof m !== 'object').map(String) };
}

/** Changes a faction's agenda in its note. `move` is what they did, written down with the day. */
export function setAgenda(raw: string, change: { goal?: string; done?: number; size?: number; move?: string; day?: string }): string {
  return editFrontmatter(raw, (doc) => {
    const old = agendaOf({ ...(doc.toJSON() as Frontmatter), type: 'faction' })!;
    const size = change.size ?? old.size;
    const done = Math.max(0, Math.min(size, change.done ?? old.done));
    if (change.goal !== undefined) doc.set('gm_goal', change.goal.trim() || null);
    doc.set('gm_progress', `${done}/${size}`);
    const move = change.move?.replace(/\s+/g, ' ').trim();
    if (!move) return;
    const line = `${change.day ? `${change.day}: ` : ''}${move}${done !== old.done ? ` (${done} of ${size})` : ''}`;
    const list = doc.createNode([...old.moves, line]) as YAML.YAMLSeq;
    list.flow = false;
    doc.set('gm_moves', list);
  });
}

/** Factions with a goal, the ones closest to it first; then those without one. */
export function factionsAtWork(notes: NoteMeta[]): { active: NoteMeta[]; idle: NoteMeta[] } {
  const all = notes.filter((n) => n.agenda && !isArchived(n.path) && !n.drawing);
  const near = (n: NoteMeta) => n.agenda!.done / n.agenda!.size;
  return {
    active: all.filter((n) => n.agenda!.goal).sort((a, b) => near(b) - near(a) || a.title.localeCompare(b.title)),
    idle: all.filter((n) => !n.agenda!.goal).sort((a, b) => a.title.localeCompare(b.title)),
  };
}

export const trackHtml = (a: Agenda): string =>
  `<span class="wa-track" role="img" aria-label="${a.done} of ${a.size}">${Array.from({ length: a.size }, (_, i) => `<i${i < a.done ? ' class="on"' : ''}></i>`).join('')}</span>`;

/** On the faction's own page, for the GM. */
export function renderAgenda(a: Agenda, env: RenderEnv): string {
  if (!a.goal && !a.moves.length) return '';
  const moves = a.moves.slice(-5).reverse().map((m) => `<li>${renderInline(m, env)}</li>`).join('');
  return `<section class="wa-agenda"><h2>What they’re up to <span class="wa-gm-tag">GM</span></h2><p>${a.goal ? renderInline(a.goal, env) : 'No goal at the moment.'} ${a.goal ? `${trackHtml(a)} <small>${a.done} of ${a.size}</small>` : ''}</p>${moves ? `<ul>${moves}</ul>` : ''}<p><a href="#/factions">${escapeHtml('What’s going on')}</a></p></section>`;
}

// ---------------------------------------------------------------------------
// In the next session's prep
// ---------------------------------------------------------------------------

/** "GM" at the front keeps the section from players. */
const HEADING = "GM: What's Going On";
const HEADING_RE = /^ {0,3}(#{1,6})\s+(?:gm\s*[:-]\s*)?what['’]?s going on\s*#*\s*$/i;

/** What each faction is after and what it has done since the last prep (whose text is `previous`). */
export function goingOn(notes: NoteMeta[], linkFor: (path: string) => string, previous: string | null): string {
  const parts = factionsAtWork(notes).active.map((n) => {
    const a = n.agenda!;
    // The last prep always ends with the latest move there was, so what follows it is new.
    const known = previous === null ? -1 : a.moves.findLastIndex((m) => previous.includes(m));
    const fresh = a.moves.slice(known + 1).slice(-5);
    const last = a.moves[a.moves.length - 1];
    const lines = fresh.length ? fresh.map((m) => `- ${m}`) : last ? [`- Nothing new. Last: ${last}`] : ['- Nothing yet.'];
    return { fresh: fresh.length > 0, text: [`**${linkFor(n.path)}** (${a.done} of ${a.size}${a.done >= a.size ? ', reached' : ''}): ${a.goal}`, '', ...lines].join('\n') };
  });
  return parts.sort((x, y) => Number(y.fresh) - Number(x.fresh)).map((p) => p.text).join('\n\n');
}

/** Puts it in a prep: in place of the last one, or else before the scenes. */
export function withGoingOn(content: string, text: string): string {
  if (!text) return content;
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const heads: { at: number; level: number; title: string }[] = [];
  let fence = false;
  lines.forEach((l, at) => {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    const h = fence ? null : /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h) heads.push({ at, level: h[1].length, title: h[2] });
  });
  const old = heads.findIndex((h) => HEADING_RE.test(lines[h.at]));
  if (old >= 0) {
    const end = heads.slice(old + 1).find((h) => h.level <= heads[old].level)?.at ?? lines.length;
    lines.splice(heads[old].at + 1, end - heads[old].at - 1, '', text, '');
    return lines.join('\n');
  }
  const scenes = heads.find((h) => /^\W*(\d+\W+)?(potential\s+)?scenes\b/i.test(h.title));
  const mark = '#'.repeat(scenes?.level ?? heads[0]?.level ?? 1);
  if (scenes) lines.splice(scenes.at, 0, `${mark} ${HEADING}`, '', text, '');
  else return `${lines.join('\n').trimEnd()}\n\n${mark} ${HEADING}\n\n${text}\n`;
  return lines.join('\n');
}
