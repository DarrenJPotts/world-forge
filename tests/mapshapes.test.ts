import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitFrontmatter } from '../shared/markdown';
import { firstLeaflet, mapInfo, renderLeaflet, renderMap, type MapContext } from '../shared/maps';
import { addToMap, changeHands, changeOnMap, curve, heldBy, moveCorners, readShapes, removeFromMap } from '../shared/mapshapes';
import { renderArticle } from '../shared/render';
import type { NoteMeta } from '../shared/types';

const note = (title: string, more: Partial<NoteMeta> = {}) => ({ path: `${title}.md`, title, aliases: [], tags: [], type: null, summary: null, excerpt: '', image: null, banner: null, publish: true, gm: false, links: [], publicLinks: [], ...more }) as unknown as NoteMeta;
const NOTES = [
  note('House Harrow', { type: 'house', color: '#112233' }),
  note('Lamplighters', { type: 'guild', color: '#445566' }),
  note('Quiet Order', { type: 'order', color: '#778899', publish: false }),
  note('Marrowgate', { type: 'settlement', life: { from: 1120, to: null }, spans: [
    { kind: 'held', who: 'House Harrow', path: 'House Harrow.md', from: 1150, to: 1190 },
    { kind: 'held', who: 'Lamplighters', path: 'Lamplighters.md', from: 1190, to: null },
    { kind: 'held', who: 'Quiet Order', path: 'Quiet Order.md', from: 1200, to: null },
    { kind: 'ruled', who: 'Orla', from: 1150, to: null },
  ] }),
];
const ctx = (player = false): MapContext => {
  const notes = NOTES.filter((n) => !player || n.publish);
  return { notes, lookup: (t) => notes.find((n) => n.title === t) ?? null, noteHref: (p) => (notes.some((n) => n.path === p) ? `#/${p}` : null), fileUrl: () => null, env: { resolveFile: (t) => `/f/${t}` } };
};
const square = [[10, 10], [30, 10], [30, 30], [10, 30]];
const map = (more: object) => ({ type: 'map', image: 'a.png', ...more });

test('years are shared out between holders, the later one where they overlap', () => {
  const s = (who: string, from: number | null, to: number | null) => ({ who, from, to });
  assert.deepEqual(heldBy({}, []), [{ from: null, to: null }]);
  assert.deepEqual(heldBy({}, [s('A', 1150, 1190), s('B', 1190, null)]), [{ from: null, to: 1149 }, { who: 'A', from: 1150, to: 1189 }, { who: 'B', from: 1190, to: null }]);
  // A gap is nobody's, and somebody who held on through a short reign has it back.
  assert.deepEqual(heldBy({ from: 100, to: 200 }, [s('A', null, 150), s('B', 120, 130)]), [{ who: 'A', from: 100, to: 119 }, { who: 'B', from: 120, to: 130 }, { who: 'A', from: 131, to: 150 }, { from: 151, to: 200 }]);
});

