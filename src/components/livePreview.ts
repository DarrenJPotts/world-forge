// Live preview for the editor, in the style of Obsidian: the note is shown formatted as
// you type (headings sized, **bold** bold, [[links]] as links, images drawn, tasks as
// checkboxes) and the markdown symbols are hidden, except where the cursor is, so the
// text you are editing is always plain to see.

import { syntaxTree } from '@codemirror/language';
import { StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { IMAGE_EXT_RE, parseLinkInner, renderMarkdown } from '../../shared/markdown';

/** How links and images in the note are found. Read on each redraw, so they can change. */
export interface LiveLookups {
  /** A note link's address, or null if there is no such note. */
  note(target: string): { href: string; title: string } | null;
  /** Address for a missing note (offers to create it). */
  missing?(target: string): string;
  /** URL of an attachment (an image), or null. */
  file(target: string): string | null;
}

// ---- Widgets ------------------------------------------------------------------

class ImageWidget extends WidgetType {
  constructor(readonly src: string, readonly alt: string) {
    super();
  }
  eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt;
  }
  toDOM() {
    const img = document.createElement('img');
    img.className = 'cm-lp-img';
    img.src = this.src;
    img.alt = this.alt;
    img.title = 'Click to edit';
    return img;
  }
  // Let a click place the cursor on the image's text, which shows it for editing.
  ignoreEvent() {
    return false;
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'cm-lp-bullet';
    s.textContent = '•';
    return s;
  }
}

class CheckboxWidget extends WidgetType {
  /** markerFrom: where "[ ]" starts in the note. */
  constructor(readonly checked: boolean, readonly markerFrom: number) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.markerFrom === this.markerFrom;
  }
  toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-lp-check';
    box.checked = this.checked;
    box.title = this.checked ? 'Done: click to untick' : 'Click to tick';
    box.addEventListener('mousedown', (e) => {
      e.preventDefault();
      view.dispatch({ changes: { from: this.markerFrom + 1, to: this.markerFrom + 2, insert: this.checked ? ' ' : 'x' } });
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

class LabelWidget extends WidgetType {
  constructor(readonly text: string, readonly cls: string) {
    super();
  }
  eq(other: LabelWidget) {
    return other.text === this.text && other.cls === this.cls;
  }
  toDOM() {
    const s = document.createElement('span');
    s.className = this.cls;
    s.textContent = this.text;
    return s;
  }
}

class TableWidget extends WidgetType {
  constructor(readonly source: string, readonly lookups: LiveLookups) {
    super();
  }
  eq(other: TableWidget) {
    return other.source === this.source;
  }
  toDOM() {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-table';
    wrap.title = 'Click to edit the table';
    // The note's own renderer, so the table looks as it does on the page.
    wrap.innerHTML = renderMarkdown(this.source, { resolveNote: (t) => this.lookups.note(t), resolveFile: (t) => this.lookups.file(t) });
    return wrap;
  }
  // A click on a link follows it; anywhere else puts the cursor in the table to edit it.
  ignoreEvent(e: Event) {
    return e.type === 'mousedown' && !!(e.target as HTMLElement).closest('a');
  }
}

/** Tables are drawn as tables (block widgets, which only a state field may supply). */
export function tableDecorations(state: EditorState, lookups: LiveLookups): DecorationSet {
  const out: Range<Decoration>[] = [];
  const fmEnd = frontmatterEnd(state.doc.sliceString(0, Math.min(state.doc.length, 20000)));
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== 'Table') return node.name === 'Document' || node.name === 'Blockquote' ? undefined : false;
      if (node.from < fmEnd) return false;
      const from = state.doc.lineAt(node.from).from;
      const to = state.doc.lineAt(node.to).to;
      const touched = state.selection.ranges.some((r) => r.from <= to && r.to >= from);
      if (!touched && !/^\s*>/.test(state.doc.lineAt(from).text)) {
        out.push(Decoration.replace({ widget: new TableWidget(state.doc.sliceString(from, to), lookups), block: true }).range(from, to));
      }
      return false;
    },
  });
  return Decoration.set(out);
}

// ---- Building the decorations --------------------------------------------------

const hide = Decoration.replace({});
const line = (cls: string) => Decoration.line({ class: cls });
const mark = (cls: string, attributes?: Record<string, string>) => Decoration.mark({ class: cls, attributes });

/** End of a leading --- frontmatter block (after its closing line), or 0. */
export function frontmatterEnd(text: string): number {
  const m = /^---\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(text);
  return m ? m[0].length : 0;
}

