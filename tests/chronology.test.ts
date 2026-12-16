import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChronology } from '../shared/chronology';
import { timelineData } from '../shared/layout';
import type { NoteMeta } from '../shared/types';

const body = `## Timeline

# Age of Dreams
*Duration: 1,627 years*
## Year 0
**O Birth of the Eldar**
The Eldar emerge from star, root, and stone.
## Year 590 – 1,627
**Ifund of Rinan Blood**
Ifund rises from the Titans.

**Battle of the First Alliance**
The Alliance meets darkness.
Ifund is slain.
# Age of Separation
## Year 1628
- The Arrival of Man
- Formation of the Tribes
`;

test('eras, years and events are read from a chronology note', () => {
  const c = parseChronology(body)!;
  assert.deepEqual(c.eras.map((e) => [e.title, e.start, e.end]), [['Age of Dreams', 0, 1627], ['Age of Separation', 1628, 1628]]);
  assert.equal(c.eras[0].text, 'Duration: 1,627 years');
  assert.deepEqual(c.events.map((e) => [e.year, e.endYear, e.title]), [
    [0, null, 'Birth of the Eldar'],
    [590, 1627, 'Ifund of Rinan Blood'],
    [590, 1627, 'Battle of the First Alliance'],
    [1628, null, 'The Arrival of Man'],
    [1628, null, 'Formation of the Tribes'],
  ]);
  assert.equal(c.events[2].text, 'The Alliance meets darkness. Ifund is slain.');
  assert.equal(c.events[1].anchor, 'year-590-1-627');
});

test('ordinary notes are not chronologies', () => {
  assert.equal(parseChronology('## 3 Rules\n## Year 5\ntext'), null);
  assert.equal(parseChronology('# Title\n## Background\nSome text.'), null);
});

test('players get the chronology with secrets removed', () => {
  const note = {
    path: 'History.md', title: 'History', type: null, year: null, endYear: null,
    chronology: { eras: [], events: [{ title: 'Secret war', year: 5, endYear: null, date: '5', text: null, anchor: 'year-5' }] },
    publicChronology: { eras: [], events: [] },
  } as unknown as NoteMeta;
  assert.equal(timelineData([note]).events.length, 1);
  assert.equal(timelineData([note], { player: true }).events.length, 0);
});
