import { useEffect, useState } from 'react';
import { guestsApi, noteHref } from '../api';
import { addToSection, openSections, type Suggestion } from '../../shared/suggestions';
import type { GuestState } from '../../shared/types';
import { suggestions, useShared } from '../table';
import { editNote, type TableProps } from './tableParts';

const devices = (n: number) => (n ? `in use on ${n} device${n === 1 ? '' : 's'}` : 'not used yet');

/** Letting players and the GM's phone in, and what players suggest. */
export function GuestsPage(props: TableProps & { remote: boolean }) {
  return (
    <div className="tb-page guests">
      <header className="tb-head"><h1>Let others in</h1></header>
      <Ideas {...props} />
      {props.remote ? <p className="muted">Codes and settings are changed on the computer Worldforge runs on.</p> : <Door onError={props.onError} />}
    </div>
  );
}

function Door({ onError }: Pick<TableProps, 'onError'>) {
  const [s, setS] = useState<GuestState | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [port, setPort] = useState('');
  const run = (job: Promise<GuestState>) => {
    setBusy(true);
    return job.then((next) => (setS(next), setPort(String(next.port)), true), (e: Error) => (onError(e.message), false)).finally(() => setBusy(false));
  };
  useEffect(() => void run(guestsApi.state()), []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return <p className="muted">Loading…</p>;
  const address = `http://${s.addresses[0] ?? 'this-computer'}:${s.port}`;
  const add = (player: string) => run(guestsApi.code({ player })).then((ok) => ok && setName(''));

  return (
    <>
      <section className="guests-box">
        <label className="guests-switch">
          <input type="checkbox" checked={s.on} disabled={busy} onChange={(e) => void run(guestsApi.set({ on: e.target.checked }))} />
          <span><b>{s.on ? 'Others can come in' : 'Nobody else can come in'}</b><small>{s.on ? 'Phones and computers on your home network can open Worldforge with a code, while this program is running.' : 'Turn this on to edit from your phone, or to let players read the world and write in their journals.'}</small></span>
        </label>
        {s.problem && <p className="form-error" role="alert">{s.problem}</p>}
        {s.open && (
          <>
            <p>The address is <code>{address}</code>. {s.addresses.length > 1 && <span className="muted">If that doesn’t open, try {s.addresses.slice(1).map((a) => `http://${a}:${s.port}`).join(' or ')}.</span>}</p>
            <p className="muted">Windows may ask whether to let Worldforge through its firewall. Allow it on private networks only.</p>
          </>
        )}
        <details>
          <summary>Port, and players outside your home</summary>
          <form className="guests-row" onSubmit={(e) => (e.preventDefault(), void run(guestsApi.set({ port: Number(port) })))}>
            <label>Port <input inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} /></label>
            <button type="submit" disabled={busy || port === String(s.port)}>Change</button>
          </form>
          <label className="guests-switch">
            <input type="checkbox" checked={s.outside} disabled={busy} onChange={(e) => void run(guestsApi.set({ outside: e.target.checked }))} />
            <span><b>Players may come in from the internet</b><small>Safest over a private network such as Tailscale, which encrypts everything. With port forwarding on your router it works too, but the connection is then not encrypted: someone on the same network as a player, such as a café’s, could read along or take over that player’s journal. Your own code is turned away from outside addresses. If players only need to read, publish the player site instead.</small></span>
          </label>
        </details>
      </section>

      <section className="guests-box">
        <h2>You, on your phone</h2>
        <p className="muted">Read and write every note, GM secrets included. Deleting, renaming, publishing and the assistant stay on this computer. Keep this code to yourself.</p>
        {s.gm ? <Code code={s.gm} address={address} note={devices(s.devices)} busy={busy} onNew={() => run(guestsApi.code({ gm: true }))} onRemove={() => run(guestsApi.code({ gm: true, remove: true }))} /> : <button className="primary" disabled={busy} onClick={() => void run(guestsApi.code({ gm: true }))}>Make my code</button>}
      </section>

      <section className="guests-box">
        <h2>Players</h2>
        <p className="muted">With their code, players read their own edition of the world, as the player site would show it, keep a journal and suggest changes. A journal is a note in your vault, in the folder Player journals.</p>
        {s.players.map((p) => (
          <div key={p.name} className="guests-player">
            <h3>{p.name}{p.journal && <a href={noteHref(p.journal)}>Read their journal</a>}</h3>
            <Code code={p.code} address={address} note={devices(p.devices)} busy={busy} onNew={() => run(guestsApi.code({ player: p.name }))} onRemove={() => run(guestsApi.code({ player: p.name, remove: true }))} />
          </div>
        ))}
        <form className="guests-row" onSubmit={(e) => (e.preventDefault(), void add(name))}>
          <label>Add a player <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Name" /></label>
          <button type="submit" disabled={busy || !name.trim()}>Make a code</button>
        </form>
        {s.known.length > 0 && <div className="guests-row">{s.known.map((n) => <button key={n} type="button" disabled={busy} onClick={() => void add(n)}>+ {n}</button>)}</div>}
      </section>
    </>
  );
}

