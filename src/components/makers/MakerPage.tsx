import { useMemo, useRef, useState, type FormEvent } from 'react';
import { api, makeHref, noteHref } from '../../api';
import { parseFoe, partyOf, questsByState } from '../../../shared/campaign';
import { setFrontmatterField } from '../../../shared/frontmatter';
import { HANDOUT_STYLES, newHandout } from '../../../shared/handout';
import { defaultFolder, renderArticlePage } from '../../../shared/layout';
import { LORE_TYPES, loreKind, type LoreKind } from '../../../shared/lore';
import { NEW_NOTE, TIERS, type Maker } from '../../../shared/makers';
import { splitFrontmatter } from '../../../shared/markdown';
import { BUILTIN_TEMPLATES, safeFileName } from '../../../shared/templates';
import { isArchived, typeSingular, type NoteMeta } from '../../../shared/types';
import { PagePane } from '../Preview';
import { editNote, type TableProps } from '../tableParts';
import { Names } from './fields';
import { CreatureForm, CreatureTable, numbersLine } from './CreatureMaker';
import { EncounterForm } from './EncounterMaker';
import { HandoutCard, HandoutForm, StylePicker } from './HandoutMaker';
import { ItemCard, ItemForm, ItemThumb } from './ItemMaker';
import { LoreCard, LoreForm } from './LoreMaker';
import { NamePicker } from './NamePicker';
import { AbilityNames, PathForm, PathTable } from './PathMaker';
import { QuestForm } from './QuestMaker';
import { TableForm } from './TableMaker';
import { useMaker } from './useMaker';

const LORE = Object.keys(LORE_TYPES);
const isLore = (m: Maker): m is LoreKind => LORE.includes(m);

export const MAKER_NAMES: Record<Maker, { one: string; many: string; blurb: string; folder: string; type: string }> = {
  person: { one: 'Person', many: 'People', blurb: 'What they want, what they hide, how they talk and who they know.', folder: 'Characters', type: 'character' },
  place: { one: 'Place', many: 'Places', blurb: 'Who rules, what they trade, what’s wrong there, and what people say.', folder: 'Locations', type: 'settlement' },
  culture: { one: 'Culture', many: 'Cultures', blurb: 'Peoples and their customs, and the names their children get.', folder: 'Cultures', type: 'culture' },
  religion: { one: 'Religion', many: 'Religions', blurb: 'Faiths and gods, and who follows them.', folder: 'Religions', type: 'religion' },
  species: { one: 'Species', many: 'Species', blurb: 'Who shares the world, and where they are found.', folder: 'Species', type: 'species' },
  language: { one: 'Language', many: 'Languages', blurb: 'Who speaks it, and a list of words that new place names are made from.', folder: 'Languages', type: 'language' },
  table: { one: 'Table', many: 'Tables', blurb: 'Rumours, loot and anything else to roll for.', folder: 'Tables', type: 'table' },
  path: { one: 'Heroic path', many: 'Heroic paths', blurb: 'What each path teaches at each tier, and who follows it.', folder: 'Heroic Paths', type: 'heroic-path' },
  item: { one: 'Item', many: 'Items', blurb: 'Relics, weapons and curiosities: their powers, what they cost, and a card to hand over.', folder: 'Items', type: 'item' },
  quest: { one: 'Quest', many: 'Quest builder', blurb: 'A quest as scenes, and what leads to what.', folder: 'Quests', type: 'quest' },
  creature: { one: 'Creature', many: 'Monsters', blurb: 'Creatures and their numbers, traits and attacks, ready for a fight.', folder: 'Bestiary', type: 'creature' },
  encounter: { one: 'Encounter', many: 'Encounters', blurb: 'Fights prepared ahead: who is there, who comes later, what is at stake, and roughly how hard it will be.', folder: 'Encounters', type: 'encounter' },
  handout: { one: 'Handout', many: 'Handouts', blurb: 'Letters, book pages, wanted posters and other things to hand over, drawn as the thing itself.', folder: 'Handouts', type: 'handout' },
};

type Props = TableProps & { maker: Maker; path?: string; onPresent: (path: string) => void; onExport: (note: NoteMeta) => void; onRename: (path: string) => void; onDuplicate: (path: string) => void; onNotice: (text: string) => void };

export function MakerPage(props: Props) {
  return <Names.Provider value={props.notes}>{props.path ? <Open {...props} path={props.path} /> : <Library {...props} />}</Names.Provider>;
}

