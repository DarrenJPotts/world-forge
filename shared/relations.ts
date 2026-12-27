/**
 * Relationships from frontmatter: family trees, allies and enemies, mentors,
 * factions. A relation written on one note is shown on both (A lists
 * `parents: [[B]]` → B's page shows A under Children).
 *
 *   parents: ["[[Alder]]", "[[Mara]]"]      spouse: "[[Elsa]]"
 *   children / siblings / allies / enemies / mentor / students
 *   faction (or house, guild, order…) / members / leader
 *   relations: [{ link: "[[Bran]]", type: Rival }]
 *
 * Keys starting gm_ or secret_ (gm_father, secret_lover) are GM-only.
 */
import { parseLinkInner, type Frontmatter } from './markdown';
import { readSpan } from './history';
import { isSecretKey } from './render';

export type RelationKind = 'parent' | 'child' | 'spouse' | 'sibling' | 'ally' | 'enemy' | 'mentor' | 'student' | 'memberOf' | 'member' | 'leader' | 'leads' | 'other';

/** A relation as written in a note: the target is this note's <kind>. */
export interface RawRelation {
  kind: RelationKind;
  target: string;
  gm: boolean;
  /** Free text for `relations:` entries ("Rival", "Lover"). */
  label?: string;
}

/** A resolved relation, as stored in the index. */
export interface Relation {
  kind: RelationKind;
  path: string;
  gm: boolean;
  label?: string;
}

/** A relation as shown on a page, including ones written on the other note. */
export interface ShownRelation extends Relation {
  inferred: boolean;
}

const KEYS: Record<string, RelationKind> = {};
const add = (kind: RelationKind, ...keys: string[]) => keys.forEach((k) => (KEYS[k] = kind));
add('parent', 'parents', 'parent', 'father', 'mother', 'fathers', 'mothers');
add('child', 'children', 'child', 'son', 'sons', 'daughter', 'daughters', 'heir', 'heirs');
add('spouse', 'spouse', 'spouses', 'wife', 'wives', 'husband', 'husbands', 'partner', 'partners', 'consort', 'married', 'married_to', 'betrothed');
add('sibling', 'siblings', 'sibling', 'brother', 'brothers', 'sister', 'sisters', 'twin');
add('ally', 'allies', 'ally', 'friends', 'friend', 'companions', 'companion');
add('enemy', 'enemies', 'enemy', 'rivals', 'rival', 'nemesis', 'foes', 'foe');
add('mentor', 'mentor', 'mentors', 'teacher', 'master');
add('student', 'students', 'student', 'apprentice', 'apprentices', 'pupils', 'pupil');
add('memberOf', 'faction', 'factions', 'house', 'family', 'organization', 'organisation', 'organizations', 'guild', 'order', 'clan', 'tribe', 'employer', 'affiliation', 'affiliations', 'allegiance', 'member_of');
add('member', 'members', 'member', 'notable_members', 'agents');
add('leader', 'leader', 'leaders', 'ruler', 'rulers', 'head', 'liege', 'lord');
add('leads', 'leads', 'rules', 'vassals', 'subjects');

const INVERSE: Record<RelationKind, RelationKind> = {
  parent: 'child',
  child: 'parent',
  spouse: 'spouse',
  sibling: 'sibling',
  ally: 'ally',
  enemy: 'enemy',
  mentor: 'student',
  student: 'mentor',
  memberOf: 'member',
  member: 'memberOf',
  leader: 'leads',
  leads: 'leader',
  other: 'other',
};

export const RELATION_LABELS: Record<RelationKind, string> = {
  parent: 'Parents',
  child: 'Children',
  spouse: 'Spouse',
  sibling: 'Siblings',
  ally: 'Allies',
  enemy: 'Enemies',
  mentor: 'Mentor',
  student: 'Students',
  memberOf: 'Member of',
  member: 'Members',
  leader: 'Led by',
  leads: 'Leads',
  other: 'Relations',
};

/** Broad groups for the graph's colours and filters. */
export const RELATION_GROUP: Record<RelationKind, 'family' | 'ally' | 'enemy' | 'mentor' | 'faction' | 'other'> = {
  parent: 'family',
  child: 'family',
  spouse: 'family',
  sibling: 'family',
  ally: 'ally',
  enemy: 'enemy',
  mentor: 'mentor',
  student: 'mentor',
  memberOf: 'faction',
  member: 'faction',
  leader: 'faction',
  leads: 'faction',
  other: 'other',
};

/** Keys that are relations with their own wording rather than a fixed kind. */
const OTHER_KEYS: Record<string, string> = { lover: 'Lover', lovers: 'Lovers', love_interest: 'Love interest', contacts: 'Contacts', contact: 'Contact', patron: 'Patron', patrons: 'Patrons', servant: 'Servant', servants: 'Servants', pet: 'Pet', pets: 'Pets', bodyguard: 'Bodyguard' };
const normKey = (key: string) => key.toLowerCase().replace(/^(gm|secret)[_\- ]/, '').replace(/[\s-]+/g, '_');

/** The relation kind a frontmatter key stands for, if any. */
export function relationKey(key: string): RelationKind | null {
  const k = normKey(key);
  if (k === 'relations' || k === 'relationships' || OTHER_KEYS[k]) return 'other';
  return KEYS[k] ?? null;
}

/** Only `[[links]]` count: plain text like "faction: Neutral" stays an infobox row. */
function linkTargets(value: unknown): string[] {
  const out: string[] = [];
  const visit = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (typeof v === 'string') for (const m of v.matchAll(/\[\[([^\]]+)\]\]/g)) out.push(parseLinkInner(m[1]).target);
  };
  visit(value);
  return out.filter(Boolean);
}

