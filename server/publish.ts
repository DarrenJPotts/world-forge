/**
 * Publishing the player site from inside the app: what is new, changed or hidden since last time,
 * then building the site and, if a repository is set, uploading it there (for GitHub Pages).
 * Uploading runs the computer's own git, so the sign-in is git's: Worldforge never sees it.
 *
 * Kept outside the vault, in ~/.worldforge/publish/<vault>/:
 *   settings.json   where the site goes
 *   last.json       what each page said when it was last published
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import express, { type Express } from 'express';
import type { SiteConfig } from './config';
import { HttpError, type Vault } from './vault';
import { buildSite, MARKER, writeSite, type SitePage } from '../publish/site';
import type { PublishChange, PublishState } from '../shared/types';

interface Settings {
  repo: string;
  branch: string;
  url: string;
  password?: string;
}
interface Last {
  at: number;
  pages: SitePage[];
  /** Where it was uploaded, and the commit there; only then may the branch be replaced without a look. */
  repo?: string;
  branch?: string;
  commit?: string;
}

/** A repository's address, or an explanation of what is wrong with it. */
export function readRepo(text: string): string {
  const url = text.trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/]*@/i.test(url)) throw new HttpError(400, 'Leave names, passwords and tokens out of the address. Git asks you to sign in by itself.');
  if (/^https:\/\/[\w.-]+(:\d+)?\/[\w.~/-]+$/i.test(url) || /^git@[\w.-]+:[\w.~/-]+$/i.test(url)) return url;
  throw new HttpError(400, 'That isn’t a repository address. It looks like https://github.com/you/your-world.');
}

export function readBranch(text: string): string {
  const branch = text.trim() || 'gh-pages';
  if (!/^[A-Za-z0-9][\w./-]*$/.test(branch) || /\.\.|\/\/|\/$|\.$|\.lock$/.test(branch)) throw new HttpError(400, `“${branch}” can’t be the name of a branch.`);
  return branch;
}

/** The GitHub repository in an address. */
const github = (repo: string) => /^(?:https:\/\/github\.com\/|git@github\.com:)([\w-]+)\/([\w.-]+?)(?:\.git)?$/i.exec(repo);
/** Where GitHub Pages puts a repository's site. */
export function pagesAddress(repo: string): string {
  const m = github(repo);
  if (!m) return '';
  const host = `${m[1].toLowerCase()}.github.io`;
  return m[2].toLowerCase() === host ? `https://${host}/` : `https://${host}/${m[2]}/`;
}

export function compare(before: SitePage[] | null, now: SitePage[], exists: (path: string) => boolean): PublishChange[] {
  const key = (p: SitePage) => p.path ?? `:${p.title}`;
  const was = new Map((before ?? []).map((p) => [key(p), p]));
  const is = new Set(now.map(key));
  const row = (p: SitePage, how: PublishChange['how']): PublishChange => ({ path: p.path, title: p.title, how });
  return [
    ...now.flatMap((p) => {
      const old = was.get(key(p));
      return !old ? [row(p, 'new')] : old.mark !== p.mark || old.title !== p.title ? [row(p, 'changed')] : [];
    }),
    ...[...was.values()].filter((p) => !is.has(key(p))).map((p) => row(p, p.path && !exists(p.path) ? 'gone' : 'hidden')),
  ].sort((a, b) => a.title.localeCompare(b.title));
}

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      // Nothing of the user's own git settings gets into the site: no hooks, signing or line-ending changes.
      ['-c', 'core.autocrlf=false', '-c', 'core.hooksPath=.no-hooks', '-c', 'commit.gpgsign=false', '-c', 'core.longpaths=true', ...args],
      // Long enough to sign in the first time. Git may open a sign-in window, but never waits for a terminal.
      { cwd, windowsHide: true, timeout: 10 * 60_000, maxBuffer: 20 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -oBatchMode=yes' } },
      (e, out, err) => (e ? reject(Object.assign(new Error(err.trim() || e.message), { missing: (e as NodeJS.ErrnoException).code === 'ENOENT' })) : resolve(out)),
    );
  });
}

/** What git said, for someone who doesn't use git. */
function explain(e: Error): string {
  const t = e.message;
  if ((e as { missing?: boolean }).missing) return 'Git isn’t installed on this computer. Install it from git-scm.com, or upload the folder yourself.';
  if (/repository .*not found|does not exist|not appear to be a git/i.test(t)) return 'There is no such repository, or the account you signed in with can’t open it. Check the address.';
  if (/authentication|could not read username|permission|denied|403|401|terminal prompts disabled/i.test(t)) return 'The repository didn’t accept your sign-in. Try again, and sign in with an account that can change it.';
  if (/could not resolve|unable to access|timed out|connection/i.test(t)) return 'The repository couldn’t be reached. Check your internet connection and try again.';
  if (/stale info|rejected|fetch first/i.test(t)) return 'Something else changed the site’s branch at the same moment. Try again.';
  return `Git could not upload the site: ${t.split('\n').slice(-3).join(' ')}`;
}

/**
 * Uploads a folder as the whole content of a branch. Each upload replaces the last as one single
 * commit: with a history, everything hidden from players since would still be there to read.
 * A branch with anything but a Worldforge site on it is never touched.
 */
