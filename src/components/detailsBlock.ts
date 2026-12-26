// The details form's place in the editor: it stands where the note's --- block is, and the text
// under it is kept safe from typing and deleting around it.
import { EditorSelection, EditorState, StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { frontmatterEnd } from './livePreview';

/** Show the details as text (true) or as the form. */
export const showRaw = StateEffect.define<boolean>();

class HostWidget extends WidgetType {
  constructor(readonly host: HTMLElement) {
    super();
  }
  eq(o: HostWidget) {
    return o.host === this.host;
  }
  toDOM() {
    return this.host;
  }
  get estimatedHeight() {
    return this.host.offsetHeight || 320;
  }
  ignoreEvent() {
    return true;
  }
}

const endOf = (state: EditorState) => frontmatterEnd(state.doc.sliceString(0, Math.min(state.doc.length, 200_000)));

/** Changes at the edge of a hidden block, moved to just after it; null when they don't touch it. */
export function keepOut(changes: { from: number; to: number; insert: string }[], end: number, length: number, endsLine: boolean) {
  if (!end || !changes.some((c) => c.from < end || (!endsLine && c.from === end))) return null;
  return changes
    .map((c) => ({ from: Math.max(c.from, end), to: Math.max(c.to, end), insert: c.from <= end && !endsLine && end === length && c.insert ? `\n${c.insert.replace(/^\n/, '')}` : c.insert }))
    .filter((c) => c.to > c.from || c.insert);
}

export function detailsBlock(host: HTMLElement): Extension {
  const draw = (state: EditorState, raw: boolean): { raw: boolean; end: number; deco: DecorationSet } => {
    const end = endOf(state);
    const widget = new HostWidget(host);
    if (raw || !end) return { raw, end: 0, deco: Decoration.set(Decoration.widget({ widget, block: true, side: -1 }).range(0)) };
    return { raw, end, deco: Decoration.set(Decoration.replace({ widget, block: true }).range(0, state.doc.lineAt(end - 1).to)) };
  };
  const field = StateField.define({
    create: (state) => draw(state, false),
    update(v, tr) {
      let raw = v.raw;
      for (const e of tr.effects) if (e.is(showRaw)) raw = e.value;
      return raw !== v.raw || tr.docChanged ? draw(tr.state, raw) : v;
    },
    provide: (f) => [EditorView.decorations.from(f, (v) => v.deco), EditorView.atomicRanges.of((view) => (view.state.field(f).end ? view.state.field(f).deco : Decoration.none))],
  });
  const guard = EditorState.transactionFilter.of((tr) => {
    const end = tr.startState.field(field, false)?.end ?? 0;
    if (!end || !tr.docChanged || !(tr.isUserEvent('input') || tr.isUserEvent('delete'))) return tr;
    const list: { from: number; to: number; insert: string }[] = [];
    tr.changes.iterChanges((from, to, _a, _b, text) => list.push({ from, to, insert: text.toString() }));
    const doc = tr.startState.doc;
    const kept = keepOut(list, end, doc.length, doc.sliceString(end - 1, end) === '\n');
    if (!kept) return tr;
    if (!kept.length) return [];
    const last = kept[kept.length - 1];
    const shift = kept.slice(0, -1).reduce((n, c) => n + c.insert.length - (c.to - c.from), 0);
    return [{ changes: kept, selection: EditorSelection.cursor(last.from + shift + last.insert.length), scrollIntoView: true }];
  });
  return [field, guard];
}
