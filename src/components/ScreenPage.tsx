import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { isHandout } from '../../shared/handout';
import { initInteractive } from '../../shared/interactive';
import { renderArticlePage, type PageContext } from '../../shared/layout';
import type { NoteMeta } from '../../shared/types';
import { putOnScreen, screen } from '../players';
import { useShared } from '../table';
import { HandoutShow } from './Handout';

/**
 * The players' screen: a window for a TV or a shared screen, with only what was sent to it. Drawn
 * from the player's side of everything (`ctx` is theirs), and nothing on it leads into the app.
 */
export function ScreenPage({ notes, ctx }: { notes: NoteMeta[]; ctx: PageContext | null }) {
  const { show } = useShared(screen);
  const note = show?.kind === 'note' ? notes.find((n) => n.path === show.path) ?? null : null;
  const [map, setMap] = useState<{ path: string; html: string } | null>(null);
  const [idle, setIdle] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.title = 'Players’ screen';
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), 2500);
    };
    const onKey = (e: KeyboardEvent) => e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && fill();
    wake();
    window.addEventListener('pointermove', wake);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  const isMap = !!note?.map;
  useEffect(() => {
    if (!note || !isMap || !ctx) return;
    let live = true;
    void api.read(note.path).then((raw) => {
      if (!live) return;
      const page = document.createElement('template');
      page.innerHTML = renderArticlePage(note, raw, ctx, { player: true, mentions: [] }).html;
      const fig = page.content.querySelector('.wa-map');
      // Only the map: no list of places, and nothing to follow.
      fig?.removeAttribute('data-scale');
      fig?.querySelectorAll('.wa-map-legend').forEach((x) => x.remove());
      fig?.querySelectorAll('a[href]').forEach((x) => x.removeAttribute('href'));
      setMap({ path: note.path, html: fig?.outerHTML ?? '' });
    }, () => undefined);
    return () => void (live = false);
  }, [note, isMap, ctx]);
  useEffect(() => {
    const el = box.current;
    const img = el?.querySelector<HTMLImageElement>('.wa-map-canvas img');
    if (!el || !img) return;
    // The whole map fits the screen, however tall it is.
    const fit = () => {
      if (img.naturalWidth) img.parentElement!.style.width = `${Math.min(el.clientWidth, (el.clientHeight * img.naturalWidth) / img.naturalHeight)}px`;
    };
    const start = () => (fit(), initInteractive(el));
    if (img.complete) start();
    else img.addEventListener('load', start, { once: true });
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [map]);

  if (note && ctx && isHandout(note.type)) return <HandoutShow key={note.path} path={note.path} meta={note} ctx={ctx} onClose={() => putOnScreen(null)} />;
  const picture = show?.kind === 'picture' ? api.fileUrl(show.file) : note && !isMap ? ctx?.fileUrl(note.image ?? note.banner) ?? null : null;
  const about = note && note.publish && !note.gm ? note.summary : null;
  return (
    <div className={`ps${idle ? ' idle' : ''}`} onDoubleClick={fill}>
      {isMap && map?.path === note!.path && map.html ? (
        <div key={note!.path} className="ps-map wa" ref={box} dangerouslySetInnerHTML={{ __html: map.html }} />
      ) : picture || (note && !isMap) ? (
        <figure key={note?.path ?? picture} className="ps-card">
          {picture && <img src={picture} alt="" />}
          {note && <figcaption><strong>{note.title}</strong>{about && <span>{about}</span>}</figcaption>}
        </figure>
      ) : (
        <div className="ps-empty wa"><h1>{ctx?.worldTitle}</h1></div>
      )}
      <button type="button" className="ps-fill" onClick={fill}>Fill the screen (F)</button>
    </div>
  );
}

const fill = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => undefined));
