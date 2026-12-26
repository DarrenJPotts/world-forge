/**
 * Earlier versions of notes, and a daily copy of the whole vault, so nothing written over is lost.
 * Kept outside the vault, in ~/.worldforge/history/<vault>/, so Obsidian, git and sync tools never
 * see it. Every file's content is stored once, under its hash, however many versions hold it:
 *
 *   blobs/ab/abcdef….gz      content (.gz for text, .bin for the rest)
 *   notes/<hash of path>.json  a note's versions, oldest first
 *   backups/2024-05-31.json    every file in the vault that day
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import express, { type Express } from 'express';
import { HttpError, type Vault, type Writer } from './vault';
import type { BackupChange, BackupInfo, NoteVersion } from '../shared/types';

const zip = promisify(gzip);
const unzip = promisify(gunzip);
/** Typing saves every second; this far apart, versions are worth telling apart. */
const APART = 5 * 60_000;
const DAY = 24 * 60 * 60_000;
const MAX_VERSIONS = 300;
/** Daily copies kept, and after those one a week. */
const KEEP_DAYS = 14;
const KEEP_WEEKS = 12;
/** Bigger files (video, audio) are left out of the daily copy. */
const MAX_FILE = 200 * 1024 * 1024;
const TEXT = /\.(md|canvas|json|txt|css|csv|ya?ml|svg)$/i;