test('a region takes the colours of whoever held its place, and players are not told of a hidden holder', () => {
  const data = map({ regions: [{ link: '[[Marrowgate]]', points: square }] });
  const gm = renderMap(data, ctx(), { player: false });
  assert.match(gm, /#112233"[^>]*data-who="House Harrow" data-held="Held by House Harrow, 1150 – 1189" data-from="1150" data-to="1189" hidden/);
  assert.match(gm, /#778899"[^>]*data-from="1200" data-to=""\/>/);
  assert.match(gm, /class="wa-map-years[^>]*data-min="1149" data-max="1200" data-now="1200"/);
  const player = renderMap(data, ctx(true), { player: true });
  assert.doesNotMatch(player, /Quiet Order|1200/);
  assert.match(player, /data-who="Lamplighters"[^>]*data-from="1190" data-to=""\/>/);
  // Said outright on the region: the shape stays, the name of a hidden holder doesn't.
  const outright = map({ regions: [{ name: 'The Fens', held_by: '[[Quiet Order]]', points: square }] });
  assert.match(renderMap(outright, ctx(), { player: false }), /Held by Quiet Order/);
  assert.doesNotMatch(renderMap(outright, ctx(true), { player: true }), /Quiet Order|778899/);
  assert.match(renderMap(outright, ctx(true), { player: true }), /The Fens/);
});

test('roads and labels are drawn, and hidden or fogged ones never reach players', () => {
  const data = map({
    fog: true, image_aspect: 1, revealed: [{ x: 20, y: 20, r: 15 }],
    roads: [
      { name: 'Salt Road', points: [[15, 15], [25, 25], [90, 90]] },
      { name: 'Smugglers way', style: 'trail', points: [[15, 15], [25, 25]], gm: true },
      { name: 'Far river', style: 'river', points: [[80, 80], [90, 90]] },
      { name: 'To them', link: '[[Quiet Order]]', points: [[15, 15], [25, 25]] },
      { name: 'Dot', points: [[1, 1]] },
    ],
    labels: [{ text: 'The <Grey> Sea', x: 20, y: 20, size: 3, turn: -20, from: 1100 }, { text: 'Lost land', x: 90, y: 90 }],
    pins: [{ x: 20, y: 20, link: '[[Marrowgate]]' }],
  });
  const gm = renderMap(data, ctx(), { player: false });
  for (const s of ['Salt Road', 'Smugglers way', 'Far river', 'To them', 'Lost land', 'wa-road-river']) assert.ok(gm.includes(s), s);
  assert.ok(!gm.includes('Dot'));
  assert.match(gm, /--size:3;--turn:-20deg" data-from="1100" data-to="">The &lt;Grey&gt; Sea</);
  const player = renderMap(data, ctx(true), { player: true });
  assert.doesNotMatch(player, /Smugglers|Far river|To them|Lost land|Quiet/);
  assert.match(player, /data-label="Salt Road"/);
  // A town isn't there before it was founded.
  assert.match(player, /class="wa-pin"[^>]*data-from="1120" data-to=""/);
  assert.doesNotMatch(renderMap(map({ pins: [{ x: 1, y: 1, label: 'Here' }], regions: [{ name: 'A', points: square }] }), ctx(), { player: false }), /wa-map-years/);
});

test('a Leaflet map keeps its markers and takes borders, roads and pins from the note', () => {
  const block = 'image: [[world.png]]\nbounds: [[0,0],[100,100]]\nmarker: default,50,50,[[Marrowgate]],Marrowgate';
  const body = `Text\n\n\`\`\`leaflet\n${block}\n\`\`\`\n`;
  assert.equal(firstLeaflet(body), block);
  const data = { pins: [{ x: 5, y: 5, label: 'Added' }], regions: [{ name: 'Fens', points: square }] };
  const html = renderLeaflet(block, ctx(), { player: false, self: NOTES[0], data });
  assert.match(html, /data-own="1" data-path=/);
  assert.ok(html.includes('Fens') && html.includes('Added') && html.includes('Marrowgate'));
  assert.doesNotMatch(renderLeaflet(block, ctx(), { player: false }), /Fens|data-own/);
  assert.deepEqual(mapInfo({ regions: [{ link: '[[House Harrow]]', points: square, gm: true }] }, body, body)!.pins, [{ to: 'Marrowgate' }, { to: 'House Harrow', gm: true }]);
  assert.doesNotMatch(renderArticle(`---\nroads: [{ name: Salt }]\nlabels: [{ text: Sea }]\n---\nHi`, { resolveNote: () => null, resolveFile: () => null } as never, { player: false }).rows, /Salt|Sea/);
});

test('things on a map are added, changed, reshaped and removed in the note', () => {
  const read = (raw: string) => readShapes(splitFrontmatter(raw).data);
  let raw = '---\r\ntype: map # mine\r\n---\r\nBody\r\n';
  raw = addToMap(raw, 'regions', { name: 'Fens', gm: false, color: undefined }, [[10, 10], [30, 10], [30, 30]]);
  raw = addToMap(raw, 'regions', { name: 'Hills' }, [[30, 10], [50, 10], [30, 30]]);
  assert.match(raw, /type: map # mine\r\nregions:\r\n {2}- \{name: Fens, points: \[\[10, 10\], \[30, 10\], \[30, 30\]\]\}\r\n/);
  // Where they meet, both move.
  raw = moveCorners(raw, [{ list: 'regions', src: 0, point: 1 }, { list: 'regions', src: 1, point: 0 }], { x: 33.333, y: 12 });
  assert.deepEqual(read(raw).regions.map((r) => r.points), [[[10, 10], [33.33, 12], [30, 30]], [[33.33, 12], [50, 10], [30, 30]]]);
  raw = moveCorners(raw, [{ list: 'regions', src: 0, point: 3, insert: true }], { x: 12, y: 20 });
  assert.deepEqual(read(raw).regions[0].points.at(-1), [12, 20]);
  raw = moveCorners(raw, [{ list: 'regions', src: 0, point: 0 }, { list: 'regions', src: 1, point: 0 }], null);
  assert.deepEqual(read(raw).regions.map((r) => r.points.length), [3, 3]);
  raw = changeOnMap(raw, 'regions', 0, { name: 'The Fens', color: '#aabbcc', from: 1100 });
  raw = changeHands(raw, 0, 1190, '[[Lamplighters]]');
  assert.deepEqual(read(raw).regions.map((r) => [r.name, r.from, r.to, r.held, r.color]), [['The Fens', 1100, 1189, undefined, '#aabbcc'], ['The Fens', 1190, undefined, '[[Lamplighters]]', undefined], ['Hills', undefined, undefined, undefined, undefined]]);
  raw = removeFromMap(removeFromMap(removeFromMap(raw, 'regions', 0), 'regions', 0), 'regions', 0);
  assert.equal(raw, '---\r\ntype: map # mine\r\n---\r\nBody\r\n');
  assert.equal(curve([[0, 0], [10, 10]]), 'M0 0C1.667 1.667 8.333 8.333 10 10');
});
