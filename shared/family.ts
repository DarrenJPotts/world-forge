/** Whole family trees, every generation, from the parents, children, spouses and siblings in notes. */
import { RELATION_GROUP, type ShownRelation } from './relations';

export interface FamilyPerson {
  path: string;
  /** Centre of the person, in pixels. */
  x: number;
  row: number;
}
export interface FamilyLine {
  kind: 'child' | 'couple' | 'sibling';
  /** Two parents (or one), or the two people joined. */
  from: string[];
  to: string[];
  gm: boolean;
}
export interface Family {
  people: FamilyPerson[];
  lines: FamilyLine[];
  width: number;
  rows: number;
}

/** Space for one person. */
export const PERSON = 124;
const GAP = 26;

/** Everyone joined by blood or marriage, as separate families, the largest first. */
export function families(index: Map<string, ShownRelation[]>): string[][] {
  const done = new Set<string>();
  const out: string[][] = [];
  for (const start of [...index.keys()].sort()) {
    if (done.has(start)) continue;
    const people = [start];
    done.add(start);
    for (const p of people)
      for (const r of index.get(p) ?? [])
        if (RELATION_GROUP[r.kind] === 'family' && !done.has(r.path)) {
          done.add(r.path);
          people.push(r.path);
        }
    if (people.length > 1) out.push(people);
  }
  return out.sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
}