function Code(props: { code: string; address: string; note: string; busy: boolean; onNew: () => unknown; onRemove: () => unknown }) {
  const [copied, setCopied] = useState(false);
  const [sure, setSure] = useState<'new' | 'remove' | null>(null);
  const copy = () => navigator.clipboard.writeText(`${props.address}/login#k=${props.code}`).then(() => (setCopied(true), setTimeout(() => setCopied(false), 2500)), () => undefined);
  const ask = (what: 'new' | 'remove', go: () => unknown) => (sure === what ? (setSure(null), void go()) : setSure(what));
  return (
    <div className="guests-code">
      <code>{props.code}</code>
      <span className="muted small">{props.note}</span>
      <button type="button" onClick={() => void copy()} title="A link with the code in it: send it only to them">{copied ? 'Copied' : 'Copy link'}</button>
      <button type="button" disabled={props.busy} onClick={() => ask('new', props.onNew)}>{sure === 'new' ? 'The old code stops working. Go on?' : 'New code'}</button>
      <button type="button" className="danger" disabled={props.busy} onClick={() => ask('remove', props.onRemove)}>{sure === 'remove' ? 'Shut them out?' : 'Remove'}</button>
    </div>
  );
}

function Ideas({ notes, onError }: TableProps) {
  const { list } = useShared(suggestions);
  const [old, setOld] = useState(false);
  const fresh = list.filter((s) => s.state === 'new');
  const done = list.filter((s) => s.state !== 'new').reverse();
  return (
    <section className="guests-box">
      <h2>Suggestions from players</h2>
      {fresh.length === 0 && <p className="muted">Nothing new.</p>}
      {fresh.map((s) => <Idea key={s.id} s={s} there={!!s.path && notes.some((n) => n.path === s.path)} onError={onError} />)}
      {done.length > 0 && <button type="button" onClick={() => setOld(!old)}>{old ? 'Hide' : 'Show'} earlier ones ({done.length})</button>}
      {old && <ul className="guests-old">{done.map((s) => <li key={s.id}><span className="muted small">{s.by} · {s.title || 'The world'} · {s.state === 'taken' ? 'used' : 'not used'}</span><br />{s.text}</li>)}</ul>}
    </section>
  );
}

function Idea({ s, there, onError }: { s: Suggestion; there: boolean; onError: (m: string) => void }) {
  const [text, setText] = useState(s.text);
  const [sections, setSections] = useState<string[] | null>(null);
  const [section, setSection] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (there) guestsApi.sections(s.path!).then((raw) => setSections([...new Set(openSections(raw))]), () => setSections([]));
  }, [there, s.path]);
  const end = (state: 'taken' | 'declined', first?: Promise<void>) => {
    setBusy(true);
    (first ?? Promise.resolve()).then(() => guestsApi.settle(s.id, state)).catch((e: Error) => onError(e.message)).finally(() => setBusy(false));
  };
  return (
    <article className="guests-idea">
      <h3>{s.by}, about {there ? <a href={noteHref(s.path!)}>{s.title}</a> : s.title || 'the world'} <span className="muted small">{new Date(s.at).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span></h3>
      <textarea aria-label="What they suggest" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="guests-row">
        {there && (
          <>
            <select aria-label="Where it goes" value={section} onChange={(e) => setSection(e.target.value)}>
              <option value="">At the end of the page</option>
              {sections?.map((h) => <option key={h} value={h}>Under “{h}”</option>)}
            </select>
            <button type="button" className="primary" disabled={busy || !text.trim()} onClick={() => end('taken', editNote(s.path!, (raw) => addToSection(raw, section || null, text)))}>Add to the page</button>
          </>
        )}
        <button type="button" disabled={busy} onClick={() => end('taken')}>{there ? 'I’ve used it myself' : 'Done with it'}</button>
        <button type="button" disabled={busy} onClick={() => end('declined')}>Don’t use it</button>
      </div>
    </article>
  );
}
