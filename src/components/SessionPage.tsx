import { useEffect, useMemo, useRef, useState } from 'react';
import { api, makeHref, noteHref } from '../api';
import { dockDiceTray } from '../../shared/interactive';
import { addSessionNotes } from '../../shared/prep';
import type { SearchHit } from '../../shared/search';
import { sessionList } from '../../shared/sessions';
import { isArchived, type NoteMeta } from '../../shared/types';
import { fights, session as sessionStore, useShared } from '../table';
import { WorldDate } from './CalendarPage';
import { FightPage } from './FightPage';
import { NotePanel, type GoTo } from './NotePanel';
import { QuestsPage } from './QuestsPage';
import { RulesPage } from './RulesPage';
import { PlayersPanel, ShowButtons } from './PlayersPanel';
import { putOnScreen, setPlaying } from '../players';
import { editNote, PartyList, type TableProps } from './tableParts';
import { byTens } from '../../shared/groups';
import { Options } from './Options';

const SIDE = { party: 'Party', fight: 'Fight', quests: 'Quests', rules: 'Rules', players: 'Players' } as const;

/** Everything for the table on one screen: the prep, whoever is there, the fight, dice, notes and a search. */
export function SessionPage(props: TableProps & { onOpenScreen: () => void }) {
  const state = useShared(sessionStore);
  const fight = useShared(fights);
  const sessions = useMemo(() => sessionList(props.notes.filter((n) => !isArchived(n.path))), [props.notes]);
  const s = sessions.find((x) => x.key === state.open) ?? sessions[0] ?? null;
  const parts = useMemo(() => (s ? s.notes.map((p) => props.notes.find((n) => n.path === p)).filter((n): n is NoteMeta => !!n) : []), [s, props.notes]);
  const [part, setPart] = useState<string | null>(null);
  const [goTo, setGoTo] = useState<GoTo | null>(null);
  const [side, setSide] = useState<keyof typeof SIDE | null>(null);
  const [saved, setSaved] = useState('');
  const path = parts.find((n) => n.path === part)?.path ?? parts[0]?.path ?? null;
  useEffect(() => {
    setPlaying(s?.key ?? null);
    return () => setPlaying(null);
  }, [s?.key]);
  const sessionName = (key: string | null) => {
    const x = sessions.find((y) => y.key === key);
    return x ? `Session ${x.number}: ${x.title}` : 'Between sessions';
  };
  const shown = side ?? (fight.list.length ? 'fight' : 'party');
  const jot = (s && state.jots[s.key]?.text) ?? '';
  const setJot = (text: string) => s && sessionStore.set((v) => ({ ...v, jots: { ...v.jots, [s.key]: { text } } }));
  const open = (p: string, find?: string | null) => setGoTo((g) => ({ path: p, find, n: (g?.n ?? 0) + 1 }));

  const keep = async () => {
    if (!s || !parts[0] || !jot.trim()) return;
    try {
      await editNote(parts[0].path, (raw) => addSessionNotes(raw, jot));
      setJot('');
      setSaved(`Added to Session Notes in “${parts[0].title}”.`);
    } catch (e) {
      props.onError(`Could not save your notes: ${(e as Error).message}`);
    }
  };

  if (!s || !path)
    return (
      <div className="tb-page">
        <header className="tb-head"><h1>Run session</h1></header>
        <p className="muted">Your prep, the party, fights, dice and notes on one screen. It opens on your latest session, and there isn’t one yet.</p>
        <button type="button" className="primary" onClick={() => props.onNew({ title: 'Session 1', type: 'session' })}>Make the first session</button>
      </div>
    );

  return (
    <div className="tb-page tb-session">
      <header className="tb-head">
        <h1>Run session</h1>
        <select value={s.key} aria-label="Session" onChange={(e) => { const key = e.target.value; setPart(null); setSaved(''); sessionStore.set((v) => ({ ...v, open: key === sessions[0].key ? null : key })); }}>
          <Options groups={byTens(sessions)} of={(x) => ({ value: x.key, name: `${x.endNumber ? `${x.number}–${x.endNumber}` : x.number}. ${x.title}` })} />
        </select>
        <WorldDate {...props} />
        <LookUp onOpen={(h) => open(h.path, h.found)} />
      </header>
      <section className="tb-panel tb-session-prep" aria-label="Prep">
        <NotePanel
          key={s.key}
          {...props}
          path={path}
          goTo={goTo}
          onPicture={(file, title) => (putOnScreen({ kind: 'picture', file }, title), setSide('players'))}
          head={({ note, path: at, back }) => (
            <header className="tb-session-bar">
              {back ? (
                <>
                  <button type="button" onClick={back}>‹ Back</button>
                  <strong>{note?.title}</strong>
                </>
              ) : (
                <nav aria-label="Notes of this session">
                  {parts.map((n) => <button key={n.path} type="button" className={n.path === path ? 'current' : ''} aria-current={n.path === path || undefined} onClick={() => setPart(n.path)}>{n.title}</button>)}
                </nav>
              )}
              {back && note && <ShowButtons note={note} onError={props.onError} onChanged={props.onUploaded} />}
              {!back && note?.type === 'session' && <a href={makeHref('session', at)} title="Add scenes, tables and fights to it">Edit prep</a>}
              <a href={noteHref(at)} title="Open its page, to edit it" aria-label={`Open the page of ${note?.title ?? 'this note'}`}>↗</a>
            </header>
          )}
        />
      </section>
      <section className="tb-panel tb-session-side" aria-label={SIDE[shown]}>
        <header className="tb-session-bar">
          <nav aria-label="Beside the prep">
            {(Object.keys(SIDE) as (keyof typeof SIDE)[]).map((k) => <button key={k} type="button" className={shown === k ? 'current' : ''} aria-current={shown === k || undefined} onClick={() => setSide(k)}>{SIDE[k]}</button>)}
          </nav>
        </header>
        <div
          className="tb-panel-body"
          onClickCapture={(e) => {
            // Names here open beside the prep, not on a page of their own.
            const href = (e.target as HTMLElement).closest('a')?.getAttribute('href') ?? '';
            if (!href.startsWith('#/note/') || e.ctrlKey || e.metaKey || e.shiftKey) return;
            e.preventDefault();
            e.stopPropagation();
            open(decodeURIComponent(href.slice(7)));
          }}
        >
          {shown === 'party' && <PartyList {...props} />}
          {shown === 'fight' && <FightPage {...props} compact />}
          {shown === 'quests' && <QuestsPage {...props} compact />}
          {shown === 'rules' && <RulesPage {...props} compact />}
          {shown === 'players' && <PlayersPanel {...props} parts={parts} sessionName={sessionName} />}
        </div>
      </section>
      <section className="tb-panel tb-session-jot" aria-label="Quick notes">
        <header className="tb-session-bar">
          <strong>Quick notes</strong>
          <button type="button" disabled={!jot.trim()} onClick={() => void keep()} title={`Adds these to the Session Notes in “${parts[0].title}”, which players don’t see`}>Add to the session</button>
        </header>
        <div className="tb-panel-body">
          <textarea className="tb-jot" value={jot} aria-label="Quick notes" placeholder={saved || 'Names you made up, what they promised, who is hurt…'} onChange={(e) => (setSaved(''), setJot(e.target.value))} />
        </div>
      </section>
      <DicePanel />
    </div>
  );
}

