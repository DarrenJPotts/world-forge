/**
 * Markdown formatting for the editor: bold, italic, headings, lists and the rest, each
 * a toggle that works on every selection at once. The transforms only need an
 * EditorState, so they can be tested without a browser; `command()` turns one into a
 * CodeMirror key binding.
 */
import { EditorSelection, type EditorState, type SelectionRange, type TransactionSpec } from '@codemirror/state';
import { keymap, type EditorView, type KeyBinding } from '@codemirror/view';
import { Prec } from '@codemirror/state';

type Transform = (state: EditorState) => TransactionSpec | null;

const command = (t: Transform) => (view: EditorView) => {
  const spec = t(view.state);
  if (!spec) return false;
  view.dispatch(view.state.update(spec, { scrollIntoView: true, userEvent: 'input.format' }));
  return true;
};

// ---- Inline marks ---------------------------------------------------------

/** How many `ch` characters run back from `pos`, or forward from it. */
function runBack(state: EditorState, pos: number, ch: string) {
  let n = 0;
  while (pos - n > 0 && state.sliceDoc(pos - n - 1, pos - n) === ch) n++;
  return n;
}
function runForward(state: EditorState, pos: number, ch: string) {
  let n = 0;
  const len = state.doc.length;
  while (pos + n < len && state.sliceDoc(pos + n, pos + n + 1) === ch) n++;
  return n;
}

/**
 * Whether a mark of `mark` is on, given `run` matching characters on each side.
 * Asterisks stack (`***both***`), so italic is an odd run and bold a run of two or more.
 */
function markOn(mark: string, run: number) {
  if (mark === '*') return run % 2 === 1;
  if (mark === '**') return run >= 2;
  return run >= mark.length;
}

/** Wraps or unwraps the selection (or the word at the cursor) in a mark like `**`. */
export function toggleMark(mark: string): Transform {
  const ch = mark[0];
  const stacks = mark === '*' || mark === '**';
  return (state) =>
    state.changeByRange((range) => {
      let { from, to } = range;

      const n = mark.length;
      // Markers just outside the selection (or around the cursor): **|bold|** → unwrap.
      const outsideOn = stacks
        ? markOn(mark, Math.min(runBack(state, from, ch), runForward(state, to, ch)))
        : state.sliceDoc(from - n, from) === mark && state.sliceDoc(to, to + n) === mark;
      if (outsideOn) {
        return {
          changes: [
            { from: from - n, to: from },
            { from: to, to: to + n },
          ],
          range: EditorSelection.range(range.anchor - n, range.head - n),
        };
      }

      // Markers just inside the selection: |**bold**| → unwrap.
      if (to - from >= mark.length * 2) {
        const text = state.sliceDoc(from, to);
        const inside = stacks ? Math.min(text.match(new RegExp(`^\\${ch}*`))![0].length, text.match(new RegExp(`\\${ch}*$`))![0].length) : text.startsWith(mark) && text.endsWith(mark) ? mark.length : 0;
        if (markOn(mark, inside) && (!stacks || inside * 2 < text.length)) {
          return {
            changes: [
              { from, to: from + n },
              { from: to - n, to },
            ],
            range: EditorSelection.range(from, to - 2 * n),
          };
        }
      }

      if (from === to) {
        // A cursor in a word wraps the word; elsewhere it opens an empty pair.
        const word = state.wordAt(from);
        if (word && word.from < from && from < word.to) {
          return {
            changes: [
              { from: word.from, insert: mark },
              { from: word.to, insert: mark },
            ],
            range: EditorSelection.cursor(from + mark.length),
          };
        }
        return { changes: { from, insert: mark + mark }, range: EditorSelection.cursor(from + mark.length) };
      }

      // Keep spaces at the edges outside the mark: "**word **" is not bold in Markdown.
      const text = state.sliceDoc(from, to);
      from += text.length - text.trimStart().length;
      to -= text.length - text.trimEnd().length;
      if (from >= to) return { range };
      return {
        changes: [
          { from, insert: mark },
          { from: to, insert: mark },
        ],
        range: EditorSelection.range(from + mark.length, to + mark.length),
      };
    });
}

