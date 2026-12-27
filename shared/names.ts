/**
 * Names that sound alike. New ones are put together from examples: a culture's or a language's own
 * (kept in its note, so they can be read and changed there), or one of the styles below.
 *
 *   ## Names
 *
 *   **People:** Orla, Bram, Isbet
 *   **Families:** Harrow, Penhallow
 *   **Places:** Marrowgate, Thornwick
 *
 *   ## Words
 *
 *   | Word | Meaning |
 *   | --- | --- |
 *   | var | red |
 */
import type { Rng } from './dice';
import { stripHidden } from './markdown';

export const NAME_KINDS = { people: 'People', families: 'Families', places: 'Places' } as const;
export type NameKind = keyof typeof NAME_KINDS;

export interface NameBook {
  people: string[];
  families: string[];
  places: string[];
  /** A language's words, each with its meaning. */
  words: [word: string, meaning: string][];
}

export interface NameStyle extends Omit<NameBook, 'words'> {
  id: string;
  name: string;
}

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
const style = (id: string, name: string, people: string, families: string, places: string): NameStyle => ({ id, name, people: list(people), families: list(families), places: list(places) });

export const NAME_STYLES: NameStyle[] = [
  style('hearth', 'Farm and market town',
    'Alder, Bram, Cass, Dorrin, Edda, Fenn, Garrick, Hesper, Isbet, Jory, Kester, Linnet, Maud, Nessa, Orla, Perrin, Quill, Rowan, Sorrel, Tamsin, Ulric, Wenna, Wilmot, Ysolde, Marget, Tobin, Ellery, Corwin, Annis, Bartram',
    'Applegarth, Barrowby, Cobb, Dunmore, Fairweather, Garland, Harrow, Inkpen, Kettle, Larkin, Merriweather, Nettlefold, Oakes, Penhallow, Quickley, Rushmere, Sallow, Thatcher, Underhill, Wickham, Yarrow',
    'Aldbrook, Barrowmere, Cobblewick, Dunford, Elmstead, Fallowfield, Greenhollow, Hazelwick, Kettleby, Larkhill, Marrowgate, Nettlecombe, Oakhurst, Pennyford, Rushwick, Saltmarsh, Thornwick, Underbridge, Weatherby, Yarrowdale'),
  style('north', 'Cold northern coast',
    'Asgrim, Bera, Dagny, Eirik, Freydis, Gudrun, Halvard, Ingrid, Jorunn, Ketil, Leif, Magnhild, Njal, Oddny, Ragna, Sigurd, Thora, Ulfar, Vigdis, Yngvar, Solveig, Hakon, Astrid, Torstein, Runa, Bjarni',
    'Askelund, Blodgren, Drakvik, Eldmark, Frosthav, Grimstad, Hjelmvik, Isbrand, Kaldborg, Langskarv, Nordgard, Ravnsten, Skarholt, Stormhede, Ulvheim, Varg',
    'Askvik, Bjornstad, Drangey, Eldfjord, Frosthavn, Grimsby, Hammarholm, Isvik, Kaldnes, Ravnfjell, Skarvoy, Stormvik, Thorsness, Ulfgard, Vinterhavn, Holmgard'),
  style('stone', 'Mountain halls',
    'Balgrun, Borin, Dagna, Durgan, Gerda, Grumli, Haldrek, Hilgrid, Kazmir, Korrin, Morgrim, Nalda, Orsik, Rurik, Sigdra, Thargrim, Torva, Ulmar, Vondra, Brokkar, Edrun, Ragni, Tordek, Helgar',
    'Anvilhand, Boulderback, Coppervein, Deepdelve, Emberforge, Flintbeard, Goldgirdle, Hammerfell, Ironbrow, Orebreaker, Rockseam, Silveraxe, Stonehelm, Tunnelwright',
    'Barak Dun, Durngard, Ghal Morok, Kazrim, Khundar, Korgrim, Morgad, Nardur, Orzhul, Thorbad, Ulgrim, Zarnok, Grundar, Dolgrim, Karak Thul'),
  style('wood', 'Old forest',
    'Aelith, Caelwen, Elandril, Faelar, Ilmarin, Liriel, Maelis, Naeris, Saelihn, Thalion, Vaelin, Ylhara, Arannis, Elowen, Sylvar, Iriel, Lorien, Aerendyl, Miriel, Theren, Ithilwe, Celebrin',
    'Amberleaf, Dawnwhisper, Duskmantle, Evenfall, Greenbough, Moonbrook, Nightbreeze, Silverfrond, Starweaver, Sunpetal, Willowmere, Mistwalker',
    'Aelinthal, Caer Sylva, Elenmoor, Faelwood, Ilthalas, Lorandel, Mirthalas, Naelorn, Silvanar, Thalendil, Verisael, Ythmere, Alanthir, Celendor'),
  style('sun', 'Desert and river delta',
    'Amara, Bashir, Dalia, Farouk, Hanan, Idris, Jalila, Karim, Layth, Malika, Nadir, Omari, Qadira, Rashid, Samira, Tariq, Yasmin, Zahir, Zaynab, Harun, Safiya, Mirza, Nasrin, Rami',
    'al-Asad, al-Bahar, al-Fahd, al-Hazir, al-Majid, al-Nur, al-Qamar, al-Rashad, al-Sabah, al-Tamar, al-Wadi, al-Zafir',
    'Abu Zahir, Bahrat, Dar Qamar, El Hazra, Jabal Nur, Kharif, Marqas, Nahrun, Qasr Amal, Rahat, Sahel Dun, Tamarat, Wadi Shara, Zafira, Mazar, Halwan'),
  style('empire', 'Marble empire',
    'Aelia, Aurelian, Cassia, Corvus, Decima, Drusus, Flavia, Gaius, Helvia, Junia, Lucan, Marcella, Octavian, Portia, Quintus, Regulus, Sabina, Septimus, Tiber, Valeria, Livia, Maximus, Severin, Tullia',
    'Aemilian, Calvus, Corvinus, Domitius, Fabricius, Gracchus, Laelius, Marcian, Octavius, Pontius, Severus, Tarquin, Valerius, Vespasian',
    'Aquilonia, Castrum, Corvinium, Lucentia, Marcellum, Novara, Ostium, Portus Alba, Ravennium, Serapia, Tiberium, Valentia, Vindobor, Aurelia'),
  style('gothic', 'Dark forests and old castles',
    'Anselm, Berengar, Dietlind, Emmerich, Gisela, Hedwig, Isolde, Konrad, Leopold, Mathilde, Ottilie, Reinhard, Sieglinde, Theodora, Ulrike, Viktor, Walburga, Wolfram, Albrecht, Brunhilde, Casimir, Ludmila, Radovan, Mirela',
    'von Adler, von Drachenfels, von Eisen, von Falken, von Grau, von Hohenwald, von Krähe, von Morgenstern, von Rabe, von Schwarz, von Silber, von Wolfsgrund',
    'Altenburg, Drachenau, Eisenach, Falkenrath, Grauwald, Hohenfels, Krahenstein, Morgenthal, Nebelheim, Rabenau, Schwarzwasser, Wolfsburg, Rothenfeld, Steinbach'),
  style('sea', 'Islands and trading ports',
    'Aleta, Benito, Caspian, Delfina, Esteban, Fiora, Gaspar, Ines, Leandro, Marisol, Nico, Ottavia, Paloma, Rafael, Serafina, Teo, Ursola, Vasco, Ximena, Zeno, Bianca, Dario, Lucio, Mirabel',
    'Albacore, Bellamare, Corallo, Delmar, Esperanza, Ferrante, Marinelli, Navarro, Ostrero, Portofino, Salgado, Tormenta, Velasco, Vento',
    'Bahia Sal, Calamare, Corvalle, Isla Perdida, Lagorosa, Marisma, Montemar, Porto Vento, Punta Coral, Rocamar, Salinas, Terranova, Vallemar, Santamar'),
];