interface Log {
  path: string;
  versions: (NoteVersion & { kept: number })[];
}
interface BackupFile {
  path: string;
  hash: string;
  size: number;
  mtime: number;
}
interface Backup {
  day: string;
  at: number;
  files: BackupFile[];
  /** Files too big to copy. */
  skipped: string[];
}

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const dayOf = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export class History {
  private queue: Promise<unknown> = Promise.resolve();
  /** What Worldforge itself last wrote to each note, to tell its own saves from other programs'. */
  private ours = new Map<string, string>();
  constructor(private vault: Vault, readonly dir: string) {}

  /** One job at a time, so clearing out never meets a version being written. */
  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private blob(hash: string, text: boolean) {
    return path.join(this.dir, 'blobs', hash.slice(0, 2), `${hash}.${text ? 'gz' : 'bin'}`);
  }

  private async exists(file: string) {
    return fsp.stat(file).then(() => true, () => false);
  }

  private async put(file: string, data: Buffer | string) {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(`${file}.tmp`, data);
    await fsp.rename(`${file}.tmp`, file);
  }

  private async store(text: string): Promise<string> {
    const hash = sha(text);
    const file = this.blob(hash, true);
    if (!(await this.exists(file))) await this.put(file, await zip(text));
    return hash;
  }

  private async load(hash: string, text: boolean): Promise<Buffer> {
    const raw = await fsp.readFile(this.blob(hash, text)).catch(() => {
      throw new HttpError(404, 'That version is no longer kept');
    });
    return text ? unzip(raw) : raw;
  }

  private logFile(rel: string) {
    return path.join(this.dir, 'notes', `${sha(rel.toLowerCase()).slice(0, 32)}.json`);
  }

  private async log(rel: string): Promise<Log> {
    try {
      return JSON.parse(await fsp.readFile(this.logFile(rel), 'utf8')) as Log;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      return { path: rel, versions: [] };
    }
  }

  private async add(rel: string, text: string, at: number, before: Writer, always: boolean) {
    const log = await this.log(rel);
    const last = log.versions[log.versions.length - 1];
    const hash = sha(text);
    if (last?.hash === hash) {
      // Kept when another program wrote it; now it is known what came after.
      if (last.before === before || before === 'outside') return;
      last.before = before;
      return this.put(this.logFile(rel), JSON.stringify(log));
    }
    if (!always && last && Date.now() - last.kept < APART) return;
    await this.store(text);
    log.path = rel;
    log.versions.push({ hash, at, before, size: text.length, kept: Date.now() });
    log.versions = thin(log.versions, Date.now());
    await this.put(this.logFile(rel), JSON.stringify(log));
  }

  /** Called before a note is written over: keeps what it said. */
  keep(rel: string, next: string, by: Writer): Promise<void> {
    return this.inTurn(async () => {
      const key = rel.toLowerCase();
      const abs = path.join(this.vault.root, rel);
      const [old, stat] = await Promise.all([fsp.readFile(abs, 'utf8').catch(() => null), fsp.stat(abs).catch(() => null)]);
      const mine = this.ours.get(key);
      this.ours.set(key, sha(next));
      if (old === null || !stat || old === next) return;
      // Typing in one sitting is kept every few minutes; everything else always.
      await this.add(rel, old, stat.mtimeMs, by, by !== 'you' || mine !== sha(old));
    });
  }

  /** Other programs changed these files: keep what they say now, so a later change can be undone. */
  noticed(paths: string[]): Promise<void> {
    return this.inTurn(async () => {
      for (const rel of paths.filter((p) => /\.md$/i.test(p) && !p.split('/').some((x) => x.startsWith('.'))).slice(0, 200)) {
        const abs = path.join(this.vault.root, rel);
        const [text, stat] = await Promise.all([fsp.readFile(abs, 'utf8').catch(() => null), fsp.stat(abs).catch(() => null)]);
        if (text === null || !stat || this.ours.get(rel.toLowerCase()) === sha(text)) continue;
        await this.add(rel, text, stat.mtimeMs, 'outside', false);
      }
    });
  }

  /** A note's versions follow it when it is renamed or moved. */
  moved(renames: Map<string, string>): Promise<void> {
    return this.inTurn(async () => {
      for (const [from, to] of renames) {
        if (!/\.md$/i.test(from) || from.toLowerCase() === to.toLowerCase()) continue;
        const log = await this.log(from);
        const wrote = this.ours.get(from.toLowerCase());
        if (wrote) this.ours.set(to.toLowerCase(), wrote);
        this.ours.delete(from.toLowerCase());
        if (!log.versions.length) continue;
        const there = await this.log(to);
        const versions = [...there.versions, ...log.versions].sort((a, b) => a.at - b.at);
        await this.put(this.logFile(to), JSON.stringify({ path: to, versions } satisfies Log));
        await fsp.rm(this.logFile(from), { force: true });
      }
    });
  }

  /** Newest first, without the one that is the note as it stands. */
  async versions(rel: string): Promise<NoteVersion[]> {
    const now = sha(await this.vault.read(rel));
    const { versions } = await this.inTurn(() => this.log(rel));
    return versions
      .filter((v) => v.hash !== now)
      .reverse()
      .map(({ hash, at, before, size }) => ({ hash, at, before, size }));
  }

  async version(rel: string, hash: string): Promise<string> {
    const { versions } = await this.log(rel);
    if (!versions.some((v) => v.hash === hash)) throw new HttpError(404, 'No such version of this note');
    return (await this.load(hash, true)).toString('utf8');
  }

  // ---- Daily copies ----

  private backupFile(day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new HttpError(400, 'Not a day');
    return path.join(this.dir, 'backups', `${day}.json`);
  }

  private async days(): Promise<string[]> {
    const names = await fsp.readdir(path.join(this.dir, 'backups')).catch(() => [] as string[]);
    return names.filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).map((n) => n.slice(0, 10)).sort().reverse();
  }

  private async backup(day: string): Promise<Backup> {
    try {
      return JSON.parse(await fsp.readFile(this.backupFile(day), 'utf8')) as Backup;
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(404, 'There is no copy from that day');
    }
  }

  /** Every file worth copying: the vault's own, and Worldforge's settings for it. */
  private async files(): Promise<string[]> {
    const { files } = await this.vault.index();
    const own: string[] = [];
    const walk = async (rel: string) => {
      for (const e of await fsp.readdir(path.join(this.vault.root, rel), { withFileTypes: true }).catch(() => [])) {
        if (e.isDirectory()) await walk(`${rel}/${e.name}`);
        else if (e.isFile() && !e.name.endsWith('.tmp')) own.push(`${rel}/${e.name}`);
      }
    };
    await walk('.worldforge');
    return [...files, ...own];
  }

  /** Copies the vault as it is now, under today's date (replacing an earlier copy from today). */
  backUp(now = Date.now()): Promise<BackupInfo> {
    return this.inTurn(async () => {
      const day = dayOf(now);
      const [last] = await this.days();
      const before = new Map((last ? await this.backup(last) : { files: [] as BackupFile[] }).files.map((f) => [f.path, f]));
      const files: BackupFile[] = [];
      const skipped: string[] = [];
      for (const rel of await this.files()) {
        const abs = path.join(this.vault.root, rel);
        const stat = await fsp.stat(abs).catch(() => null);
        if (!stat) continue;
        if (stat.size > MAX_FILE) {
          skipped.push(rel);
          continue;
        }
        const text = TEXT.test(rel);
        const old = before.get(rel);
        // Not touched since the last copy: no need to read it again.
        if (old && old.size === stat.size && old.mtime === stat.mtimeMs && (await this.exists(this.blob(old.hash, text)))) {
          files.push(old);
          continue;
        }
        try {
          let hash: string;
          if (text) hash = await this.store(await fsp.readFile(abs, 'utf8'));
          else {
            const h = createHash('sha256');
            for await (const chunk of createReadStream(abs)) h.update(chunk as Buffer);
            hash = h.digest('hex');
            const to = this.blob(hash, false);
            if (!(await this.exists(to))) {
              await fsp.mkdir(path.dirname(to), { recursive: true });
              await fsp.copyFile(abs, `${to}.tmp`);
              await fsp.rename(`${to}.tmp`, to);
            }
          }
          files.push({ path: rel, hash, size: stat.size, mtime: stat.mtimeMs });
        } catch {
          skipped.push(rel); // held open by another program, or gone since
        }
      }
      await this.put(this.backupFile(day), JSON.stringify({ day, at: now, files, skipped } satisfies Backup));
      await this.clearOut();
      return { day, at: now, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), skipped: skipped.length };
    });
  }

  /** Makes today's copy unless there is one. */
  async daily(now = Date.now()): Promise<void> {
    if (!(await this.days()).includes(dayOf(now))) await this.backUp(now);
  }

  async backups(): Promise<BackupInfo[]> {
    return Promise.all((await this.days()).map(async (day) => {
      const b = await this.backup(day);
      return { day, at: b.at, files: b.files.length, bytes: b.files.reduce((n, f) => n + f.size, 0), skipped: b.skipped.length };
    }));
  }

  /** What has changed since that day's copy: files that differ now, or are gone. */
  async changes(day: string): Promise<BackupChange[]> {
    const b = await this.backup(day);
    const out: BackupChange[] = [];
    for (const f of b.files) {
      const abs = path.join(this.vault.root, f.path);
      const stat = await fsp.stat(abs).catch(() => null);
      if (!stat) out.push({ path: f.path, state: 'gone' });
      else if (stat.size !== f.size || stat.mtimeMs !== f.mtime) {
        const text = TEXT.test(f.path);
        const now = text ? sha(await fsp.readFile(abs, 'utf8')) : sha(await fsp.readFile(abs));
        if (now !== f.hash) out.push({ path: f.path, state: 'changed' });
      }
    }
    return out;
  }

  async backupText(day: string, rel: string): Promise<string> {
    const f = (await this.backup(day)).files.find((x) => x.path === rel);
    if (!f || !TEXT.test(rel)) throw new HttpError(404, 'Not in that copy');
    return (await this.load(f.hash, true)).toString('utf8');
  }

  /** Puts files back as they were that day. Notes written over keep what they said as a version. */
  async restore(day: string, paths: string[]): Promise<number> {
    const b = await this.backup(day);
    const files = paths.map((p) => b.files.find((f) => f.path === p));
    if (files.some((f) => !f)) throw new HttpError(404, 'Not in that copy');
    for (const f of files as BackupFile[]) {
      const data = await this.load(f.hash, TEXT.test(f.path));
      if (/\.md$/i.test(f.path)) await this.vault.write(f.path, data.toString('utf8'), 'restore');
      else {
        const abs = path.join(this.vault.root, f.path);
        await fsp.mkdir(path.dirname(abs), { recursive: true });
        await fsp.writeFile(abs, data);
      }
    }
    this.vault.changed();
    return files.length;
  }

  /** Drops old daily copies, then content that no copy or version uses. */
  private async clearOut() {
    const days = await this.days();
    const weeks = new Set<number>();
    const kept: string[] = [];
    for (const [i, day] of days.entries()) {
      const week = Math.floor((Date.parse(day) / DAY + 3) / 7);
      const keep = i < KEEP_DAYS || (!weeks.has(week) && weeks.size < KEEP_WEEKS);
      if (i >= KEEP_DAYS) weeks.add(week);
      if (keep) kept.push(day);
      else await fsp.rm(this.backupFile(day), { force: true });
    }
    const used = new Set<string>();
    for (const day of kept) for (const f of (await this.backup(day)).files) used.add(f.hash);
    const notes = path.join(this.dir, 'notes');
    for (const name of await fsp.readdir(notes).catch(() => [] as string[])) {
      if (!name.endsWith('.json')) continue;
      for (const v of (JSON.parse(await fsp.readFile(path.join(notes, name), 'utf8')) as Log).versions) used.add(v.hash);
    }
    const blobs = path.join(this.dir, 'blobs');
    for (const sub of await fsp.readdir(blobs).catch(() => [] as string[]))
      for (const name of await fsp.readdir(path.join(blobs, sub)))
        if (!used.has(name.slice(0, name.indexOf('.')))) await fsp.rm(path.join(blobs, sub, name), { force: true });
  }
}

