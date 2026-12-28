/** What changed between two versions of a note, line by line, with the words that differ picked out. */

export type DiffPart = { text: string; changed?: boolean };
export type DiffRow = { kind: 'same' | 'added' | 'removed'; parts: DiffPart[] } | { kind: 'gap'; lines: number };

/** The longest run of things both lists have, in order, as pairs of positions. */
export function common<T>(a: T[], b: T[]): [number, number][] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const head = Array.from({ length: start }, (_, i): [number, number] => [i, i]);
  const tail = Array.from({ length: end }, (_, i): [number, number] => [a.length - end + i, b.length - end + i]);
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  // A note rewritten from top to bottom: comparing every pair would be slow, and say nothing.
  if (x.length * y.length > 4_000_000) return [...head, ...tail];
  const w = y.length + 1;
  const table = new Uint32Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--) table[i * w + j] = x[i] === y[j] ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
  const mid: [number, number][] = [];
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    if (x[i] === y[j]) mid.push([start + i++, start + j++]);
    else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) i++;
    else j++;
  }
  return [...head, ...mid, ...tail];
}

const words = (s: string) => s.match(/\s+|[\p{L}\p{N}_'’]+|[^\s\p{L}\p{N}_]/gu) ?? [];

function pair(before: string, after: string): [DiffPart[], DiffPart[]] {
  const a = words(before);
  const b = words(after);
  const same = common(a, b);
  const kept = same.reduce((n, [i]) => n + a[i].trim().length, 0);
  // Little in common: the whole line changed.
  if (kept * 3 < Math.max(before.length, after.length)) return [[{ text: before, changed: true }], [{ text: after, changed: true }]];
  const parts = (list: string[], keep: Set<number>) => {
    const out: DiffPart[] = [];
    list.forEach((text, i) => {
      const changed = !keep.has(i);
      const last = out[out.length - 1];
      if (last && !!last.changed === changed) last.text += text;
      else out.push(changed ? { text, changed } : { text });
    });
    return out;
  };
  return [parts(a, new Set(same.map(([i]) => i))), parts(b, new Set(same.map(([, j]) => j)))];
}

/** `around`: unchanged lines shown either side of a change; the rest become gaps. */
export function diffLines(before: string, after: string, around = 2): DiffRow[] {
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');
  const rows: Exclude<DiffRow, { kind: 'gap' }>[] = [];
  let i = 0;
  let j = 0;
  for (const [x, y] of [...common(a, b), [a.length, b.length] as [number, number]]) {
    const gone = a.slice(i, x);
    const came = b.slice(j, y);
    const pairs = gone.map((line, k) => (k < came.length ? pair(line, came[k]) : null));
    gone.forEach((text, k) => rows.push({ kind: 'removed', parts: pairs[k]?.[0] ?? [{ text, changed: true }] }));
    came.forEach((text, k) => rows.push({ kind: 'added', parts: pairs[k]?.[1] ?? [{ text, changed: true }] }));
    if (x < a.length) rows.push({ kind: 'same', parts: [{ text: a[x] }] });
    i = x + 1;
    j = y + 1;
  }
  const show = rows.map((_, n) => rows.slice(Math.max(0, n - around), n + around + 1).some((r) => r.kind !== 'same'));
  const out: DiffRow[] = [];
  rows.forEach((r, n) => {
    if (show[n]) return void out.push(r);
    const last = out[out.length - 1];
    if (last?.kind === 'gap') last.lines++;
    else out.push({ kind: 'gap', lines: 1 });
  });
  return out;
}

/** Words gained and lost, for a list of versions. */
export function diffCount(before: string, after: string): { added: number; removed: number } {
  const count = (parts: DiffPart[]) => parts.reduce((n, p) => n + (p.changed ? (p.text.match(/[\p{L}\p{N}]+/gu) ?? []).length : 0), 0);
  let added = 0;
  let removed = 0;
  for (const r of diffLines(before, after, 0)) {
    if (r.kind === 'added') added += count(r.parts);
    if (r.kind === 'removed') removed += count(r.parts);
  }
  return { added, removed };
}
