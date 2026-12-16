import { newHref, noteHref } from '../api';
import type { NoteMeta, VaultIndex } from '../../shared/types';
import { folderState, rulesFrom, type Override } from '../../shared/visibility';

export function LinksPanel({ index, meta, onVisibility }: { index: VaultIndex | null; meta: NoteMeta | null; onVisibility: (path: string, state: Override | null) => void }) {
  if (!index || !meta) return <aside className="links-panel" />;

  const byPath = new Map(index.notes.map((n) => [n.path, n]));
  const titleCounts = new Map<string, number>();
  for (const n of index.notes) titleCounts.set(n.title, (titleCounts.get(n.title) ?? 0) + 1);
  // Several notes share a title (e.g. "0. Prep" in every session folder): show their folder too.
  const label = (n: NoteMeta) => {
    if ((titleCounts.get(n.title) ?? 0) < 2) return n.title;
    const folder = n.path.split('/').slice(-2, -1)[0];
    return folder ? `${n.title} · ${folder}` : n.title;
  };
  const backlinks = index.notes.filter((n) => n.links.includes(meta.path)).sort((a, b) => a.title.localeCompare(b.title));
  const outgoing = meta.links.map((p) => byPath.get(p)).filter((n): n is NoteMeta => !!n);
  const allRedLinks = [...new Set(index.notes.flatMap((n) => n.unresolved))].sort((a, b) => a.localeCompare(b));

  const rules = rulesFrom(index.visibility);
  const own = rules.overrides[meta.path.toLowerCase()];
  const folder = meta.path.includes('/') ? folderState(meta.path.slice(0, meta.path.lastIndexOf('/')), rules) : null;
  const folderWhy = folder && folder.from && folder.from !== 'config' && folder.state !== 'default' ? ` because the folder “${meta.path.slice(0, folder.from.length)}” is ${folder.state}` : '';
  const visibility = meta.gm
    ? { cls: 'gm', text: 'GM only (gm: true). Never published.' }
    : meta.drawing
      ? { cls: 'gm', text: 'Drawing. Never published.' }
      : meta.publish
        ? { cls: 'public', text: own ? 'Shown to players (eye toggle).' : `Published to the player site${folderWhy}.` }
        : { cls: 'private', text: own ? 'Hidden from players (eye toggle).' : folderWhy ? `Hidden from players${folderWhy}.` : 'Private. Add publish: true, or use the eye toggle, to share it.' };

  return (
    <aside className="links-panel" aria-label="Links">
      <section>
        <h2>Visibility</h2>
        <p className={`visibility ${visibility.cls}`}>{visibility.text}</p>
        {!meta.gm && !meta.drawing && (
          <div className="visibility-actions">
            <button onClick={() => onVisibility(meta.path, meta.publish ? 'hidden' : 'shown')}>{meta.publish ? 'Hide from players' : 'Show to players'}</button>
            {own && <button className="link-button" onClick={() => onVisibility(meta.path, null)} title="Remove this note's own toggle and follow its folder and frontmatter again">Reset</button>}
          </div>
        )}
      </section>

      <section>
        <h2>Backlinks <span className="count">{backlinks.length}</span></h2>
        {backlinks.length ? (
          <ul>{backlinks.map((n) => <li key={n.path}><a href={noteHref(n.path)}>{label(n)}</a></li>)}</ul>
        ) : (
          <p className="muted">Nothing links here yet.</p>
        )}
      </section>

      <section>
        <h2>Links out <span className="count">{outgoing.length}</span></h2>
        {outgoing.length ? (
          <ul>{outgoing.map((n) => <li key={n.path}><a href={noteHref(n.path)}>{label(n)}</a></li>)}</ul>
        ) : (
          <p className="muted">No links to other articles.</p>
        )}
      </section>

      {meta.unresolved.length > 0 && (
        <section>
          <h2>Missing in this article</h2>
          <ul>{meta.unresolved.map((t) => <li key={t}><a className="missing" href={newHref(t)}>{t}</a></li>)}</ul>
        </section>
      )}

      {allRedLinks.length > 0 && (
        <section>
          <h2>Articles to write <span className="count">{allRedLinks.length}</span></h2>
          <p className="muted small">Linked somewhere in the world, but not written yet.</p>
          <ul>{allRedLinks.map((t) => <li key={t}><a className="missing" href={newHref(t)}>{t}</a></li>)}</ul>
        </section>
      )}
    </aside>
  );
}