// ---------------------------------------------------------------------------
// One note, open in its maker
// ---------------------------------------------------------------------------

function Open(props: Props & { path: string }) {
  const { maker, path, notes, ctx } = props;
  const making = useMaker(path, maker, props.onError, () => void props.onUploaded());
  const meta = notes.find((n) => n.path === path) ?? null;
  const [side, setSide] = useState<'page' | 'card'>('page');
  const [show, setShow] = useState<'form' | 'page'>('form');
  const { raw } = making;
  const view = useRef<HTMLDivElement>(null);
  const data = useMemo(() => splitFrontmatter(raw ?? '').data, [raw]);
  const html = useMemo(() => (meta && raw !== null ? renderArticlePage(meta, raw, ctx, { player: false, mentions: [] }).html : ''), [meta, raw, ctx]);
  const title = meta?.title ?? path.split('/').pop()!.replace(/\.md$/i, '');
  if (raw === null) return <div className="empty">Loading…</div>;
  const form = { ...props, making, data };
  const shown = typeof data.publish === 'boolean' ? data.publish : !!meta?.publish;
  return (
    <div className={`tb-page mk-open show-${show}`}>
      <header className="tb-head">
        <h1>{title}</h1>
        <button type="button" onClick={() => props.onRename(path)}>Rename</button>
        <button type="button" onClick={() => props.onDuplicate(path)}>Duplicate</button>
        <a className="button" href={noteHref(path)}>Open the note</a>
        <label className="mk-check" title="Whether players see it, on their site and in Player view">
          <input type="checkbox" checked={shown} onChange={(e) => making.setField('publish', e.target.checked)} /> {shown && maker === 'quest' && making.parts.some((p) => p.kind === 'scene') ? 'Players can see it, scenes too' : 'Players can see it'}
        </label>
        <span className="muted small" role="status">{making.dirty ? 'Saving…' : 'Saved'}</span>
        {making.undo && <span className="mk-undo" role="status">{making.undo.what} <button type="button" className="tb-link" onClick={making.undo.run}>Undo</button></span>}
        <button type="button" className="mk-switch" onClick={() => setShow(show === 'form' ? 'page' : 'form')}>{show === 'form' ? 'See the page' : 'Back to the form'}</button>
      </header>
      <div className="mk-split">
        <div className="mk-form">
          {maker === 'path' && <PathForm {...form} />}
          {maker === 'item' && <ItemForm {...form} />}
          {maker === 'quest' && <QuestForm {...form} title={title} />}
          {maker === 'creature' && <CreatureForm {...form} title={title} />}
          {maker === 'encounter' && <EncounterForm {...form} title={title} />}
          {maker === 'table' && <TableForm {...form} />}
          {isLore(maker) && <LoreForm {...form} kind={maker} />}
          {maker === 'handout' && meta && <HandoutForm {...form} meta={meta} view={view} />}
        </div>
        <div className="mk-view" ref={view}>
          {maker === 'item' && (
            <div className="segmented" role="group" aria-label="Show it as">
              <button type="button" className={side === 'page' ? 'active' : ''} onClick={() => setSide('page')}>Page</button>
              <button type="button" className={side === 'card' ? 'active' : ''} onClick={() => setSide('card')}>Card</button>
            </div>
          )}
          {maker === 'item' && side === 'card' ? <ItemCard title={title} raw={raw} ctx={ctx} /> : <PagePane html={html} />}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// All of them
// ---------------------------------------------------------------------------

const folderOf = (n: NoteMeta) => n.path.split('/').slice(0, -1).pop() ?? '';

function Library(props: Props) {
  const { maker, notes, ctx } = props;
  const about = MAKER_NAMES[maker];
  const [compare, setCompare] = useState(false);
  const [old, setOld] = useState(false);
  // People and other things with a Ferocity fight like creatures do; the party doesn't.
  const party = useMemo(() => new Set(partyOf(notes)), [notes]);
  const mine = useMemo(() => notes.filter((n) => !n.drawing && (maker === 'path' ? n.heroicPath : isLore(maker) ? loreKind(n.type) === maker : n.type === maker || (maker === 'creature' && n.combat?.ferocity !== undefined && !!n.type && n.type !== 'session' && !party.has(n)))).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true })), [notes, maker, party]);
  // Folders like Old and Archive are put away, but one press away.
  const away = (n: NoteMeta) => isArchived(n.path) || /(^|\/)old\//i.test(n.path);
  const live = mine.filter((n) => old || !away(n));
  const hidden = mine.filter(away).length;
  const open = (n: NoteMeta) => makeHref(maker, n.path);
  const groups: [string, NoteMeta[]][] =
    maker === 'quest'
      ? questsByState(live).filter((g) => g.quests.length).map((g) => [g.name, g.quests])
      : maker === 'creature'
        ? ([['Creatures', live.filter((n) => n.type === 'creature')], ['Others who fight', live.filter((n) => n.type !== 'creature')]] as [string, NoteMeta[]][]).filter(([, l]) => l.length)
        : [...live.reduce((m, n) => m.set(folderOf(n), [...(m.get(folderOf(n)) ?? []), n]), new Map<string, NoteMeta[]>())];

  return (
    <div className="tb-page mk-library">
      <header className="tb-head">
        <h1>{about.many}</h1>
        {(maker === 'path' || maker === 'creature') && live.length > 1 && (
          <div className="segmented" role="group" aria-label="Show as">
            <button type="button" className={compare ? '' : 'active'} onClick={() => setCompare(false)}>Cards</button>
            <button type="button" className={compare ? 'active' : ''} onClick={() => setCompare(true)}>Compare</button>
          </div>
        )}
        {maker === 'quest' && <a className="button" href="#/quests">Quest board</a>}
        {maker === 'encounter' && <a className="button" href="#/fight">Fights</a>}
      </header>
      <p className="muted">{about.blurb}</p>
      <Start {...props} mine={mine} />
      {compare && maker === 'path' ? (
        <PathTable paths={live} open={open} />
      ) : compare && maker === 'creature' ? (
        <CreatureTable creatures={live} open={open} />
      ) : (
        groups.map(([name, list]) => (
          <section key={name} className="mk-shelf">
            {(groups.length > 1 || maker === 'quest') && name && <h2>{name.replace(/^\d+\s*[-.)]\s*/, '')}</h2>}
            <ul className={`mk-cards ${maker}${isLore(maker) ? ' lore' : ''}`}>
              {list.map((n) => (
                <li key={n.path}>
                  {maker === 'path' && (
                    <>
                      <a href={open(n)}>{n.title}</a>
                      {n.heroicPath!.roles.length > 0 && <small>{n.heroicPath!.roles.join(', ')}</small>}
                      <div className="mk-rungs">{TIERS.map((t) => <AbilityNames key={t.id} path={n} tier={t.id} />)}</div>
                    </>
                  )}
                  {maker === 'item' && (
                    <>
                      <ItemThumb url={n.image ? ctx.fileUrl(n.image) : null} />
                      <div>
                        <a href={open(n)}>{n.title}</a>
                        <small>{[n.item?.kind, n.item?.rarity].filter(Boolean).join(' · ') || 'No kind or rarity yet'}</small>
                        {n.summary && <p>{n.summary}</p>}
                        <small>{n.item?.owner ? `Held by ${n.item.owner}` : 'No owner'}</small>
                      </div>
                    </>
                  )}
                  {maker === 'handout' && <HandoutCard note={n} href={open(n)} ctx={ctx} />}
                  {isLore(maker) && <LoreCard note={n} notes={notes} href={open(n)} ctx={ctx} />}
                  {maker === 'table' && (
                    <>
                      <a href={open(n)}>{n.title}</a>
                      {n.summary && <p>{n.summary}</p>}
                    </>
                  )}
                  {maker === 'creature' && (
                    <>
                      <a href={open(n)}>{n.title}</a>
                      <small>{numbersLine(n)}</small>
                      {n.summary && <p>{n.summary}</p>}
                    </>
                  )}
                  {maker === 'encounter' && (
                    <>
                      <a href={open(n)}>{n.title}</a>
                      {(n.plan?.objective || n.summary) && <p>{n.plan?.objective || n.summary}</p>}
                      <small>{n.foes?.length ? n.foes.map((f) => { const x = parseFoe(f); return x.count > 1 ? `${x.count} × ${x.name}` : x.name; }).join(', ') : 'Nobody in it yet'}</small>
                    </>
                  )}
                  {maker === 'quest' && (
                    <>
                      <a href={open(n)}>{n.title}</a>
                      {(n.summary ?? n.excerpt) && <p>{n.summary ?? n.excerpt}</p>}
                      {n.quest!.total > 0 && <small>{n.quest!.done} of {n.quest!.total} done{n.quest!.next ? `. Next: ${n.quest!.next}` : ''}</small>}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {hidden > 0 && <button type="button" className="quiet" onClick={() => setOld(!old)}>{old ? 'Hide' : 'Show'} {hidden} in old and archived folders</button>}
    </div>
  );
}

/** Makes a new one, or opens a note already written as one. */
function Start({ maker, notes, ctx, mine, onError, onUploaded }: Props & { mine: NoteMeta[] }) {
  const about = MAKER_NAMES[maker];
  const [name, setName] = useState('');
  const [style, setStyle] = useState(HANDOUT_STYLES[0].id);
  const [type, setType] = useState(about.type);
  const [naming, setNaming] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  const [error, setError] = useState('');
  const folders = useMemo(() => [...new Set(notes.map((n) => n.path.split('/').slice(0, -1).join('/')).filter(Boolean))].sort(), [notes]);
  // Where most of them are already kept.
  const usual = useMemo(() => {
    const tops = mine.filter((n) => n.path.includes('/') && !isArchived(n.path)).map((n) => n.path.slice(0, n.path.indexOf('/')));
    return tops.length && maker === 'path' ? tops[0] : defaultFolder(type, about.folder, notes);
  }, [mine, maker, notes, about, type]);
  const make = async (e: FormEvent) => {
    e.preventDefault();
    const file = safeFileName(name);
    if (!file) return setError('Give it a name first.');
    const where = (folder ?? usual).replace(/\\/g, '/').split('/').map(safeFileName).filter(Boolean).join('/');
    const path = `${where ? `${where}/` : ''}${file}.md`;
    try {
      await api.create(path, maker === 'handout' ? newHandout(style) : isLore(maker) ? BUILTIN_TEMPLATES.find((t) => t.id === type)!.content : NEW_NOTE[maker]);
      await onUploaded();
      window.location.hash = makeHref(maker, path);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  // Notes that could be one but don't say so.
  const others = useMemo(() => (maker === 'path' || maker === 'handout' ? [] : notes.filter((n) => !n.type && !n.drawing && !isArchived(n.path)).sort((a, b) => a.title.localeCompare(b.title))), [notes, maker]);
  const adopt = async (title: string) => {
    const n = others.find((x) => x.path === title);
    if (!n) return;
    try {
      await editNote(n.path, (raw) => setFrontmatterField(raw, 'type', about.type));
      await onUploaded();
      window.location.hash = makeHref(maker, n.path);
    } catch (err) {
      onError(`Could not open it: ${(err as Error).message}`);
    }
  };
  return (
    <form className="mk-start" onSubmit={make}>
      {maker === 'handout' && <StylePicker value={style} onChange={setStyle} ctx={ctx} />}
      {isLore(maker) && LORE_TYPES[maker].length > 1 && (
        <label className="mk-line short"><span>Kind</span><select value={type} onChange={(e) => setType(e.target.value)}>{LORE_TYPES[maker].map((t) => <option key={t} value={t}>{typeSingular(t)}</option>)}</select></label>
      )}
      <label className="mk-line wide"><span>New {about.one.toLowerCase()}</span><input value={name} onChange={(e) => (setName(e.target.value), setError(''))} placeholder="Name" /></label>
      <label className="mk-line"><span>Folder</span><input value={folder ?? usual} list="mk-folders" onChange={(e) => setFolder(e.target.value)} /></label>
      <datalist id="mk-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
      <button type="submit" className="primary">Make it</button>
      {(maker === 'person' || maker === 'place') && <button type="button" aria-expanded={naming} onClick={() => setNaming(!naming)}>{naming ? 'Hide names' : 'Suggest names'}</button>}
      {others.length > 0 && (
        <label className="mk-line" title={`The note is marked type: ${about.type}; nothing else in it changes`}>
          <span>Or use a note you have</span>
          <select value="" onChange={(e) => void adopt(e.target.value)}>
            <option value="">Choose a note…</option>
            {others.map((n) => <option key={n.path} value={n.path}>{n.title}</option>)}
          </select>
        </label>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {naming && <NamePicker notes={notes} kind={maker === 'person' ? 'people' : 'places'} onPick={(n) => (setName(n), setError(''))} pickLabel="Use this name" />}
    </form>
  );
}
