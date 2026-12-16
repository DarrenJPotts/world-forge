// Split view: the editor and the preview scroll together. The preview's blocks carry the
// note line they came from (data-line); a scroll position becomes a fractional line on
// one side and is turned back into a position on the other, between the nearest blocks.

import type { EditorView } from '@codemirror/view';

/** A preview block's line in the note and its top, in the preview's scroll coordinates. */
export interface Anchor {
  line: number;
  top: number;
}

/**
 * The anchors in order, one per line (the outermost block wins), with positions that only
 * go down the page: a block that sits higher than one before it (a floated infobox) is skipped.
 */
export function cleanAnchors(raw: Anchor[]): Anchor[] {
  const byLine = new Map<number, number>();
  for (const a of raw) if (!byLine.has(a.line)) byLine.set(a.line, a.top);
  const out: Anchor[] = [];
  for (const [line, top] of [...byLine].sort((a, b) => a[0] - b[0])) {
    if (out.length && top < out[out.length - 1].top) continue;
    out.push({ line, top });
  }
  return out;
}

/**
 * Where a fractional note line sits in the preview. Before the first block it runs from the
 * top of the page; after the last, to the end of the note (lineCount) at the bottom (end).
 */
export function lineToTop(anchors: Anchor[], line: number, lineCount: number, end: number): number {
  const points = [{ line: 0, top: 0 }, ...anchors.filter((a) => a.line > 0), { line: Math.max(lineCount, (anchors.at(-1)?.line ?? 0) + 1), top: end }];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (line < b.line || i === points.length - 1) {
      const t = b.line === a.line ? 0 : Math.min(1, Math.max(0, (line - a.line) / (b.line - a.line)));
      return a.top + (b.top - a.top) * t;
    }
  }
  return 0;
}

/** The inverse: which fractional note line is at a preview position. */
export function topToLine(anchors: Anchor[], top: number, lineCount: number, end: number): number {
  const points = [{ line: 0, top: 0 }, ...anchors.filter((a) => a.line > 0), { line: Math.max(lineCount, (anchors.at(-1)?.line ?? 0) + 1), top: Math.max(end, anchors.at(-1)?.top ?? 0) }];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (top < b.top || i === points.length - 1) {
      const t = b.top === a.top ? 0 : Math.min(1, Math.max(0, (top - a.top) / (b.top - a.top)));
      return a.line + (b.line - a.line) * t;
    }
  }
  return 0;
}

function previewAnchors(preview: HTMLElement): Anchor[] {
  const box = preview.getBoundingClientRect();
  const raw: Anchor[] = [];
  for (const el of preview.querySelectorAll<HTMLElement>('[data-line]')) {
    const r = el.getBoundingClientRect();
    if (!r.height && !r.width) continue; // hidden (a closed <details>, say)
    raw.push({ line: Number(el.dataset.line), top: r.top - box.top + preview.scrollTop });
  }
  return cleanAnchors(raw);
}

/** The fractional (0-based) note line at the top of the editor. */
function editorLine(view: EditorView): number {
  const scroller = view.scrollDOM;
  const y = scroller.scrollTop - view.documentPadding.top;
  const block = view.lineBlockAtHeight(Math.max(0, y));
  const line = view.state.doc.lineAt(block.from).number - 1;
  return line + (block.height ? Math.min(1, Math.max(0, (y - block.top) / block.height)) : 0);
}

function scrollEditorTo(view: EditorView, line: number) {
  const doc = view.state.doc;
  const n = Math.min(doc.lines, Math.max(1, Math.floor(line) + 1));
  const block = view.lineBlockAt(doc.line(n).from);
  view.scrollDOM.scrollTop = block.top + block.height * (line - (n - 1)) + view.documentPadding.top;
}

const atEnd = (el: HTMLElement) => el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
const maxScroll = (el: HTMLElement) => el.scrollHeight - el.clientHeight;

/**
 * Keep an editor and its preview scrolled to the same place. Whichever side you last
 * scrolled, typed or clicked in leads; the other follows. The preview is looked up each
 * time (React may replace it), and the listeners sit on the document, as scroll events
 * don't bubble but can be caught on the way down. Returns a function that stops it.
 */
export function syncScroll(view: EditorView, findPreview: () => HTMLElement | null): () => void {
  const editor = view.scrollDOM;
  let leader: 'editor' | 'preview' = 'editor';

  const sideOf = (target: EventTarget | null): 'editor' | 'preview' | null => {
    if (!(target instanceof Node)) return null;
    if (view.dom.contains(target)) return 'editor';
    const preview = findPreview();
    return preview && (preview === target || preview.contains(target)) ? 'preview' : null;
  };

  const onScroll = (e: Event) => {
    const from = e.target === editor ? 'editor' : e.target === findPreview() ? 'preview' : null;
    // Scroll events come at most once a frame, so the work is done right away.
    if (!from || from !== leader) return;
    const preview = findPreview();
    if (!preview) return;
    const lines = view.state.doc.lines;
    if (from === 'editor') {
      if (editor.scrollTop <= 0) preview.scrollTop = 0;
      else if (atEnd(editor)) preview.scrollTop = maxScroll(preview);
      else preview.scrollTop = lineToTop(previewAnchors(preview), editorLine(view), lines, preview.scrollHeight);
    } else {
      if (preview.scrollTop <= 0) editor.scrollTop = 0;
      else if (atEnd(preview)) editor.scrollTop = maxScroll(editor);
      else scrollEditorTo(view, topToLine(previewAnchors(preview), preview.scrollTop, lines, preview.scrollHeight));
    }
  };
  const onLead = (e: Event) => {
    const side = sideOf(e.target);
    if (side) leader = side;
  };
  const lead = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const;

  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  for (const ev of lead) document.addEventListener(ev, onLead, { capture: true, passive: true });
  return () => {
    document.removeEventListener('scroll', onScroll, { capture: true });
    for (const ev of lead) document.removeEventListener(ev, onLead, { capture: true });
  };
}
