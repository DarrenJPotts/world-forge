import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glyphFor, mapInfo, mapPlace, mapTrail, movePin, ownMap, readPins, renderLeaflet, renderMap, type MapContext } from '../shared/maps';
import type { NoteMeta } from '../shared/types';

const ctx: MapContext = {
  lookup: () => null,
  noteHref: () => null,
  fileUrl: (t) => t,
  env: { resolveFile: (t) => `/f/${t}` },
};

test('pin categories pick icons from the type or the place name', () => {
  assert.equal(glyphFor('ruin'), 'ruin');
  assert.equal(glyphFor(null, 'Thornwood'), 'forest');
  assert.equal(glyphFor('The Rusty Tankard Inn'), 'tavern');
  assert.equal(glyphFor('Corbray'), null);
});

test('frontmatter pins keep type, colour and their list position', () => {
  const pins = readPins({ pins: ['junk', { x: 10, y: 20, type: 'castle', color: '#a33' }, { x: 5, y: 5, color: 'url(x)' }] });
  assert.deepEqual(pins.map((p) => [p.src, p.type, p.color]), [[1, 'castle', '#a33'], [2, undefined, undefined]]);
});

test('maps draw category filters and layers, and GM pins stay out of player view', () => {
  const data = {
    type: 'map',
    image: '[[a.png]]',
    layers: [{ name: 'Night', image: '[[b.png]]' }],
    pins: [{ x: 1, y: 1, label: 'Keep', type: 'castle' }, { x: 2, y: 2, label: 'Hut', type: 'town' }, { x: 3, y: 3, label: 'Lair', type: 'dungeon', gm: true }],
  };
  const gm = renderMap(data, ctx, { player: false });
  assert.match(gm, /class="wa-map-filters"/);
  assert.match(gm, /data-layer="\/f\/b.png"[^>]*>Night</);
  assert.match(gm, /data-src="0"/);
  assert.equal((gm.match(/class="wa-pin[ "]/g) ?? []).length, 3);
  const player = renderMap(data, ctx, { player: true });
  assert.doesNotMatch(player, /Lair/);
});

test('leaflet marker types become categories; image lists become layers', () => {
  const html = renderLeaflet('image:\n  - [[a.png]]\n  - [[b.png|Under]]\nbounds: [[0,0],[100,100]]\nmarker: ruin, 50, 50, , Old tower\nmarker: default, 10, 10, , Spot', ctx, { player: false });
  assert.match(html, /data-cat="ruin"/);
  assert.match(html, />Under</);
  assert.doesNotMatch(html, /data-src=/);
});

