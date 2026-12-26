import { useMemo } from 'react';
import { noteHref } from '../api';
import { isHandout } from '../../shared/handout';
import { categoryOf, isArchived, type NoteMeta } from '../../shared/types';
import { forget, known, putOnScreen, screen, setKnown, type Known } from '../players';
import { useShared } from '../table';
import type { TableProps } from './tableParts';

const file = (p: string) => p.split('/').pop()!.replace(/\.\w+$/, '');

/** Shows a note to the players: on their screen, or for good. */
export function ShowButtons({ note, onError, onChanged }: { note: NoteMeta; onError: (m: string) => void; onChanged: () => Promise<void> | void }) {
  const { show } = useShared(screen);
  const on = show?.kind === 'note' && show.path === note.path;
  const seen = note.publish && !note.gm;
  const reveal = () => void setKnown(note, !seen).then(onChanged).catch((e: Error) => onError(`Could not change what players see of ${note.title}: ${e.message}`));
  return (
    <span className="pp-buttons">
      <button type="button" className={on ? 'on' : ''} aria-pressed={on} title={on ? 'Take it off the players’ screen' : 'Put it on the players’ screen'} onClick={() => putOnScreen(on ? null : { kind: 'note', path: note.path })}>{on ? 'On screen' : 'Show'}</button>
      <button type="button" className={seen ? 'on' : ''} aria-pressed={seen} title={seen ? 'Players can read this article. Click to hide it again.' : 'Let players read this article: in Player view now, and on their site when you next publish'} onClick={reveal}>{seen ? 'Revealed' : 'Reveal'}</button>
    </span>
  );
}

/** What players are looking at, what this session could show them, and what they have learned so far. */
export function PlayersPanel(props: TableProps & { parts: NoteMeta[]; sessionName: (key: string | null) => string; onOpenScreen: () => void }) {
  const { show } = useShared(screen);
  const { list } = useShared(known);
  const byPath = useMemo(() => new Map(props.notes.map((n) => [n.path, n])), [props.notes]);
  const here = useMemo(() => {
    const own = new Set(props.parts.map((n) => n.path));
    const linked = [...new Set(props.parts.flatMap((n) => n.links))].filter((p) => !own.has(p)).flatMap((p) => byPath.get(p) ?? []);
    const first = (n: NoteMeta) => (isHandout(n.type) ? 0 : n.map ? 1 : n.publish && !n.gm ? 3 : 2);
    return linked.filter((n) => !n.drawing && n.type !== 'session' && !isArchived(n.path)).sort((a, b) => first(a) - first(b) || a.title.localeCompare(b.title));
  }, [props.parts, byPath]);
  const title = (k: Known) => (k.what === 'note' ? byPath.get(k.path)?.title ?? file(k.path) : k.what === 'pin' ? `${k.name} on ${byPath.get(k.path)?.title ?? file(k.path)}` : k.name ?? file(k.path));
  const sessions = [...new Set(list.map((k) => k.session))];
  const now = show && (show.kind === 'note' ? byPath.get(show.path)?.title ?? file(show.path) : file(show.file));
  return (
    <div className="pp">
      <div className="pp-now">
        <span>On their screen: <strong>{now ?? 'nothing'}</strong></span>
        {show && <button type="button" onClick={() => putOnScreen(null)}>Clear</button>}
        <button type="button" onClick={props.onOpenScreen} title="A window with nothing else on it, to drag to a TV or share in a call">Open their screen</button>
      </div>
      {here.length > 0 ? (
        <section>
          <h3>In this session</h3>
          <ul>{here.map((n) => <li key={n.path}><a href={noteHref(n.path)}>{n.title}</a> <small>{categoryOf(n).kind}</small><ShowButtons note={n} onError={props.onError} onChanged={props.onUploaded} /></li>)}</ul>
        </section>
      ) : (
        <p className="muted">Notes linked in this session’s prep are listed here, ready to show. Clicking a picture in the prep puts it on their screen too.</p>
      )}
      <section>
        <h3>What they’ve learned at the table</h3>
        {!list.length && <p className="muted">Everything you show or reveal is kept here, by session.</p>}
        {sessions.map((s) => (
          <div key={s ?? ''}>
            <h4>{props.sessionName(s)}</h4>
            <ul>
              {list.filter((k) => k.session === s).map((k) => (
                <li key={k.id}>
                  {k.what === 'picture' ? <button type="button" className="link-button" title="Put it on their screen again" onClick={() => putOnScreen({ kind: 'picture', file: k.path }, k.name)}>{title(k)}</button> : <a href={noteHref(k.path)}>{title(k)}</a>}
                  <small>{k.how === 'seen' ? 'seen on screen' : 'revealed'}</small>
                  <span className="pp-buttons"><button type="button" className="quiet" title="Take it off this list. This doesn’t hide it from players." onClick={() => forget(k.id)}>Remove</button></span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
