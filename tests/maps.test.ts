import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glyphFor, movePin, readPins, renderLeaflet, renderMap, type MapContext } from '../shared/maps';
import type { NoteMeta } from '../shared/types';

const ctx: MapContext = {
  lookup: () => null,
  noteHref: () => null,
  fileUrl: (t) => t,
  env: { resolveFile: (t) => `/f/${t}` },
};

test('pin categories pick icons from the type or the place name', () => {
  assert.equal(glyphFor('ruin'), 'ruin');
  assert.equal(glyphFor(null, 'Kingswood'), 'forest');
  assert.equal(glyphFor('The Rusty Tankard Inn'), 'tavern');
  assert.equal(glyphFor('Karvosti'), null);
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
