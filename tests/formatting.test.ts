import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorSelection, EditorState } from '@codemirror/state';
import { toggleHeading, toggleLink, toggleList, toggleMark, toggleTaskDone } from '../src/components/formatting';
import { FORMATS, formatFor, formatText } from '../src/components/boxFormat';

/**
 * Runs a transform on text where `{` `}` mark the selection (or `|` a cursor), and
 * returns the result written the same way.
 */
function run(t: (s: EditorState) => unknown, marked: string): string | null {
  const cursor = marked.indexOf('|');
  let doc: string;
  let selection: EditorSelection;
  if (cursor >= 0) {
    doc = marked.slice(0, cursor) + marked.slice(cursor + 1);
    selection = EditorSelection.single(cursor);
  } else {
    const from = marked.indexOf('{');
    const to = marked.indexOf('}', from) - 1;
    doc = marked.slice(0, from) + marked.slice(from + 1, to + 1) + marked.slice(to + 2);
    selection = EditorSelection.single(from, to);
  }
  const state = EditorState.create({ doc, selection });
  const spec = t(state);
  if (!spec) return null;
  const next = state.update(spec as never).state;
  const { from, to } = next.selection.main;
  const text = next.doc.toString();
  return from === to ? `${text.slice(0, from)}|${text.slice(from)}` : `${text.slice(0, from)}{${text.slice(from, to)}}${text.slice(to)}`;
}

const bold = toggleMark('**');
const italic = toggleMark('*');

test('bold wraps the selection and unwraps it again', () => {
  assert.equal(run(bold, 'a {word} here'), 'a **{word}** here');
  assert.equal(run(bold, 'a **{word}** here'), 'a {word} here');
  assert.equal(run(bold, 'a {**word**} here'), 'a {word} here');
});

test('spaces at the edges of a selection stay outside the mark', () => {
  assert.equal(run(bold, 'a{ word }here'), 'a **{word}** here');
});

test('a cursor in a word formats the word; elsewhere it opens an empty pair', () => {
  assert.equal(run(bold, 'a wo|rd'), 'a **wo|rd**');
  assert.equal(run(bold, 'a word |'), 'a word **|**');
  assert.equal(run(bold, 'a word **|**'), 'a word |');
});

test('bold and italic stack and come off independently', () => {
  assert.equal(run(italic, 'a **{word}**'), 'a ***{word}***');
  assert.equal(run(italic, 'a ***{word}***'), 'a **{word}**');
  assert.equal(run(bold, 'a ***{word}***'), 'a *{word}*');
  assert.equal(run(bold, 'a *{word}*'), 'a ***{word}***');
  // Italic inside bold is not mistaken for italic already on.
  assert.equal(run(italic, 'a {**word**}'), 'a *{**word**}*');
});

test('other marks: strikethrough, highlight, code and GM comments', () => {
  assert.equal(run(toggleMark('~~'), '{gone}'), '~~{gone}~~');
  assert.equal(run(toggleMark('=='), '=={lit}=='), '{lit}');
  assert.equal(run(toggleMark('`'), 'run {npm test}'), 'run `{npm test}`');
  assert.equal(run(toggleMark('%%'), 'The {king is the traitor}.'), 'The %%{king is the traitor}%%.');
});

test('Ctrl+K makes links, and leaves an empty selection to the quick switcher', () => {
  assert.equal(run(toggleLink, 'see {Thornwick} now'), 'see [[{Thornwick}]] now');
  assert.equal(run(toggleLink, 'see [[{Thornwick}]] now'), 'see {Thornwick} now');
  assert.equal(run(toggleLink, 'see {[[Thornwick]]} now'), 'see {Thornwick} now');
  assert.equal(run(toggleLink, 'see {https://example.com/x}'), 'see [|](https://example.com/x)');
  assert.equal(run(toggleLink, 'see Ash|veil'), null);
});

