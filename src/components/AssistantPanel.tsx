import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MarkdownIt from 'markdown-it';
import { assistantApi, noteHref, type AssistantSession } from '../api';
import { ASSISTANT_MODELS, ASSISTANT_MODES, applyEvent, describeTool, wordDiff, type AssistantEvent, type AssistantMode, type ChatItem } from '../../shared/assistant';
import type { NoteMeta } from '../../shared/types';

const md = new MarkdownIt({ html: false, linkify: true, breaks: false });

const QUICK_NOTE = [
  'Summarize this note in a few sentences.',
  'Suggest [[links]] from this note to other notes in the vault, and add the ones that fit.',
  'Check this note against the rest of the vault for contradictions.',
  'Move any spoilers in this note into GM-only :::secret blocks.',
];
const QUICK_ANY = ['Create a new NPC that fits the world, using the character template.', 'Which notes are thin or unfinished? List the five that need work most.'];

interface Props {
  vaultRoot: string;
  notes: NoteMeta[];
  notePath: string | null;
  selection: string;
  /** Called before sending, so Claude reads what is on screen (saves the open note). */
  beforeSend: () => Promise<void>;
  onChanged: (path: string) => void;
  onClose: () => void;
  focusKey: number;
}

const stored = (key: string) => localStorage.getItem(`wf.assistant.${key}`) ?? '';
const store = (key: string, value: string | null) => (value ? localStorage.setItem(`wf.assistant.${key}`, value) : localStorage.removeItem(`wf.assistant.${key}`));

