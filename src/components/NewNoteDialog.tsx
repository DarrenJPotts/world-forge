import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { BUILTIN_TEMPLATES, applyTemplate, safeFileName } from '../../shared/templates';
import type { NoteMeta } from '../../shared/types';

interface Choice {
  id: string;
  name: string;
  folder: string;
  load: () => Promise<string>;
}

export function NewNoteDialog(props: {
  initialTitle: string;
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
    return [...BUILTIN_TEMPLATES.map((t) => ({ id: t.id, name: t.name, folder: t.folder, load: async () => t.content })), ...vaultTemplates];
  }, [props.notes, props.templatesFolder]);

  const [title, setTitle] = useState(props.initialTitle);
  const [templateId, setTemplateId] = useState(props.initialTitle ? 'character' : 'blank');
  const [folder, setFolder] = useState(() => choices.find((c) => c.id === templateId)?.folder ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const folders = useMemo(
    () => [...new Set(props.notes.map((n) => n.path.split('/').slice(0, -1).join('/')).filter(Boolean))].sort(),
    [props.notes],
  );

  const pickTemplate = (id: string) => {
    setTemplateId(id);
    const c = choices.find((x) => x.id === id);
    if (c?.folder) setFolder(c.folder);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = safeFileName(title);
    if (!name) return setError('Give the article a title.');
    const cleanFolder = folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').split('/').map(safeFileName).filter(Boolean).join('/');
    const path = `${cleanFolder ? cleanFolder + '/' : ''}${name}.md`;
    setBusy(true);
    setError(null);
    try {
      const choice = choices.find((c) => c.id === templateId) ?? choices[0];
      await props.onCreate(path, applyTemplate(await choice.load(), name));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialogRef} className="dialog" onCancel={props.onCancel} onClose={props.onCancel}>
      <form onSubmit={submit}>
        <h2>New article</h2>
        <label>
          Title
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Captain Ilsa Varn" />
        </label>
        <label>
          Template
          <select value={templateId} onChange={(e) => pickTemplate(e.target.value)}>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label>
          Folder
          <input list="wf-folders" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="(vault root)" />
          <datalist id="wf-folders">
            {folders.map((f) => <option key={f} value={f} />)}
          </datalist>
        </label>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={props.onCancel}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Creating…' : 'Create'}</button>
        </div>
      </form>
    </dialog>
  );
}
