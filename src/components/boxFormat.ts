/**
 * Bold, italic and the rest in a plain text box: the note editor's formatting (formatting.ts),
 * worked out on the text and typed into the box, so that Ctrl+Z takes it back.
 */
import { EditorSelection, EditorState, type SelectionRange } from '@codemirror/state';
import { LINE, toggleLink, toggleMark } from './formatting';

export interface Format {
  name: string;
  /** What the button shows. */
  sign: string;
  keys: string;
  /** Put around the words; none for a link. */
  mark?: string;
  /** Has no button. */
  quiet?: boolean;
}
export const FORMATS: Format[] = [
  { name: 'Bold', sign: 'B', keys: 'Ctrl+B', mark: '**' },
  { name: 'Italic', sign: 'I', keys: 'Ctrl+I', mark: '*' },
  { name: 'Strikethrough', sign: 'S', keys: 'Ctrl+Shift+X', mark: '~~' },
  { name: 'Code', sign: '<>', keys: 'Ctrl+E', mark: '`', quiet: true },
  { name: 'Link', sign: 'Link', keys: 'Ctrl+K' },
];

export interface Written {
  text: string;
  from: number;
  to: number;
}

/** The text with the format put on or taken off, and what is selected then; null when there is nothing to do. */
export function formatText(text: string, from: number, to: number, format: Format): Written | null {
  const state = EditorState.create({ doc: text, selection: EditorSelection.single(from, to), extensions: EditorState.allowMultipleSelections.of(true) });
  const done = (s: EditorState): Written | null => {
    const { main } = s.selection;
    const now = s.doc.toString();
    return now === text ? null : { text: now, from: main.from, to: main.to };
  };
  if (!format.mark) {
    // With nothing selected, "[[" offers the names of notes.
    if (from === to) return { text: `${text.slice(0, from)}[[${text.slice(from)}`, from: from + 2, to: from + 2 };
    const spec = toggleLink(state);
    return spec && done(state.update(spec).state);
  }
  const toggle = toggleMark(format.mark);
  if (from === to) return done(state.update(toggle(state)!).state);

  // A mark ends with its paragraph, and "**- one**" is not a list: each line gets its own, after its bullet.
  const lines: SelectionRange[] = [];
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) {
    const line = state.doc.line(n);
    const [, indent, bullet = ''] = LINE.exec(line.text)!;
    const start = line.from + indent.length + bullet.length + (/^#{1,6}\s+/.exec(line.text.slice(indent.length + bullet.length))?.[0].length ?? 0);
    const a = Math.max(from, start);
    const b = Math.min(to, line.to);
    if (a < b && state.sliceDoc(a, b).trim()) lines.push(EditorSelection.range(a, b));
  }
  if (!lines.length) return null;
  const change = (ranges: SelectionRange[]) => {
    const at = state.update({ selection: EditorSelection.create(ranges) }).state;
    return at.update(toggle(at)!);
  };
  // Where only some have it, the others get it.
  const without = lines.filter((r) => change([r]).newDoc.length > text.length);
  const tr = change(without.length ? without : lines);
  if (lines.length === 1) return done(tr.state);
  return { text: tr.newDoc.toString(), from: tr.changes.mapPos(lines[0].from, -1), to: tr.changes.mapPos(lines[lines.length - 1].to, 1) };
}

export type Box = HTMLTextAreaElement | HTMLInputElement;

/** Formats what is selected in a box, as if it were typed there. */
export function formatBox(el: Box, format: Format): boolean {
  const old = el.value;
  const next = formatText(old, el.selectionStart ?? 0, el.selectionEnd ?? 0, format);
  if (!next) return false;
  let a = 0;
  while (a < old.length && a < next.text.length && old[a] === next.text[a]) a++;
  let z = 0;
  while (z < old.length - a && z < next.text.length - a && old[old.length - 1 - z] === next.text[next.text.length - 1 - z]) z++;
  const add = next.text.slice(a, next.text.length - z);
  el.focus();
  el.setSelectionRange(a, old.length - z);
  // The one way of typing that the box's own undo knows about.
  if (!document.execCommand(add ? 'insertText' : 'delete', false, add)) {
    el.setRangeText(add);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  el.setSelectionRange(next.from, next.to);
  return true;
}

/** The format a key press asks for. Ctrl+K with nothing selected stays the quick switcher. */
export function formatFor(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }, selected: boolean): Format | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const keys = `Ctrl+${e.shiftKey ? 'Shift+' : ''}${e.key.toUpperCase()}`;
  const f = FORMATS.find((x) => x.keys === keys);
  return f && (f.mark || selected) ? f : null;
}