const CALLOUT_RE = /^(\s*>\s*)\[!([\w-]+)\][+-]?\s*(.*)$/;
const WIKILINK_RE = /(!?)\[\[([^\]\n]+?)\]\]/g;
const HIGHLIGHT_RE = /==(?=\S)([^=\n]+?)==/g;
const COMMENT_RE = /%%[^\n]*?%%/g;
const TAG_RE = /(^|[\s(])(#[A-Za-z][\w/-]*)/g;

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Every live preview decoration for the visible part of the note. */
export function buildDecorations(
  state: EditorState,
  visibleRanges: readonly { from: number; to: number }[],
  lookups: LiveLookups,
): DecorationSet {
  const doc = state.doc;
  const out: Range<Decoration>[] = [];
  const sel = state.selection.ranges;
  // Raw text shows wherever the cursor or selection touches.
  const touches = (from: number, to: number) => sel.some((r) => r.from <= to && r.to >= from);
  const lineActive = (pos: number) => {
    const l = doc.lineAt(pos);
    return touches(l.from, l.to);
  };
  const fmEnd = frontmatterEnd(doc.sliceString(0, Math.min(doc.length, 20000)));
  // Code (blocks and `spans`) is left exactly as written.
  const code: [number, number][] = [];
  const inCode = (from: number, to: number) => code.some(([a, b]) => from < b && to > a);
  const styledLines = new Set<string>();
  const lineClass = (pos: number, cls: string) => {
    const l = doc.lineAt(pos);
    const key = `${l.from}|${cls}`;
    if (styledLines.has(key)) return;
    styledLines.add(key);
    out.push(line(cls).range(l.from));
  };

  if (fmEnd) {
    for (let pos = 0; pos < fmEnd && pos <= doc.length; ) {
      const l = doc.lineAt(pos);
      lineClass(l.from, 'cm-lp-frontmatter');
      pos = l.to + 1;
    }
  }

  const tree = syntaxTree(state);
  for (const { from, to } of visibleRanges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        if (node.to <= fmEnd && node.name !== 'Document') return false;
        if (node.from < fmEnd && node.name !== 'Document') return false;
        const name = node.name;
        const n = node.node;

        if (/^ATXHeading[1-6]$/.test(name)) {
          lineClass(node.from, `cm-lp-h cm-lp-h${name.slice(-1)}`);
          const markNode = n.getChild('HeaderMark');
          if (markNode && !lineActive(node.from)) {
            const after = doc.sliceString(markNode.to, markNode.to + 1) === ' ' ? 1 : 0;
            out.push(hide.range(markNode.from, markNode.to + after));
          }
          return;
        }
        if (/^SetextHeading[12]$/.test(name)) {
          lineClass(node.from, `cm-lp-h cm-lp-h${name.slice(-1)}`);
          const markNode = n.getChild('HeaderMark');
          if (markNode && !lineActive(markNode.from)) out.push(hide.range(markNode.from, markNode.to));
          return;
        }
        switch (name) {
          case 'FencedCode':
          case 'CodeBlock': {
            code.push([node.from, node.to]);
            for (let pos = node.from; pos <= node.to; ) {
              const l = doc.lineAt(pos);
              const fence = name === 'FencedCode' && (l.from === doc.lineAt(node.from).from || l.from === doc.lineAt(node.to).from);
              lineClass(l.from, fence ? 'cm-lp-codeblock cm-lp-codefence' : 'cm-lp-codeblock');
              pos = l.to + 1;
            }
            return false;
          }
          case 'InlineCode': {
            code.push([node.from, node.to]);
            out.push(mark('cm-lp-code').range(node.from, node.to));
            if (!touches(node.from, node.to)) for (const m of n.getChildren('CodeMark')) out.push(hide.range(m.from, m.to));
            return false;
          }
          case 'StrongEmphasis':
          case 'Emphasis':
          case 'Strikethrough': {
            out.push(mark(name === 'StrongEmphasis' ? 'cm-lp-strong' : name === 'Emphasis' ? 'cm-lp-em' : 'cm-lp-strike').range(node.from, node.to));
            if (!touches(node.from, node.to)) {
              for (const m of n.getChildren(name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark')) out.push(hide.range(m.from, m.to));
            }
            return;
          }
          case 'Link': {
            const text = doc.sliceString(node.from, node.to);
            // A callout's [!type], or part of a [[link]]: both handled per line below.
            if (/^\[[![]/.test(text) || doc.sliceString(node.from - 1, node.from) === '[') return false;
            const marks = n.getChildren('LinkMark');
            const url = n.getChild('URL');
            if (marks.length < 2) return;
            // Only brackets: reading view shows "[Name]" as it is written, so it must not look like a link here.
            if (!url && !n.getChild('LinkLabel')) {
              out.push(mark('cm-lp-brackets').range(node.from, node.to));
              return;
            }
            const textFrom = marks[0].to;
            const textTo = marks[1].from;
            if (textTo <= textFrom) return;
            const href = url ? doc.sliceString(url.from, url.to) : '';
            out.push(mark('cm-lp-link', href ? { 'data-lp-url': href, title: href } : undefined).range(textFrom, textTo));
            if (!touches(node.from, node.to)) {
              out.push(hide.range(node.from, textFrom));
              out.push(hide.range(textTo, node.to));
            }
            return false;
          }
          case 'Image': {
            if (touches(node.from, node.to) || doc.sliceString(node.from, node.from + 3) === '![[') return false;
            const url = n.getChild('URL');
            const marks = n.getChildren('LinkMark');
            if (!url) return false;
            const target = doc.sliceString(url.from, url.to);
            const src = /^(https?:|data:)/i.test(target) ? target : lookups.file(decodeURI(target));
            const alt = marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : '';
            if (src) out.push(Decoration.replace({ widget: new ImageWidget(src, alt) }).range(node.from, node.to));
            return false;
          }
          case 'Blockquote': {
            const first = doc.lineAt(node.from);
            const says = /^dialog(ue)?$/i.test(CALLOUT_RE.exec(first.text)?.[2] ?? '');
            for (let pos = node.from; pos <= node.to; ) {
              const l = doc.lineAt(pos);
              lineClass(l.from, says && l.from > first.from ? 'cm-lp-quote cm-lp-dialog' : 'cm-lp-quote');
              pos = l.to + 1;
            }
            return;
          }
          case 'QuoteMark': {
            if (!lineActive(node.from)) {
              const after = doc.sliceString(node.to, node.to + 1) === ' ' ? 1 : 0;
              out.push(hide.range(node.from, node.to + after));
            }
            return;
          }
          case 'ListMark': {
            const item = n.parent;
            const task = item?.getChild('Task');
            const marker = task?.getChild('TaskMarker');
            const active = lineActive(node.from);
            if (marker) {
              const checked = /x/i.test(doc.sliceString(marker.from, marker.to));
              if (checked) out.push(mark('cm-lp-task-done').range(marker.to, task!.to));
              if (!active) {
                const after = doc.sliceString(marker.to, marker.to + 1) === ' ' ? 1 : 0;
                out.push(Decoration.replace({ widget: new CheckboxWidget(checked, marker.from) }).range(node.from, marker.to + after));
              }
            } else if (!active && /^[-*+]$/.test(doc.sliceString(node.from, node.to))) {
              out.push(Decoration.replace({ widget: new BulletWidget() }).range(node.from, node.to));
            }
            return;
          }
          case 'HorizontalRule': {
            if (!lineActive(node.from)) {
              lineClass(node.from, 'cm-lp-hr');
              out.push(hide.range(node.from, node.to));
            }
            return;
          }
        }
      },
    });

    // What the markdown parser doesn't know: callouts, [[links]], ==highlights==, %%comments%%, #tags.
    for (let pos = from; pos <= to; ) {
      const l = doc.lineAt(pos);
      pos = l.to + 1;
      if (l.from < fmEnd || code.some(([a, b]) => a <= l.from && b >= l.to)) continue;
      const text = l.text;

      const callout = CALLOUT_RE.exec(text);
      if (callout) {
        lineClass(l.from, `cm-lp-callout-title cm-lp-callout-${callout[2].toLowerCase()}`);
        const typeFrom = l.from + callout[1].length;
        const typeTo = l.from + text.length - callout[3].length;
        if (!lineActive(l.from)) {
          out.push(
            callout[3]
              ? hide.range(typeFrom, typeTo)
              : Decoration.replace({ widget: new LabelWidget(titleCase(callout[2]), 'cm-lp-callout-label') }).range(typeFrom, typeTo),
          );
        }
      }

      for (const m of text.matchAll(WIKILINK_RE)) {
        const a = l.from + m.index!;
        const b = a + m[0].length;
        if (inCode(a, b)) continue;
        const embed = m[1] === '!';
        const link = parseLinkInner(m[2]);
        if (touches(a, b)) {
          out.push(mark('cm-lp-wikilink-raw').range(a, b));
          continue;
        }
        if (embed && IMAGE_EXT_RE.test(link.target)) {
          const src = lookups.file(link.target);
          if (src) {
            out.push(Decoration.replace({ widget: new ImageWidget(src, link.label ?? link.target) }).range(a, b));
            continue;
          }
        }
        const found = lookups.note(link.target);
        // A link to another kind of file (a .canvas, a PDF) opens the file; only a missing note offers to be created.
        const otherFile = !found && /\.(?!md$)\w+$/i.test(link.target) ? lookups.file(link.target) : null;
        const attrs: Record<string, string> = {};
        if (found) Object.assign(attrs, { title: found.title, 'data-lp-href': found.href });
        else if (otherFile) Object.assign(attrs, { title: link.target, 'data-lp-url': otherFile });
        else {
          attrs.title = `${link.target} (no such note yet: click to create it)`;
          const href = lookups.missing?.(link.target);
          if (href) attrs['data-lp-href'] = href;
        }
        const cls = `cm-lp-wikilink${found || otherFile ? '' : ' cm-lp-missing'}`;
        // Show the label, or the target (and #heading) as written.
        const inner = m[2];
        // The label follows the first | (written \| inside a table).
        const pipe = /\\?\|/.exec(inner);
        // With no label, show the note's name without its folders, as the page does.
        const slash = pipe ? -1 : inner.split('#')[0].lastIndexOf('/');
        const shownFrom = a + 2 + m[1].length + (pipe ? pipe.index + pipe[0].length : slash + 1);
        const shownTo = b - 2;
        if (shownTo <= shownFrom) continue;
        out.push(hide.range(a, shownFrom));
        out.push(mark(cls, attrs).range(shownFrom, shownTo));
        out.push(hide.range(shownTo, b));
      }

      for (const m of text.matchAll(HIGHLIGHT_RE)) {
        const a = l.from + m.index!;
        const b = a + m[0].length;
        if (inCode(a, b)) continue;
        out.push(mark('cm-lp-highlight').range(a, b));
        if (!touches(a, b)) {
          out.push(hide.range(a, a + 2));
          out.push(hide.range(b - 2, b));
        }
      }

      for (const m of text.matchAll(COMMENT_RE)) {
        const a = l.from + m.index!;
        if (!inCode(a, a + m[0].length)) out.push(mark('cm-lp-comment').range(a, a + m[0].length));
      }

      if (!/^\s*#{1,6}\s/.test(text)) {
        for (const m of text.matchAll(TAG_RE)) {
          const a = l.from + m.index! + m[1].length;
          if (!inCode(a, a + m[2].length)) out.push(mark('cm-lp-tag').range(a, a + m[2].length));
        }
      }
    }
  }
  return Decoration.set(dedupeReplaces(out), true);
}

/** Two hidden ranges must not overlap (a [[link]] inside a **bold** run, say): keep the first. */
function dedupeReplaces(ranges: Range<Decoration>[]): Range<Decoration>[] {
  // Replacing decorations are the "point" ones that cover text; line decorations cover none.
  const replaces = ranges.filter((r) => r.value.point && r.from < r.to);
  if (!replaces.length) return ranges;
  const sorted = [...replaces].sort((a, b) => a.from - b.from || b.to - a.to);
  const drop = new Set<Range<Decoration>>();
  let end = -1;
  for (const r of sorted) {
    if (r.from < end) drop.add(r);
    else end = r.to;
  }
  return drop.size ? ranges.filter((r) => !drop.has(r)) : ranges;
}

// ---- The extension ---------------------------------------------------------------

/** Live preview, reading links and images through lookups(). */
export function livePreview(lookups: () => LiveLookups): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecorations(view.state, view.visibleRanges, lookups());
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) {
          this.decorations = buildDecorations(u.state, u.view.visibleRanges, lookups());
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      eventHandlers: {
        // A click on a shown link follows it, as in Obsidian. (Put the cursor next to it
        // and use the arrow keys to edit its text.)
        mousedown(e) {
          const el = (e.target as HTMLElement).closest<HTMLElement>('[data-lp-href],[data-lp-url]');
          if (!el || e.button > 1) return false;
          e.preventDefault();
          const href = el.dataset.lpHref;
          // Ctrl+click or middle-click opens the note in a new tab (the app listens for this).
          if (href && (e.button === 1 || e.ctrlKey || e.metaKey)) {
            window.dispatchEvent(new CustomEvent('wf:open-tab', { detail: { href, background: e.button === 1 } }));
          } else if (href) window.location.hash = href.replace(/^#/, '');
          else if (el.dataset.lpUrl) window.open(el.dataset.lpUrl, '_blank', 'noopener');
          return true;
        },
      },
    },
  );
  const tables = StateField.define<DecorationSet>({
    create: (state) => tableDecorations(state, lookups()),
    update: (deco, tr) =>
      tr.docChanged || tr.selection || syntaxTree(tr.startState) !== syntaxTree(tr.state) ? tableDecorations(tr.state, lookups()) : deco,
    provide: (f) => EditorView.decorations.from(f),
  });
  return [plugin, tables, EditorView.editorAttributes.of({ class: 'cm-live-preview' })];
}
