import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

/**
 * Rename or move a note or folder. Links to it (and to everything inside a
 * folder) are rewritten by the server, like Obsidian's "Automatically update
 * internal links".
 */
export function RenameDialog(props: {
  path: string;
  isFolder: boolean;
  folders: string[];
  onCancel: () => void;
  onRename: (to: string) => Promise<{ moved: number; updated: string[] }>;
  /** Offers Delete as well (it asks again before deleting). */
  onDelete?: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const slash = props.path.lastIndexOf('/');
  // The ending stays as it is: .md for a note, .canvas for a whiteboard, .svg for a coat of arms.
  const file = props.path.slice(slash + 1);
  const ext = props.isFolder ? '' : /\.[^.]+$/.exec(file)?.[0] ?? '';
  const bare = (s: string) => (ext && s.toLowerCase().endsWith(ext.toLowerCase()) ? s.slice(0, -ext.length) : s);
  const [name, setName] = useState(() => bare(file));
  const [folder, setFolder] = useState(slash >= 0 ? props.path.slice(0, slash) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const target = useMemo(() => {
    const clean = bare(name.trim()).trim();
    const dir = folder.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    return clean ? [dir, clean + ext].filter(Boolean).join('/') : '';
  }, [name, folder, ext]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target) return setError('Give it a name.');
    if (/[\\:*?"<>|#^[\]]/.test(name)) return setError('Names can’t contain \\ : * ? " < > | # ^ [ ]');
    if (target === props.path) return props.onCancel();
    setBusy(true);
    setError(null);
    try {
      await props.onRename(target);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialogRef} className="dialog" onCancel={props.onCancel} onClose={props.onCancel}>
      <form onSubmit={submit}>
        <h2>{props.isFolder ? 'Rename or move folder' : 'Rename or move'}</h2>
        <label>
          Name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
        </label>
        <label>
          Folder
          <input list="wf-rename-folders" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="(vault root)" />
          <datalist id="wf-rename-folders">
            {props.folders.map((f) => <option key={f} value={f} />)}
          </datalist>
        </label>
        <p className="muted small">
          Links to {props.isFolder ? 'everything in this folder' : /^\.md$/i.test(ext) ? 'this note' : /^\.canvas$/i.test(ext) ? 'this board' : 'this picture'} are updated across the vault. New path: <code>{target || '…'}</code>
        </p>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          {props.onDelete && (
            <button type="button" className="danger dialog-left" onClick={props.onDelete}>
              Delete…
            </button>
          )}
          <button type="button" onClick={props.onCancel}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Renaming…' : 'Rename'}</button>
        </div>
      </form>
    </dialog>
  );
}