test('moving a pin rewrites only its x and y', () => {
  const raw = '---\r\ntype: map\r\npins:\r\n  - {x: 1, y: 2, label: A} # first\r\n  - {x: 3, y: 4}\r\n---\r\nBody';
  const out = movePin(raw, 0, 55.55, 120);
  assert.match(out, /\{ ?x: 55\.6, y: 100, label: A ?\} # first/);
  assert.match(out, /\{ ?x: 3, y: 4 ?\}/);
  assert.ok(out.endsWith('---\r\nBody'));
});

void ({} as NoteMeta);

import { addRegion, editFog, isRevealed, readFog, readRegions } from '../shared/maps';

test('regions need three points; GM regions stay out of player view', () => {
  const data = {
    type: 'map',
    image: 'a.png',
    regions: [
      { name: 'Marches', points: [[0, 0], [10, 0], [10, 10]] },
      { name: 'Secret vale', points: [[50, 50], [60, 50], [60, 60]], gm: true },
      { name: 'Broken', points: [[1, 1], [2, 2]] },
    ],
  };
  assert.deepEqual(readRegions(data).map((r) => [r.name, r.src]), [['Marches', 0], ['Secret vale', 1]]);
  assert.match(renderMap(data, ctx, { player: false }), /Secret vale/);
  assert.doesNotMatch(renderMap(data, ctx, { player: true }), /Secret vale/);
});

test('fog hides pins and region labels outside revealed circles for players', () => {
  const data = {
    type: 'map',
    image: 'a.png',
    fog: true,
    image_aspect: 2,
    revealed: [{ x: 50, y: 50, r: 10 }],
    pins: [{ x: 52, y: 55, label: 'Seen' }, { x: 50, y: 80, label: 'Unseen' }],
    regions: [{ name: 'Far', points: [[0, 0], [5, 0], [5, 5]] }],
  };
  const fog = readFog(data)!;
  // r is in percent of the width; on a 2:1 image 10% of the width is 20% of the height.
  assert.ok(isRevealed(50, 69, fog));
  assert.ok(!isRevealed(50, 71, fog));
  const player = renderMap(data, ctx, { player: true });
  assert.match(player, /Seen/);
  assert.doesNotMatch(player, /Unseen|>Far</);
  assert.match(renderMap(data, ctx, { player: false }), /Unseen/);
});

test('fog and region edits write tidy frontmatter', () => {
  let raw = '---\ntype: map\n---\nBody';
  raw = editFog(raw, { reveal: { x: 10.04, y: 20, r: 8 }, aspect: 1.5 });
  raw = editFog(raw, { reveal: { x: 80, y: 80, r: 5 } });
  assert.match(raw, /fog: true\nimage_aspect: 1.5\nrevealed:\n  - \{x: 10, y: 20, r: 8\}\n  - \{x: 80, y: 80, r: 5\}/);
  raw = editFog(raw, { hideAt: { x: 11, y: 21 }, aspect: 1.5 });
  assert.doesNotMatch(raw, /x: 10,/);
  raw = addRegion(raw, { name: 'Wold', points: [[1, 2], [3, 4], [5, 6]] });
  assert.match(raw, /regions:\n  - \{name: Wold, points: \[\[1, 2\], \[3, 4\], \[5, 6\]\]\}/);
  assert.ok(raw.endsWith('---\nBody'));
});

test('maps lead into each other, and back up', () => {
  const note = (path: string, o: Partial<NoteMeta> = {}) => ({ path, title: path.replace(/^.*\//, '').replace(/\.md$/, ''), type: null, tags: [], aliases: [], summary: null, excerpt: null, image: null, banner: null, drawing: false, ...o }) as unknown as NoteMeta;
  const leaflet = '```leaflet\nid: a\nimage: [[r.png]]\nmarker: default, 1, 2, [[Oldford]], Oldford\nmarker: gm, 3, 4, [[Lair]], Lair\n```';
  const notes = [
    note('World.md', { type: 'map', map: mapInfo({ type: 'map', pins: [{ x: 1, y: 1, link: '[[The Reach]]' }] }, '', '')! }),
    note('The Reach.md', { type: 'location' }),
    note('Reach Map.md', { map: mapInfo({}, leaflet, leaflet)! }),
    note('Oldford.md', { type: 'settlement' }),
    note('Streets.md', { type: 'map', map: mapInfo({ type: 'map', map_of: '[[Oldford]]', pins: [{ x: 5, y: 5, link: '[[World]]' }] }, '', '')! }),
    note('Lair.md', { type: 'location', mapLink: 'Depths' }),
    note('Depths.md', { type: 'map', map: { pins: [] } }),
  ];
  const at = (t: string) => notes.find((n) => n.title === t)!;
  const c: MapContext = { ...ctx, notes, lookup: (t) => notes.find((n) => n.title === t) ?? null, noteHref: (p) => `#${p}` };
  assert.equal(ownMap(at('The Reach'), c, true), at('Reach Map'));
  assert.equal(ownMap(at('Oldford'), c, true), at('Streets'));
  assert.equal(mapPlace(at('Streets'), c, true), at('Oldford'));
  assert.deepEqual(mapTrail(at('Streets'), c, true).map((n) => n.title), ['World', 'Reach Map']);
  // The GM's own marker shows the GM the way, never the players.
  assert.deepEqual(mapTrail(at('Depths'), c, false).map((n) => n.title), ['World', 'Reach Map']);
  assert.deepEqual(mapTrail(at('Depths'), c, true), []);

  const html = renderLeaflet(leaflet.split('\n').slice(1, -1).join('\n'), c, { player: true, self: at('Reach Map') });
  assert.match(html, /data-map="#Streets.md"/);
  assert.match(html, /wa-map-trail[^]*#World.md[^]*aria-current="page">Reach Map/);
  assert.doesNotMatch(html, /Lair/);
  // A map players can't see leaves an ordinary pin.
  const hidden = { ...c, notes: notes.filter((n) => n.title !== 'Streets') };
  assert.doesNotMatch(renderLeaflet(leaflet.split('\n').slice(1, -1).join('\n'), hidden, { player: true, self: at('Reach Map') }), /data-map/);
});
