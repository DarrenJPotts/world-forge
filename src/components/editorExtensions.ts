/**
 * Editor helpers in the spirit of Homebrewery's snippets:
 *  - type "/" at the start of a line (or after a space) for a menu of blocks,
 *    e.g. /secret for a GM-only block;
 *  - GM-only content is tinted red in the editor, so you always see what
 *    players won't.
 */
import { snippet, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { isSecretHeading } from '../../shared/markdown';

interface Slash {
  name: string;
  aliases?: string[];
  detail: string;
  snippet: string;
  section: string;
  /** Inserted where you type; everything else starts on a line of its own. */
  inline?: boolean;
}

const GM = 'GM only (hidden from players)';
const BLOCKS = 'Blocks';
const TEXT = 'Text';

export const SLASH_COMMANDS: Slash[] = [
  { name: 'secret', aliases: ['gm', 'hidden', 'dm'], detail: 'GM-only block', snippet: ':::secret ${title}\n${}\n:::\n', section: GM },
  { name: 'player', aliases: ['secretfor', 'for', 'shared'], detail: 'Secret block only one player sees', snippet: ':::secret for=${Player} ${title}\n${}\n:::\n', section: GM },
  { name: 'gmnotes', aliases: ['gm-notes', 'secrets'], detail: 'GM Notes section (to the next heading)', snippet: '## GM Notes\n\n${}', section: GM },
  { name: 'comment', aliases: ['todo'], detail: '%% Comment %%: never shown, even to you in Read', snippet: '%% ${} %%', section: GM, inline: true },
  { name: 'note', detail: 'Note callout', snippet: '> [!note] ${Title}\n> ${}', section: BLOCKS },
  { name: 'tip', detail: 'Tip callout', snippet: '> [!tip] ${Title}\n> ${}', section: BLOCKS },
  { name: 'warning', detail: 'Warning callout', snippet: '> [!warning] ${Title}\n> ${}', section: BLOCKS },
  { name: 'quote', detail: 'Quote callout', snippet: '> [!quote] ${Author}\n> ${}', section: BLOCKS },
  { name: 'readaloud', aliases: ['boxed', 'description'], detail: 'Boxed text to read aloud', snippet: '> [!example] Read aloud\n> ${}', section: BLOCKS },
  { name: 'dialog', aliases: ['dialogue', 'npc', 'say', 'speech'], detail: 'What an NPC says, to read out', snippet: '> [!dialog] ${Name}\n> ${}', section: BLOCKS },
  { name: 'table', detail: 'Table', snippet: '| ${Column} | Column |\n| --- | --- |\n|  |  |\n', section: BLOCKS },
  { name: 'statblock', aliases: ['stats', 'monster'], detail: 'Creature stats table', snippet: '| ${Creature} | |\n| --- | --- |\n| Ferocity | 1 |\n| Size | Normal |\n| Movement | 10 |\n| Armor | 0 |\n| HP | 10 |\n| Attacks | ${} |\n', section: BLOCKS },
  { name: 'drawsteel', aliases: ['draw steel', 'stats', 'monster'], detail: 'Draw Steel stat block', snippet: '```statblock\nname: ${Creature}\nlevel: 1\norganization: Platoon\nrole: Brute\nev: 6\nstamina: 40\nspeed: 5\nsize: 1M\nstability: 0\nfree_strike: 4\nmight: 2\nagility: 0\nreason: 0\nintuition: 0\npresence: 0\nabilities:\n  - |-\n    Slam | Main action · Melee 1 · One creature\n    Power roll +2\n    11 or lower: 6 damage\n    12-16: 9 damage\n    17+: 12 damage\n```\n${}', section: BLOCKS },
  { name: 'divider', aliases: ['hr', 'rule'], detail: 'Ornamental divider', snippet: '\n***\n${}', section: BLOCKS },
  { name: 'h2', aliases: ['heading'], detail: 'Section heading', snippet: '## ${Heading}\n', section: TEXT },
  { name: 'h3', detail: 'Sub-heading', snippet: '### ${Heading}\n', section: TEXT },
  { name: 'link', detail: 'Link to an article', snippet: '[[${}]]', section: TEXT, inline: true },
  { name: 'image', aliases: ['img', 'embed'], detail: 'Embed an image', snippet: '![[${image.png}]]', section: TEXT, inline: true },
];

/** Completion source for "/" commands. */
export function slashSource(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/(?:^|\s)\/[\w-]*$/);
  if (!m) return null;
  const from = m.from + m.text.indexOf('/');
  // Not inside a code fence.
  const before = ctx.state.sliceDoc(0, from);
  if ((before.match(/^\s*(```|~~~)/gm) ?? []).length % 2 === 1) return null;
  const options: Completion[] = SLASH_COMMANDS.flatMap((c, i) =>
    [c.name, ...(c.aliases ?? [])].map((label, j) => ({
      label: `/${label}`,
      detail: j === 0 ? c.detail : `→ /${c.name}`,
      section: c.section,
      boost: j === 0 ? 50 - i : -10,
      type: c.section === GM ? 'keyword' : 'text',
      apply: (view: EditorView, _c: Completion, start: number, end: number) => insertSlash(view, c, start, end),
    })),
  );
  return { from, options, validFor: /^\/[\w-]*$/ };
}

function insertSlash(view: EditorView, c: Slash, start: number, end: number) {
  if (c.inline) return snippet(c.snippet)(view, null, start, end);
  const line = view.state.doc.lineAt(start);
  const lead = view.state.sliceDoc(line.from, start);
  if (lead.trim()) {
    // Typed mid-sentence: the block starts on the next line.
    return snippet('\n' + c.snippet)(view, null, start, end);
  }
  // Blocks start at the very beginning of the line. Without this, the line
  // after a list item keeps the list's indent, which nests the block in the list.
  if (lead) view.dispatch({ changes: { from: line.from, to: start } });
  // No completion/userEvent annotation, so indent-on-input doesn't re-indent
  // the inserted lines (which would also cancel the Tab fields).
  snippet(c.snippet)(view, null, line.from, end - lead.length);
}

// ---------------------------------------------------------------------------
// GM-only tinting
// ---------------------------------------------------------------------------

const gmLine = Decoration.line({ class: 'cm-gm-line' });
const gmStart = Decoration.line({ class: 'cm-gm-line cm-gm-start' });
const gmHeading = Decoration.line({ class: 'cm-gm-line cm-gm-start cm-gm-heading' });
const commentLine = Decoration.line({ class: 'cm-comment-line' });

/** Mirrors stripHidden() in shared/markdown.ts, line by line. */
function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  let fence: string | null = null;
  let inSecret = false;
  let secretLevel = 0;
  let inComment = false;
  let frontmatter = doc.lines > 0 && doc.line(1).text.trim() === '---';

  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    const text = line.text;
    if (frontmatter) {
      if (i > 1 && text.trim() === '---') frontmatter = false;
      continue;
    }
    const f = /^\s*(```|~~~)/.exec(text);
    if (f) fence = fence ? (fence === f[1] ? null : fence) : f[1];

    let deco: Decoration | null = null;
    if (!fence || f) {
      const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(text);
      if (inSecret) {
        deco = gmLine;
        if (/^\s*:::\s*$/.test(text)) inSecret = false;
      } else if (/^\s*:::\s*secret\b/i.test(text)) {
        inSecret = true;
        deco = gmStart;
      } else if (secretLevel && h && h[1].length <= secretLevel) {
        secretLevel = 0;
      }
      if (!deco && !inSecret && h && isSecretHeading(h[2])) {
        secretLevel = h[1].length;
        deco = gmHeading;
      } else if (!deco && secretLevel) deco = gmLine;

      // %% comments %% (possibly spanning lines)
      const marks = (text.match(/%%/g) ?? []).length;
      if (!deco && (inComment || marks)) deco = commentLine;
      if (marks % 2 === 1) inComment = !inComment;
    } else if (inSecret || secretLevel) deco = gmLine;

    if (deco) builder.add(line.from, line.from, deco);
  }
  return builder.finish();
}

const gmPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = buildDecorations(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

const gmTheme = EditorView.baseTheme({
  '.cm-gm-line': { backgroundColor: 'rgba(214, 90, 80, 0.09)', boxShadow: 'inset 3px 0 0 rgba(224, 117, 106, 0.75)' },
  '.cm-gm-start': { position: 'relative', paddingRight: '72px !important' },
  '.cm-gm-start::after': {
    content: '"GM only"',
    position: 'absolute',
    right: '8px',
    top: '2px',
    font: '700 10px/1.6 system-ui, sans-serif',
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
    color: '#e0756a',
    pointerEvents: 'none',
  },
  '.cm-comment-line': { opacity: '0.6', fontStyle: 'italic' },
});

export const gmHighlight: Extension = [gmPlugin, gmTheme];

/** Wraps the selection (or the current line) in a :::secret block. */
export function wrapInSecret(view: EditorView): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const fromLine = state.doc.lineAt(sel.from);
  const toLine = state.doc.lineAt(sel.empty ? sel.from : Math.max(sel.from, sel.to - 1));
  const empty = sel.empty && !fromLine.text.trim();
  if (empty) {
    const insert = ':::secret\n\n:::';
    view.dispatch({ changes: { from: fromLine.from, to: fromLine.to, insert }, selection: { anchor: fromLine.from + 10 } });
  } else {
    const inner = state.sliceDoc(fromLine.from, toLine.to);
    const insert = `:::secret\n${inner}\n:::`;
    view.dispatch({ changes: { from: fromLine.from, to: toLine.to, insert }, selection: { anchor: fromLine.from + 9 } });
  }
  view.focus();
  return true;
}