/** The dice tray, kept in place. Rolls made anywhere on the page land here. */
function DicePanel() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => dockDiceTray(ref.current!), []);
  return <section className="tb-panel tb-session-dice" ref={ref} aria-label="Dice" />;
}

/** Searches names and text as you type. */
function LookUp({ onOpen }: { onOpen: (hit: SearchHit) => void }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return setHits(null);
    let stale = false;
    const t = setTimeout(() => void api.search(q).then((r) => stale || (setHits(r), setActive(0)), () => stale || setHits([])), 120);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest('input, textarea, select, [contenteditable=true]')) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const pick = (h: SearchHit | undefined) => {
    if (!h) return;
    onOpen(h);
    setQuery('');
    setHits(null);
    input.current?.blur();
  };
  return (
    <div className="tb-lookup" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHits(null)}>
      <input
        ref={input}
        type="search"
        value={query}
        role="combobox"
        aria-expanded={!!hits}
        aria-controls="tb-hits"
        aria-activedescendant={hits?.length ? `tb-hit-${active}` : undefined}
        aria-label="Look something up"
        placeholder="Look something up…  ( / )"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') (setQuery(''), e.currentTarget.blur());
          else if (e.key === 'Enter') pick(hits?.[active]);
          else if (hits?.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
          }
        }}
      />
      {hits && (
        <ul id="tb-hits" role="listbox" aria-label="Found">
          {!hits.length && <li className="muted">Nothing found</li>}
          {hits.map((h, i) => (
            <li key={h.path} id={`tb-hit-${i}`} role="option" aria-selected={i === active} ref={i === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined} onMouseDown={(e) => (e.preventDefault(), pick(h))} onMouseMove={() => setActive(i)}>
              {h.path.includes('/') && <em>{h.path.split('/').slice(-2)[0]}</em>}
              {h.title}
              {h.snippet && <small>{h.snippet}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
