import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { api } from '../api';
import { renderArticlePage } from '../../shared/layout';
import { initInteractive, revealSection } from '../../shared/interactive';
import { toggleTask } from '../../shared/markdown';
import type { NoteMeta } from '../../shared/types';
import { editNote, type TableProps } from './tableParts';

/** Somewhere to go from outside the panel; `n` tells one request from the next. */
export interface GoTo {
  path: string;
  /** Words to scroll to. */
  find?: string | null;
  n: number;
}

/** The smallest block that has these words. */
function blockWith(root: HTMLElement, words: string): Element | null {
  const walk = document.createTreeWalker(root.querySelector('.wa-body') ?? root, NodeFilter.SHOW_TEXT);
  const want = words.toLowerCase();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.textContent!.toLowerCase().includes(want)) return n.parentElement!.closest('p, li, td, h1, h2, h3, h4, h5, h6, blockquote') ?? n.parentElement;
  return null;
}

/** A note to read beside other things. Links to other notes open in the same place, with a way back to where you were. */
export function NotePanel(props: TableProps & { path: string; goTo?: GoTo | null; onPicture?: (file: string, title: string) => void; head: (o: { note: NoteMeta | null; path: string; back?: () => void }) => ReactNode }) {
  const [trail, setTrail] = useState<string[]>([]);
  const path = trail[trail.length - 1] ?? props.path;
  const meta = props.notes.find((n) => n.path === path) ?? null;
  const [doc, setDoc] = useState<{ path: string; text: string } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const scrolls = useRef(new Map<string, number>());
  const find = useRef<string | null>(null);
  const shown = useRef('');
  useEffect(() => setTrail([]), [props.path]);
  /** Where this note was left, for the way back. */
  const leave = () => void (body.current && shown.current === path && scrolls.current.set(path, body.current.scrollTop));
  const go = props.goTo;
  useEffect(() => {
    if (!go) return;
    leave();
    find.current = go.find ?? null;
    scrolls.current.delete(go.path);
    shown.current = '';
    setTrail((t) => ((t[t.length - 1] ?? props.path) === go.path ? [...t] : [...t, go.path]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go?.n]);
  useEffect(() => {
    let stale = false;
    if (meta) api.read(path).then((text) => stale || setDoc({ path, text }), () => undefined);
    return () => void (stale = true);
    // Read again whenever the file changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, meta?.mtime]);
  const html = useMemo(() => (meta && doc?.path === path ? renderArticlePage(meta, doc.text, props.ctx, { player: false, mentions: [] }).html : ''), [meta, doc, path, props.ctx]);
  useEffect(() => {
    const el = body.current;
    if (!el || !html) return;
    initInteractive(el);
    if (shown.current === path) return;
    shown.current = path;
    const hit = find.current ? blockWith(el, find.current) : null;
    find.current = null;
    if (hit) {
      revealSection(hit);
      hit.scrollIntoView({ block: 'center' });
      hit.classList.add('tb-found');
    } else el.scrollTop = scrolls.current.get(path) ?? 0;
  }, [html, path, trail]);

  const onClick = (e: MouseEvent) => {
    const el = e.target as HTMLElement;
    const box = el.closest<HTMLInputElement>('input.task-check');
    if (box) {
      e.preventDefault();
      const n = Number(box.dataset.task);
      void editNote(path, (raw) => toggleTask(raw, n)).catch((err) => props.onError(`Could not save: ${(err as Error).message}`));
      return;
    }
    // A picture goes on the players' screen.
    if (props.onPicture && el instanceof HTMLImageElement && !el.closest('.wa-map, a[href]')) {
      const file = new URL(el.src, window.location.href).searchParams.get('path');
      if (file) return props.onPicture(file, meta?.title && el.classList.contains('wa-portrait') ? meta.title : file.split('/').pop()!.replace(/\.\w+$/, ''));
    }
    const a = el.closest<HTMLAnchorElement>('a[href]');
    const href = a?.getAttribute('href') ?? '';
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (href.startsWith('#/note/')) {
      e.preventDefault();
      leave();
      setTrail((t) => [...t, decodeURIComponent(href.slice(7).split('#')[0])]);
    } else if (a.dataset.toc) {
      e.preventDefault();
      const target = body.current?.querySelector(`#${CSS.escape(a.dataset.toc)}`) ?? null;
      revealSection(target);
      target?.scrollIntoView({ block: 'start' });
    }
  };

  return (
    <>
      {props.head({ note: meta, path, back: trail.length ? () => setTrail((t) => t.slice(0, -1)) : undefined })}
      {meta ? (
        <div className={`tb-panel-body tb-note mode-split${props.onPicture ? ' to-screen' : ''}`} ref={body} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <div className="tb-panel-body"><p className="muted">This note was moved or deleted.</p></div>
      )}
    </>
  );
}