export function layoutFamily(people: string[], index: Map<string, ShownRelation[]>): Family {
  const inside = new Set(people);
  const of = (p: string, kind: ShownRelation['kind']) => [...new Set((index.get(p) ?? []).filter((r) => r.kind === kind && inside.has(r.path)).map((r) => r.path))];
  const secret = (a: string, b: string) => !!(index.get(a) ?? []).find((r) => r.path === b && RELATION_GROUP[r.kind] === 'family')?.gm;

  // Which generation: parents above, children below, spouses and siblings level.
  const row = new Map<string, number>([[people[0], 0]]);
  const queue = [people[0]];
  for (const p of queue)
    for (const [kind, step] of [['parent', -1], ['child', 1], ['spouse', 0], ['sibling', 0]] as const)
      for (const q of of(p, kind))
        if (!row.has(q)) {
          row.set(q, row.get(p)! + step);
          queue.push(q);
        }
  // A marriage between generations: children still come below both parents. (Bounded, in case notes go in a circle.)
  for (let k = 0, moved = true; moved && k < people.length; k++) {
    moved = false;
    for (const p of people) for (const c of of(p, 'child')) if (row.get(c)! <= row.get(p)!) {
      row.set(c, row.get(p)! + 1);
      moved = true;
    }
  }
  const top = Math.min(...row.values());
  for (const [p, r] of row) row.set(p, r - top);

  // Couples (and more, for those who married again) stand together.
  const unitOf = new Map<string, string[]>();
  for (const p of people) {
    if (unitOf.has(p)) continue;
    const unit = [p];
    unitOf.set(p, unit);
    for (const u of unit) for (const s of of(u, 'spouse')) if (!unitOf.has(s) && row.get(s) === row.get(p)) {
      unit.push(s);
      unitOf.set(s, unit);
    }
    // Someone married twice stands between the two.
    if (unit.length === 3 && of(unit[0], 'spouse').length === 2) unit.splice(0, 3, unit[1], unit[0], unit[2]);
  }
  const units = [...new Set(unitOf.values())];
  const childUnits = (u: string[]) => [...new Set(u.flatMap((p) => of(p, 'child')).map((c) => unitOf.get(c)!))].filter((c) => row.get(c[0])! > row.get(u[0])!);
  const wide = (u: string[]) => u.length * PERSON;

  // Each couple over its children, the way a tree is drawn by hand.
  const x = new Map<string[], number>();
  const edge: number[] = [];
  const free = (r: number) => edge[r] ?? 0;
  const place = (u: string[], left: number): void => {
    const r = row.get(u[0])!;
    x.set(u, NaN); // on its way, so a circle in the notes ends
    const kids = childUnits(u).filter((k) => !x.has(k));
    let at = Math.max(left, free(r));
    let mid: number | null = null;
    if (kids.length) {
      const span = kids.reduce((n, k) => n + wide(k) + GAP, -GAP);
      let next = Math.max(at + wide(u) / 2 - span / 2, 0);
      for (const k of kids) {
        place(k, next);
        next = x.get(k)! + wide(k) + GAP;
      }
      const first = x.get(kids[0])!;
      const end = kids[kids.length - 1];
      mid = (first + x.get(end)! + wide(end)) / 2 - wide(u) / 2;
    }
    if (mid !== null) at = Math.max(at, mid);
    x.set(u, at);
    edge[r] = at + wide(u) + GAP;
  };
  const parentless = (u: string[]) => u.every((p) => !of(p, 'parent').length);
  // Brothers and sisters whose parents aren't written down stand side by side.
  const roots = units.filter(parentless).sort((a, b) => row.get(a[0])! - row.get(b[0])! || tall(b) - tall(a));
  function tall(u: string[], seen = new Set<string[]>()): number {
    if (seen.has(u)) return 0;
    seen.add(u);
    return 1 + childUnits(u).reduce((n, k) => n + tall(k, seen), 0);
  }
  const put = (u: string[]) => {
    if (x.has(u)) return;
    const kids = childUnits(u);
    // Parents of someone who married in: over their child, not off to one side.
    if (kids.length && kids.every((k) => x.has(k))) {
      const mine = kids.flatMap((k) => k.filter((p) => of(p, 'parent').some((q) => u.includes(q))).map((p) => x.get(k)! + (k.indexOf(p) + 0.5) * PERSON));
      const want = mine.reduce((a, b) => a + b, 0) / mine.length - wide(u) / 2;
      x.set(u, want);
      return;
    }
    place(u, 0);
    for (const s of u.flatMap((p) => of(p, 'sibling')).map((p) => unitOf.get(p)!)) if (!x.has(s) && parentless(s)) put(s);
  };
  for (const u of [...roots, ...units]) put(u);

  // Nobody stands on anybody else.
  const rows = Math.max(...row.values()) + 1;
  for (let r = 0; r < rows; r++) {
    let end = -Infinity;
    for (const u of units.filter((v) => row.get(v[0]) === r).sort((a, b) => x.get(a)! - x.get(b)!)) {
      if (x.get(u)! < end) x.set(u, end);
      end = x.get(u)! + wide(u) + GAP;
    }
  }
  const left = Math.min(...units.map((u) => x.get(u)!));
  const at = units.flatMap((u) => u.map((path, i): FamilyPerson => ({ path, row: row.get(path)!, x: Math.round(x.get(u)! - left + (i + 0.5) * PERSON) })));

  const lines: FamilyLine[] = [];
  const drawn = new Set<string>();
  const once = (k: string) => !drawn.has(k) && !!drawn.add(k);
  for (const p of people) {
    const parents = of(p, 'parent').sort();
    if (parents.length) {
      const key = parents.join('|');
      const had = lines.find((l) => l.kind === 'child' && l.from.join('|') === key && l.gm === parents.every((q) => secret(p, q)));
      if (had) had.to.push(p);
      else lines.push({ kind: 'child', from: parents, to: [p], gm: parents.every((q) => secret(p, q)) });
    }
    for (const s of of(p, 'spouse')) if (once(['s', p, s].sort().join('|'))) lines.push({ kind: 'couple', from: [p], to: [s], gm: secret(p, s) });
    // Only when no shared parents show it already.
    for (const s of of(p, 'sibling')) if (!of(s, 'parent').some((q) => parents.includes(q)) && once(['b', p, s].sort().join('|'))) lines.push({ kind: 'sibling', from: [p], to: [s], gm: secret(p, s) });
  }
  return { people: at, lines, width: Math.max(...at.map((p) => p.x)) + PERSON / 2, rows };
}

/** What to call a family: the house most of them belong to, the name they share, or its eldest. */
export function familyName(people: string[], tree: Family, titleOf: (path: string) => string, index: Map<string, ShownRelation[]>, isHouse: (path: string) => boolean): string {
  const most = (list: string[], least: number) => {
    const count = new Map<string, number>();
    for (const x of list) count.set(x, (count.get(x) ?? 0) + 1);
    const [best] = [...count].sort((a, b) => b[1] - a[1]);
    return best && best[1] >= least ? best[0] : null;
  };
  const house = most(people.flatMap((p) => [...new Set((index.get(p) ?? []).filter((r) => RELATION_GROUP[r.kind] === 'faction' && isHouse(r.path)).map((r) => r.path))]), 2);
  if (house) return titleOf(house);
  const last = most(people.map((p) => titleOf(p).replace(/\s+(the\s.*|[IVX]+)$/i, '').trim().split(/\s+/)).filter((w) => w.length > 1).map((w) => w[w.length - 1]), 2);
  if (last) return `The ${last} family`;
  return `The family of ${titleOf([...tree.people].sort((a, b) => a.row - b.row || a.x - b.x)[0].path)}`;
}
