import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { answer, answersFor, gapsIn } from '../shared/gaps';
import { relationIndex } from '../shared/relations';
import { Vault } from '../server/vault';

async function world(files: Record<string, string>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'wf-gaps-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), text);
    }
    const { notes } = await new Vault(root, { watch: false }).index();
    return { notes, gaps: gapsIn(notes, relationIndex(notes, { player: false, visible: () => true })) };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const long = 'A place with a good many words written about it, so nobody could say that the note was empty or nearly so, however they chose to count them all.\n';

test('asks what a note of each kind should say, and not what it already does', async () => {
  const { gaps } = await world({
    'Marrowgate.md': `---\ntype: settlement\nruler: "[[Orla]]"\ntrade:\n---\n${long}`,
    'Thornwick.md': `---\ntype: settlement\n---\n${long}[[Marrowgate]]`,
    'The Quill.md': `---\ntype: building\nlocation: "[[Marrowgate]]"\n---\n${long}`,
    'Orla.md': `---\ntype: character\nlocation: "[[The Quill]]"\ngm_motive: Peace\n---\n${long}`,
    'Bram.md': `---\ntype: character\nstatus: Dead\n---\n${long}`,
    'Harrow.md': `---\ntype: character\nplayer: Sam\n---\n${long}`,
    'Lamplighters.md': `---\ntype: guild\nenemies: ["[[Night Post]]"]\nleader: "[[Orla]]"\ngm_goal: Light\n---\n${long}`,
    'Night Post.md': `---\ntype: organization\n---\n${long}`,
    'The Tide.md': `---\ntype: religion\n---\nShort.`,
    'Flood.md': `---\ntype: event\nyear: 12\nlocation: "[[Thornwick]]"\n---\n${long}`,
    'Loose.md': 'No kind at all.',
  });
  const asked = (p: string) => gaps.filter((g) => g.path === `${p}.md`).map((g) => g.rule).sort();
  // Orla lives at the inn, which stands in the town.
  assert.deepEqual(asked('Marrowgate'), ['region', 'trade', 'trouble']);
  assert.deepEqual(asked('Thornwick'), ['lives', 'region', 'ruler', 'trade', 'trouble']);
  assert.deepEqual(asked('Orla'), ['hides', 'voice']);
  assert.deepEqual([asked('Bram'), asked('Harrow'), asked('Flood'), asked('Loose')], [[], [], [], []]);
  // An enemy written on the other side counts.
  assert.deepEqual(asked('Night Post'), ['base', 'goal', 'leader']);
  assert.deepEqual(asked('The Tide'), ['follows', 'what', 'worships']);
  // Everybody once before anybody twice.
  const firsts = gaps.slice(0, new Set(gaps.map((g) => g.path)).size).map((g) => g.path);
  assert.equal(new Set(firsts).size, firsts.length);
});

test('an answer goes in the note it belongs in', async () => {
  const { notes, gaps } = await world({
    'Towns/Thornwick.md': '---\ntype: settlement\n---\n',
    'Old/Thornwick.md': '---\ntype: article\n---\n',
    'Orla.md': '---\ntype: character\naliases: [The Reeve]\n---\nHi',
    'Bram.md': '---\ntype: character\nlocation: The road\n---\n',
    'Flood.md': '---\ntype: event\n---\n',
    'Lamplighters.md': '---\ntype: guild\n---\n',
  });
  const gap = (rule: string, p: string) => gaps.find((g) => g.rule === rule && g.path === p)!;
  const run = (rule: string, p: string, text: string, raw: string) => {
    const a = answer(gap(rule, p), text, notes);
    return a && [a.path, a.edit(raw)];
  };
  const town = 'Towns/Thornwick.md';
  assert.deepEqual(run('ruler', town, 'Orla', '---\ntype: settlement\n---\n'), [town, '---\ntype: settlement\nruler: "[[Orla]]"\n---\n']);
  assert.deepEqual(run('trouble', town, ' Rats ', 'x'), [town, '---\ngm_trouble: Rats\n---\nx']);
  // Who lives there is written in the person's note, with a link that can't mean the other Thornwick.
  assert.deepEqual(run('lives', town, 'the reeve', '---\ntype: character\n---\nHi'), ['Orla.md', '---\ntype: character\nlocation: "[[Towns/Thornwick|Thornwick]]"\n---\nHi']);
  assert.equal(run('lives', town, 'Nobody Known', ''), null);
  assert.deepEqual(answersFor(gap('lives', town), notes).map((n) => n.title), ['Orla', 'Bram']);
  assert.equal(run('year', 'Flood.md', 'long ago', ''), null);
  assert.deepEqual(run('year', 'Flood.md', '-12', '---\ntype: event\n---\n'), ['Flood.md', '---\ntype: event\nyear: -12\n---\n']);
  assert.match(run('enemy', 'Lamplighters.md', 'Bram', '---\nenemies: ["[[Orla]]"]\n---\n')![1], /enemies: \["\[\[Orla\]\]", "\[\[Bram\]\]"\]/);
  assert.equal(run('ruler', town, '  ', ''), null);
});