export async function upload(dir: string, repo: string, branch: string, last: { commit?: string } | null): Promise<string> {
  const ref = `refs/heads/${branch}`;
  // The repository lives beside the site, not in it, and only for as long as this takes.
  const work = await fsp.mkdtemp(path.join(path.dirname(dir), '.upload-'));
  const at = (...args: string[]) => git(work, [`--git-dir=${path.join(work, 'git')}`, `--work-tree=${dir}`, ...args]);
  try {
    await at('init', '-q');
    const there = (await at('ls-remote', repo, ref)).split(/\s/)[0] ?? '';
    if (there && there !== last?.commit) {
      await at('fetch', '-q', '--depth=1', repo, ref);
      const names = (await at('ls-tree', '--name-only', 'FETCH_HEAD')).split('\n');
      if (!names.includes(MARKER)) throw new HttpError(409, `The branch “${branch}” already has other files in it, and publishing would replace them. Nothing was uploaded. Use another branch, such as gh-pages.`);
    }
    await at('add', '--all', '--force', '.');
    // Not the user's name and email: anyone can read those in a public repository.
    await at('-c', 'user.name=Worldforge', '-c', 'user.email=worldforge@localhost', 'commit', '-q', '-m', 'Player site');
    const commit = (await at('rev-parse', 'HEAD')).trim();
    await at('push', '-q', `--force-with-lease=${ref}:${there}`, repo, `HEAD:${ref}`);
    return commit;
  } catch (e) {
    throw e instanceof HttpError ? e : new HttpError(502, explain(e as Error));
  } finally {
    await fsp.rm(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8')) as T;
  } catch {
    return null;
  }
}
async function writeJson(file: string, value: unknown) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(`${file}.tmp`, JSON.stringify(value, null, 1));
  await fsp.rename(`${file}.tmp`, file);
}

/** `kit` gives the folder made by publish/kit.mjs. */
export function mountPublish(app: Express, vault: Vault, config: SiteConfig, dir: string, kit: () => Promise<string>, openFolder?: (dir: string) => void) {
  const files = { settings: path.join(dir, 'settings.json'), last: path.join(dir, 'last.json') };
  let busy = false;
  const settings = async (): Promise<Settings> => ({ repo: '', branch: 'gh-pages', url: '', ...(await readJson<Settings>(files.settings)) });

  async function look(s: Settings) {
    const site = await buildSite(vault, { ...config, password: s.password || config.password }, await kit());
    const last = await readJson<Last>(files.last);
    const changes = compare(last?.pages ?? null, site.pages, (p) => fs.existsSync(vault.resolve(p)));
    const digest = createHash('sha1').update(JSON.stringify(site.pages)).digest('hex');
    return { site, last, changes, digest };
  }

  async function state(): Promise<PublishState> {
    const s = await settings();
    const { site, last, changes, digest } = await look(s);
    const hub = github(s.repo);
    return {
      title: config.title,
      folder: config.outDir,
      canOpen: !!openFolder,
      built: fs.existsSync(path.join(config.outDir, MARKER)),
      repo: s.repo,
      branch: s.branch,
      url: s.url || pagesAddress(s.repo),
      hostSettings: hub ? `https://github.com/${hub[1]}/${hub[2]}/settings/pages` : null,
      locked: site.locked,
      lastAt: last?.at ?? null,
      total: site.pages.length,
      changes,
      digest,
    };
  }

  app.get('/api/publish', async (_req, res) => {
    res.json(await state());
  });

  app.put('/api/publish/settings', express.json({ limit: '10kb' }), async (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (typeof b.repo !== 'string' || typeof b.branch !== 'string' || typeof b.url !== 'string') throw new HttpError(400, 'Expected { repo, branch, url }');
    const url = b.url.trim();
    if (url && !/^https?:\/\/[^\s"<>]+$/i.test(url)) throw new HttpError(400, 'The site’s address starts with https://');
    const old = await settings();
    // Undefined keeps the password, empty takes it off.
    const password = typeof b.password === 'string' ? b.password : old.password;
    await writeJson(files.settings, { repo: b.repo.trim() ? readRepo(b.repo) : '', branch: readBranch(b.branch), url, ...(password ? { password } : {}) } satisfies Settings);
    res.json(await state());
  });

  // `digest` is the list the user saw: nothing is published that they weren't shown.
  app.post('/api/publish', express.json({ limit: '10kb' }), async (req, res) => {
    const digest = (req.body as { digest?: unknown } | undefined)?.digest;
    if (busy) throw new HttpError(409, 'The site is already being published.');
    busy = true;
    try {
      const s = await settings();
      const now = await look(s);
      if (digest !== now.digest) throw new HttpError(409, 'Something players can read has changed since this list was made. Look at the new list, then publish.');
      await writeSite(now.site, config.outDir, vault.root);
      const same = now.last?.repo === s.repo && now.last?.branch === s.branch ? now.last : null;
      const commit = s.repo ? await upload(config.outDir, s.repo, s.branch, same) : undefined;
      await writeJson(files.last, { at: Date.now(), pages: now.site.pages, ...(commit ? { repo: s.repo, branch: s.branch, commit } : {}) } satisfies Last);
      res.json(await state());
    } finally {
      busy = false;
    }
  });

  app.post('/api/publish/folder', (_req, res) => {
    if (!openFolder) throw new HttpError(404, 'Only the desktop app can open folders.');
    if (!fs.existsSync(config.outDir)) throw new HttpError(404, 'The site hasn’t been made yet.');
    openFolder(config.outDir);
    res.status(204).end();
  });
}
