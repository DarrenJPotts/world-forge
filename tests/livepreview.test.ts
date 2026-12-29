import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';
import { buildDecorations, frontmatterEnd, tableDecorations, type LiveLookups } from '../src/components/livePreview';

const lookups: LiveLookups = {
  note: (t) => (t.toLowerCase().endsWith('ilsa') ? { href: '#/note/NPCs%2FIlsa.md', title: 'Ilsa' } : null),
  missing: (t) => `#/new/${encodeURIComponent(t)}`,
  file: (t) => (/\.(png|canvas)$/.test(t) ? `/api/file?path=${encodeURIComponent(t)}` : null),
};

function stateOf(doc: string, cursor?: number) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor ?? doc.length),
    extensions: [markdown({ base: markdownLanguage })],
  });
  ensureSyntaxTree(state, doc.length, 5000);
  return state;
}

/** The note as live preview shows it: hidden text gone, widgets as tokens. */
function shown(doc: string, cursor?: number, sets?: (s: EditorState) => DecorationSet[]) {
  const state = stateOf(doc, cursor);
  const decos = sets ? sets(state) : [buildDecorations(state, [{ from: 0, to: doc.length }], lookups)];
  const cuts: { from: number; to: number; text: string }[] = [];
  for (const set of decos) {
    set.between(0, doc.length, (from, to, d) => {
      if (!d.point || from === to) return;
      const w = d.spec.widget as { constructor: { name: string }; checked?: boolean; text?: string; alt?: string } | undefined;
      const name = w?.constructor.name;
      const text = !w ? '' : name === 'BulletWidget' ? '•' : name === 'CheckboxWidget' ? (w.checked ? '[x] ' : '[ ] ') : name === 'ImageWidget' ? `<img ${w.alt}>` : name === 'TableWidget' ? '<table>' : (w.text ?? '?');
      cuts.push({ from, to, text });
    });
  }
  cuts.sort((a, b) => b.from - a.from);
  let out = doc;
  for (const c of cuts) out = out.slice(0, c.from) + c.text + out.slice(c.to);
  return out;
}

/** Classes marked on the text, as "class:text". */
function marks(doc: string, cursor?: number) {
  const state = stateOf(doc, cursor);
  const out: string[] = [];
  buildDecorations(state, [{ from: 0, to: doc.length }], lookups).between(0, doc.length, (from, to, d) => {
    if (!d.point && from < to && d.spec.class) out.push(`${d.spec.class}:${doc.slice(from, to)}`);
  });
  return out;
}

test('markdown symbols are hidden away from the cursor', () => {
  const doc = '## Garden\nSome **bold**, *soft*, ~~gone~~ and `code`.\n\nend';
  assert.equal(shown(doc), 'Garden\nSome bold, soft, gone and code.\n\nend');
});

test('the line with the cursor keeps its block symbols; the element under it shows in full', () => {
  const doc = '## Garden\nSome **bold** and *soft*.';
  // Cursor inside **bold**: its stars show, the other emphasis stays hidden.
  assert.equal(shown(doc, doc.indexOf('bold') + 2), 'Garden\nSome **bold** and soft.');
  // Cursor on the heading: its ## shows.
  assert.equal(shown(doc, 3), '## Garden\nSome bold and soft.');
});

test('wikilinks show their label, or the note name without folders', () => {
  const doc = 'See [[NPCs/Ilsa]], [[Ilsa|her]] and [[Nobody]].\n';
  assert.equal(shown(doc), 'See Ilsa, her and Nobody.\n');
  const m = marks(doc);
  assert.ok(m.includes('cm-lp-wikilink:Ilsa'));
  assert.ok(m.includes('cm-lp-wikilink cm-lp-missing:Nobody'));
});

test('a link to another kind of file is not offered as a missing note', () => {
  const m = marks('[[Atlas/Timeline.canvas|Timeline]]\n');
  assert.deepEqual(m, ['cm-lp-wikilink:Timeline']);
});

test('escaped pipes (links in tables) still give the label', () => {
  assert.equal(shown('x [[Ilsa\\|her]] y\n'), 'x her y\n');
});

test('lists, tasks, images and rules turn into their widgets', () => {
  const doc = '- one\n- [ ] todo\n- [x] done\n\n![[map.png|The map]]\n\n---\n\nend';
  assert.equal(shown(doc), '• one\n[ ] todo\n[x] done\n\n<img The map>\n\n\n\nend');
});

test('callouts show their title, or the type when there is none', () => {
  assert.equal(shown('> [!warning] Mind the gap\n> body\n\nx'), 'Mind the gap\nbody\n\nx');
  assert.equal(shown('> [!tip]\n> body\n\nx'), 'Tip\nbody\n\nx');
});

test('what an NPC says is set apart from other quotes', () => {
  const lines = (doc: string) => {
    const out: string[] = [];
    const state = stateOf(doc);
    buildDecorations(state, [{ from: 0, to: doc.length }], lookups).between(0, doc.length, (from, to, d) => {
      if (from === to && /cm-lp-dialog(?!-)/.test(d.spec.class ?? '')) out.push(state.doc.lineAt(from).text);
    });
    return out;
  };
  assert.deepEqual(lines('> [!dialog] [[Ilsa]]\n> Go.\n>\n> *quietly* Now.\n\n> A quote\n'), ['> Go.', '>', '> *quietly* Now.']);
  assert.equal(shown('> [!dialog] [[Ilsa]]\n> Go.\n\nx'), 'Ilsa\nGo.\n\nx');
});

test('frontmatter and code are left as written', () => {
  const doc = '---\ntitle: **not bold**\n---\n```\n**raw** [[Ilsa]]\n```\n';
  assert.equal(shown(doc), doc);
  assert.equal(frontmatterEnd(doc), 28);
  assert.equal(frontmatterEnd('# no frontmatter'), 0);
});

test('tables are drawn as tables until the cursor goes into them', () => {
  const doc = 'Intro\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\nAfter';
  const tables = (s: EditorState) => [tableDecorations(s, lookups)];
  assert.equal(shown(doc, 0, tables), 'Intro\n\n<table>\n\nAfter');
  assert.equal(shown(doc, doc.indexOf('1'), tables), doc);
});

test('single brackets are not links, as in reading view', () => {
  const doc = 'Ask [Mirelle] or [the site](http://x.y).\n\nend';
  assert.equal(shown(doc), 'Ask [Mirelle] or the site.\n\nend');
  const m = marks(doc);
  assert.ok(m.includes('cm-lp-brackets:[Mirelle]'));
  assert.ok(!m.some((x) => x.startsWith('cm-lp-link:Mirelle')));
});
