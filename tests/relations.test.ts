import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractRelations, familyTree, relationIndex, type Relation } from '../shared/relations';
import { graphEdges, layoutGraph } from '../shared/graph';

test('relation keys need links; gm_ keys are GM-only; worded keys keep their label', () => {
  const r = extractRelations({
    parents: ['[[Aldric]]', '[[Mara|Mother]]'],
    faction: 'Neutral',
    gm_lover: '[[Kade]]',
    relations: [{ link: '[[Bran]]', type: 'Rival' }, { link: '[[Ilsa]]', type: 'ally' }, '[[Ord]] (old friend)'],
  });
  assert.deepEqual(
    r.map((x) => [x.kind, x.target, x.gm, x.label]),
    [
      ['parent', 'Aldric', false, undefined],
      ['parent', 'Mara', false, undefined],
      ['other', 'Kade', true, 'Lover'],
      ['enemy', 'Bran', false, 'Rival'],
      ['ally', 'Ilsa', false, undefined],
      ['other', 'Ord', false, 'Old friend'],
    ],
  );
});

const notes: { path: string; relations?: Relation[] }[] = [
  { path: 'Aldric.md', relations: [{ kind: 'spouse', path: 'Mara.md', gm: false }, { kind: 'parent', path: 'Gorm.md', gm: false }] },
  { path: 'Mara.md', relations: [{ kind: 'other', path: 'Kade.md', gm: true, label: 'Lover' }] },
  { path: 'Bran.md', relations: [{ kind: 'parent', path: 'Aldric.md', gm: false }] },
  { path: 'Elsa.md', relations: [{ kind: 'parent', path: 'Aldric.md', gm: false }] },
  { path: 'Gorm.md' },
  { path: 'Kade.md' },
  { path: 'Hidden.md', relations: [{ kind: 'child', path: 'Aldric.md', gm: false }] },
];

test('relations show on both notes; players lose GM-only and hidden ones', () => {
  const gm = relationIndex(notes, { player: false, visible: () => true });
  assert.deepEqual(gm.get('Aldric.md')!.filter((r) => r.inferred).map((r) => [r.kind, r.path]).sort(), [['child', 'Bran.md'], ['child', 'Elsa.md'], ['parent', 'Hidden.md']]);
  assert.ok(gm.get('Kade.md')!.some((r) => r.path === 'Mara.md' && r.gm));
  const player = relationIndex(notes, { player: true, visible: (p) => p !== 'Hidden.md' });
  assert.equal(player.get('Kade.md'), undefined);
  assert.ok(!player.get('Aldric.md')!.some((r) => r.path === 'Hidden.md'));
});

test('family trees find grandparents and siblings through shared parents', () => {
  const index = relationIndex(notes, { player: true, visible: (p) => p !== 'Hidden.md' });
  const t = familyTree('Bran.md', index)!;
  assert.deepEqual(t.parents, ['Aldric.md']);
  assert.deepEqual(t.grandparents, ['Gorm.md']);
  assert.deepEqual(t.siblings, ['Elsa.md']);
  assert.equal(familyTree('Kade.md', index), null);
});

test('graph edges are unique per pair and the layout stays in the box', () => {
  const index = relationIndex(notes, { player: false, visible: () => true });
  const edges = graphEdges(index);
  assert.equal(edges.length, 6);
  const paths = [...new Set(edges.flatMap((e) => [e.a, e.b]))];
  const nodes = layoutGraph(paths, edges);
  assert.ok(nodes.every((n) => n.x >= 0 && n.x <= 1200 && n.y >= 0 && n.y <= 800));
  assert.deepEqual(layoutGraph(paths, edges), nodes, 'same layout every build');
});
