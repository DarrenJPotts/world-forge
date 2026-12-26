import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayPace, readScale, routeLength, sayDays, sayNumber, travelDays, widthFrom, type Point } from '../shared/travel';

test('a map’s width, however it is written', () => {
  assert.deepEqual(readScale('900 miles'), { width: 900, unit: 'miles' });
  assert.deepEqual(readScale('1,250.5 km'), { width: 1250.5, unit: 'km' });
  assert.deepEqual(readScale(40), { width: 40, unit: 'miles' });
  for (const bad of [null, '', 'wide', '0 km', '-3 km', '<b>']) assert.equal(readScale(bad), null);
});

test('distances follow the picture’s shape', () => {
  // Twice as wide as high: half the height is a quarter of the width.
  const way: Point[] = [[0, 0], [50, 0], [50, 50]];
  assert.equal(routeLength(way, 2, 1000), 750);
  assert.equal(widthFrom(way, 2, 750), 1000);
  assert.equal(routeLength([[3, 3]], 2, 1000), 0);
});

test('days on the road', () => {
  assert.equal(dayPace(18, 'miles'), 18);
  assert.equal(dayPace(18, 'km'), 29);
  assert.equal(dayPace(18, 'leagues'), 6);
  assert.equal(travelDays(90, 18, false), 5);
  assert.equal(travelDays(90, 18, true), 10);
  assert.deepEqual([0.1, 0.5, 1, 1.4, 3.1].map(sayDays), ['a few hours', 'half a day', '1 day', '1½ days', '3 days']);
  assert.deepEqual([4.24, 1234.6].map(sayNumber), ['4.2', '1,235']);
});
