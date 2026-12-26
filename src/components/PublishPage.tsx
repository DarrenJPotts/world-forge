import { useCallback, useEffect, useState } from 'react';
import { noteHref, publishApi } from '../api';
import type { PublishChange, PublishState } from '../../shared/types';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const KINDS: [PublishChange['how'][], string, string][] = [
  [['new'], 'New for players', 'They can read these for the first time.'],
  [['changed'], 'Changed', 'What players read here is different.'],
  [['hidden', 'gone'], 'No longer there', 'These pages come off the site.'],
];

/** Puts the player site online: what is different since last time, then one button. */
export function PublishPage({ onBeforeChange }: { onBeforeChange: () => Promise<void> }) {
  const [s, setS] = useState<PublishState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [setup, setSetup] = useState(false);

  const run = useCallback(
    async (what: string, job: () => Promise<PublishState | void>) => {
      setBusy(what);
      setError(null);
      try {
        await onBeforeChange();
        const next = await job();
        if (next) setS(next);
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      } finally {
        setBusy(null);
      }
    },
    [onBeforeChange],
  );
  const look = useCallback(() => void run('look', publishApi.state), [run]);
  useEffect(look, []); // eslint-disable-line react-hooks/exhaustive-deps

  const publish = async () => {
    setDone(false);
    if (await run('publish', () => publishApi.publish(s!.digest))) setDone(true);
    // The list may be out of date: show the new one with the message.
    else publishApi.state().then(setS, () => undefined);
  };
  const online = !!s?.repo;
  const first = s?.lastAt == null;

  return (
    <div className="health publish">
      <header className="health-head">
        <h1>Publish</h1>
        <p className="muted">
          {!s ? 'Looking at what players would see…' : first ? `Nothing has been published from here yet. The site would have ${plural(s.total, 'page')}.` : `Last published ${new Date(s.lastAt!).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}. The site has ${plural(s.total, 'page')}.`}
          <button type="button" disabled={!!busy} onClick={() => (setDone(false), look())}>{busy === 'look' ? 'Looking…' : 'Look again'}</button>
        </p>
      </header>
      {error && <p className="form-error" role="alert">{error}</p>}
      {s && (
        <>
          <div className="publish-bar">
            <button type="button" className="primary" disabled={!!busy} onClick={() => void publish()}>{busy === 'publish' ? (online ? 'Publishing…' : 'Making the site…') : online ? 'Publish the site' : 'Make the site'}</button>
            <span>
              {busy === 'publish' && online ? 'The first time, a window may open for you to sign in.' : online ? <>Goes to <strong>{s.repo.replace(/^https:\/\//, '')}</strong></> : 'Not connected to a host yet, so this makes a folder for you to upload.'}
              {' '}{s.locked ? 'Players need the password.' : 'Anyone with the address can read it.'}
            </span>
            <button type="button" className="link-button" aria-expanded={setup} onClick={() => setSetup((v) => !v)}>{setup ? 'Close settings' : 'Settings'}</button>
          </div>
          {done && (
            <p className="replace-done" role="status">
              {online ? <>Uploaded. The site follows in a minute or two{s.url && <>: <a href={s.url} target="_blank" rel="noreferrer">{s.url}</a></>}.</> : <>The site is ready in {s.folder}. For a quick start, drag that folder onto <a href="https://app.netlify.com/drop" target="_blank" rel="noreferrer">app.netlify.com/drop</a>.</>}
            </p>
          )}
          {setup && <Setup key={`${s.repo}|${s.branch}|${s.url}`} s={s} busy={!!busy} onSave={(v) => void run('save', () => publishApi.settings(v)).then((ok) => ok && setSetup(false))} />}
          {!s.changes.length && <p className="muted">Players would see no difference since last time.</p>}
          {KINDS.map(([how, title, about]) => {
            const list = s.changes.filter((c) => how.includes(c.how));
            if (!list.length) return null;
            return (
              <details key={title} className="publish-list" open={!(first && list.length > 30)}>
                <summary><strong>{title}</strong> <span className="cat-count">{list.length}</span> <small>{about}</small></summary>
                <ul>
                  {list.map((c) => (
                    <li key={c.path ?? c.title}>
                      {c.path && c.how !== 'gone' ? <a href={noteHref(c.path)}>{c.title}</a> : c.path ? c.title : <a href="#/sessions">{c.title}</a>}
                      <small>{c.how === 'gone' ? 'deleted or moved' : c.path?.split('/').slice(0, -1).join(' / ')}</small>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
          {s.built && (
            <p className="muted small">
              The site’s files are in {s.folder}. {s.canOpen && <button type="button" onClick={() => void publishApi.openFolder().catch((e: Error) => setError(e.message))}>Open the folder</button>}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Setup({ s, busy, onSave }: { s: PublishState; busy: boolean; onSave: (v: { repo: string; branch: string; url: string; password?: string }) => void }) {
  const [repo, setRepo] = useState(s.repo);
  const [branch, setBranch] = useState(s.branch);
  const [url, setUrl] = useState(s.url);
  const [password, setPassword] = useState<string | undefined>();
  return (
    <form
      className="publish-setup"
      onSubmit={(e) => {
        e.preventDefault();
        // An address worked out from the old repository is worked out again.
        onSave({ repo, branch, url: url === s.url && repo !== s.repo ? '' : url, password });
      }}
    >
      <p>With a GitHub account, Worldforge can upload the site for you, free with GitHub Pages:</p>
      <ol>
        <li><a href="https://github.com/new" target="_blank" rel="noreferrer">Make a repository</a> just for the site. GitHub Pages is free for public ones, where anyone can see the site’s files. Your notes are never uploaded, only the pages players may read.</li>
        <li>Paste its address here, save, and publish. Sign in to GitHub if a window asks you to.</li>
        <li>Turn it on once: in the repository’s {s.hostSettings ? <a href={s.hostSettings} target="_blank" rel="noreferrer">Pages settings</a> : 'Pages settings'}, choose “Deploy from a branch” and <strong>{branch || 'gh-pages'}</strong>.</li>
      </ol>
      <label>Repository<input value={repo} placeholder="https://github.com/you/your-world" spellCheck={false} onChange={(e) => setRepo(e.target.value)} /></label>
      <label>Branch<input value={branch} spellCheck={false} onChange={(e) => setBranch(e.target.value)} /></label>
      <label>The site’s address<input value={url} placeholder="Worked out for GitHub Pages" spellCheck={false} onChange={(e) => setUrl(e.target.value)} /></label>
      <label>
        Password for players
        <input type="password" autoComplete="new-password" value={password ?? ''} placeholder={s.locked ? 'Set. Type a new one to change it' : 'None'} onChange={(e) => setPassword(e.target.value || undefined)} />
      </label>
      <p className="muted small">With a password, pages can’t be read without it. Pictures and page addresses still can. It is kept on this computer, in your user folder.</p>
      <div>
        <button type="submit" className="primary" disabled={busy}>Save</button>
        {s.locked && <button type="button" disabled={busy} onClick={() => onSave({ repo, branch, url, password: '' })}>Take the password off</button>}
      </div>
    </form>
  );
}
