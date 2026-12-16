import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { api } from '../api';
import { IMAGE_FILE_RE } from '../../shared/frontmatter';

export interface PickerField {
  key: string;
  label: string;
}

/**
 * Choose an image from the vault, or upload one (file chooser, drag and drop,
 * or paste). Uploads go to Obsidian's attachment folder, like pasting in Obsidian.
 */
export function ImagePicker(props: {
  title: string;
  files: string[];
  /** The note the image is for; decides the attachment folder for "./" settings. */
  notePath: string | null;
  /** Optional choice of where the image goes, e.g. portrait or banner. */
  fields?: PickerField[];
  current?: Record<string, string | null>;
  onPick: (path: string, field: string | null) => void;
  onRemove?: (field: string | null) => void;
  onUploaded: () => Promise<void> | void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [field, setField] = useState<string | null>(props.fields?.[0]?.key ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const images = useMemo(() => {
    const q = query.trim().toLowerCase();
    return props.files.filter((f) => IMAGE_FILE_RE.test(f) && (!q || f.toLowerCase().includes(q))).sort((a, b) => a.localeCompare(b));
  }, [props.files, query]);

  const upload = async (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/') && !IMAGE_FILE_RE.test(file.name)) {
      setError('That isn’t an image file.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const named = file.name ? file : new File([file], `pasted-${Date.now()}.${(file.type.split('/')[1] ?? 'png').replace('jpeg', 'jpg')}`, { type: file.type });
      const saved = await api.upload(named, props.notePath);
      await props.onUploaded();
      props.onPick(saved, field);
    } catch (e) {
      setError(`Upload failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  // Paste an image straight from the clipboard.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      if (item) {
        e.preventDefault();
        upload(item.getAsFile());
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    upload(e.dataTransfer.files[0]);
  };

  const current = field ? props.current?.[field] : props.current?.[''];

  return (
    <dialog
      ref={ref}
      className={`dialog image-picker${dragging ? ' dragging' : ''}`}
      onCancel={props.onClose}
      onClose={props.onClose}
      onDragOver={(e) => (e.preventDefault(), setDragging(true))}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={onDrop}
    >
      <div className="picker-body">
        <div className="picker-head">
          <h2>{props.title}</h2>
          <button type="button" className="link-button" onClick={props.onClose} aria-label="Close">Close</button>
        </div>
        {props.fields && (
          <div className="segmented" role="group" aria-label="Use as">
            {props.fields.map((f) => (
              <button key={f.key} type="button" className={field === f.key ? 'active' : ''} onClick={() => setField(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
        )}
        {current && (
          <div className="picker-current">
            <span className="muted small">Now: {current}</span>
            {props.onRemove && (
              <button type="button" className="link-button" onClick={() => props.onRemove!(field)}>
                Remove
              </button>
            )}
          </div>
        )}
        <div className="picker-upload" onClick={() => fileInput.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && fileInput.current?.click()}>
          {busy ? 'Uploading…' : <>Drop an image here, paste one, or <u>choose a file</u></>}
          <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files?.[0])} />
        </div>
        {error && <p className="form-error">{error}</p>}
        <input className="search" type="search" placeholder={`Search ${images.length} images in the vault…`} value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="picker-grid">
          {images.map((f) => (
            <button key={f} type="button" className={`picker-item${current && f.endsWith(current.replace(/^\[\[|\]\]$/g, '')) ? ' current' : ''}`} title={f} onClick={() => props.onPick(f, field)}>
              <img src={api.fileUrl(f)} alt="" loading="lazy" />
              <span>{f.slice(f.lastIndexOf('/') + 1)}</span>
            </button>
          ))}
          {!images.length && <p className="muted">No images{query ? ' match' : ' in this vault yet'}.</p>}
        </div>
      </div>
    </dialog>
  );
}

/** How to write a vault image as a wikilink: the bare name if unique, else the full path. */
export function imageLink(path: string, files: string[]): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const clash = files.filter((f) => f.slice(f.lastIndexOf('/') + 1).toLowerCase() === name.toLowerCase()).length > 1;
  return `[[${clash ? path : name}]]`;
}
