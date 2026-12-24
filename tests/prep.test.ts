import test from 'node:test';
import assert from 'node:assert/strict';
import { carryOver, isPrep, prepCandidates, sessionNumber } from '../shared/prep';
import { BUILTIN_TEMPLATES, applyTemplate } from '../shared/templates';
import type { NoteMeta } from '../shared/types';

const fresh = applyTemplate(BUILTIN_TEMPLATES.find((t) => t.id === 'session-prep')!.content, 'Session 6', new Date(2026, 0, 2));

const last = `---
type: session
date: 2025-12-01
recap: Old recap
---
  # Session Info
**Where we left off:**
The old story.

# GM Notes
- Upgrade the shield
- [x] A finished chore

# 1. The Characters
- [[Ilsa]]: tired

# 2. Strong Start
You wake up.

> [!example] Read aloud
> Old words

# 3. Scenes
## Character Specific
#### The Cook
- [x] Scene complete

She is sweet.
##### If they ask
She lies.
#### The Garden

It opens.
## Outside
### The Road
- [ ] Scene complete

##### Day 1
Rain.
##### Day 2
- [x] Done

Sun.
## Minor Scenes
#### The Ball
\`\`\`
# not a heading
\`\`\`

# 4. Secrets & Clues
### Secrets
- The box opens.
## Session Notes
- Ask about armour`;

test('a new prep carries over all but the recap, the strong start and completed scenes', () => {
  const out = carryOver(last.replace(/\n/g, '\r\n'), fresh);
  for (const kept of ['- Upgrade the shield', '- [x] A finished chore', '- [[Ilsa]]: tired', '#### The Garden\n- [ ] Scene complete\n\nIt opens.', '### The Road\n- [ ] Scene complete\n\n##### Day 1\nRain.', '#### The Ball\n- [ ] Scene complete\n\n```\n# not a heading', '- The box opens.', '- Ask about armour', '## Character Specific'])
    assert.ok(out.includes(kept), kept);
  for (const gone of ['The old story', 'Old recap', 'You wake up', 'Old words', 'The Cook', 'She lies', 'Day 2', 'Sun.', '2025-12-01'])
    assert.ok(!out.includes(gone), gone);
  assert.match(out, /^date: 2026-01-02$/m);
  assert.match(out, /# Session Info\n\*\*Where we left off:\*\*/);
  assert.match(out, /# 2\. Strong Start\n\n%% Drop the party/);
  assert.equal(out.match(/- \[ \] Scene complete/g)!.length, 3);
  // Carrying over again adds no second box.
  assert.equal(carryOver(out, fresh), out);
});

test('older preps one heading level down carry over too', () => {
  const out = carryOver('## Session Info\nOld\n## 2. Strong Start\nBang\n## 3. Scenes\n### City\n#### The Inn\nAle\n## 4. Secrets\n- x', fresh);
  assert.ok(!/Old|Bang/.test(out));
  assert.ok(out.includes('### City\n#### The Inn\n- [ ] Scene complete\n\nAle\n## 4. Secrets\n- x'));
});

test('the last prep is the latest session before the new one', () => {
  const note = (path: string) => ({ path, title: path, drawing: false }) as unknown as NoteMeta;
  const notes = ['S/Session 9 - A/0. Prep.md', 'S/Session 26 - B/The Hunt.md', 'S/Session 26 - B/0. Prep - Session 26.md', 'S/Session 27 - C/Session 27 - C.md', 'Atlas/Vale.md'].map(note);
  assert.deepEqual(prepCandidates(notes, 27), ['S/Session 26 - B/0. Prep - Session 26.md', 'S/Session 26 - B/The Hunt.md', 'S/Session 9 - A/0. Prep.md']);
  assert.equal(prepCandidates(notes, null)[0], 'S/Session 27 - C/Session 27 - C.md');
  assert.equal(sessionNumber('S/Session 12-13 - Waterways/0. Prep - Session 12.md'), 12);
  assert.equal(sessionNumber('Atlas/Vale.md'), null);
  assert.ok(isPrep(last) && !isPrep('# The Hunt\n\nStrong Start'));
});
