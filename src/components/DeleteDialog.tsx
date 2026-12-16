import { useEffect, useMemo, useRef, useState } from 'react';
import type { VaultIndex } from '../../shared/types';

/**
 * Confirms deleting a note, file or folder. Deleting moves it to the vault's .trash folder
 * (Obsidian's trash), so it can be undone; links to it are left and show as missing.
 */
export function DeleteDialog(props: { path: string; isFolder: boolean; index: VaultIndex | null; onCancel: () => void; onDelete: () => Promise<void> }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const name = props.path.split('/').pop()!.replace(/\.md$/i, '');
  const { files, linkers } = useMemo(() => {
    const prefix = props.path.toLowerCase() + '/';
    const inside = (p: string) => (props.isFolder ? p.toLowerCase().startsWith(prefix) : p === props.path);
    const notes = props.index?.notes ?? [];
    return {
      files: props.isFolder ? (props.index?.files ?? []).filter(inside).length : 1,
      // Notes that stay behind but link to what is being deleted.
      linkers: notes.filter((n) => !inside(n.path) && n.links.some(inside)).map((n) => n.title).sort((a, b) => a.localeCompare(b)),
    };
  }, [props.path, props.isFolder, props.index]);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await props.onDelete();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialogRef} className="dialog" onCancel={props.onCancel} onClose={props.onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void confirm();
        }}
      >
        <h2>Delete {props.isFolder ? 'folder ' : ''}“{name}”?</h2>
        <p>
          {props.isFolder ? `The folder and the ${files} file${files === 1 ? '' : 's'} in it move` : 'It moves'} to the vault’s <code>.trash</code> folder, where Obsidian’s trash goes, so you can get it back.
        </p>
        {linkers.length > 0 && (
          <p className="muted small">
            {linkers.length} other note{linkers.length === 1 ? ' links' : 's link'} to {props.isFolder ? 'notes in it' : 'it'}; those links will show as missing:{' '}
            {linkers.slice(0, 6).join(', ')}
            {linkers.length > 6 ? ` and ${linkers.length - 6} more` : ''}.
          </p>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" autoFocus onClick={props.onCancel}>Cancel</button>
          <button type="submit" className="danger" disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</button>
        </div>
      </form>
    </dialog>
  );
}
