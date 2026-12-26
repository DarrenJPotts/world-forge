/**
 * Journals for Foundry VTT, in the file its own "Import Data" reads (Foundry 13 and later):
 * a journal entry with one page for each note or handout.
 */

export interface JournalPage {
  /** What it was made from (a note's path). The same key always gives the same page id, so links hold. */
  key: string;
  name: string;
  /** An HTML page… */
  html?: string;
  /** …or a picture page, as a data: address, so nothing has to be uploaded. */
  image?: string;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** A Foundry document id (16 letters and digits) that is always the same for the same key. */
export function journalId(key: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  let out = '';
  for (let i = 0; i < 16; i++) {
    for (const c of `${i}:${key}`) {
      a = Math.imul(a ^ c.codePointAt(0)!, 0x01000193) >>> 0;
      b = (Math.imul(b, 31) + c.codePointAt(0)! + (a >>> 7)) >>> 0;
    }
    out += LETTERS[((a ^ (b >>> 5)) >>> 0) % LETTERS.length];
  }
  return out;
}

/** A link to another page of the same journal. */
export const pageLink = (key: string, label: string) => `@UUID[.${journalId(key)}]{${label.replace(/[{}]/g, '')}}`;

/** "2d6+3" as a roll players can click, or null for dice Foundry doesn't have (d66). */
export function inlineRoll(dice: string): string | null {
  const d = dice.toLowerCase().replace(/[−–]/g, '-').replace(/\s+/g, '');
  if (!/^\d*d\d+([+-](\d*d)?\d+)*$/.test(d) || /d66(?!\d)/.test(d)) return null;
  return `[[/r ${d.replace(/(^|[+-])d/g, '$11d')}]]`;
}

export function journalData(name: string, pages: JournalPage[]) {
  return {
    name,
    pages: pages.map((p, i) => ({
      _id: journalId(p.key),
      name: p.name,
      type: p.image ? 'image' : 'text',
      // A handout speaks for itself.
      title: { show: !p.image, level: 1 },
      ...(p.image ? { src: p.image } : { text: { format: 1, content: p.html ?? '' } }),
      sort: (i + 1) * 100_000,
    })),
    // Lets the Table Companion tell these from other journals.
    flags: { worldforge: { exported: true } },
    // Foundry brings older data up to date itself, and refuses data newer than it is.
    _stats: { coreVersion: '13.341' },
  };
}

export const journalFileName = (name: string) =>
  `fvtt-JournalEntry-${name.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-') || 'journal'}.json`;
