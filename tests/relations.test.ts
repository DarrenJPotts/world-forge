import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractRelations, familyTree, relationIndex, type Relation } from '../shared/relations';
import { families, familyName, layoutFamily, PERSON } from '../shared/family';
import { factionFolders, factionTies, memberships, webData } from '../shared/web';
import { addToField } from '../shared/frontmatter';
import { linkFor } from '../shared/resolver';
import type { NoteMeta } from '../shared/types';

test('relation keys need links; gm_ keys are GM-only; worded keys keep their label', () => {
  const r = extractRelations({
    parents: ['[[Alder]]', '[[Mara|Mother]]'],
    faction: 'Neutral',
    gm_lover: '[[Kade]]',
    relations: [{ link: '[[Bran]]', type: 'Rival' }, { link: '[[Ilsa]]', type: 'ally' }, '[[Ord]] (old friend)'],
  });
  assert.deepEqual(
    r.map((x) => [x.kind, x.target, x.gm, x.label]),
    [
      ['parent', 'Alder', false, undefined],
      ['parent', 'Mara', false, undefined],
      ['other', 'Kade', true, 'Lover'],
      ['enemy', 'Bran', false, 'Rival'],
      ['ally', 'Ilsa', false, undefined],
      ['other', 'Ord', false, 'Old friend'],
    ],
  );
});

const notes: { path: string; relations?: Relation[] }[] = [
  { path: 'Alder.md', relations: [{ kind: 'spouse', path: 'Mara.md', gm: false }, { kind: 'parent', path: 'Gorm.md', gm: false }] },
  { path: 'Mara.md', relations: [{ kind: 'other', path: 'Kade.md', gm: true, label: 'Lover' }] },
  { path: 'Bran.md', relations: [{ kind: 'parent', path: 'Alder.md', gm: false }] },
  { path: 'Elsa.md', relations: [{ kind: 'parent', path: 'Alder.md', gm: false }] },
  { path: 'Gorm.md' },
  { path: 'Kade.md' },
  { path: 'Hidden.md', relations: [{ kind: 'child', path: 'Alder.md', gm: false }] },
];

test('relations show on both notes; players lose GM-only and hidden ones', () => {
  const gm = relationIndex(notes, { player: false, visible: () => true });
  assert.deepEqual(gm.get('Alder.md')!.filter((r) => r.inferred).map((r) => [r.kind, r.path]).sort(), [['child', 'Bran.md'], ['child', 'Elsa.md'], ['parent', 'Hidden.md']]);
  assert.ok(gm.get('Kade.md')!.some((r) => r.path === 'Mara.md' && r.gm));
  const player = relationIndex(notes, { player: true, visible: (p) => p !== 'Hidden.md' });
  assert.equal(player.get('Kade.md'), undefined);
  assert.ok(!player.get('Alder.md')!.some((r) => r.path === 'Hidden.md'));
});

test('family trees find grandparents and siblings through shared parents', () => {
  const index = relationIndex(notes, { player: true, visible: (p) => p !== 'Hidden.md' });
  const t = familyTree('Bran.md', index)!;
  assert.deepEqual(t.parents, ['Alder.md']);
  assert.deepEqual(t.grandparents, ['Gorm.md']);
  assert.deepEqual(t.siblings, ['Elsa.md']);
  assert.equal(familyTree('Kade.md', index), null);
});

const note = (path: string, more: Partial<NoteMeta> = {}): NoteMeta => ({
  path, title: path.split('/').pop()!.replace(/\.md$/, ''), type: null, aliases: [], tags: [], summary: null, excerpt: null, image: null, banner: null, date: null, year: null, endYear: null,
  publish: true, gm: false, home: false, drawing: false, links: [], publicLinks: [], unresolved: [], mtime: 0, ...more,
});
const world = [
  note('Guilds/The Lamplighters/Lamplighters.md', { type: 'faction', links: ['Guilds/Salt Kings.md'] }),
  note('Guilds/The Lamplighters/Orla.md', { type: 'character', links: ['People/Bram.md'] }),
  note('Guilds/The Lamplighters/Cells/Pim.md', { type: 'character', links: ['Guilds/The Lamplighters/Lamplighters.md'] }),
  note('Guilds/Salt Kings.md', { type: 'faction' }),
  note('People/Bram.md', { type: 'character', relations: [{ kind: 'memberOf', path: 'Guilds/Salt Kings.md', gm: false }, { kind: 'enemy', path: 'Guilds/The Lamplighters/Orla.md', gm: true, label: 'Rival' }] }),
  note('Sessions/One.md', { type: 'session', links: ['People/Bram.md'], publicLinks: [] }),
  note('Hidden.md', { publish: false, links: ['People/Bram.md'] }),
];
const web = (player: boolean, focus?: string) => {
  const seen = (p: string) => !player || p !== 'Hidden.md';
  return webData({ notes: world.filter((n) => seen(n.path)), relations: relationIndex(world, { player, visible: seen }), noteHref: (p) => (seen(p) ? `#${p}` : null), fileUrl: () => null, player }, { focus });
};
const named = (d: ReturnType<typeof web>) => d.edges.map(([a, b, g, w, gm]) => `${d.nodes[a].t} ${g} ${d.nodes[b].t} ${w}${gm ? ' gm' : ''}`).sort();

