import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categorize, categoryTree, folderTree, nodeOfFolder, nodeOfNote, usualFolder, defaultFolder } from '../shared/layout';
import { categoryOf, isArchived, type NoteMeta } from '../shared/types';

const note = (path: string, type: string | null = null) => ({ path, type, title: path.split('/').pop()!.replace(/\.md$/, '') }) as NoteMeta;

test('the folder decides the category; type only stands in for a loose note', () => {
  const cats = categorize([
    note('02 - Sessions/Session 1.md', 'session'),
    note('02 - Sessions/Session 2.md'),
    note('99 - Archive/Session 0.md', 'session'),
    note('Loose session.md', 'session'),
    note('A quest.md', 'quest'),
    note('Atlas/Thornhaven.md', 'settlement'),
    note('Notes.md'),
  ]);
  const of = (slug: string) => cats.find((c) => c.slug === slug)?.notes.map((n) => n.title);
  // A session with no folder of its own goes to the vault's Sessions folder's category.
  assert.deepEqual(of('sessions'), ['Session 1', 'Session 2', 'Loose session']);
  assert.equal(cats.find((c) => c.slug === 'sessions')!.folder, '02 - Sessions');
  // Moved to an archive, it is in the archive and nowhere else.
  assert.deepEqual(of('archive'), ['Session 0']);
  assert.deepEqual(of('atlas'), ['Thornhaven']);
  assert.equal(of('settlements'), undefined);
  assert.equal(cats.find((c) => c.slug === 'quests')!.type, 'quest');
  assert.equal(cats.reduce((sum, c) => sum + c.notes.length, 0), 7);
  // The type still says what kind of article it is.
  assert.equal(categoryOf({ path: 'Atlas/Thornhaven.md', type: 'settlement' }).kind, 'Settlement');
  assert.equal(categoryOf({ path: '04 - NPCs/Bran.md', type: null }).kind, 'NPC');
});

test('new articles start in the usual folder for their type, never in an archive', () => {
  const vault = [
    note('02 - Sessions/Session 27 - The Bridge/Prep.md', 'session'),
    note('99 - Archive/Old.md', 'session'),
    note('Characters/NPCs/A.md', 'character'),
    note('Characters/NPCs/B.md', 'character'),
    note('Characters/NPCs/C.md', 'character'),
    note('Atlas/Places/Thornhaven.md', 'settlement'),
  ];
  // One session in a folder of its own is no habit yet: the Sessions folder, not Session 27's.
  assert.equal(defaultFolder('session', 'Sessions', vault), '02 - Sessions');
  assert.equal(defaultFolder('character', 'Characters', vault), 'Characters/NPCs');
  assert.equal(defaultFolder('settlement', 'Locations', vault), 'Atlas');
  assert.equal(defaultFolder('quest', 'Quests', vault), 'Quests');
  assert.equal(defaultFolder('session', 'Sessions', [note('99 - Archive/Old.md', 'session')]), 'Sessions');
  assert.equal(isArchived('02 - Sessions/_archive/Old.md'), true);
  assert.equal(isArchived('Characters/The Archivist/Bran.md'), false);
});

test('usualFolder picks the folder most of the notes are in', () => {
  assert.equal(usualFolder([]), '');
  assert.equal(usualFolder([note('Root.md')]), '');
  assert.equal(usualFolder([note('Lore/A.md'), note('World/B.md'), note('World/C.md')]), 'World');
  // No folder holds more than half: the vault root.
  assert.equal(usualFolder([note('World/B.md'), note('Lore/A.md')]), '');
  // The deepest folder with a majority, not the biggest subfolder.
  const npcs = ['NPCs/Harbour/A', 'NPCs/Harbour/B', 'NPCs/Harbour/C', 'NPCs/Wold/D', 'NPCs/Wold/E', 'NPCs/Thornhaven/F', 'G'].map((p) => note(`03 - Characters/${p}.md`));
  assert.equal(usualFolder(npcs), '03 - Characters/NPCs');
  assert.equal(usualFolder([note('Atlas/Places/A.md'), note('Atlas/Places/B.md')]), 'Atlas/Places');
});

test('the Session prep and Quest templates', async () => {
  const { BUILTIN_TEMPLATES } = await import('../shared/templates');
  const prep = BUILTIN_TEMPLATES.find((t) => t.id === 'session-prep')!;
  // A prep note joins the Sessions category, and its recap field feeds the Session log.
  assert.match(prep.content, /^type: session$/m);
  assert.match(prep.content, /^recap:$/m);
  // It has more in it than GM sections, so it is kept from players; the recap reaches them all the same.
  assert.match(prep.content, /^publish: false$/m);
  assert.deepEqual(
    [...prep.content.matchAll(/^# (.+)$/gm)].map((m) => m[1]),
    ['Session Info', 'Strong Start', 'The Characters', 'Scenes', 'Clues to Drop', 'At Hand', 'Session Notes'],
  );
  const quest = BUILTIN_TEMPLATES.find((t) => t.id === 'quest')!;
  assert.match(quest.content, /^type: quest$/m);
  assert.match(quest.content, /^## GM Notes$/m);
});

test('the category that shows an open note in the sidebar', () => {
  const trees = categorize([
    note('02 - Sessions/Session 26/0. Prep.md'),
    note('02 - Sessions/Session 26/The Ferry Job.md', 'quest'),
    note('02 - Sessions/Log.md'),
  ]).map((c) => categoryTree(c));
  assert.deepEqual(trees.map((t) => t.label), ['Sessions']);
  assert.equal(nodeOfNote(trees, '02 - Sessions/Session 26/The Ferry Job.md')?.folder, '02 - Sessions/Session 26');
  assert.equal(nodeOfNote(trees, '02 - Sessions/Log.md')?.trail.length, 1);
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