/** Everything from the last month, one a day before that, and never more than MAX_VERSIONS. */
export function thin<T extends { at: number; kept: number }>(versions: T[], now: number): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const v of [...versions].reverse()) {
    if (now - v.kept > 30 * DAY) {
      const day = dayOf(v.at);
      if (seen.has(day)) continue;
      seen.add(day);
    }
    out.push(v);
  }
  return out.slice(0, MAX_VERSIONS).reverse();
}

export function mountHistory(app: Express, vault: Vault, dir: string, opts: { daily?: boolean } = {}): History {
  const history = new History(vault, dir);
  const failed = (e: unknown) => console.error('Could not keep a version:', (e as Error).message);
  // A version that can't be kept (a full disk, say) must not stop the note itself being saved.
  vault.keep = (rel, next, by) => history.keep(rel, next, by).catch(failed);
  vault.events.on('change', (paths: string[]) => void history.noticed(paths).catch(failed));
  vault.events.on('renamed', ({ renames }: { renames: Map<string, string> }) => void history.moved(renames).catch(failed));
  if (opts.daily !== false) {
    const daily = () => void history.daily().catch((e) => console.error('Could not back up the vault:', (e as Error).message));
    // Shortly after starting, so opening the vault isn't held up; then as each day comes round.
    setTimeout(daily, 20_000).unref();
    setInterval(daily, 60 * 60_000).unref();
  }

  const json = express.json({ limit: '1mb' });
  const q = (v: unknown) => (typeof v === 'string' ? v : '');
  app.get('/api/history', async (req, res) => void res.json(await history.versions(q(req.query.path))));
  app.get('/api/history/version', async (req, res) => void res.type('text/plain; charset=utf-8').send(await history.version(q(req.query.path), q(req.query.hash))));
  app.post('/api/history/restore', json, async (req, res) => {
    const { path: rel, hash } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof rel !== 'string' || typeof hash !== 'string') throw new HttpError(400, 'Expected { path, hash }');
    await vault.write(rel, await history.version(rel, hash), 'restore');
    res.status(204).end();
  });
  app.get('/api/backups', async (_req, res) => void res.json(await history.backups()));
  app.post('/api/backups', async (_req, res) => void res.json(await history.backUp()));
  app.get('/api/backups/:day', async (req, res) => void res.json(await history.changes(req.params.day)));
  app.get('/api/backups/:day/file', async (req, res) => void res.type('text/plain; charset=utf-8').send(await history.backupText(req.params.day, q(req.query.path))));
  app.post('/api/backups/:day/restore', json, async (req, res) => {
    const { paths } = (req.body ?? {}) as { paths?: unknown };
    if (!Array.isArray(paths) || !paths.length || paths.some((p) => typeof p !== 'string')) throw new HttpError(400, 'Expected { paths }');
    res.json({ restored: await history.restore(String(req.params.day), paths as string[]) });
  });
  return history;
}