test('the web joins notes by relations first, then faction folders, then links', () => {
  const d = web(false, 'People/Bram.md');
  assert.deepEqual(named(d), [
    'Bram enemy Orla rival gm',
    'Bram faction Salt Kings faction',
    'Hidden link Bram linked',
    'Lamplighters tie Salt Kings linked',
    'One link Bram linked',
    'Orla tie Lamplighters kept in its folder',
    'Pim tie Lamplighters kept in its folder',
  ]);
  assert.equal(d.nodes[d.focus!].t, 'Bram');
  assert.equal(d.cats.find((c) => c.label === 'Sessions')?.off, 1);
  assert.equal(d.nodes.find((n) => n.t === 'Hidden')?.g, 1);
});

test('factions are tied through their people', () => {
  const d = web(false);
  const of = memberships(d);
  const name = (i: number) => d.nodes[i].t;
  assert.deepEqual(of[d.nodes.findIndex((n) => n.t === 'Pim')].map(name), ['Lamplighters']);
  const [tie, ...rest] = factionTies(d);
  assert.equal(rest.length, 0);
  assert.deepEqual([name(tie.a), name(tie.b), tie.group, tie.through.length].map(String).sort(), ['2', 'Lamplighters', 'Salt Kings', 'enemy'].sort());
});

test('players’ web has no secret relations, private links, folder names or paths', () => {
  const d = web(true);
  assert.deepEqual(named(d), ['Bram faction Salt Kings faction']);
  assert.ok(d.nodes.every((n) => !n.p && !n.g && n.t !== 'Hidden'));
  assert.ok(!JSON.stringify(d).includes('kept in'));
});

test('a faction’s folder is the one named after it', () => {
  const f = factionFolders(world.filter((n) => n.type === 'faction'));
  assert.equal(f('Guilds/The Lamplighters/Cells/Pim.md'), 'Guilds/The Lamplighters/Lamplighters.md');
  assert.equal(f('Guilds/The Lamplighters/Lamplighters.md'), null);
  assert.equal(f('Guilds/Salt Kings.md'), null);
});

test('a whole family is laid out by generation, couples together, nobody overlapping', () => {
  const index = relationIndex(notes, { player: true, visible: (p) => p !== 'Hidden.md' });
  const [people] = families(index);
  assert.deepEqual([...people].sort(), ['Alder.md', 'Bran.md', 'Elsa.md', 'Gorm.md', 'Mara.md']);
  const t = layoutFamily(people, index);
  const at = new Map(t.people.map((p) => [p.path, p]));
  assert.deepEqual(['Gorm.md', 'Alder.md', 'Mara.md', 'Bran.md', 'Elsa.md'].map((p) => at.get(p)!.row), [0, 1, 1, 2, 2]);
  assert.equal(Math.abs(at.get('Alder.md')!.x - at.get('Mara.md')!.x), PERSON);
  assert.equal(t.rows, 3);
  assert.deepEqual(t.lines.filter((l) => l.kind === 'child').map((l) => [l.from, l.to.length]).sort(), [[['Alder.md'], 2], [['Gorm.md'], 1]]);
  assert.equal(familyName(people, t, (p) => p.replace('.md', ''), index, () => false), 'The family of Gorm');
});

test('family trees cope with marriages between trees, second marriages and circles', () => {
  const rel = (kind: Relation['kind'], ...paths: string[]) => paths.map((path) => ({ kind, path, gm: false }));
  const list = [
    { path: 'a', relations: [...rel('spouse', 'b', 'c'), ...rel('child', 'd', 'e')] },
    { path: 'd', relations: rel('spouse', 'x') },
    { path: 'x', relations: rel('parent', 'y', 'z') },
    { path: 'y', relations: rel('spouse', 'z') },
    { path: 'e', relations: rel('child', 'a') },
    ...['b', 'c', 'z'].map((path) => ({ path })),
  ];
  const index = relationIndex(list, { player: false, visible: () => true });
  const [people] = families(index);
  const t = layoutFamily(people, index);
  assert.equal(t.people.length, 8);
  for (const p of t.people) {
    assert.ok(Number.isFinite(p.x) && p.x >= PERSON / 2, p.path);
    for (const q of t.people) if (p !== q && p.row === q.row) assert.ok(Math.abs(p.x - q.x) >= PERSON - 1, `${p.path} on ${q.path}`);
  }
});

test('adding a relation keeps what is there', () => {
  assert.equal(addToField('Hello', 'faction', '[[Salt Kings]]'), '---\nfaction: "[[Salt Kings]]"\n---\nHello');
  assert.equal(addToField('---\nallies: "[[Orla]]"\n---\n', 'allies', '[[Pim]]'), '---\nallies: ["[[Orla]]", "[[Pim]]"]\n---\n');
  assert.equal(addToField('---\nallies:\n  - "[[Orla]]" # old\n---\n', 'allies', '[[Orla]]').includes('# old'), true);
  assert.equal(linkFor('A/Orla.md', [{ path: 'A/Orla.md' }, { path: 'B/Orla.md' }]), '[[A/Orla]]');
});
