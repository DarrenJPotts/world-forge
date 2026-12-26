import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categorize, categoryTree, folderTree, nodeOfFolder, nodeOfNote, usualFolder } from '../shared/layout';
import type { NoteMeta } from '../shared/types';

const note = (path: string, type: string | null = null) => ({ path, type, title: path.split('/').pop()!.replace(/\.md$/, '') }) as NoteMeta;

test('a category made from type: knows its type, a folder category knows its folder', () => {
  const cats = categorize([note('06 - World & Lore/The Omen of Salt.md', 'Myth'), note('05 - Locations/Thornwick.md')]);
  const myths = cats.find((c) => c.type === 'myth')!;
  assert.equal(myths.folder, null);
  assert.equal(categoryTree(myths).type, 'myth');
  const places = cats.find((c) => c.folder === '05 - Locations')!;
  assert.equal(places.type, null);
  assert.equal(categoryTree(places).type, null);
});

test('usualFolder picks the folder most of the notes are in', () => {
  assert.equal(usualFolder([]), '');
  assert.equal(usualFolder([note('Root.md')]), '');
  assert.equal(usualFolder([note('Lore/A.md'), note('World/B.md'), note('World/C.md')]), 'World');
  // No folder holds more than half: the vault root.
  assert.equal(usualFolder([note('World/B.md'), note('Lore/A.md')]), '');
  // The deepest folder with a majority, not the biggest subfolder.
  const npcs = ['NPCs/Harbour/A', 'NPCs/Harbour/B', 'NPCs/Harbour/C', 'NPCs/Wold/D', 'NPCs/Wold/E', 'NPCs/Thornwick/F', 'G'].map((p) => note(`03 - Characters/${p}.md`));
  assert.equal(usualFolder(npcs), '03 - Characters/NPCs');
  assert.equal(usualFolder([note('Atlas/Places/A.md'), note('Atlas/Places/B.md')]), 'Atlas/Places');
});

test('the Session prep and Quest templates', async () => {
  const { BUILTIN_TEMPLATES } = await import('../shared/templates');
  const prep = BUILTIN_TEMPLATES.find((t) => t.id === 'session-prep')!;
  // A prep note joins the Sessions category, and its recap field feeds the Session log.
  assert.match(prep.content, /^type: session$/m);
  assert.match(prep.content, /^recap:$/m);
  assert.match(prep.content, /^publish: true$/m);
  assert.deepEqual(
    [...prep.content.matchAll(/^# (.+)$/gm)].map((m) => m[1]),
    ['Session Info', 'GM Notes', '1. The Characters', '2. Strong Start', '3. Scenes', '4. Secrets & Clues', 'Session Notes'],
  );
  const quest = BUILTIN_TEMPLATES.find((t) => t.id === 'quest')!;
  assert.match(quest.content, /^type: quest$/m);
  assert.match(quest.content, /^## GM Notes$/m);
});

test("a subfolder page lists notes of other types kept in that folder", () => {
  const cats = categorize([
    note('02 - Sessions/Session 26/0. Prep.md'),
    note('02 - Sessions/Session 26/The Hunt for Harrow.md', 'quest'),
    note('Atlas/Places/Thornwick.md', 'settlement'),
    note('Atlas/Marrow.md'),
  ]);
  const sessions = categoryTree(cats.find((c) => c.folder === '02 - Sessions')!);
  assert.deepEqual(sessions.children[0].notes.map((n) => n.title), ['0. Prep', 'The Hunt for Harrow']);
  // Still under Quests as well.
  assert.equal(cats.find((c) => c.type === 'quest')!.notes.length, 1);
  // Atlas has no notes of its own in Places, so the settlements are not copied there.
  assert.deepEqual(cats.find((c) => c.folder === 'Atlas')!.notes.map((n) => n.title), ['Marrow']);
});

test('the category that shows an open note in the sidebar', () => {
  const trees = categorize([
    note('02 - Sessions/Session 26/0. Prep.md'),
    note('02 - Sessions/Session 26/The Hunt for Harrow.md', 'quest'),
    note('02 - Sessions/Log.md'),
  ]).map((c) => categoryTree(c));
  const at = (path: string) => nodeOfNote(trees, path)?.trail.map((t) => t.label);
  assert.equal(at('02 - Sessions/Session 26/0. Prep.md')?.length, 2);
  assert.equal(at('02 - Sessions/Log.md')?.length, 1);
  // Also listed under Quests, but its folder is the more exact place.
  assert.equal(nodeOfNote(trees, '02 - Sessions/Session 26/The Hunt for Harrow.md')?.folder, '02 - Sessions/Session 26');
  assert.equal(nodeOfNote(trees, 'Nowhere.md'), null);
});

test('the Files tree has every folder and note, in the shape of a category tree', () => {
  const root = folderTree([
    note('Home.md'),
    note('02 - Sessions/Session 10/Prep.md'),
    note('02 - Sessions/Session 9/Prep.md', 'quest'),
    note('02 - Sessions/Log.md'),
    note('_templates/NPC.md'),
  ]);
  assert.deepEqual(root.notes.map((n) => n.title), ['Home']);
  assert.equal(root.total, 5);
  const sessions = root.children.find((c) => c.label === '02 - Sessions')!;
  assert.equal(sessions.total, 3);
  assert.deepEqual(sessions.children.map((c) => c.slugPath), ['02 - Sessions/Session 9', '02 - Sessions/Session 10']);
  assert.deepEqual(sessions.children[0].trail.map((t) => t.label), ['02 - Sessions', 'Session 9']);
  // A folder is found whatever its case, in this tree or among the categories.
  assert.equal(nodeOfFolder([root], '02 - sessions/session 9')?.folder, '02 - Sessions/Session 9');
  const cats = categorize([note('02 - Sessions/Session 10/Prep.md'), note('02 - Sessions/Log.md')]).map((c) => categoryTree(c));
  assert.equal(nodeOfFolder(cats, '02 - Sessions/Session 10')?.trail.length, 2);
  assert.equal(nodeOfFolder(cats, 'Nowhere'), null);
});

test('sessions in the Sessions folder stay together, whether or not they say type: session', () => {
  const cats = categorize([
    note('02 - Sessions/Session 26 - The Ferry/0. Prep - Session 26.md'),
    note('02 - Sessions/Session 27 - The Bridge/Session 27 - The Bridge.md', 'session'),
    note('Journal/A long night.md', 'session'),
  ]);
  const sessions = categoryTree(cats.find((c) => c.folder === '02 - Sessions')!);
  assert.deepEqual(sessions.children.map((c) => c.label), ['Session 26 - The Ferry', 'Session 27 - The Bridge']);
  // Kept anywhere else, a session still goes by its type.
  assert.deepEqual(cats.find((c) => c.type === 'session')!.notes.map((n) => n.title), ['A long night']);
});
