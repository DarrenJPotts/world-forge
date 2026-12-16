import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChronology } from '../shared/chronology';
import { timelineData } from '../shared/layout';
import type { NoteMeta } from '../shared/types';

const body = `## Timeline

# Age of Lanterns
*Duration: 1,627 years*
## Year 0
**O Birth of the Lamplighters**
The Lamplighters come up from the tide.
## Year 590 – 1,627
**Torvald of Harrow**
Torvald rises from the Giants.

**Battle of the Long Shoal**
The fleet meets a storm.
Torvald is slain.
# Age of Harbours
## Year 1628
- The First Ships
- Founding of the Guilds
`;

test('eras, years and events are read from a chronology note', () => {
  const c = parseChronology(body)!;
  assert.deepEqual(c.eras.map((e) => [e.title, e.start, e.end]), [['Age of Lanterns', 0, 1627], ['Age of Harbours', 1628, 1628]]);
  assert.equal(c.eras[0].text, 'Duration: 1,627 years');
  assert.deepEqual(c.events.map((e) => [e.year, e.endYear, e.title]), [
    [0, null, 'Birth of the Lamplighters'],
    [590, 1627, 'Torvald of Harrow'],
    [590, 1627, 'Battle of the Long Shoal'],
    [1628, null, 'The First Ships'],
    [1628, null, 'Founding of the Guilds'],
  ]);
  assert.equal(c.events[2].text, 'The fleet meets a storm. Torvald is slain.');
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
