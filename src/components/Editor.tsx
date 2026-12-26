import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { keymap } from "@codemirror/view";
import { gmHighlight, slashSource, wrapInSecret } from "./editorExtensions";
import { SHORTCUTS, formattingKeymap } from "./formatting";
import CodeMirror from "@uiw/react-codemirror";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { foldGutter } from "@codemirror/language";
import { Compartment, Prec, type Extension } from "@codemirror/state";
import { frontmatterEnd, livePreview, type LiveLookups } from "./livePreview";
import { detailsBlock, showRaw } from "./detailsBlock";
import {
  acceptCompletion,
  autocompletion,
  startCompletion,
  type Completion,
  type CompletionContext,
} from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";

export interface LinkSuggestion {
  label: string;
  detail: string;
}

/** Suggests note titles after `[[`, and closes the link with `]]`. */
function wikilinkSource(getSuggestions: () => LinkSuggestion[]) {
  return (ctx: CompletionContext) => {
    const m = ctx.matchBefore(/!?\[\[[^\]\n|#]*/);
    if (!m) return null;
    const from = m.from + m.text.indexOf("[[") + 2;
    const options: Completion[] = getSuggestions().map((s) => ({
      label: s.label,
      detail: s.detail,
      type: "text",
      apply: (view, _completion, start, end) => {
        const closed = view.state.sliceDoc(end, end + 2) === "]]";
        const insert = closed ? s.label : `${s.label}]]`;
        view.dispatch({
          changes: { from: start, to: end, insert },
          selection: { anchor: start + insert.length + (closed ? 2 : 0) },
        });
      },
    }));
    return { from, options, validFor: /^[^\]\n|#]*$/ };
  };
}

// A constant on purpose: a new object each render makes the wrapper reconfigure the
// editor, which drops snippet fields (Tab stops) and other state added on the fly.
const BASIC_SETUP = {
  lineNumbers: false,
  foldGutter: false,
  highlightActiveLine: false,
  autocompletion: false,
};

export function Editor(props: {
  value: string;
  onChange: (text: string) => void;
  suggestions: LinkSuggestion[];
  onSelection?: (text: string) => void;
  onAskClaude?: () => void;
  /** Start a handout from the selected text. */
  onMakeHandout?: (text: string) => void;
  /** The CodeMirror view once it exists (Split view scroll sync). */
  onView?: (view: EditorView) => void;
  /** Finds notes and images for live preview. */
  lookups: LiveLookups;
  /** The form for the note's details, drawn in place of its --- block in live preview. */
  details?: (o: { raw: string; onEdit: (edit: (raw: string) => string) => void; onRaw: () => void }) => ReactNode;
}) {
  // React draws the form in this element, and CodeMirror places the element in the text.
  const detailsHost = useMemo(() => {
    const el = document.createElement("div");
    el.className = "details-host";
    return el;
  }, []);
  const [rawDetails, setRawDetails] = useState(false);
  const showLive = useCallback((): Extension => [livePreview(() => lookupsRef.current), detailsBlock(detailsHost)], [detailsHost]);
  const lookupsRef = useRef(props.lookups);
  lookupsRef.current = props.lookups;
  // Live preview (formatted as you type) or plain markdown, remembered.
  const [live, setLive] = useState(() => localStorage.getItem("wf.live") !== "0");
  const liveCompartment = useMemo(() => new Compartment(), []);
  const liveRef = useRef(live);
  const suggestionsRef = useRef(props.suggestions);
  suggestionsRef.current = props.suggestions;
  const onSelectionRef = useRef(props.onSelection);
  onSelectionRef.current = props.onSelection;
  const onViewRef = useRef(props.onView);
  onViewRef.current = props.onView;
  const [hasSelection, setHasSelection] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  useEffect(() => {
    if (!showKeys) return;
    const onKey = (ev: KeyboardEvent) =>
      ev.key === "Escape" && setShowKeys(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showKeys]);

  const extensions = useMemo(
    () => [
      markdown({ base: markdownLanguage, codeLanguages: languages }),
      EditorView.lineWrapping,
      // Fold a heading's section with the arrow beside it (Ctrl+Shift+[ and ] too).
      foldGutter({
        markerDOM: (open) => {
          const el = document.createElement("span");
          el.className = `wf-fold ${open ? "open" : "closed"}`;
          el.title = open ? "Fold this section" : "Unfold this section";
          return el;
        },
      }),
      // The browser's (or the desktop app's) spellcheck: CodeMirror turns it off by default.
      EditorView.contentAttributes.of({ spellcheck: "true", autocorrect: "off", autocapitalize: "sentences" }),
      autocompletion({
        override: [wikilinkSource(() => suggestionsRef.current), slashSource],
        icons: false,
      }),
      // Tab takes the highlighted suggestion, as Enter does (and does nothing new when none is open).
      Prec.highest(keymap.of([{ key: "Tab", run: acceptCompletion }])),
      gmHighlight,
      keymap.of([{ key: "Mod-Shift-g", run: wrapInSecret }]),
      formattingKeymap,
      liveCompartment.of(liveRef.current ? showLive() : []),
      // Tell the assistant panel what is selected (after the selection settles).
      (() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        return EditorView.updateListener.of((u) => {
          if (!u.selectionSet && !u.docChanged) return;
          clearTimeout(timer);
          timer = setTimeout(() => {
            const { from, to } = u.view.state.selection.main;
            const text = from === to ? "" : u.view.state.sliceDoc(from, to);
            setHasSelection(!!text.trim());
            onSelectionRef.current?.(text);
          }, 200);
        });
      })(),
    ],
    [],
  );

  // The editor works in LF; notes written with CRLF (common in Windows vaults)
  // are saved with CRLF again. The editor is remounted per note (key = path).
  const crlf = useRef(props.value.includes("\r\n")).current;
  const value = crlf ? props.value.replace(/\r\n/g, "\n") : props.value;
  // A stable callback: a new one each render would make the wrapper reconfigure too.
  const onChangeRef = useRef(props.onChange);
  onChangeRef.current = props.onChange;
  const handleChange = useCallback(
    (text: string) =>
      onChangeRef.current(crlf ? text.replace(/\r?\n/g, "\r\n") : text),
    [crlf],
  );
  const viewRef = useRef<EditorView | null>(null);

  /** Changes only what differs, so the cursor, the scroll position and undo stay right. */
  const editText = useCallback((edit: (raw: string) => string) => {
    const view = viewRef.current;
    if (!view) return;
    const old = view.state.doc.toString();
    const next = edit(old);
    let a = 0;
    while (a < old.length && a < next.length && old[a] === next[a]) a++;
    let b = 0;
    while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
    if (old !== next) view.dispatch({ changes: { from: a, to: old.length - b, insert: next.slice(a, next.length - b) } });
  }, []);
  const rawView = (on: boolean) => {
    setRawDetails(on);
    viewRef.current?.dispatch({ effects: showRaw.of(on), ...(on ? { selection: { anchor: 0 }, scrollIntoView: true } : {}) });
    if (on) viewRef.current?.focus();
  };

  const insertSlash = () => {
    const view = viewRef.current;
    if (!view) return;
    const { from } = view.state.selection.main;
    const line = view.state.doc.lineAt(from);
    const atStart =
      from === line.from || /\s$/.test(view.state.sliceDoc(line.from, from));
    const insert = atStart ? "/" : " /";
    view.dispatch({
      changes: { from, insert },
      selection: { anchor: from + insert.length },
    });
    view.focus();
    startCompletion(view);
  };

  return (
    <div className="pane editor-pane">
      <div className="editor-tools">
        <button
          type="button"
          className="gm-button"
          onClick={() => viewRef.current && wrapInSecret(viewRef.current)}
          title="Wrap the selection (or start a new block) in :::secret … ::: (Ctrl+Shift+G)"
        >
          + GM only
        </button>
        <button
          type="button"
          onClick={insertSlash}
          title="Insert a block: secret, callout, table, stat block…"
        >
          / Insert
        </button>
        {props.onAskClaude && (
          <button
            type="button"
            className="ask-claude"
            onClick={props.onAskClaude}
            title="Open the AI assistant with this note (and the selection) as context"
          >
            {hasSelection ? "Ask AI about selection" : "Ask AI"}
          </button>
        )}
        {props.onMakeHandout && hasSelection && (
          <button
            type="button"
            onClick={() => {
              const view = viewRef.current;
              if (!view) return;
              const { from, to } = view.state.selection.main;
              props.onMakeHandout!(view.state.sliceDoc(from, to));
            }}
            title="Make a letter, poster or book page from the selected text"
          >
            Make handout
          </button>
        )}
        <button
          type="button"
          className={`live-toggle ${live ? "on" : ""}`}
          aria-pressed={live}
          onClick={() => {
            const next = !live;
            setLive(next);
            liveRef.current = next;
            setRawDetails(false);
            localStorage.setItem("wf.live", next ? "1" : "0");
            viewRef.current?.dispatch({ effects: liveCompartment.reconfigure(next ? showLive() : []) });
          }}
          title={live ? "Live preview: formatted as you type, symbols shown where the cursor is. Click for plain markdown." : "Plain markdown. Click to see it formatted as you type."}
        >
          {live ? "Live preview" : "Markdown"}
        </button>
        <span className="muted small editor-hint">
          Type <kbd>/</kbd> for blocks, <kbd>[[</kbd> for links
        </span>
        <button
          type="button"
          className="keys-button"
          onClick={() => setShowKeys((v) => !v)}
          aria-expanded={showKeys}
          title="Keyboard shortcuts"
        >
          Shortcuts
        </button>
        {showKeys && (
          <div
            className="modal-backdrop"
            onMouseDown={(ev) =>
              ev.target === ev.currentTarget && setShowKeys(false)
            }
          >
            <div
              className="keys-popover"
              role="dialog"
              aria-label="Keyboard shortcuts"
            >
              <div className="keys-head">
                <strong>Keyboard shortcuts</strong>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => setShowKeys(false)}
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
              <p className="muted small">
                Each one toggles: press it again to undo the format. On a Mac
                use Cmd for Ctrl.
              </p>
              <dl>
                {SHORTCUTS.map((s) => (
                  <div key={s.keys}>
                    <dt>
                      {s.keys
                        .split(/( \/ | or | … )/)
                        .map((k, i) =>
                          i % 2 ? (
                            <span key={i}>{k}</span>
                          ) : (
                            <kbd key={i}>{k}</kbd>
                          ),
                        )}
                    </dt>
                    <dd>{s.label}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        )}
      </div>
      <CodeMirror
        onCreateEditor={(view) => {
          viewRef.current = view;
          // Start in the text, not in the details.
          const start = liveRef.current ? frontmatterEnd(view.state.doc.toString()) : 0;
          if (start) view.dispatch({ selection: { anchor: start } });
          onViewRef.current?.(view);
        }}
        value={value}
        onChange={handleChange}
        extensions={extensions}
        theme="dark"
        height="100%"
        className="editor"
        autoFocus
        basicSetup={BASIC_SETUP}
      />
      {live && props.details &&
        createPortal(
          rawDetails ? (
            <div className="details-form df-raw-bar">
              <button type="button" onClick={() => rawView(false)}>Back to the form</button>
            </div>
          ) : (
            props.details({ raw: value, onEdit: editText, onRaw: () => rawView(true) })
          ),
          detailsHost,
        )}
    </div>
  );
}
