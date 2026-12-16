/**
 * Session log: sessions found from folder or note names ("Session 12-13 -
 * Waterways", "Session 5.md") or `type: session`, with player recaps.
 *
 * A recap is the frontmatter field `recap:` or a section headed "Recap",
 * "Player recap" or "Session recap" in any note of the session. Recaps are
 * written for players: they reach the player site (secrets removed) even when
 * the session's prep notes stay private, unless a note says `gm: true`.
 */
import type { NoteMeta } from './types';

export interface Session {
  /** First session number; sorts the log. */
  number: number;
  /** For "Session 12-13". */
  endNumber: number | null;
  title: string;
  date: string | null;
  /** The session's folder, or its note's path. */
  key: string;
  /** Notes of this session, prep note first. */
  notes: string[];
  /** Raw Markdown of the recap and the note it came from. */
  recap: { path: string; gm: string; player: string } | null;
}

const SESSION_RE = /^session\s*#?\s*(\d+)(?:\s*[-–&]\s*(\d+))?\s*(?:[-–:.]\s*(.*))?$/i;

/** Session number, end number and title from a folder or note name. */
export function parseSessionName(name: string): { number: number; endNumber: number | null; title: string } | null {
  const m = SESSION_RE.exec(name.replace(/\.md$/i, '').trim());
  if (!m) return null;
  return { number: Number(m[1]), endNumber: m[2] ? Number(m[2]) : null, title: (m[3] ?? '').trim() };
}

export const RECAP_HEADING_RE = /^((player|session|party)\s+)?(recap|summary)$|^previously\b|^what happened$/i;

/** The recap section of a note body: from a recap heading to the next heading of the same or higher level. */
export function recapSection(body: string): string | null {
  const lines = body.split(/\r?\n/);
  let level = 0;
  const out: string[] = [];
  let fence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = fence ? null : /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (level) {
      if (h && h[1].length <= level) break;
      out.push(line);
    } else if (h && RECAP_HEADING_RE.test(h[2].replace(/[*_`~]/g, '').trim())) level = h[1].length;
  }
  const text = out.join('\n').trim();
  return level && text ? text : null;
}

/** Groups notes into sessions, newest first. */
export function sessionList(notes: NoteMeta[]): Session[] {
  const sessions = new Map<string, Session>();
  for (const n of notes) {
    if (n.drawing) continue;
    const parts = n.path.split('/');
    let key: string | null = null;
    let parsed: ReturnType<typeof parseSessionName> = null;
    // The innermost folder named like a session wins.
    for (let i = parts.length - 2; i >= 0 && !parsed; i--) {
      parsed = parseSessionName(parts[i]);
      if (parsed) key = parts.slice(0, i + 1).join('/');
    }
    if (!parsed) {
      parsed = parseSessionName(parts[parts.length - 1]) ?? (n.type === 'session' ? parseSessionName(`Session ${n.year ?? 0} - ${n.title}`) : null);
      if (parsed) key = n.path;
    }
    if (!parsed || !key) continue;
    const s = sessions.get(key) ?? { ...parsed, title: parsed.title || `Session ${parsed.number}`, date: null, key, notes: [], recap: null };
    s.notes.push(n.path);
    s.date ??= n.date;
    if (n.recap && !s.recap && !n.gm) s.recap = { path: n.path, ...n.recap };
    sessions.set(key, s);
  }
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  for (const s of sessions.values()) {
    // Prep notes first ("0. Prep"), then by name.
    s.notes.sort((a, b) => Number(/prep/i.test(b.split('/').pop()!)) - Number(/prep/i.test(a.split('/').pop()!)) || collator.compare(a, b));
  }
  return [...sessions.values()].sort((a, b) => b.number - a.number || collator.compare(b.title, a.title));
}
