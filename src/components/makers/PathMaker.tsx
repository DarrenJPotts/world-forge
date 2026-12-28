import { useContext, useMemo, useRef, useState } from 'react';
import { noteHref } from '../../api';
import { partyOf } from '../../../shared/campaign';
import { addTier, fresh, gmParts, newId, pathGaps, readWalks, setWalk, TIERS, type Part, type PartOf, type Tier } from '../../../shared/makers';
import { splitFrontmatter, type Frontmatter } from '../../../shared/markdown';
import { createResolver, linkFor } from '../../../shared/resolver';
import { isArchived, type NoteMeta } from '../../../shared/types';
import { editNote, type TableProps } from '../tableParts';
import { AbilityList, Area, changePart, Detail, Line, Names, TextSection } from './fields';
import type { Making } from './useMaker';
import { noteGroups } from '../../../shared/groups';
import { Options } from '../Options';

export function PathForm(props: TableProps & { path: string; making: Making; data: Frontmatter }) {
  const { making, data } = props;
  const { parts, edit } = making;
  const gm = gmParts(parts);
  const roles = parts.find((p): p is PartOf<'roles'> => p.kind === 'roles');
  const intro = parts.find((p): p is PartOf<'text'> => p.kind === 'text' && p.head === null);
  const gaps = pathGaps(parts);
  const missing = TIERS.filter((t) => !parts.some((p) => p.kind === 'abilities' && p.tier === t.id));
  const setRoles = (value: string) => edit((ps) => (roles ? ps.map((p) => (p.id === roles.id ? fresh(roles, { value }) : p)) : [{ id: newId(), kind: 'roles', value } as Part, ...ps]));
  const setIntro = (text: string) =>
    edit((ps) => {
      if (intro) return ps.map((p) => (p.id === intro.id ? fresh(intro, { text }) : p));
      const at = ps[0]?.kind === 'roles' ? 1 : 0;
      return [...ps.slice(0, at), { id: newId(), kind: 'text', head: null, text } as Part, ...ps.slice(at)];
    });
  return (
    <>
      <div className="mk-details">
        <Line label="What it’s good at" value={roles?.value ?? ''} onChange={setRoles} placeholder="Protection, Control" />
        <Detail name="summary" label="Summary" long type="heroic-path" data={data} onSet={making.setField} placeholder="One sentence, shown on its card" />
      </div>
      <Area label="What this path is" rows={3} value={intro?.text ?? ''} onChange={setIntro} placeholder="Who takes it up, and what they are like in a fight" />
      {gaps.length > 0 && <ul className="mk-gaps">{gaps.map((g) => <li key={g}>{g}</li>)}</ul>}
      <div className="mk-tiers">
        {parts.map((p) => {
          if (p.kind === 'abilities' && p.tier)
            return (
              <section key={p.id} className={`mk-tier tier-${p.tier}`}>
                <h2>{TIERS.find((t) => t.id === p.tier)!.name}</h2>
                <AbilityList part={p} edit={edit} kinds add={p.tier === 'passive' ? 'Passive' : 'Ability'} />
              </section>
            );
          return p.kind === 'text' && p.head !== null ? <TextSection key={p.id} part={p} edit={edit} gm={gm.has(p.id)} /> : null;
        })}
      </div>
      <div className="mk-adds">
        {missing.map((t) => <button key={t.id} type="button" onClick={() => edit((ps) => addTier(ps, t.id))}>+ {t.name}</button>)}
        <button type="button" onClick={() => edit((ps) => [...ps, { id: newId(), kind: 'text', head: '## Notes', text: '' }])}>+ Section</button>
      </div>
      <Followers {...props} />
    </>
  );
}