export function AssistantPanel(props: Props) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(() => stored('session') || null);
  const [model, setModel] = useState(() => stored('model'));
  const [mode, setMode] = useState<AssistantMode>(() => (stored('mode') as AssistantMode) || 'default');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [useNote, setUseNote] = useState(true);
  const [history, setHistory] = useState<AssistantSession[] | null>(null);
  const [mention, setMention] = useState<{ query: string; start: number; active: number } | null>(null);
  const mentions = useRef(new Map<string, string>()); // "@Title" -> path
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => store('model', model), [model]);
  useEffect(() => store('mode', mode), [mode]);
  useEffect(() => store('session', sessionId), [sessionId]);
  useEffect(() => inputRef.current?.focus(), [props.focusKey]);

  // Reopen the last conversation.
  useEffect(() => {
    if (!sessionId) return;
    assistantApi.session(sessionId).then(setItems, () => setSessionId(null));
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight;
  }, [items]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const byTitle = useMemo(() => {
    const m = new Map<string, NoteMeta>();
    for (const n of props.notes) {
      m.set(n.title.toLowerCase(), n);
      for (const a of n.aliases ?? []) if (!m.has(a.toLowerCase())) m.set(a.toLowerCase(), n);
    }
    return m;
  }, [props.notes]);

  const renderMd = useCallback(
    (text: string) => {
      // [[Note]] and [[Note|text]] become links to the note.
      const linked = text.replace(/\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\|([^\]\n]+))?\]\]/g, (all, target: string, _h, label?: string) => {
        const n = byTitle.get(target.trim().toLowerCase());
        return n ? `[${(label ?? target).replace(/[[\]]/g, '')}](${noteHref(n.path)})` : all;
      });
      return md.render(linked);
    },
    [byTitle],
  );

  const send = async (text: string) => {
    const prompt = text.trim();
    if (!prompt || busy) return;
    setInput('');
    setMention(null);
    const used = [...mentions.current].filter(([tag]) => prompt.includes(tag)).map(([, p]) => p);
    mentions.current.clear();
    setItems((it) => [...it, { kind: 'user', text: prompt }]);
    setBusy(true);
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      await props.beforeSend();
      await assistantApi.chat(
        {
          prompt,
          sessionId,
          model,
          mode,
          notePath: useNote ? props.notePath : null,
          selection: useNote ? props.selection : null,
          mentions: used,
        },
        (ev: AssistantEvent) => {
          if (ev.type === 'run') setRunId(ev.runId);
          else if (ev.type === 'session') setSessionId(ev.sessionId);
          else if (ev.type === 'changed') props.onChanged(ev.path);
          setItems((it) => applyEvent(it, ev));
        },
        abort.signal,
      );
    } catch (e) {
      if (!abort.signal.aborted) setItems((it) => [...it, { kind: 'error', text: (e as Error).message }]);
    } finally {
      setBusy(false);
      setRunId(null);
      abortRef.current = null;
    }
  };

  const stop = () => {
    if (runId) assistantApi.stop(runId).catch(() => undefined);
    setItems((it) => applyEvent(it, { type: 'error', message: 'Stopped.' }));
  };

  const answer = (id: string, allow: boolean, always = false, message?: string) => {
    if (!runId) return;
    setItems((it) => it.map((x) => (x.kind === 'permission' && x.id === id ? { ...x, status: allow ? 'allowed' : 'denied' } : x)));
    assistantApi.answer(runId, id, allow, always, message).catch((e) => setItems((it) => [...it, { kind: 'error', text: (e as Error).message }]));
  };

  const newChat = () => {
    if (busy) return;
    setItems([]);
    setSessionId(null);
    setHistory(null);
    inputRef.current?.focus();
  };

  const openHistory = async () => {
    if (history) return setHistory(null);
    try {
      setHistory(await assistantApi.sessions());
    } catch (e) {
      setItems((it) => [...it, { kind: 'error', text: (e as Error).message }]);
    }
  };

  const loadSession = async (id: string) => {
    setHistory(null);
    try {
      setItems(await assistantApi.session(id));
      setSessionId(id);
    } catch (e) {
      setItems((it) => [...it, { kind: 'error', text: (e as Error).message }]);
    }
  };

  // @ to reference a note.
  const mentionOptions = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    return props.notes
      .filter((n) => n.title.toLowerCase().includes(q) || n.path.toLowerCase().includes(q))
      .sort((a, b) => Number(!a.title.toLowerCase().startsWith(q)) - Number(!b.title.toLowerCase().startsWith(q)) || a.title.localeCompare(b.title))
      .slice(0, 8);
  }, [mention, props.notes]);

  const onInput = (value: string, caret: number) => {
    setInput(value);
    const m = /(^|\s)@([^\s@]{0,40})$/.exec(value.slice(0, caret));
    setMention(m ? { query: m[2], start: caret - m[2].length - 1, active: 0 } : null);
  };

  const pickMention = (n: NoteMeta) => {
    if (!mention) return;
    const tag = `@${n.title}`;
    mentions.current.set(tag, n.path);
    const end = mention.start + 1 + mention.query.length;
    const next = `${input.slice(0, mention.start)}${tag} ${input.slice(end)}`;
    setInput(next);
    setMention(null);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.selectionStart = el.selectionEnd = mention.start + tag.length + 1;
      }
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && mentionOptions.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setMention({ ...mention, active: (mention.active + d + mentionOptions.length) % mentionOptions.length });
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pickMention(mentionOptions[mention.active]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(input);
    }
  };

  const noteTitle = props.notePath ? (props.notes.find((n) => n.path === props.notePath)?.title ?? props.notePath) : null;
  const selectionWords = props.selection.trim() ? props.selection.trim().split(/\s+/).length : 0;
  const modeInfo = ASSISTANT_MODES.find((m) => m.id === mode)!;

  return (
    <aside className="assistant" aria-label="Claude assistant">
      <header className="assistant-head">
        <strong>Claude</strong>
        <div className="assistant-head-actions">
          <button type="button" onClick={openHistory} aria-expanded={!!history} title="Earlier conversations in this vault">
            History
          </button>
          <button type="button" onClick={newChat} disabled={busy} title="Start a new conversation">
            New
          </button>
          <button type="button" className="assistant-close" onClick={props.onClose} aria-label="Close the assistant">
            ×
          </button>
        </div>
        {history && (
          <ul className="assistant-history">
            {history.length === 0 && <li className="muted small">No conversations yet.</li>}
            {history.map((s) => (
              <li key={s.id}>
                <button type="button" className={s.id === sessionId ? 'current' : ''} onClick={() => loadSession(s.id)}>
                  <span>{s.title}</span>
                  <span className="muted small">{new Date(s.updated).toLocaleString()}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </header>

      <div className="assistant-log" ref={listRef}>
        {items.length === 0 && (
          <div className="assistant-empty">
            <p className="muted">
              Claude works in this vault: it can read and search your notes, write new ones and edit existing ones. It asks before changing anything. Type <kbd>@</kbd> to point it at a note.
            </p>
            <div className="assistant-quick">
              {(props.notePath ? QUICK_NOTE : []).concat(QUICK_ANY).map((q) => (
                <button key={q} type="button" onClick={() => send(q)} disabled={busy}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
        {items.map((it, i) => (
          <Item key={i} item={it} root={props.vaultRoot} renderMd={renderMd} onAnswer={answer} live={busy} />
        ))}
        {busy && !items.some((x) => x.kind === 'permission' && x.status === 'pending') && <div className="assistant-working">Working…</div>}
      </div>

      <div className="assistant-compose">
        <div className="assistant-context">
          {noteTitle && (
            <label className={`chip ${useNote ? 'on' : ''}`} title="Tell Claude which note you have open (and what you selected in it)">
              <input type="checkbox" checked={useNote} onChange={(e) => setUseNote(e.target.checked)} />
              {noteTitle}
              {useNote && selectionWords > 0 && <span className="chip-sel"> · selection, {selectionWords} words</span>}
            </label>
          )}
        </div>
        <div className="assistant-input">
          <textarea
            ref={inputRef}
            value={input}
            rows={3}
            placeholder={selectionWords && useNote ? 'What should Claude do with the selection?' : 'Ask Claude about your world, or tell it what to write…'}
            onChange={(e) => onInput(e.target.value, e.target.selectionStart)}
            onKeyDown={onKeyDown}
          />
          {mention && mentionOptions.length > 0 && (
            <ul className="assistant-mentions" role="listbox">
              {mentionOptions.map((n, i) => (
                <li key={n.path} role="option" aria-selected={i === mention.active} className={i === mention.active ? 'active' : ''} onMouseDown={(e) => (e.preventDefault(), pickMention(n))}>
                  <span>{n.title}</span>
                  <span className="muted small">{n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')) : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="assistant-controls">
          <select value={mode} onChange={(e) => setMode(e.target.value as AssistantMode)} title={modeInfo.hint} aria-label="Permission mode" disabled={busy}>
            {ASSISTANT_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model" disabled={busy}>
            {ASSISTANT_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          {busy ? (
            <button type="button" onClick={stop}>
              Stop
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => send(input)} disabled={!input.trim()}>
              Send
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

function Item({ item, root, renderMd, onAnswer, live }: { item: ChatItem; root: string; renderMd: (t: string) => string; onAnswer: (id: string, allow: boolean, always?: boolean, message?: string) => void; live: boolean }) {
  switch (item.kind) {
    case 'user':
      return <div className="msg-user">{item.text}</div>;
    case 'text':
      return <div className="msg-text" dangerouslySetInnerHTML={{ __html: renderMd(item.text) }} />;
    case 'tool':
      return <ToolRow item={item} root={root} />;
    case 'permission':
      return <PermissionCard item={item} root={root} renderMd={renderMd} onAnswer={onAnswer} live={live} />;
    case 'result':
      return (
        <div className={`msg-result ${item.ok ? '' : 'bad'}`}>
          {item.ok ? 'Done' : item.error && item.error !== 'see above' ? `Stopped: ${item.error}` : 'Not finished'} · {(item.durationMs / 1000).toFixed(1)}s{item.costUsd != null ? ` · $${item.costUsd.toFixed(3)}` : ''}
        </div>
      );
    case 'error':
      return <div className="msg-error">{item.text}</div>;
  }
}

function ToolRow({ item, root }: { item: Extract<ChatItem, { kind: 'tool' }>; root: string }) {
  const label = describeTool(item.name, item.input, root);
  const state = item.result === undefined ? 'running' : item.isError ? 'failed' : 'done';
  return (
    <details className={`msg-tool ${state}`}>
      <summary>
        <span className="tool-dot" aria-hidden="true" />
        <span className="tool-label">{label}</span>
      </summary>
      {item.result !== undefined && <pre>{item.result.length > 1500 ? `${item.result.slice(0, 1500)}…` : item.result || '(no output)'}</pre>}
    </details>
  );
}

function rel(root: string, p: unknown): string {
  return describeTool('Read', { file_path: p }, root).slice(5);
}

function Diff({ from, to }: { from: string; to: string }) {
  return (
    <pre className="perm-diff">
      {wordDiff(from, to).map((part, i) =>
        part.op === 'same' ? <span key={i}>{part.text}</span> : part.op === 'add' ? <ins key={i}>{part.text}</ins> : <del key={i}>{part.text}</del>,
      )}
    </pre>
  );
}

function PermissionCard({ item, root, renderMd, onAnswer, live }: { item: Extract<ChatItem, { kind: 'permission' }>; root: string; renderMd: (t: string) => string; onAnswer: (id: string, allow: boolean, always?: boolean, message?: string) => void; live: boolean }) {
  const [instead, setInstead] = useState('');
  const pending = item.status === 'pending' && live;
  const input = item.input;
  const isPlan = item.tool === 'ExitPlanMode';
  let title = describeTool(item.tool, input, root);
  let body: React.ReactNode = <pre className="perm-raw">{JSON.stringify(input, null, 2)}</pre>;
  if (item.tool === 'Edit') {
    title = `Edit ${rel(root, input.file_path)}`;
    body = <Diff from={String(input.old_string ?? '')} to={String(input.new_string ?? '')} />;
  } else if (item.tool === 'MultiEdit' && Array.isArray(input.edits)) {
    title = `Edit ${rel(root, input.file_path)} (${input.edits.length} changes)`;
    body = (input.edits as { old_string?: string; new_string?: string }[]).map((e, i) => <Diff key={i} from={e.old_string ?? ''} to={e.new_string ?? ''} />);
  } else if (item.tool === 'Write') {
    title = `Write ${rel(root, input.file_path)}`;
    const content = String(input.content ?? '');
    body = <pre className="perm-raw">{content.length > 2500 ? `${content.slice(0, 2500)}\n…` : content}</pre>;
  } else if (item.tool === 'Bash') {
    title = 'Run a command';
    body = (
      <>
        {typeof input.description === 'string' && <p className="small">{input.description}</p>}
        <pre className="perm-raw">{String(input.command ?? '')}</pre>
      </>
    );
  } else if (isPlan) {
    title = 'Claude’s plan';
    body = <div className="msg-text perm-plan" dangerouslySetInnerHTML={{ __html: renderMd(String(input.plan ?? '')) }} />;
  } else if (item.tool === 'Read' || item.tool === 'Glob' || item.tool === 'Grep') {
    body = item.reason ? <p className="small muted">{item.reason}</p> : null;
  }

  return (
    <div className={`perm ${item.status}`}>
      <div className="perm-title">{title}</div>
      <div className="perm-body">{body}</div>
      {pending ? (
        <div className="perm-actions">
          <button type="button" className="primary" onClick={() => onAnswer(item.id, true)}>
            {isPlan ? 'Approve plan' : 'Allow'}
          </button>
          {item.canAlways && (
            <button type="button" onClick={() => onAnswer(item.id, true, true)} title="Don’t ask again for this kind of change in this conversation">
              Allow for this chat
            </button>
          )}
          <input value={instead} onChange={(e) => setInstead(e.target.value)} placeholder={isPlan ? 'Or say what to change…' : 'Or tell Claude what to do instead…'} onKeyDown={(e) => e.key === 'Enter' && onAnswer(item.id, false, false, instead)} />
          <button type="button" onClick={() => onAnswer(item.id, false, false, instead)}>
            {isPlan ? 'Keep planning' : 'Deny'}
          </button>
        </div>
      ) : (
        <div className="perm-status small">{item.status === 'allowed' ? 'Allowed' : item.status === 'denied' ? 'Denied' : 'Not answered'}</div>
      )}
    </div>
  );
}
