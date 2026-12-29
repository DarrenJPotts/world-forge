/**
 * English in tengwar, the letters Tolkien's Elves write with, spelt the way he wrote English in
 * them most: a letter for each consonant sound, and the vowels as marks over the consonant that
 * comes after. The letters are at their usual places in the private part of Unicode (U+E000 on).
 */
const at = (n: number) => String.fromCharCode(0xe000 + n);

const CARRIER = at(0x2e);
const NASAL = at(0x50);
const DOUBLE = at(0x51);
/** Under a letter: an e that isn't said at the end of a word, and a y that is a vowel. */
const SILENT = at(0x45);
const Y_BELOW = at(0x43);
const E_LONG = at(0x48);
const VOWELS: Record<string, string> = { a: at(0x40), e: at(0x46), i: at(0x44), o: at(0x4a), u: at(0x4c) };
/** The second half of "day" and "now". */
const GLIDES: Record<string, string> = { i: at(0x16), y: at(0x16), u: at(0x15), w: at(0x15) };

const LETTERS: Record<string, string> = {
  t: at(0x00), p: at(0x01), ch: at(0x02), k: at(0x03), c: at(0x03), q: at(0x03), d: at(0x04), b: at(0x05), j: at(0x06), g: at(0x07),
  th: at(0x08), f: at(0x09), ph: at(0x09), sh: at(0x0a), kh: at(0x0b), v: at(0x0d), gh: at(0x0f), n: at(0x10), m: at(0x11), ng: at(0x13),
  w: at(0x15), l: at(0x22), s: at(0x24), z: at(0x26), h: at(0x28), wh: at(0x29),
};
/** Turned over, to leave room for a mark above. */
const TURNED: Record<string, string> = { [LETTERS.s]: at(0x25), [LETTERS.z]: at(0x27) };
/** Words so common that they have a sign of their own. */
const SIGNS: Record<string, string> = { the: at(0x1c), of: at(0x1d), and: LETTERS.d + NASAL };
const MARKS: Record<string, string> = { ',': at(0x60), ';': at(0x60), ':': at(0x61), '.': at(0x61), '!': at(0x65), '?': at(0x66) };

function word(w: string): string {
  if (SIGNS[w]) return SIGNS[w];
  let out = '';
  /** A vowel that waits for its consonant. */
  let vowel = '';
  /** The last letter was a consonant with nothing under it yet. */
  let free = false;
  const settle = () => {
    if (vowel) out += CARRIER + vowel;
    vowel = '';
  };
  for (let i = 0; i < w.length; ) {
    const rest = w.slice(i);
    const c = rest[0];
    if (VOWELS[c]) {
      if (rest === 'e' && free && /[aeiouy]/.test(w.slice(0, i))) return out + SILENT;
      settle();
      const glide = /^[aeou][iyuw](?![aeiou])/.test(rest) && !/^(uu|uw)/.test(rest);
      if (glide) out += GLIDES[rest[1]] + VOWELS[c];
      else vowel = rest.startsWith('ee') ? E_LONG : VOWELS[c];
      i += glide || vowel === E_LONG ? 2 : 1;
      free = false;
      continue;
    }
    if (c === 'y') {
      // "holy", but "yes" and "beyond".
      const under = free && !/^y[aeiou]/.test(rest);
      if (!under) out += at(0x16) + vowel;
      if (!under) vowel = '';
      out += Y_BELOW;
      i += 1;
      free = false;
      continue;
    }
    // An n or m before a letter made in the same place is a bar over that letter.
    const nasal = /^(n(?=[tdkjq]|c(?![eiy]))|m(?=[pb]))/.test(rest);
    const r = nasal ? rest.slice(1) : rest;
    const two = /^(ch|th|ph|sh|kh|gh|ng|wh)/.exec(r)?.[0];
    const twice = !two && (/^([^aeiou])\1/.test(r) || r.startsWith('ck'));
    let letter = two ? LETTERS[two] : r[0] === 'r' ? (/^r+[aeiouy]/.test(r) ? at(0x20) : at(0x14)) : /^c[eiy]/.test(r) ? LETTERS.s : LETTERS[r[0] === 'x' ? 'k' : r[0]];
    if (vowel) letter = TURNED[letter] ?? letter;
    out += letter + (nasal ? NASAL : '') + (twice ? DOUBLE : '') + vowel + (r[0] === 'x' ? LETTERS.s : r.startsWith('qu') ? LETTERS.w : '');
    vowel = '';
    free = !twice;
    i += (nasal ? 1 : 0) + (two || twice || r.startsWith('qu') ? 2 : 1);
  }
  settle();
  return out;
}

/** `text` in small letters without accents; anything there is no sign for is left as it is. */
export const tengwar = (text: string): string =>
  text
    .replace(/[a-z]+/g, word)
    .replace(/\d/g, (d) => at(0x70 + Number(d)))
    .replace(/[,;:.!?]+/g, (m) => MARKS[m[0]]);