/** Who follows the path, and which tiers they have. Written in the characters' own notes. */
function Followers({ path, notes, files, onError }: TableProps & { path: string }) {
  const all = useContext(Names);
  const [added, setAdded] = useState<string[]>([]);
  const people = useMemo(() => {
    const party = partyOf(notes);
    const on = notes.filter((n) => n.walks?.some((w) => w.path === path) || added.includes(n.path));
    return [...new Map([...party, ...on].map((n) => [n.path, n])).values()];
  }, [notes, path, added]);
  const others = all.filter((n) => n.type === 'character' && !isArchived(n.path) && !people.includes(n)).sort((a, b) => a.title.localeCompare(b.title));
  // Ticks not in the index yet, and one save at a time: two quick ticks both count.
  const [ticks, setTicks] = useState<Record<string, { on: boolean; mtime: number }>>({});
  const queue = useRef(Promise.resolve());
  const key = (n: NoteMeta, t: Tier) => `${t}:${n.path}`;
  const has = (n: NoteMeta, t: Tier) => {
    const tick = ticks[key(n, t)];
    return tick && tick.mtime === n.mtime ? tick.on : !!n.walks?.some((w) => w.path === path && w.tiers.includes(t));
  };
  const set = (n: NoteMeta, tier: Tier, on: boolean) => {
    setTicks((t) => ({ ...t, [key(n, tier)]: { on, mtime: n.mtime } }));
    queue.current = queue.current.then(async () => {
      try {
        const resolver = createResolver(notes, files);
        const same = (t: string) => resolver.note(t) === path;
        await editNote(n.path, (raw) => {
          const now = readWalks(splitFrontmatter(raw).data).find((w) => same(w.target))?.tiers ?? [];
          const next = TIERS.map((t) => t.id).filter((t) => (t === tier ? on : now.includes(t)));
          return setWalk(raw, linkFor(path, notes), next.length ? next : null, same);
        });
      } catch (e) {
        setTicks(({ [key(n, tier)]: _gone, ...rest }) => rest);
        onError(`Could not save it in ${n.title}: ${(e as Error).message}`);
      }
    });
  };
  return (
    <section className="mk-section mk-followers">
      <h2>Who follows it</h2>
      <p className="muted small">Tick what each character has. It’s written in their own note, and shows on their page.</p>
      {people.length > 0 && (
        <table>
          <thead><tr><th scope="col">Character</th>{TIERS.map((t) => <th key={t.id} scope="col">{t.id === 'passive' ? 'Dedicated' : t.name}</th>)}</tr></thead>
          <tbody>
            {people.map((n) => {
              return (
                <tr key={n.path}>
                  <th scope="row"><a href={noteHref(n.path)}>{n.title}</a></th>
                  {TIERS.map((t) => <td key={t.id}><input type="checkbox" checked={has(n, t.id)} aria-label={`${n.title}: ${t.name}`} onChange={(e) => set(n, t.id, e.target.checked)} /></td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {others.length > 0 && (
        <select value="" aria-label="Add a character" onChange={(e) => setAdded((a) => [...a, e.target.value])}>
          <option value="">+ Someone else…</option>
          <Options groups={noteGroups(others)} of={(n) => ({ value: n.path, name: n.title })} />
        </select>
      )}
    </section>
  );
}

/** Every path side by side: what each tier gives, and what it costs. */
export function PathTable({ paths, open }: { paths: NoteMeta[]; open: (n: NoteMeta) => string }) {
  return (
    <div className="mk-compare">
      <table>
        <thead><tr><th scope="col">Path</th>{TIERS.map((t) => <th key={t.id} scope="col">{t.name}</th>)}</tr></thead>
        <tbody>
          {paths.map((n) => (
            <tr key={n.path}>
              <th scope="row"><a href={open(n)}>{n.title}</a><small>{n.heroicPath!.roles.join(', ')}</small></th>
              {TIERS.map((t) => (
                <td key={t.id}><AbilityNames path={n} tier={t.id} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AbilityNames({ path, tier }: { path: NoteMeta; tier: Tier }) {
  const list = path.heroicPath!.tiers.filter((t) => t.id === tier).flatMap((t) => t.abilities);
  return (
    <ul>
      {list.map((a, i) => <li key={i} className={a.passive ? 'passive' : ''}>{a.name}{a.wp !== null && <b title={`${a.wp} willpower`}>{a.wp} WP</b>}</li>)}
      {!list.length && <li className="none">Nothing yet</li>}
    </ul>
  );
}
