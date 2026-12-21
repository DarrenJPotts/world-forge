import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MarkdownIt from 'markdown-it';
import { assistantApi, noteHref, type AssistantChat, type ClaudianScan } from '../api';
import { ASSISTANT_MODES, MAX_IMAGES, applyEvent, describeTool, wordDiff, type AssistantEvent, type AssistantMode, type ChatItem, type ProviderInfo } from '../../shared/assistant';
import type { NoteMeta } from '../../shared/types';
import { ProviderSettings } from './ProviderSettings';
import { imageFiles, prepareImage, type PendingImage } from '../pastedImages';

const md = new MarkdownIt({ html: false, linkify: true, breaks: false });

const QUICK_NOTE = [
  'Summarize this note in a few sentences.',
  'Suggest [[links]] from this note to other notes in the vault, and add the ones that fit.',
  'Check this note against the rest of the vault for contradictions.',
  'Move any spoilers in this note into GM-only :::secret blocks.',
];
const QUICK_ANY = ['Create a new NPC that fits the world, using the character template.', 'Which notes are thin or unfinished? List the five that need work most.'];

interface Props {
  notes: NoteMeta[];
  notePath: string | null;
  selection: string;
  /** Called before sending, so the assistant reads what is on screen (saves the open note). */
  beforeSend: () => Promise<void>;
  onChanged: (path: string) => void;
  onClose: () => void;
  focusKey: number;
}

const stored = (key: string) => localStorage.getItem(`wf.assistant.${key}`) ?? '';
const store = (key: string, value: string | null) => (value ? localStorage.setItem(`wf.assistant.${key}`, value) : localStorage.removeItem(`wf.assistant.${key}`));
const SEP = '␟';

