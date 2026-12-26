import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { BUILTIN_TEMPLATES, applyTemplate, safeFileName } from '../../shared/templates';
import type { NoteMeta } from '../../shared/types';
import { usualFolder } from '../../shared/layout';
import { HANDOUT_STYLES, newHandout } from '../../shared/handout';
import { carryOver, isPrep, prepCandidates, sessionNumber } from '../../shared/prep';

interface Choice {
  id: string;
  name: string;
  folder: string;
  load: () => Promise<string>;
}

/** "a\\b/ c /" → "a/b/c", each part made safe as a file name. */
const cleanPath = (p: string) => p.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').split('/').map(safeFileName).filter(Boolean).join('/');

/** The last session's prep: the first candidate laid out as one. Looks at a handful, not the whole vault. */
async function findPrep(paths: string[]): Promise<{ path: string; raw: string } | null> {
  for (const path of paths.slice(0, 12)) {
    const raw = await api.read(path).catch(() => '');
    if (isPrep(raw)) return { path, raw };
  }
  return null;
}

export function NewNoteDialog(props: {
  initialTitle: string;
  /** Start in this folder (from a folder's + button), instead of the template's usual folder. */
  initialFolder?: string;
  /** Make a folder (with its first article) rather than just an article. */
  initialKind?: 'note' | 'folder';
  /** From a category made from `type:`: start on that type's template, and give the article that type. */
  initialType?: string;
  /** Make a handout from this text. */
  handoutText?: string;
  templatesFolder: string;
  notes: NoteMeta[];
  onCancel: () => void;
  onCreate: (path: string, content: string) => Promise<void>;
}) {
  const choices = useMemo<Choice[]>(() => {
    const prefix = props.templatesFolder.toLowerCase() + '/';
    const vaultTemplates = props.notes
      .filter((n) => n.path.toLowerCase().startsWith(prefix))
      .map((n) => ({ id: `vault:${n.path}`, name: `${n.title} (vault template)`, folder: '', load: () => api.read(n.path) }));
    // A template starts in the folder where notes of its type already live, else in the vault's
    // own folder of that name ("Sessions" is "02 - Sessions" here), else its usual folder.
    const home = (type: string) => usualFolder(props.notes.filter((n) => n.type?.trim().toLowerCase() === type));
    const tops = [...new Set(props.notes.filter((n) => n.path.includes('/')).map((n) => n.path.slice(0, n.path.indexOf('/'))))];
    const named = (folder: string) => tops.find((t) => t.replace(/^\d+\s*[-.)]\s*/, '').trim().toLowerCase() === folder.toLowerCase()) ?? '';
    const typeOf = (content: string) => /^type:\s*(\S+)/m.exec(content)?.[1].toLowerCase() ?? '';
    return [...BUILTIN_TEMPLATES.map((t) => ({ id: t.id, name: t.name, folder: home(typeOf(t.content) || t.id) || named(t.folder) || t.folder, load: async () => t.content })), ...vaultTemplates];
  }, [props.notes, props.templatesFolder]);

  const [title, setTitle] = useState(props.initialTitle);
  const type = props.initialType?.trim().toLowerCase();
  // A type with no built-in template (type: tavern) starts blank, and gets the type on create.
  const typeTemplate = type && choices.some((c) => c.id === type) ? type : null;
  const [templateId, setTemplateId] = useState(props.handoutText !== undefined ? 'handout' : typeTemplate ?? (props.initialTitle ? 'character' : 'blank'));
  const [handoutStyle, setHandoutStyle] = useState(HANDOUT_STYLES[0].id);
  const [kind, setKind] = useState<'note' | 'folder'>(props.initialKind ?? 'note');
  const [folder, setFolder] = useState(() => props.initialFolder ?? (type && !typeTemplate ? usualFolder(props.notes.filter((n) => n.type?.trim().toLowerCase() === type)) : choices.find((c) => c.id === templateId)?.folder) ?? '');
  const [folderName, setFolderName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const folderNameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);
  // showModal focuses the first button; put the cursor where typing starts instead.
  useEffect(() => {
    (kind === 'folder' ? folderNameRef : titleRef).current?.focus();
  }, [kind]);

  const folders = useMemo(
    () => [...new Set(props.notes.map((n) => n.path.split('/').slice(0, -1).join('/')).filter(Boolean))].sort(),
    [props.notes],
  );

  // A session prep starts from the last session's.
  const isSessionPrep = templateId === 'session-prep';
  const before = sessionNumber([cleanPath(folder), kind === 'folder' ? folderName : '', title].filter(Boolean).join('/'));
  const candidates = useMemo(() => {
    const prefix = props.templatesFolder.toLowerCase() + '/';
    return isSessionPrep ? prepCandidates(props.notes.filter((n) => !n.path.toLowerCase().startsWith(prefix)), before) : [];
  }, [isSessionPrep, before, props.notes, props.templatesFolder]);
  const [lastPrep, setLastPrep] = useState<string | null>(null);
  const [carry, setCarry] = useState(true);
  useEffect(() => {
    let live = true;
    findPrep(candidates).then((p) => live && setLastPrep(p?.path ?? null));
    return () => {
      live = false;
    };
  }, [candidates]);

  const pickTemplate = (id: string) => {
    setTemplateId(id);
    const c = choices.find((x) => x.id === id);
    // A folder picked with a folder's + button stays; otherwise follow the template.
    if (c?.folder && props.initialFolder === undefined && kind === 'note') setFolder(c.folder);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let cleanFolder = cleanPath(folder);
    let name = safeFileName(title);
    if (kind === 'folder') {
      const sub = safeFileName(folderName);
      if (!sub) return setError('Give the folder a name.');
      cleanFolder = cleanFolder ? `${cleanFolder}/${sub}` : sub;
      if (folders.some((f) => f.toLowerCase() === cleanFolder.toLowerCase())) return setError(`There is already a folder “${cleanFolder}”. Add an article to it instead.`);
      // With no title, the first article is the folder's own note (Folder/Folder.md).
      name ||= sub;
    }
    if (!name) return setError('Give the article a title.');
    const path = `${cleanFolder ? cleanFolder + '/' : ''}${name}.md`;
    setBusy(true);
    setError(null);
    try {
      const choice = choices.find((c) => c.id === templateId) ?? choices[0];
      let content = applyTemplate(await choice.load(), name);
      if (choice.id === 'handout') content = newHandout(handoutStyle, props.handoutText);
      if (isSessionPrep && carry) {
        const last = await findPrep(candidates);
        if (last) content = carryOver(last.raw, content);
      }
      // Keep it in the category it was made from.
      if (type && !typeTemplate && choice.id === 'blank') content = content.replace(/^---\n/, `---\ntype: ${type}\n`);
      await props.onCreate(path, content);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialogRef} className="dialog" onCancel={props.onCancel} onClose={props.onCancel}>
      <form onSubmit={submit}>
        <h2>{kind === 'folder' ? 'New folder' : props.handoutText !== undefined ? 'New handout from the selected text' : 'New article'}</h2>
        <div className="kind-switch" role="radiogroup" aria-label="What to make">
          <button type="button" role="radio" aria-checked={kind === 'note'} className={kind === 'note' ? 'on' : ''} onClick={() => setKind('note')}>
            Article
          </button>
          <button type="button" role="radio" aria-checked={kind === 'folder'} className={kind === 'folder' ? 'on' : ''} onClick={() => setKind('folder')}>
            Folder
          </button>
        </div>
        {kind === 'folder' && (
          <label>
            Folder name
            <input ref={folderNameRef} value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="e.g. Session 27 - The Long Road" />
          </label>
        )}
        <label>
          {kind === 'folder' ? 'First article' : 'Title'}
          <input ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'folder' ? `Leave empty for “${safeFileName(folderName) || 'the folder'}” itself` : 'e.g. Captain Ilsa Varn'} />
        </label>
        <label>
          Template
          <select value={templateId} onChange={(e) => pickTemplate(e.target.value)}>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        {templateId === 'handout' && (
          <label>
            Style
            <select value={handoutStyle} onChange={(e) => setHandoutStyle(e.target.value)}>
              {HANDOUT_STYLES.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          {kind === 'folder' ? 'Inside' : 'Folder'}
          <input list="wf-folders" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="(vault root)" />
          <datalist id="wf-folders">
            {folders.map((f) => <option key={f} value={f} />)}
          </datalist>
        </label>
        {isSessionPrep && lastPrep && (
          <label className="check-row" title="Copies everything except Where we left off, the Strong Start and scenes ticked as complete">
            <input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} />
            <span>
              Carry over from “{lastPrep.split('/').pop()!.replace(/\.md$/i, '')}”
              <span className="muted small"> without completed scenes, the strong start and where we left off</span>
            </span>
          </label>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={props.onCancel}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Creating…' : 'Create'}</button>
        </div>
      </form>
    </dialog>
  );
}