/** Ctrl+K: the selection becomes a [[link]] (or a Markdown link if it is a web address). */
export const toggleLink: Transform = (state) => {
  if (state.selection.ranges.every((r) => r.empty)) return null; // Ctrl+K with no selection opens the quick switcher.
  return state.changeByRange((range) => {
    const { from, to } = range;
    if (range.empty) return { range };
    const text = state.sliceDoc(from, to);
    if (state.sliceDoc(from - 2, from) === '[[' && state.sliceDoc(to, to + 2) === ']]') {
      return { changes: [{ from: from - 2, to: from }, { from: to, to: to + 2 }], range: EditorSelection.range(from - 2, to - 2) };
    }
    const wiki = /^\[\[([^\]]*)\]\]$/.exec(text);
    if (wiki) return { changes: { from, to, insert: wiki[1] }, range: EditorSelection.range(from, from + wiki[1].length) };
    if (/^https?:\/\/\S+$/.test(text)) {
      // [](url) with the cursor in the brackets, ready for the link text.
      return { changes: { from, to, insert: `[](${text})` }, range: EditorSelection.cursor(from + 1) };
    }
    if (text.includes('\n')) return { range };
    return { changes: [{ from, insert: '[[' }, { from: to, insert: ']]' }], range: EditorSelection.range(from + 2, to + 2) };
  });
};

// ---- Line formats ---------------------------------------------------------

/** The lines a selection touches (a selection ending at a line's start leaves that line out). */
function selectedLines(state: EditorState) {
  const seen = new Set<number>();
  const lines: { from: number; to: number; text: string; number: number }[] = [];
  for (const r of state.selection.ranges) {
    const first = state.doc.lineAt(r.from).number;
    let last = state.doc.lineAt(r.to).number;
    if (r.to > r.from && state.doc.line(last).from === r.to) last--;
    for (let n = first; n <= last; n++) {
      if (seen.has(n)) continue;
      seen.add(n);
      const l = state.doc.line(n);
      lines.push({ from: l.from, to: l.to, text: l.text, number: n });
    }
  }
  return lines.sort((a, b) => a.number - b.number);
}

// indent, then any list marker or quote, then the content.
export const LINE = /^(\s*)((?:[-*+] \[[ xX]\] )|(?:[-*+] )|(?:\d+[.)] )|(?:> ?))?(.*)$/;
type Kind = 'bullet' | 'number' | 'task' | 'quote' | null;
const kindOf = (prefix: string | undefined): Kind =>
  !prefix ? null : /\[[ xX]\]/.test(prefix) ? 'task' : /^[-*+]/.test(prefix) ? 'bullet' : /^\d/.test(prefix) ? 'number' : 'quote';

/** Rewrites the start of each selected line; returns null when nothing changes. */
function rewriteLines(state: EditorState, rewrite: (text: string, index: number, all: string[]) => string): TransactionSpec | null {
  const lines = selectedLines(state);
  const texts = lines.map((l) => l.text);
  const changes = lines.flatMap((l, i) => {
    const next = rewrite(l.text, i, texts);
    if (next === l.text) return [];
    // Change only the part that differs (usually the prefix), so cursors stay put.
    let start = 0;
    while (start < next.length && start < l.text.length && next[start] === l.text[start]) start++;
    let end = 0;
    while (end < next.length - start && end < l.text.length - start && next[next.length - 1 - end] === l.text[l.text.length - 1 - end]) end++;
    return [{ from: l.from + start, to: l.to - end, insert: next.slice(start, next.length - end) }];
  });
  if (!changes.length) return null;
  const set = state.changes(changes);
  // Keep a cursor after the new prefix rather than letting it slide to the line start.
  return {
    changes: set,
    selection: EditorSelection.create(
      state.selection.ranges.map((r: SelectionRange) => EditorSelection.range(set.mapPos(r.anchor, 1), set.mapPos(r.head, 1))),
      state.selection.mainIndex,
    ),
  };
}