export function AssistantPanel(props: Props) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [chatId, setChatId] = useState<string | null>(() => stored('chat') || null);
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null);
  const [choice, setChoice] = useState(() => stored('choice')); // providerId SEP model
  const [mode, setMode] = useState<AssistantMode>(() => (stored('mode') as AssistantMode) || 'default');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [useNote, setUseNote] = useState(true);
  const [history, setHistory] = useState<AssistantChat[] | null>(null);
  const [claudian, setClaudian] = useState<ClaudianScan | null>(null);
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [mention, setMention] = useState<{ query: string; start: number; active: number } | null>(null);
  const mentions = useRef(new Map<string, string>()); // "@Title" -> path
  const [images, setImages] = useState<PendingImage[]>([]);
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => store('choice', choice), [choice]);
  useEffect(() => store('mode', mode), [mode]);
  useEffect(() => store('chat', chatId), [chatId]);
  useEffect(() => inputRef.current?.focus(), [props.focusKey]);

  useEffect(() => {
    assistantApi.providers().then(setProviders, () => setProviders([]));
    // Reopen the last conversation.
    if (chatId) assistantApi.loadChat(chatId).then((c) => setItems(c.items), () => setChatId(null));
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the picked model valid as providers change.
  const options = useMemo(() => (providers ?? []).flatMap((p) => p.models.map((m) => ({ value: `${p.id}${SEP}${m}`, provider: p, model: m }))), [providers]);
  useEffect(() => {
    if (providers && options.length && !options.some((o) => o.value === choice)) setChoice(options[0].value);
  }, [providers, options, choice]);
  const picked = options.find((o) => o.value === choice);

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
  const byPath = useMemo(() => new Map(props.notes.map((n) => [n.path.toLowerCase(), n])), [props.notes]);

  const renderMd = useCallback(
    (text: string) => {
      // [[Note]] and [[Note|text]] become links to the note.
      const linked = text.replace(/\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\|([^\]\n]+))?\]\]/g, (all, target: string, _h, label?: string) => {
        const t = target.trim().toLowerCase();
        const n = byTitle.get(t) ?? byPath.get(t) ?? byPath.get(`${t}.md`);
        return n ? `[${(label ?? target).replace(/[[\]]/g, '')}](${noteHref(n.path)})` : all;
      });
      return md.render(linked);
    },
    [byTitle, byPath],
  );

  /** Pictures pasted or dropped into the chat box. */
  const addImages = async (files: File[]) => {
    const room = MAX_IMAGES - images.length;
    setImageNote(files.length > room ? `At most ${MAX_IMAGES} pictures in one message.` : null);
    for (const f of files.slice(0, Math.max(0, room))) {
      try {
        const img = await prepareImage(f);
        setImages((cur) => (cur.length < MAX_IMAGES ? [...cur, img] : cur));
      } catch (e) {
        setImageNote((e as Error).message);
      }
    }
  };
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = imageFiles(e.clipboardData);
    if (!files.length) return;
    e.preventDefault();
    addImages(files);
  };
  const onDrop = (e: React.DragEvent) => {
    setDropping(false);
    const files = imageFiles(e.dataTransfer);
    if (!files.length) return;
    e.preventDefault();
    addImages(files);
  };
  const onDragOver = (e: React.DragEvent) => {
    if (![...e.dataTransfer.items].some((i) => i.kind === 'file' && i.type.startsWith('image/'))) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDropping(true);
  };

  const send = async (text: string) => {
    const prompt = text.trim();
    if ((!prompt && !images.length) || busy) return;
    if (!picked) {
      setSettings(true);
      return;
    }
    const pics = images;
    setImages([]);
    setImageNote(null);
    setInput('');
    setMention(null);
    const used = [...mentions.current].filter(([tag]) => prompt.includes(tag)).map(([, p]) => p);
    mentions.current.clear();
    setItems((it) => [...it, { kind: 'user', text: prompt, ...(pics.length ? { images: pics.map((p) => p.url) } : {}) }]);
    setBusy(true);
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      await props.beforeSend();
      await assistantApi.chat(
        {
          prompt,
          images: pics.map(({ mediaType, data }) => ({ mediaType, data })),
          chatId,
          providerId: picked.provider.id,
          model: picked.model,
          mode,
          notePath: useNote ? props.notePath : null,
          selection: useNote ? props.selection : null,
          mentions: used,
        },
        (ev: AssistantEvent) => {
          if (ev.type === 'run') setRunId(ev.runId);
          else if (ev.type === 'chat') setChatId(ev.chatId);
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
  };

  const answer = (id: string, allow: boolean, message?: string) => {
    const card = items.find((x): x is Extract<ChatItem, { kind: 'permission' }> => x.kind === 'permission' && x.id === id);
    if (!card) return;
    const set = (patch: Partial<Extract<ChatItem, { kind: 'permission' }>>) => setItems((it) => it.map((x) => (x.kind === 'permission' && x.id === id ? { ...x, ...patch } : x)));
    const failed = (e: unknown) => setItems((it) => [...it, { kind: 'error', text: (e as Error).message }]);
    if (card.waiting) {
      // The reply that asked has ended; the server makes the change itself.
      set({ waiting: false, outcome: allow ? 'Saving…' : undefined, status: allow ? 'pending' : 'denied' });
      assistantApi
        .answer(null, id, allow, message, chatId)
        .then((r) => {
          if (!r) return;
          set({ status: r.status, outcome: r.outcome });
          r.changed.forEach((p) => props.onChanged(p));
        })
        .catch((e) => {
          set({ status: 'denied', outcome: (e as Error).message });
          failed(e);
        });
      return;
    }
    if (!runId) return;
    set({ status: allow ? 'allowed' : 'denied' });
    assistantApi.answer(runId, id, allow, message).catch(failed);
  };

  const newChat = () => {
    if (busy) return;
    setItems([]);
    setChatId(null);
    setHistory(null);
    inputRef.current?.focus();
  };

  const openHistory = async () => {
    if (history) return setHistory(null);
    try {
      setHistory(await assistantApi.chats());
    } catch (e) {
      setItems((it) => [...it, { kind: 'error', text: (e as Error).message }]);
    }
    // Chats from the Claudian Obsidian plugin that could be brought in.
    assistantApi.claudian().then(setClaudian, () => setClaudian(null));
  };

  const importClaudian = async () => {
    setImporting(true);
    setImportNote(null);
    try {
      const r = await assistantApi.importClaudian();
      const lines = [r.imported ? `Brought in ${r.imported} Claudian chat${r.imported === 1 ? '' : 's'}.` : 'No new Claudian chats to bring in.'];
      if (r.missing.claude) lines.push(`${r.missing.claude} Claude chat${r.missing.claude === 1 ? '' : 's'} could not be: Claude Code deletes its chats after 30 days.`);
      if (r.missing.codex) lines.push(`${r.missing.codex} Codex chat${r.missing.codex === 1 ? '' : 's'} could not be found. ${r.error ?? ''}`.trim());
      setImportNote(lines.join(' '));
      setClaudian(r);
      setHistory(await assistantApi.chats());
    } catch (e) {
      setImportNote((e as Error).message);
    } finally {
      setImporting(false);
    }
  };

  const loadChat = async (id: string) => {
    setHistory(null);
    try {
      const c = await assistantApi.loadChat(id);
      setItems(c.items);
      setChatId(id);
    } catch (e) {
      setItems((it) => [...it, { kind: 'error', text: (e as Error).message }]);
    }
  };

  const deleteChat = async (id: string) => {
    await assistantApi.deleteChat(id);
    setHistory((h) => h?.filter((c) => c.id !== id) ?? null);
    if (id === chatId) {
      setItems([]);
      setChatId(null);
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
    setInput(`${input.slice(0, mention.start)}${tag} ${input.slice(end)}`);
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
  const noProviders = providers !== null && options.length === 0;

  return (
    <aside className="assistant" aria-label="Assistant">
      <header className="assistant-head">
        <strong>Assistant</strong>
        <div className="assistant-head-actions">
          <button type="button" onClick={openHistory} aria-expanded={!!history} title="Earlier conversations in this vault">
            History
          </button>
          <button type="button" onClick={newChat} disabled={busy} title="Start a new conversation">
            New
          </button>
          <button type="button" onClick={() => setSettings(true)} title="AI providers and models" aria-label="AI providers and models">
            ⚙
          </button>
          <button type="button" className="assistant-close" onClick={props.onClose} aria-label="Close the assistant">
            ×
          </button>
        </div>
        {history && (
          <ul className="assistant-history">
            {history.length === 0 && <li className="muted small">No conversations yet.</li>}
            {history.map((c) => (
              <li key={c.id}>
                <button type="button" className={c.id === chatId ? 'current' : ''} onClick={() => loadChat(c.id)}>
                  <span>{c.title}</span>
                  <span className="muted small">
                    {c.source && <span className="history-source">{c.source}</span>}
                    {new Date(c.updated).toLocaleString()} · {c.model}
                  </span>
                </button>
                <button type="button" className="history-delete" onClick={() => deleteChat(c.id)} aria-label={`Delete “${c.title}”`} title="Delete this conversation">
                  ×
                </button>
              </li>
            ))}
            {claudian?.root && (
              <li className="history-import">
                {(() => {
                  const have = history.filter((c) => c.source === 'Claudian').length;
                  const fresh = Math.max(0, claudian.available - have);
                  return (
                    <div>
                      {fresh > 0 ? (
                        <button type="button" className="link-button" disabled={importing} onClick={importClaudian}>
                          {importing ? 'Bringing in Claudian chats…' : `Import ${fresh} chat${fresh === 1 ? '' : 's'} from Claudian`}
                        </button>
                      ) : (
                        !importNote && <span className="muted small">Claudian chats for this vault are all here.</span>
                      )}
                      {importNote && <p className="muted small">{importNote}</p>}
                    </div>
                  );
                })()}
              </li>
            )}
          </ul>
        )}
      </header>

      <div className="assistant-log" ref={listRef}>
        {items.length === 0 && (
          <div className="assistant-empty">
            {noProviders ? (
              <>
                <p>The assistant can use any AI: OpenAI (ChatGPT models), Claude, Gemini, OpenRouter, or a free model running on this computer with Ollama.</p>
                <button type="button" className="primary" onClick={() => setSettings(true)}>
                  Set up a provider
                </button>
              </>
            ) : (
              <>
                <p className="muted">
                  The assistant works in this vault: it can search and read your notes, write new ones and edit existing ones. It asks before changing anything. Type <kbd>@</kbd> to point it at a note.
                </p>
                <div className="assistant-quick">
                  {(props.notePath ? QUICK_NOTE : []).concat(QUICK_ANY).map((q) => (
                    <button key={q} type="button" onClick={() => send(q)} disabled={busy}>
                      {q}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {items.map((it, i) => (
          <Item key={i} item={it} renderMd={renderMd} onAnswer={answer} live={busy} />
        ))}
        {busy && !items.some((x) => x.kind === 'permission' && x.status === 'pending') && <div className="assistant-working">Working…</div>}
      </div>

      <div className="assistant-compose">
        <div className="assistant-context">
          {noteTitle && (
            <label className={`chip ${useNote ? 'on' : ''}`} title="Tell the assistant which note you have open (and what you selected in it)">
              <input type="checkbox" checked={useNote} onChange={(e) => setUseNote(e.target.checked)} />
              {noteTitle}
              {useNote && selectionWords > 0 && <span className="chip-sel"> · selection, {selectionWords} words</span>}
            </label>
          )}
        </div>
        {(images.length > 0 || imageNote) && (
          <div className="assistant-images">
            {images.map((img, i) => (
              <span key={i} className="assistant-thumb">
                <img src={img.url} alt={`Picture ${i + 1}`} />
                <button type="button" title="Remove this picture" aria-label={`Remove picture ${i + 1}`} onClick={() => setImages((cur) => cur.filter((_, j) => j !== i))}>
                  ×
                </button>
              </span>
            ))}
            {imageNote && <span className="muted small">{imageNote}</span>}
          </div>
        )}
        <div className={`assistant-input ${dropping ? 'dropping' : ''}`} onDragOver={onDragOver} onDragLeave={() => setDropping(false)} onDrop={onDrop}>
          <textarea
            ref={inputRef}
            value={input}
            rows={3}
            placeholder={selectionWords && useNote ? 'What should the assistant do with the selection?' : 'Ask about your world, or say what to write…'}
            onChange={(e) => onInput(e.target.value, e.target.selectionStart)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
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
          <select
            value={picked ? choice : ''}
            onChange={(e) => (e.target.value === '__settings' ? setSettings(true) : setChoice(e.target.value))}
            aria-label="Model"
            disabled={busy}
            title={picked ? `${picked.provider.name}: ${picked.model}` : 'Pick a model'}
          >
            {!picked && <option value="">No model yet</option>}
            {(providers ?? []).map((p) => (
              <optgroup key={p.id} label={p.name}>
                {p.models.map((m) => (
                  <option key={m} value={`${p.id}${SEP}${m}`}>
                    {m}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value="__settings">Providers and models…</option>
          </select>
          {busy ? (
            <button type="button" onClick={stop}>
              Stop
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => send(input)} disabled={!input.trim() && !images.length}>
              Send
            </button>
          )}
        </div>
      </div>
      {settings && <ProviderSettings onClose={() => setSettings(false)} onChanged={setProviders} />}
    </aside>
  );
}

function Item({ item, renderMd, onAnswer, live }: { item: ChatItem; renderMd: (t: string) => string; onAnswer: (id: string, allow: boolean, message?: string) => void; live: boolean }) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="msg-user">
          {item.images && item.images.length > 0 && (
            <div className="msg-images">
              {item.images.map((src, i) =>
                // A picture just sent is still a data: address, which can't open in a window of its own.
                src.startsWith("/") ? (
                  <a key={i} href={src} target="_blank" rel="noreferrer" title="Open the picture">
                    <img src={src} alt={`Picture ${i + 1}`} />
                  </a>
                ) : (
                  <img key={i} src={src} alt={`Picture ${i + 1}`} />
                ),
              )}
            </div>
          )}
          {item.text}
        </div>
      );
    case 'text':
      return <div className="msg-text" dangerouslySetInnerHTML={{ __html: renderMd(item.text) }} />;
    case 'tool':
      return <ToolRow item={item} />;
    case 'permission':
      return <PermissionCard item={item} onAnswer={onAnswer} live={live} />;
    case 'result':
      return (
        <div className={`msg-result ${item.ok ? '' : 'bad'}`}>
          {item.ok ? 'Done' : item.error && item.error !== 'see above' ? `Stopped: ${item.error}` : 'Not finished'} · {(item.durationMs / 1000).toFixed(1)}s{item.tokens ? ` · ${item.tokens.toLocaleString()} tokens` : ''}
        </div>
      );
    case 'error':
      return <div className="msg-error">{item.text}</div>;
  }
}

function ToolRow({ item }: { item: Extract<ChatItem, { kind: 'tool' }> }) {
  const state = item.result === undefined ? 'running' : item.isError ? 'failed' : 'done';
  // Changes not made yet (waiting, refused or failed) should not read as done.
  const pendingWrite = state !== 'done' && /^(edit|write|rename)_note$/.test(item.name);
  const label = pendingWrite ? describeTool(item.name, item.input).replace(/^Edited/, 'Edit').replace(/^Wrote/, 'Write').replace(/^Moved/, 'Move') : describeTool(item.name, item.input);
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

function Diff({ from, to }: { from: string; to: string }) {
  return (
    <pre className="perm-diff">
      {wordDiff(from, to).map((part, i) =>
        part.op === 'same' ? <span key={i}>{part.text}</span> : part.op === 'add' ? <ins key={i}>{part.text}</ins> : <del key={i}>{part.text}</del>,
      )}
    </pre>
  );
}

function PermissionCard({ item, onAnswer, live }: { item: Extract<ChatItem, { kind: 'permission' }>; onAnswer: (id: string, allow: boolean, message?: string) => void; live: boolean }) {
  const [instead, setInstead] = useState('');
  const pending = item.status === 'pending' && (live || !!item.waiting);
  const input = item.input as Record<string, string>;
  let title = describeTool(item.tool, input);
  let body: React.ReactNode = null;
  if (item.tool === 'edit_note') {
    title = `Edit ${input.path}`;
    body = <Diff from={input.old_text ?? ''} to={input.new_text ?? ''} />;
  } else if (item.tool === 'write_note') {
    const content = input.content ?? '';
    title = item.before == null ? `Create ${input.path}` : `Replace all of ${input.path}`;
    body = item.before == null ? <pre className="perm-raw">{content.length > 4000 ? `${content.slice(0, 4000)}\n…` : content}</pre> : <Diff from={item.before.replace(/\r\n/g, '\n')} to={content} />;
  } else if (item.tool === 'rename_note') {
    title = 'Move a note';
    body = (
      <p className="small">
        {input.from} → {input.to}
        <br />
        <span className="muted">Links to it in other notes are updated.</span>
      </p>
    );
  }

  return (
    <div className={`perm ${item.status}`}>
      <div className="perm-title">{title}</div>
      {pending && (
        <p className="perm-hint small">
          {item.waiting ? 'The assistant’s reply has ended, but you can still allow this change.' : 'The assistant is waiting for your answer.'}
        </p>
      )}
      {pending ? (
        <div className="perm-actions">
          <button type="button" className="primary" onClick={() => onAnswer(item.id, true)}>
            Allow
          </button>
          <input value={instead} onChange={(e) => setInstead(e.target.value)} placeholder="Or say what to do instead…" onKeyDown={(e) => e.key === 'Enter' && onAnswer(item.id, false, instead)} />
          <button type="button" onClick={() => onAnswer(item.id, false, instead)}>
            Deny
          </button>
        </div>
      ) : (
        <div className="perm-status small">
          {item.outcome ?? (item.status === 'allowed' ? 'Allowed' : item.status === 'denied' ? 'Denied' : 'Not answered')}
        </div>
      )}
      {body && <div className="perm-body">{body}</div>}
    </div>
  );
}
