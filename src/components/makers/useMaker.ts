import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api';
import { setFrontmatterField } from '../../../shared/frontmatter';
import { readParts, writeParts, type Maker, type Part } from '../../../shared/makers';
import { unsaved } from '../../unsaved';

interface State {
  /** The note as it was read, with its details kept up to date. */
  base: string;
  parts: Part[];
}

export interface Making {
  /** The note as it will be saved; null until it is read. */
  raw: string | null;
  parts: Part[];
  dirty: boolean;
  setField: (key: string, value: string | number | boolean | null) => void;
  /** Changes the note's details in some other way. */
  details: (change: (raw: string) => string, undoable?: string) => void;
  /** `undoable`: something is taken out or moved, so there is a way back. */
  edit: (change: (parts: Part[]) => Part[], undoable?: string) => void;
  /** Changes both at once, with one way back. */
  all: (details: (raw: string) => string, change: (parts: Part[]) => Part[], undoable: string) => void;
  /** The last thing taken out, with the way back. */
  undo: { what: string; run: () => void } | null;
}

/** A note open in a maker: read as parts, saved shortly after each change, and read again when it changes elsewhere. */
export function useMaker(path: string, maker: Maker, onError: (message: string) => void, onSaved: () => void): Making {
  const [state, setState] = useState<State | null>(null);
  const [back, setBack] = useState<{ what: string; state: State; details?: boolean; all?: boolean } | null>(null);
  const [saved, setSaved] = useState('');
  const raw = useMemo(() => (!state ? null : maker === 'handout' ? state.base : writeParts(state.base, state.parts)), [state, maker]);
  const now = useRef({ raw, saved, sending: '' });
  now.current = { ...now.current, raw, saved };
  const tell = useRef({ onError, onSaved });
  tell.current = { onError, onSaved };

  const read = useCallback(
    async (first: boolean) => {
      try {
        const text = await api.read(path);
        const { raw: mine, saved: old, sending } = now.current;
        // Our own save coming back, or typing here that has not been saved yet.
        if (!first && (text === old || text === sending || text === mine)) return;
        if (!first && mine !== old) return tell.current.onError('This note was changed somewhere else while you were writing here. Your version will be saved over it; the other one is in the note’s History.');
        setSaved(text);
        setState({ base: text, parts: readParts(text, maker) });
        setBack(null);
      } catch (e) {
        if (first) tell.current.onError(`Could not open ${path}: ${(e as Error).message}`);
      }
    },
    [path, maker],
  );
  useEffect(() => {
    void read(true);
    const onFiles = (e: Event) => {
      const paths = (e as CustomEvent<string[] | null>).detail;
      if (!paths?.length || paths.some((p) => p.toLowerCase() === path.toLowerCase())) void read(false);
    };
    window.addEventListener('wf-files', onFiles);
    return () => window.removeEventListener('wf-files', onFiles);
  }, [read, path]);

  const write = useCallback(async () => {
    const { raw: text, saved: old } = now.current;
    if (text === null || text === old) return;
    now.current.sending = text;
    try {
      await api.save(path, text);
      now.current.saved = text;
      setSaved(text);
      tell.current.onSaved();
    } catch (e) {
      tell.current.onError(`Save failed: ${(e as Error).message}`);
    } finally {
      now.current.sending = '';
    }
  }, [path]);
  // One save at a time, so a slow one can't land on top of a later one.
  const queue = useRef(Promise.resolve());
  const save = useCallback(() => (queue.current = queue.current.then(write)), [write]);
  const dirty = raw !== null && raw !== saved;
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(save, 800);
    return () => clearTimeout(t);
  }, [raw, dirty, save]);
  // Leaving the page saves what is left.
  useEffect(() => {
    unsaved.flush = save;
    unsaved.dirty = () => now.current.raw !== null && now.current.raw !== now.current.saved;
    return () => {
      void save();
      unsaved.flush = null;
      unsaved.dirty = () => false;
    };
  }, [save]);

  return {
    raw,
    parts: state?.parts ?? [],
    dirty,
    setField: (key, value) => setState((s) => s && { ...s, base: setFrontmatterField(s.base, key, value) }),
    details: (change, undoable) => {
      if (undoable && state) setBack({ what: undoable, state, details: true });
      setState((s) => s && { ...s, base: change(s.base) });
    },
    edit: (change, undoable) => {
      if (undoable && state) setBack({ what: undoable, state });
      setState((s) => s && { ...s, parts: change(s.parts) });
    },
    all: (change, parts, undoable) => {
      if (state) setBack({ what: undoable, state, all: true });
      setState((s) => s && { base: change(s.base), parts: parts(s.parts) });
    },
    undo: back && { what: back.what, run: () => (setState((s) => (!s || back.all ? back.state : back.details ? { ...s, base: back.state.base } : { ...s, parts: back.state.parts })), setBack(null)) },
  };
}