/** Turns the selected lines into a bullet, numbered, task list or quote, or back to plain text. */
export function toggleList(kind: Exclude<Kind, null>): Transform {
  return (state) => {
    const lines = selectedLines(state).map((l) => l.text);
    const content = lines.filter((t) => t.trim());
    const allAlready = content.length > 0 && content.every((t) => kindOf(LINE.exec(t)![2]) === kind);
    let n = 0;
    return rewriteLines(state, (text) => {
      if (!text.trim() && lines.length > 1) return text;
      const [, indent, , body] = LINE.exec(text)!;
      const rest = body.replace(/^#{1,6} /, ''); // a line is a heading or a list item, not both
      if (allAlready) return indent + rest;
      const prefix = kind === 'bullet' ? '- ' : kind === 'task' ? '- [ ] ' : kind === 'quote' ? '> ' : `${++n}. `;
      return indent + prefix + rest;
    });
  };
}

/** Sets the selected lines to a heading level, or back to a paragraph if they already are one. */
export function toggleHeading(level: number): Transform {
  return (state) => {
    const lines = selectedLines(state).map((l) => l.text);
    const all = lines.every((t) => new RegExp(`^#{${level}} `).test(t));
    return rewriteLines(state, (text) => {
      const rest = text.replace(/^#{1,6} /, '');
      if (all) return rest;
      return `${'#'.repeat(level)} ${LINE.exec(rest)![3]}`; // drops a list or quote marker

    });
  };
}

/** Ctrl+Enter: ticks or unticks task boxes, and makes plain lines into tasks. */
export const toggleTaskDone: Transform = (state) =>
  rewriteLines(state, (text) => {
    if (/^\s*[-*+] \[ \] /.test(text)) return text.replace('[ ]', '[x]');
    if (/^\s*[-*+] \[[xX]\] /.test(text)) return text.replace(/\[[xX]\]/, '[ ]');
    const [, indent, prefix, rest] = LINE.exec(text)!;
    return kindOf(prefix) === 'quote' ? text : `${indent}- [ ] ${rest}`;
  });

// ---- Key bindings ---------------------------------------------------------

export interface Shortcut {
  keys: string;
  label: string;
}

/** The list shown in the editor's shortcut help, in the order shown. */
export const SHORTCUTS: Shortcut[] = [
  { keys: 'Ctrl+B', label: 'Bold' },
  { keys: 'Ctrl+I', label: 'Italic' },
  { keys: 'Ctrl+Shift+X', label: 'Strikethrough' },
  { keys: 'Ctrl+Shift+H', label: 'Highlight' },
  { keys: 'Ctrl+E', label: 'Inline code' },
  { keys: 'Ctrl+K', label: 'Make the selection a [[link]]' },
  { keys: 'Tab or Enter', label: 'Take the highlighted suggestion ([[link]], / command)' },
  { keys: 'Ctrl+/', label: 'GM comment %%…%%' },
  { keys: 'Ctrl+Shift+G', label: 'GM-only :::secret block' },
  { keys: 'Ctrl+Shift+1 … 6', label: 'Heading 1 to 6' },
  { keys: 'Ctrl+Shift+8', label: 'Bullet list' },
  { keys: 'Ctrl+Shift+7', label: 'Numbered list' },
  { keys: 'Ctrl+Shift+9', label: 'Task list' },
  { keys: 'Ctrl+Enter', label: 'Tick or untick a task' },
  { keys: 'Ctrl+Shift+.', label: 'Quote' },
  { keys: 'Ctrl+] / Ctrl+[', label: 'Indent / outdent' },
  { keys: 'Ctrl+Z / Ctrl+Y', label: 'Undo / redo' },
  { keys: 'Ctrl+F', label: 'Find and replace in the note' },
  { keys: 'Ctrl+D', label: 'Select the next match' },
  { keys: 'Alt+↑ / Alt+↓', label: 'Move lines up or down' },
  { keys: 'Ctrl+S', label: 'Save now' },
  { keys: 'Ctrl+K or Ctrl+O', label: 'Quick switcher (with nothing selected)' },
  { keys: 'Ctrl+Shift+L', label: 'Open the AI assistant' },
  { keys: 'Ctrl+T', label: 'Open a note in a new tab' },
  { keys: 'Ctrl+W', label: 'Close the tab (desktop app; in a browser, use × or middle-click)' },
  { keys: 'Ctrl+Shift+T', label: 'Reopen the last closed tab' },
  { keys: 'Ctrl+Tab / Ctrl+Shift+Tab', label: 'Next / previous tab (also Ctrl+PgDn / Ctrl+PgUp)' },
  { keys: 'Ctrl+1 … 9', label: 'Go to tab 1 to 8, or the last tab' },
  { keys: 'Ctrl+\\', label: 'Hide or show the sidebar' },
  { keys: 'Ctrl+Shift+\\', label: 'Hide or show the links panel' },
  { keys: 'Ctrl+click', label: 'Open a link in a new tab (middle-click: in the background)' },
];

const bindings: KeyBinding[] = [
  { key: 'Mod-b', run: command(toggleMark('**')) },
  { key: 'Mod-i', run: command(toggleMark('*')) },
  { key: 'Mod-Shift-x', run: command(toggleMark('~~')) },
  { key: 'Mod-Shift-h', run: command(toggleMark('==')) },
  { key: 'Mod-e', run: command(toggleMark('`')) },
  { key: 'Mod-/', run: command(toggleMark('%%')) },
  { key: 'Mod-k', run: command(toggleLink) },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ key: `Mod-Shift-${n}`, run: command(toggleHeading(n)) })),
  { key: 'Mod-Shift-8', run: command(toggleList('bullet')) },
  { key: 'Mod-Shift-7', run: command(toggleList('number')) },
  { key: 'Mod-Shift-9', run: command(toggleList('task')) },
  { key: 'Mod-Shift-.', run: command(toggleList('quote')) },
  { key: 'Mod-Enter', run: command(toggleTaskDone) },
];

/** Higher precedence than the default keymap, which uses some of these keys (Ctrl+I, Ctrl+/, Ctrl+Enter) for other things. */
export const formattingKeymap = Prec.high(keymap.of(bindings));