/** The names and words written in a culture's or a language's note. `raw` may have its details on top. */
export function readNameBook(body: string): NameBook | undefined {
  const book: NameBook = { people: [], families: [], places: [], words: [] };
  let inWords = false;
  for (const line of stripHidden(body.replace(/\r\n/g, '\n'), { secrets: false }).split('\n')) {
    const h = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      inWords = /\b(words?|vocabulary|lexicon|phrases)\b/i.test(h[1]);
      continue;
    }
    const names = /^\s*(?:[-*]\s+)?\*\*(people|given names|first names|families|family names|surnames|clans|places|place names)\s*:?\s*\*\*\s*:?\s*(.*)$/i.exec(line);
    if (names) {
      const kind: NameKind = /^place/i.test(names[1]) ? 'places' : /^(famil|surname|clan)/i.test(names[1]) ? 'families' : 'people';
      book[kind].push(...names[2].split(/[,;]/).map((n) => n.replace(/[*_[\]]/g, '').trim()).filter(Boolean));
      continue;
    }
    if (!inWords) continue;
    const cells = /^\s*\|(.*)\|\s*$/.exec(line)?.[1].split('|').map((c) => c.replace(/[*_`]/g, '').trim());
    if (cells && cells.length >= 2 && cells[0] && !/^[-: ]+$/.test(cells[0]) && !/^(word|term)s?$/i.test(cells[0])) book.words.push([cells[0], cells[1]]);
  }
  return Object.values(book).some((l) => l.length) ? book : undefined;
}

const NAMES_RE = /^ {0,3}(#{1,6})\s+names\s*#*\s*$/im;

/** Writes a culture's example names in its Names section, which is made when there is none. */
export function setNames(raw: string, kind: NameKind, names: string[]): string {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const text = names.map((n) => n.replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ');
  const line = `**${NAME_KINDS[kind]}:** ${text}`.trimEnd();
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const head = lines.findIndex((l) => NAMES_RE.test(l));
  if (head < 0) {
    const gm = lines.findIndex((l) => /^ {0,3}#{1,6}\s+(gm|dm)\b/i.test(l));
    const part = ['## Names', '', line, ''];
    if (gm < 0) lines.splice(lines.length, 0, ...(lines[lines.length - 1]?.trim() ? [''] : []), ...part);
    else lines.splice(gm, 0, ...part);
    return lines.join(eol);
  }
  let end = lines.findIndex((l, i) => i > head && /^ {0,3}#{1,6}\s+\S/.test(l));
  if (end < 0) end = lines.length;
  const is = new RegExp(`^\\s*(?:[-*]\\s+)?\\*\\*${NAME_KINDS[kind]}\\s*:?\\s*\\*\\*`, 'i');
  const old = lines.findIndex((l, i) => i > head && i < end && is.test(l));
  if (old >= 0) lines[old] = line;
  else {
    let at = end;
    while (at > head + 1 && !lines[at - 1].trim()) at--;
    lines.splice(at, 0, '', line);
  }
  return lines.join(eol);
}

const START = '\u0002';
const END = '\u0003';

/** How one letter follows the two before it, over all the examples. */
function learn(examples: string[]): Map<string, string[]> {
  const next = new Map<string, string[]>();
  for (const e of examples) {
    const s = `${START}${START}${e.toLowerCase()}${END}`;
    for (let i = 2; i < s.length; i++) {
      const key = s.slice(i - 2, i);
      next.set(key, [...(next.get(key) ?? []), s[i]]);
    }
  }
  return next;
}

/** "al-asad" and "von rabe" keep their small first word when the examples do. */
const capitals = (s: string, small: Set<string>) => s.replace(/(^|[\s-])([\p{L}']+)/gu, (_m, gap: string, w: string) => gap + (small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)));

/** New names that sound like the examples, none of them an example or in `taken`. */
export function namesLike(examples: string[], count: number, rng: Rng = Math.random, taken: Iterable<string> = []): string[] {
  const known = [...new Set(examples.map((e) => e.trim()).filter(Boolean))];
  if (!known.length) return [];
  const small = new Set(known.flatMap((e) => e.split(/[\s-]/).filter((w) => w && w === w.toLowerCase())));
  const lengths = known.map((e) => e.length);
  const min = Math.max(3, Math.min(...lengths));
  const max = Math.max(...lengths) + 1;
  const next = learn(known);
  const used = new Set([...known, ...taken].map((n) => n.toLowerCase()));
  const out: string[] = [];
  for (let tries = 0; tries < count * 60 && out.length < count; tries++) {
    let s = START + START;
    while (s.length < max + 3) {
      const from = next.get(s.slice(-2))!;
      const c = from[Math.floor(rng() * from.length)];
      if (c === END) break;
      s += c;
    }
    const name = s.slice(2);
    if (name.length < min || name.length > max || /[\s-]$/.test(name) || /(.)\1\1/.test(name) || used.has(name)) continue;
    used.add(name);
    out.push(capitals(name, small));
  }
  return out;
}

export interface MadeName {
  name: string;
  /** What it means, for one made of a language's words. */
  meaning?: string;
}

/** Two of a language's words as one name: "var" (red) and "holt" (wood) give Varholt, "red wood". */
export function namesFromWords(words: NameBook['words'], count: number, rng: Rng = Math.random, taken: Iterable<string> = []): MadeName[] {
  const usable = words.map(([w, m]) => [w.replace(/[^\p{L}']/gu, ''), m.split(/[,;(/]/)[0].trim().toLowerCase()] as const).filter(([w, m]) => w.length > 1 && w.length < 9 && m);
  if (usable.length < 2) return [];
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  const out: MadeName[] = [];
  const any = () => usable[Math.floor(rng() * usable.length)];
  for (let tries = 0; tries < count * 30 && out.length < count; tries++) {
    const [a, b] = [any(), any()];
    if (a === b) continue;
    // "holt" + "tir" reads better as "holtir".
    const name = (a[0].slice(-1).toLowerCase() === b[0][0].toLowerCase() ? a[0].slice(0, -1) + b[0] : a[0] + b[0]).toLowerCase();
    if (used.has(name)) continue;
    used.add(name);
    out.push({ name: capitals(name, new Set()), meaning: `${a[1]} ${b[1]}` });
  }
  return out;
}

/** Names of a kind from what a culture has: its own examples first, then the words of its language. */
export function suggestNames(book: Pick<NameBook, NameKind> & { words?: NameBook['words'] }, kind: NameKind, count: number, rng: Rng = Math.random, taken: Iterable<string> = []): MadeName[] {
  const words = book.words ?? [];
  const fromWords = kind === 'people' ? [] : namesFromWords(words, book[kind].length ? Math.ceil(count / 2) : count, rng, taken);
  // A few examples are too few to learn from alone, so the language's sounds help.
  const examples = book[kind].length >= 8 ? book[kind] : [...book[kind], ...words.map(([w]) => w)];
  const like = namesLike(examples, count - fromWords.length, rng, [...taken, ...fromWords.map((n) => n.name)]);
  return [...fromWords, ...like.map((name) => ({ name }))];
}

/** Writes a language's words as the table in its section's text, leaving other writing there. */
export function setWords(text: string, words: NameBook['words']): string {
  const lines = text.split('\n');
  const from = lines.findIndex((l) => /^\s*\|/.test(l));
  let to = from;
  while (from >= 0 && to < lines.length && /^\s*\|/.test(lines[to])) to++;
  const kept = words.filter(([w]) => w.trim());
  const cell = (s: string) => s.replace(/[|\n]/g, ' ').trim();
  const table = kept.length ? ['| Word | Meaning |', '| --- | --- |', ...kept.map(([w, m]) => `| ${cell(w)} | ${cell(m)} |`)] : [];
  if (from < 0) return [...(text.trim() ? [text.trimEnd(), ''] : []), ...table].join('\n');
  lines.splice(from, to - from, ...table);
  return lines.join('\n');
}