const SYMMETRIC = new Set<RelationKind>(['spouse', 'sibling', 'ally', 'enemy']);
const titleWord = (s: string) => s.trim().charAt(0).toUpperCase() + s.trim().slice(1);
/**
 * Keep the writer's own word ("Rival", "Old friend") unless it just names the kind.
 * One-way kinds drop it: "mentor" would read wrongly on the student's page.
 */
function keepWord(kind: RelationKind | null, word: string): boolean {
  if (!kind || kind === 'other') return true;
  if (!SYMMETRIC.has(kind)) return false;
  const one = (s: string) => s.trim().toLowerCase().replace(/ies$/, 'y').replace(/s$/, '');
  return one(RELATION_LABELS[kind]) !== one(word);
}

export function extractRelations(data: Frontmatter): RawRelation[] {
  const out: RawRelation[] = [];
  for (const [key, value] of Object.entries(data)) {
    const kind = relationKey(key);
    if (!kind) continue;
    const gm = isSecretKey(key);
    const worded = OTHER_KEYS[normKey(key)];
    if (worded) {
      for (const target of linkTargets(value)) out.push({ kind: 'other', target, gm, label: worded });
      continue;
    }
    if (kind === 'other') {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const o = item as Record<string, unknown>;
          const target = linkTargets(o.link ?? o.target ?? o.name ?? o.who)[0];
          const t = o.type ?? o.relation ?? o.as;
          const typed = typeof t === 'string' ? relationKey(t.toLowerCase()) : null;
          if (target) {
            out.push({
              kind: typed && typed !== 'other' ? typed : 'other',
              target,
              gm: gm || o.gm === true || o.secret === true,
              ...(typeof t === 'string' && t.trim() && keepWord(typed, t) ? { label: titleWord(t) } : {}),
            });
          }
        } else if (typeof item === 'string') {
          // "[[Bran]] (rival)" or "[[Bran]] - rival"
          const target = linkTargets(item)[0];
          const label = item.replace(/\[\[[^\]]+\]\]/g, '').replace(/^[\s\-–—:(]+|[\s)]+$/g, '').trim();
          const typed = label ? relationKey(label.toLowerCase()) : null;
          if (target) out.push({ kind: typed && typed !== 'other' ? typed : 'other', target, gm, ...(label && keepWord(typed, label) ? { label: titleWord(label) } : {}) });
        }
      }
      continue;
    }
    // Someone who ruled until 1204 doesn't lead it now: that belongs to its history (shared/history.ts).
    const now = kind === 'leader' && Array.isArray(value) ? value.filter((v) => typeof v !== 'string' || readSpan(v).to === null) : value;
    for (const target of linkTargets(now)) out.push({ kind, target, gm });
  }
  return out;
}

/**
 * Every note's relations, both directions. `visible` filters out notes (and
 * GM-only relations when `player` is set) that the viewer must not see.
 */
export function relationIndex(
  notes: { path: string; relations?: Relation[] }[],
  opts: { player: boolean; visible: (path: string) => boolean },
): Map<string, ShownRelation[]> {
  const index = new Map<string, ShownRelation[]>();
  const seen = new Set<string>();
  const push = (from: string, r: ShownRelation) => {
    const key = `${from}|${r.kind}|${r.path}`;
    if (seen.has(key)) {
      // A relation written on both notes is "own" on each.
      if (!r.inferred) {
        const existing = index.get(from)!.find((x) => x.kind === r.kind && x.path === r.path)!;
        existing.inferred = false;
        existing.gm = existing.gm && r.gm;
      }
      return;
    }
    seen.add(key);
    const list = index.get(from) ?? [];
    list.push(r);
    index.set(from, list);
  };
  for (const n of notes) {
    if (!opts.visible(n.path)) continue;
    for (const r of n.relations ?? []) {
      if (r.path === n.path || !opts.visible(r.path)) continue;
      if (r.gm && opts.player) continue;
      push(n.path, { ...r, inferred: false });
      push(r.path, { kind: INVERSE[r.kind], path: n.path, gm: r.gm, ...(r.label ? { label: r.label } : {}), inferred: true });
    }
  }
  // Inferred own entries were added before their reverse sometimes: settle order-independent flags.
  return index;
}

export interface FamilyTree {
  grandparents: string[];
  parents: string[];
  siblings: string[];
  spouses: string[];
  children: string[];
  grandchildren: string[];
}

/** Three generations around a person, from the relation index. */
export function familyTree(path: string, index: Map<string, ShownRelation[]>): FamilyTree | null {
  const of = (p: string, kind: RelationKind) => [...new Set((index.get(p) ?? []).filter((r) => r.kind === kind).map((r) => r.path))];
  const parents = of(path, 'parent');
  const children = of(path, 'child');
  const spouses = of(path, 'spouse');
  // Siblings: written ones, plus other children of the same parents.
  const siblings = [...new Set([...of(path, 'sibling'), ...parents.flatMap((p) => of(p, 'child'))])].filter((p) => p !== path);
  if (!parents.length && !children.length && !spouses.length && !siblings.length) return null;
  const grandparents = [...new Set(parents.flatMap((p) => of(p, 'parent')))];
  const grandchildren = [...new Set(children.flatMap((c) => of(c, 'child')))];
  return { grandparents, parents, siblings, spouses, children, grandchildren };
}