test('headings set, change and clear the level', () => {
  assert.equal(run(toggleHeading(2), 'Hist|ory'), '## Hist|ory');
  assert.equal(run(toggleHeading(3), '## Hist|ory'), '### Hist|ory');
  assert.equal(run(toggleHeading(2), '## Hist|ory'), 'Hist|ory');
  assert.equal(run(toggleHeading(2), '- Hist|ory'), '## Hist|ory');
  assert.equal(run(toggleList('bullet'), '## Hist|ory'), '- Hist|ory');
});

test('lists convert each selected line and toggle back off', () => {
  assert.equal(run(toggleList('bullet'), '{one\ntwo}'), '- {one\n- two}');
  assert.equal(run(toggleList('bullet'), '- {one\n- two}'), '{one\ntwo}');
  assert.equal(run(toggleList('number'), '- {one\n\n- two}'), '1. {one\n\n2. two}');
  assert.equal(run(toggleList('task'), '  - {one}'), '  - [ ] {one}');
  assert.equal(run(toggleList('quote'), 'Words |here'), '> Words |here');
});

test('a selection ending at the start of a line leaves that line alone', () => {
  assert.equal(run(toggleList('bullet'), '{one\n}two'), '- {one\n}two');
});

test('Ctrl+Enter ticks and unticks tasks, and makes plain lines into tasks', () => {
  assert.equal(run(toggleTaskDone, '- [ ] Buy rope|'), '- [x] Buy rope|');
  assert.equal(run(toggleTaskDone, '- [x] Buy rope|'), '- [ ] Buy rope|');
  assert.equal(run(toggleTaskDone, 'Buy rope|'), '- [ ] Buy rope|');
});

/** The same, in a maker's text box. */
const inBox = (name: string) => (marked: string) => {
  const from = marked.search(/[{|]/);
  const to = marked.includes('}') ? marked.indexOf('}') - 1 : from;
  const w = formatText(marked.replace(/[{}|]/g, ''), from, to, FORMATS.find((f) => f.name === name)!);
  return w && (w.from === w.to ? `${w.text.slice(0, w.from)}|${w.text.slice(w.from)}` : `${w.text.slice(0, w.from)}{${w.text.slice(w.from, w.to)}}${w.text.slice(w.to)}`);
};

test('a maker’s text box formats words, and each line by itself', () => {
  const b = inBox('Bold');
  assert.equal(b('a {word} here'), 'a **{word}** here');
  assert.equal(b('a **{word}** here'), 'a {word} here');
  assert.equal(b('a wo|rd'), 'a **wo|rd**');
  assert.equal(b('{   }'), null);
  // Marks end with their paragraph, and stay behind the bullet.
  assert.equal(b('{One.\n\nTwo.}'), '{**One.**\n\n**Two.**}');
  assert.equal(b('{**One.**\n\n**Two.**}'), '{One.\n\nTwo.}');
  assert.equal(b('{- one\n- [ ] two}'), '- {**one**\n- [ ] **two**}');
  // Where only some of it is bold, the rest becomes bold too.
  assert.equal(b('{**One.**\nTwo.}'), '{**One.**\n**Two.**}');
  assert.equal(inBox('Italic')('a {**word**}'), 'a *{**word**}*');
  assert.equal(inBox('Strikethrough')('{gone}'), '~~{gone}~~');
});

test('links in a maker’s text box: around the words, or "[[" to pick a note', () => {
  assert.equal(inBox('Link')('see {Thornhaven} now'), 'see [[{Thornhaven}]] now');
  assert.equal(inBox('Link')('see |'), 'see [[|');
  const key = (k: string, selected: boolean, shiftKey = false) => formatFor({ key: k, ctrlKey: true, metaKey: false, altKey: false, shiftKey }, selected)?.name;
  assert.deepEqual([key('b', false), key('i', true), key('X', true, true), key('k', true), key('k', false), key('x', true), key('z', true)], ['Bold', 'Italic', 'Strikethrough', 'Link', undefined, undefined, undefined]);
});
