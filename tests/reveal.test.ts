import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitFrontmatter } from '../shared/markdown';
import { isRevealed, readFog, readPins, renderMap, showOnMap } from '../shared/maps';
import type { NoteMeta } from '../shared/types';

const raw = `---
type: map
image: "[[coast.webp]]"
fog: true
image_aspect: 2
revealed:
  - {x: 10, y: 10, r: 5}
pins:
  - {x: 10, y: 10, link: "[[Harrow]]"} # the start
  - {x: 80, y: 50, label: Smugglers, gm: true}
  - {x: 20, y: 20, label: Old name, secret: true}
regions:
  - {name: Marsh, points: [[1, 1], [9, 1], [9, 9]], gm: true}
---
Text
`;

test('showing a pin takes away what hid it, fog too; hiding it puts gm back', () => {
  const shown = showOnMap(raw, 'pins', 1, true);
  const { data, body } = splitFrontmatter(shown);
  const pin = readPins(data)[1];
  assert.ok(!pin.gm && isRevealed(pin.x, pin.y, readFog(data)!));
  assert.equal(body, 'Text\n');
  assert.match(shown, /# the start/);
  assert.equal(readFog(data)!.reveals.length, 2);
  const hidden = splitFrontmatter(showOnMap(shown, 'pins', 1, false)).data;
  assert.equal(readPins(hidden)[1].gm, true);
  assert.equal(readPins(splitFrontmatter(showOnMap(raw, 'pins', 2, true)).data)[2].gm, false);
  assert.doesNotMatch(showOnMap(raw, 'regions', 0, true), /Marsh.*gm/);
  assert.equal(splitFrontmatter(showOnMap(raw, 'pins', 9, true)).data.pins instanceof Array, true);
});

test('only the GM’s map knows which articles are hidden', () => {
  const note = { path: 'Places/Harrow.md', title: 'Harrow', type: 'town', tags: [], publish: false, gm: false, summary: null, excerpt: null, image: null, banner: null } as unknown as NoteMeta;
  const self = { ...note, path: 'Coast.md', title: 'Coast', type: 'map' } as NoteMeta;
  const ctx = (sees: boolean) => ({ notes: [], lookup: () => (sees ? note : null), noteHref: () => (sees ? '#x' : null), fileUrl: () => null, env: { resolveFile: () => '/coast.webp' } });
  const { data } = splitFrontmatter(raw);
  const gm = renderMap(data, ctx(true), { player: false, self });
  assert.match(gm, /data-path="Coast\.md"/);
  assert.match(gm, /data-note="Places\/Harrow\.md" data-private="1"/);
  assert.match(gm, /data-fogged="1"/);
  const player = renderMap(data, ctx(true), { player: true, self });
  assert.doesNotMatch(player, /data-path|data-note|data-private|data-fogged|Smugglers|Marsh/);
});
