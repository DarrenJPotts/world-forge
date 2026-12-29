import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { extractWikilinks, secretFor, splitFrontmatter, stripHidden, toStringList } from '../shared/markdown';
import { basename, createResolver } from '../shared/resolver';
import type { NoteMeta, ReplaceHit, VaultIndex } from '../shared/types';
import { firstEmbeddedImage, IMAGE_FILE_RE } from '../shared/frontmatter';
import { handoutSettings, isHandout } from '../shared/handout';
import { parseChronology } from '../shared/chronology';
import { isArms } from '../shared/arms';
import { extractRelations } from '../shared/relations';
import { combatStats, foeLines, linkText, questInfo } from '../shared/campaign';
import { lifeYears, spansOf } from '../shared/history';
import { agendaOf } from '../shared/factions';
import { rumoursIn, tiesOf } from '../shared/lore';
import { readNameBook } from '../shared/names';
import { pathInfo, readWalks } from '../shared/makers';
import { noteDamage, readPlan } from '../shared/monsters';
import { replaceIn, type ReplaceOptions } from '../shared/replace';
import { recapSection } from '../shared/sessions';
import { linkTarget, mapInfo } from '../shared/maps';
import { parseCanvas, renameInCanvas } from '../shared/canvas';
import { calendarNote, noteDay, readCalendar } from '../shared/calendar';
import { searchNotes, type SearchHit } from '../shared/search';
import { bracketToLink, buildHealth, linkFirstMention, proseOf, wordCount, type HealthReport } from '../shared/health';
import { copyNote, copyPath } from '../shared/duplicate';
import { nameCounter, planRename, renamePaths, rewriteLinks } from '../shared/rename';
import { folderState, noteVisible, rulesFrom, setOverride, type Override, type VisibilityFile, type VisibilityInfo } from '../shared/visibility';

const IGNORED_DIRS = new Set(['node_modules', '.git', '.obsidian', '.trash']);

/** Whether a changed file (vault-relative) matters to the editor: not inside an ignored folder. */
export function watchedChange(rel: string): boolean {
  const parts = rel.replace(/\\/g, '/').split('/');
  // Fights and boards tell the windows themselves (see server/table.ts), many times a minute.
  if (parts[0] === '.worldforge' && parts[1] === 'table') return false;
  return !!rel && !parts.some((p) => IGNORED_DIRS.has(p));
}

const isTrue = (v: unknown) => v === true || (typeof v === 'string' && v.trim().toLowerCase() === 'true');
const isFalse = (v: unknown) => v === false || (typeof v === 'string' && v.trim().toLowerCase() === 'false');

/** Who is changing a note, for its history. */
export type Writer = 'you' | 'player' | 'assistant' | 'rename' | 'replace' | 'restore' | 'outside';

export interface PublishRules {
  /** Notes in these folders count as published unless they say `publish: false`. */
  publishFolders?: string[];
  /** Notes in these folders are never published. */
  excludeFolders?: string[];
  /** This note is the site's front page, and so always published. */
  home?: string;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);

/** A sortable year: `year:` if given, else the first number in `date:` (negative for "BC"-style eras). */
function yearOf(data: Record<string, unknown>): number | null {
  const y = data.year;
  if (typeof y === 'number' && Number.isFinite(y)) return y;
  const src = str(y) ?? str(data.date);
  if (!src) return null;
  const m = /-?\d+/.exec(src.replace(/,/g, ''));
  if (!m) return null;
  const n = Number(m[0]);
  return /\b(BC|BCE|B\.C\.|BE|before)\b/i.test(src) && n > 0 ? -n : n;
}

/** Plain-text opening of the player-visible body, for article cards. */
function excerptOf(body: string): string | null {
  const lines: string[] = [];
  let fence = false;
  for (const line of stripHidden(body, { secrets: true }).split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    const t = line.trim();
    if (fence || !t) {
      if (lines.length) break;
      continue;
    }
    if (/^(#|\||:::|---|!\[|<|\\page$)/i.test(t) || /^>\s*\[!/.test(t)) continue;
    // Navigation lines made only of links ("[[Home]] · [[Map]]") say nothing about the note.
    if (!lines.length && !t.replace(/!?\[\[[^\]]*\]\]|\[[^\]]*\]\([^)]*\)|[·•|,\-–—>\s]/g, '')) continue;
    lines.push(t);
  }
  const text = lines
    .join(' ')
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/!?\[\[([^\]]+)\]\]/g, (_m, t: string) => basename(t.split('#')[0]))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[>\-*+\d.\s]+/, '')
    .replace(/[*_`~]/g, '')
    .trim();
  if (!text) return null;
  return text.length > 180 ? text.slice(0, 177).replace(/\s+\S*$/, '') + '…' : text;
}

const imageTarget = (v: unknown): string | null => {
  const s = str(v);
  if (!s) return null;
  const m = /^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(s);
  return (m ? m[1] : s).trim();
};

/** A coat of arms, when it is a picture and not described in words. */
const armsTarget = (v: unknown): string | null => {
  const t = imageTarget(v);
  return t && IMAGE_FILE_RE.test(t) ? t : null;
};

export class Vault {
  readonly root: string;
  private cache: Promise<VaultIndex> | null = null;
  /** 'change' (paths: string[]) when files in the vault change, from any program. */
  readonly events = new EventEmitter();
  private pending = new Set<string>();
  private flush: ReturnType<typeof setTimeout> | null = null;
  private watcher: fs.FSWatcher | null = null;
  private again?: NodeJS.Timeout;
  private closed = false;
  /** Keeps what a note says before it is written over (see server/history.ts). */
  keep: ((rel: string, next: string, by: Writer) => Promise<void>) | null = null;
  private publishFolders: string[];
  private excludeFolders: string[];
  private home: string | null;

  constructor(root: string, opts: { watch?: boolean; publish?: PublishRules } = {}) {
    this.root = path.resolve(root);
    this.publishFolders = opts.publish?.publishFolders ?? [];
    this.excludeFolders = opts.publish?.excludeFolders ?? [];
    this.home = opts.publish?.home ? opts.publish.home.replace(/\\/g, '/').toLowerCase() : null;
    if (!fs.existsSync(this.root) || !fs.statSync(this.root).isDirectory()) {
      throw new Error(`Vault folder not found: ${this.root}`);
    }
    // Every open editor window listens; don't warn about many listeners.
    this.events.setMaxListeners(0);
    if (opts.watch !== false) this.watch();
  }

  /** Again after a while, when the folder went away: a drive that was unplugged, or a folder being replaced. */
  private watchLater(): void {
    this.watcher?.close();
    this.watcher = null;
    this.cache = null;
    if (this.closed) return;
    clearTimeout(this.again);
    this.again = setTimeout(() => {
      if (!fs.existsSync(this.root)) return this.watchLater();
      this.watch();
      this.events.emit('change', []);
    }, 5000);
    this.again.unref();
  }

  private watch(): void {
    try {
      this.watcher = fs.watch(this.root, { recursive: true }, (_event, file) => {
        this.cache = null;
        const rel = typeof file === 'string' ? file.replace(/\\/g, '/') : '';
        if (rel && !watchedChange(rel)) return;
        if (rel) this.pending.add(rel);
        // One event per burst: saving in Obsidian or moving a folder touches many files at once.
        if (this.flush) clearTimeout(this.flush);
        this.flush = setTimeout(() => {
          this.flush = null;
          const paths = [...this.pending];
          this.pending.clear();
          this.events.emit('change', paths);
        }, 250);
      });
      this.watcher.on('error', () => this.watchLater());
    } catch {
      // Watching is a nice-to-have; writes through the API still invalidate the cache.
    }
  }

  /** Stops watching the vault folder. */
  close(): void {
    this.closed = true;
    clearTimeout(this.again);
    this.watcher?.close();
    this.watcher = null;
    if (this.flush) clearTimeout(this.flush);
    this.flush = null;
  }

  get name(): string {
    return path.basename(this.root);
  }

  /** Resolves a vault-relative path, refusing anything that escapes the vault. */
  resolve(rel: string): string {
    if (typeof rel !== 'string' || !rel || rel.includes('\0')) throw new HttpError(400, 'Missing path');
    const abs = path.resolve(this.root, rel);
    if (!abs.startsWith(this.root + path.sep)) throw new HttpError(400, 'Path is outside the vault');
    const parts = path.relative(this.root, abs).split(path.sep);
    if (parts.some((p) => IGNORED_DIRS.has(p))) throw new HttpError(400, 'Path is in an ignored folder');
    return abs;
  }

  /** Uses Obsidian's own template folder setting when the vault has one. */
  async templatesFolder(): Promise<string> {
    try {
      const raw = await fsp.readFile(path.join(this.root, '.obsidian', 'templates.json'), 'utf8');
      const folder = (JSON.parse(raw) as { folder?: string }).folder;
      if (folder) return folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    } catch {
      // fall through
    }
    return '_templates';
  }

  private async walk(dir = this.root, out: string[] = []): Promise<string[]> {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.name.startsWith('.') || IGNORED_DIRS.has(e.name)) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) await this.walk(abs, out);
      else if (e.isFile()) out.push(path.relative(this.root, abs).split(path.sep).join('/'));
    }
    return out;
  }

  index(): Promise<VaultIndex> {
    if (!this.cache) {
      this.cache = this.build().catch((e) => {
        this.cache = null;
        throw e;
      });
    }
    return this.cache;
  }

  private get visibilityPath() {
    return path.join(this.root, '.worldforge', 'visibility.json');
  }

  /** The eye-toggle overrides stored in the vault (see shared/visibility.ts). */
  async readVisibility(): Promise<VisibilityFile> {
    try {
      const raw = JSON.parse(await fsp.readFile(this.visibilityPath, 'utf8')) as Partial<VisibilityFile>;
      const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []);
      return { hidden: list(raw.hidden), shown: list(raw.shown) };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { hidden: [], shown: [] };
      throw new HttpError(500, `Could not read .worldforge/visibility.json: ${(e as Error).message}`);
    }
  }

  private visibilityInfo(file: VisibilityFile): VisibilityInfo {
    return { ...file, publishFolders: this.publishFolders, excludeFolders: this.excludeFolders };
  }

  /** Hides or shows a folder or note for players; `null` goes back to the inherited setting. */
  async setVisibility(rel: string, state: Override | null): Promise<void> {
    const abs = this.resolve(rel);
    let stat: fs.Stats;
    try {
      stat = await fsp.stat(abs);
    } catch {
      throw new HttpError(404, `Not found: ${rel}`);
    }
    const clean = path.relative(this.root, abs).split(path.sep).join('/');
    const file = await this.readVisibility();
    const rules = rulesFrom(this.visibilityInfo(file));
    let inheritedState;
    if (stat.isDirectory()) inheritedState = folderState(clean, rules, true).state;
    else if (clean.toLowerCase().endsWith('.md')) {
      const { data } = splitFrontmatter(await fsp.readFile(abs, 'utf8'));
      inheritedState = noteVisible(clean, this.flags(clean, data), rules, true) ? ('shown' as const) : ('hidden' as const);
    } else throw new HttpError(400, 'Only folders and notes can be hidden');
    const next = setOverride(file, clean, state, inheritedState);
    await this.writeJson(this.visibilityPath, next);
  }

  // ---- Images -------------------------------------------------------------

  private get imagesPath() {
    return path.join(this.root, '.worldforge', 'images.json');
  }

  /** Cover images chosen in the editor, by category slug path ('npcs', 'npcs/thornwick'). */
  async readCategoryImages(): Promise<Record<string, string>> {
    try {
      const raw = JSON.parse(await fsp.readFile(this.imagesPath, 'utf8')) as { categories?: Record<string, unknown> };
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw.categories ?? {})) if (typeof v === 'string' && v) out[k] = v;
      return out;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw new HttpError(500, `Could not read .worldforge/images.json: ${(e as Error).message}`);
    }
  }

  async setCategoryImage(slugPath: string, image: string | null): Promise<void> {
    if (!/^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(slugPath)) throw new HttpError(400, 'Bad category');
    if (image !== null) {
      if (!IMAGE_FILE_RE.test(image)) throw new HttpError(400, 'Not an image file');
      if (!fs.existsSync(this.resolve(image))) throw new HttpError(404, `Image not found: ${image}`);
    }
    const categories = await this.readCategoryImages();
    if (image) categories[slugPath] = image;
    else delete categories[slugPath];
    await this.writeJson(this.imagesPath, { categories });
  }

  private async writeJson(file: string, value: unknown) {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
    await fsp.rename(tmp, file);
    this.cache = null;
  }

  /** Where new attachments go, following Obsidian's "Default location for new attachments". */
  private async attachmentFolder(notePath: string | null): Promise<string> {
    let setting = '/';
    try {
      const app = JSON.parse(await fsp.readFile(path.join(this.root, '.obsidian', 'app.json'), 'utf8')) as { attachmentFolderPath?: string };
      if (typeof app.attachmentFolderPath === 'string') setting = app.attachmentFolderPath;
    } catch {
      // no setting: vault root, like Obsidian
    }
    const noteDir = notePath && notePath.includes('/') ? notePath.slice(0, notePath.lastIndexOf('/')) : '';
    if (setting === '/' || setting === '') return '';
    if (setting === './') return noteDir;
    if (setting.startsWith('./')) return [noteDir, setting.slice(2)].filter(Boolean).join('/');
    return setting.replace(/^\/+|\/+$/g, '');
  }

  /** Saves an uploaded image into the attachment folder; never overwrites. Returns its vault path. */
  async upload(fileName: string, data: Buffer, notePath: string | null): Promise<string> {
    const ext = (/\.[a-z0-9]+$/i.exec(fileName)?.[0] ?? '').toLowerCase();
    if (!IMAGE_FILE_RE.test(ext)) throw new HttpError(400, 'Only images can be uploaded (png, jpg, webp, gif, svg, avif)');
    if (!data.length) throw new HttpError(400, 'Empty file');
    const stem =
      fileName
        .slice(0, -ext.length)
        .replace(/[\\/:*?"<>|#^[\]]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80) || 'image';
    const folder = await this.attachmentFolder(notePath);
    for (let i = 0; i < 1000; i++) {
      const rel = [folder, `${stem}${i ? ` ${i}` : ''}${ext}`].filter(Boolean).join('/');
      const abs = this.resolve(rel);
      await fsp.mkdir(path.dirname(abs), { recursive: true });
      try {
        await fsp.writeFile(abs, data, { flag: 'wx' });
        this.cache = null;
        return rel;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      }
    }
    throw new HttpError(409, 'Too many files with that name');
  }

  private flags(rel: string, data: Record<string, unknown>) {
    return {
      publish: isTrue(data.publish) ? true : isFalse(data.publish) ? false : null,
      home: isTrue(data.home) || rel.toLowerCase() === this.home,
    };
  }

  private async build(): Promise<VaultIndex> {
    const visibility = this.visibilityInfo(await this.readVisibility());
    const rules = rulesFrom(visibility);
    const files = await this.walk();
    const mdFiles = files.filter((f) => f.toLowerCase().endsWith('.md'));

    const loaded: { meta: NoteMeta; body: string; data: Record<string, unknown> }[] = [];
    for (let i = 0; i < mdFiles.length; i += 64) {
      const batch = await Promise.all(
        mdFiles.slice(i, i + 64).map(async (rel) => {
          const abs = path.join(this.root, rel);
          const [raw, stat] = await Promise.all([fsp.readFile(abs, 'utf8'), fsp.stat(abs)]);
          const { data, body } = splitFrontmatter(raw);
          const lower = rel.toLowerCase();
          const flags = this.flags(rel, data);
          const isHome = flags.home;
          const publish = noteVisible(rel, flags, rules);
          const meta: NoteMeta = {
            path: rel,
            title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : basename(rel).replace(/\.md$/i, ''),
            type: typeof data.type === 'string' && data.type.trim() ? data.type.trim().toLowerCase() : null,
            aliases: toStringList(data.aliases),
            tags: toStringList(data.tags).map((t) => t.replace(/^#/, '')),
            summary: typeof data.summary === 'string' && data.summary.trim() ? data.summary.trim() : null,
            // A handout in an unknown script must not be readable on its card or in search.
            excerpt: isHandout(data.type) && handoutSettings(data).script ? null : excerptOf(body),
            // Cards fall back to the first image players can see in the article.
            image: imageTarget(data.image) ?? armsTarget(data.arms) ?? firstEmbeddedImage(stripHidden(body, { secrets: true })),
            banner: imageTarget(data.banner ?? data.cover),
            date: str(data.date),
            year: yearOf(data),
            endYear: data.end != null || data.end_year != null ? yearOf({ year: data.end ?? data.end_year }) : null,
            publish,
            gm: isTrue(data.gm),
            home: isHome,
            drawing: data['excalidraw-plugin'] != null || lower.endsWith('.excalidraw.md'),
            links: [],
            publicLinks: [],
            unresolved: [],
            mtime: stat.mtimeMs,
          };
          if (meta.type) {
            meta.filled = Object.entries(data).flatMap(([k, v]) => (v == null || v === '' || (Array.isArray(v) && !v.some((x) => x != null && x !== '')) || (typeof v === 'string' && !v.trim()) ? [] : [k.toLowerCase()]));
            meta.words = wordCount(proseOf(body));
          }
          const color = /^\s*(#[0-9a-f]{3}(?:[0-9a-f]{3})?|[a-z]{3,20})\s*$/i.exec(str(data.color ?? data.colour) ?? '')?.[1];
          if (color) meta.color = color;
          if (typeof data.foundry_sheet === 'string' && data.foundry_sheet) meta.sheet = data.foundry_sheet;
          const arms = armsTarget(data.arms);
          if (arms) meta.arms = arms;
          const recapRaw = typeof data.recap === 'string' && data.recap.trim() ? data.recap : recapSection(body);
          if (recapRaw) meta.recap = { gm: stripHidden(recapRaw, { secrets: false }).trim(), player: stripHidden(recapRaw, { secrets: true }).trim() };
          const map = mapInfo(data, body, stripHidden(body, { secrets: true }));
          if (map) meta.map = map;
          else if (typeof data.map === 'string' && /\[\[/.test(data.map)) meta.mapLink = linkTarget(data.map);
          if (meta.type === 'calendar') meta.calendar = readCalendar(data) ?? undefined;
          if (meta.type === 'quest') meta.quest = questInfo(data, body);
          if (meta.type === 'item') meta.item = { kind: linkText(str(data.item_type) ?? ''), rarity: linkText(str(data.rarity) ?? ''), owner: linkText(str(data.owner) ?? '') };
          const learns = meta.drawing ? null : pathInfo(data.type, raw);
          if (learns) meta.heroicPath = learns;
          const agenda = agendaOf(data);
          if (agenda) meta.agenda = agenda;
          if (/^(culture|language|species)$/.test(meta.type ?? '')) meta.names = readNameBook(body);
          if (/^(settlement|location|building)$/.test(meta.type ?? '')) {
            const rumours = rumoursIn(body);
            if (rumours.length) meta.rumours = rumours;
          }
          if (/^(dead|deceased|died|killed|slain)\b/i.test(str(data.status) ?? '')) meta.dead = true;
          const combat = combatStats(data.stats, body);
          if (combat) meta.combat = { ...combat, damage: noteDamage(data, raw) ?? undefined };
          if (meta.type === 'encounter') {
            meta.foes = foeLines(data.foes);
            meta.plan = readPlan(data);
          }
          const player = str(data.player ?? data.played_by);
          if (player) meta.player = player.replace(/^\[\[|\]\]$/g, '');
          const attended = toStringList(data.attended ?? data.present).map(linkText);
          if (attended.length) meta.attended = attended;
          const deaths = toStringList(data.deaths).map(linkText);
          if (deaths.length) meta.deaths = deaths;
          if (typeof data.party === 'boolean') meta.party = data.party;
          else if (/^(dead|deceased|died|killed|retired|left)\b/i.test(str(data.status) ?? '')) meta.party = false;
          const revealTo = toStringList(data.reveal_to ?? data.revealTo);
          if (revealTo.length) meta.revealTo = revealTo;
          const named = new Set(revealTo);
          for (const m of body.matchAll(/^\s*:::\s*secret\b(.*)$/gim)) secretFor(m[1])?.forEach((n) => named.add(n));
          if (named.size) meta.forPlayers = [...named];
          const tl = String(data.timeline ?? '').toLowerCase();
          if (tl !== 'false' && !lower.endsWith('.excalidraw.md')) {
            const force = tl === 'chronology' || tl === 'true';
            const gmChron = parseChronology(stripHidden(body, { secrets: false }), { force });
            if (gmChron) {
              meta.chronology = gmChron;
              meta.publicChronology = parseChronology(stripHidden(body, { secrets: true }), { force: true });
            }
          }
          return { meta, body, data };
        }),
      );
      loaded.push(...batch);
    }

    const resolver = createResolver(loaded.map((l) => l.meta), files);
    const templates = `${(await this.templatesFolder()).toLowerCase()}/`;
    const cal = calendarNote(loaded.map((l) => l.meta).filter((m) => !m.path.toLowerCase().startsWith(templates)))?.calendar;
    for (const { meta, body, data } of loaded) {
      // With a calendar, "12 Thaw 1884" is a day in 1884, not the year 12.
      const day = cal ? noteDay(cal, data, meta.type) : null;
      if (day) {
        meta.day = day;
        if (data.year == null) meta.year = day.y;
      }
      const rels = extractRelations(data).flatMap((r) => {
        const p = resolver.note(r.target);
        return p && p !== meta.path ? [{ kind: r.kind, path: p, gm: r.gm, ...(r.label ? { label: r.label } : {}) }] : [];
      });
      if (rels.length) meta.relations = rels;
      const ties = tiesOf(data, meta.type, (t) => {
        const p = resolver.note(t);
        return p && p !== meta.path ? p : null;
      });
      if (ties.length) meta.ties = ties;
      const spans = spansOf(data, (t) => resolver.note(t));
      if (spans.length) meta.spans = spans;
      const life = lifeYears(data, cal);
      if (life) meta.life = life;
      const walks = readWalks(data).flatMap((w) => {
        const p = resolver.note(w.target);
        return p && p !== meta.path ? [{ path: p, tiers: w.tiers }] : [];
      });
      if (walks.length) meta.walks = walks;
      const links = new Set<string>();
      const unresolved = new Set<string>();
      for (const l of extractWikilinks(stripHidden(body, { secrets: false }))) {
        if (!l.target) continue;
        const hit = resolver.note(l.target) ?? resolver.file(l.target);
        if (hit) {
          if (hit.toLowerCase().endsWith('.md') && hit !== meta.path) links.add(hit);
        } else if (!resolver.folder(l.target)) unresolved.add(l.target);
      }
      const publicLinks = new Set<string>();
      for (const l of extractWikilinks(stripHidden(body, { secrets: true }))) {
        const hit = l.target ? resolver.note(l.target) : null;
        if (hit && hit !== meta.path) publicLinks.add(hit);
      }
      meta.links = [...links];
      meta.publicLinks = [...publicLinks];
      meta.unresolved = [...unresolved];
    }

    return { notes: loaded.map((l) => l.meta), files, visibility, categoryImages: await this.readCategoryImages() };
  }

  async read(rel: string): Promise<string> {
    const abs = this.resolveNote(rel);
    try {
      return await fsp.readFile(abs, 'utf8');
    } catch {
      throw new HttpError(404, `Note not found: ${rel}`);
    }
  }

  private resolveBoard(rel: string): string {
    if (!/\.canvas$/i.test(rel)) throw new HttpError(400, 'Only .canvas whiteboards can be opened here');
    return this.resolve(rel);
  }

  /** A whiteboard, with its time of change and what Obsidian puts before this vault's paths when it is opened a folder up. */
  async readBoard(rel: string): Promise<{ text: string; mtime: number; prefix: string }> {
    const abs = this.resolveBoard(rel);
    try {
      const [text, stat] = await Promise.all([fsp.readFile(abs, 'utf8'), fsp.stat(abs)]);
      let prefix = '';
      let dir = this.root;
      for (let i = 0; i < 3 && !fs.existsSync(path.join(dir, '.obsidian')); i++) {
        prefix = `${path.basename(dir)}/${prefix}`;
        dir = path.dirname(dir);
      }
      return { text, mtime: stat.mtimeMs, prefix: fs.existsSync(path.join(dir, '.obsidian')) ? prefix : '' };
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(404, `Whiteboard not found: ${rel}`);
    }
  }

  /** Saves a whiteboard. `base` is the time of change it was read with (0: a new board): a newer file is never overwritten. */
  async writeBoard(rel: string, text: string, base: number): Promise<number> {
    const abs = this.resolveBoard(rel);
    try {
      parseCanvas(text);
    } catch {
      throw new HttpError(400, 'Not a whiteboard');
    }
    const now = await fsp.stat(abs).then((s) => s.mtimeMs, () => null);
    if (!base && now !== null) throw new HttpError(409, `There is already a whiteboard at ${rel}`);
    if (base && now === null) throw new HttpError(404, `Whiteboard not found: ${rel}`);
    if (base && Math.abs(now! - base) > 1) throw new HttpError(409, 'The whiteboard was changed in another program');
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, text, base ? 'utf8' : { encoding: 'utf8', flag: 'wx' });
    this.cache = null;
    return (await fsp.stat(abs)).mtimeMs;
  }

  /** Every coat of arms made here (an SVG with its design inside), the last changed first. */
  async listArms(): Promise<{ path: string; mtime: number }[]> {
    const svgs = (await this.index()).files.filter((f) => /\.svg$/i.test(f));
    const found = await Promise.all(
      svgs.map(async (rel) => {
        const file = await fsp.open(path.join(this.root, rel), 'r').catch(() => null);
        if (!file) return null;
        try {
          const { buffer, bytesRead } = await file.read(Buffer.alloc(400), 0, 400, 0);
          return isArms(buffer.toString('utf8', 0, bytesRead)) ? { path: rel, mtime: (await file.stat()).mtimeMs } : null;
        } finally {
          await file.close();
        }
      }),
    );
    return found.filter((f) => f !== null).sort((a, b) => b.mtime - a.mtime);
  }

  /** Saves a changed coat of arms over itself; never over any other file, or one changed since `base`. */
  async writeArms(rel: string, svg: string, base: number): Promise<number> {
    if (!/\.svg$/i.test(rel)) throw new HttpError(400, 'Not a coat of arms');
    const abs = this.resolve(rel);
    const now = await fsp.stat(abs).then((s) => s.mtimeMs, () => null);
    if (now === null) throw new HttpError(404, `Coat of arms not found: ${rel}`);
    if (!isArms(await fsp.readFile(abs, 'utf8'))) throw new HttpError(400, 'That picture wasn’t made here, so it was left as it is');
    if (Math.abs(now - base) > 1) throw new HttpError(409, 'It was changed in another window');
    await fsp.writeFile(abs, svg, 'utf8');
    this.cache = null;
    return (await fsp.stat(abs)).mtimeMs;
  }

  /** Files were changed other than through this class. */
  changed(): void {
    this.cache = null;
  }

  async write(rel: string, content: string, by: Writer = 'you'): Promise<void> {
    const abs = this.resolveNote(rel);
    await this.keep?.(path.relative(this.root, abs).split(path.sep).join('/'), content, by);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, content, 'utf8');
    this.cache = null;
  }

  async create(rel: string, content: string): Promise<void> {
    const abs = this.resolveNote(rel);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    try {
      await fsp.writeFile(abs, content, { encoding: 'utf8', flag: 'wx' });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new HttpError(409, `A note already exists at ${rel}`);
      throw e;
    }
    this.cache = null;
  }

  /**
   * Renames or moves a note, attachment or folder and rewrites every link to
   * what moved. Returns the notes whose links changed.
   */
  /** Copies one file, beside it. Links to the first stay with the first. */
  async duplicate(rel: string): Promise<{ path: string }> {
    const from = path.relative(this.root, this.resolve(rel)).split(path.sep).join('/');
    const { files } = await this.index();
    if (!files.includes(from)) throw new HttpError(404, `Not found: ${from}`);
    const to = copyPath(files, from);
    const data = await fsp.readFile(path.join(this.root, from));
    // Before the copy is there: one of something hidden from players is hidden too.
    const vis = await this.readVisibility();
    const same = (p: string) => p.toLowerCase() === from.toLowerCase();
    const next = { hidden: vis.hidden.some(same) ? [...vis.hidden, to] : vis.hidden, shown: vis.shown.some(same) ? [...vis.shown, to] : vis.shown };
    if (next.hidden !== vis.hidden || next.shown !== vis.shown) await this.writeJson(this.visibilityPath, next);
    try {
      await fsp.writeFile(path.join(this.root, to), /\.md$/i.test(from) ? copyNote(data.toString('utf8'), from, to) : data, { flag: 'wx' });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new HttpError(409, `Something already exists at ${to}`);
      throw e;
    }
    this.cache = null;
    return { path: to };
  }

  async rename(fromRel: string, toRel: string): Promise<{ moved: number; updated: string[] }> {
    const fromAbs = this.resolve(fromRel);
    const toAbs = this.resolve(toRel);
    const from = path.relative(this.root, fromAbs).split(path.sep).join('/');
    const to = path.relative(this.root, toAbs).split(path.sep).join('/');
    let stat: fs.Stats;
    try {
      stat = await fsp.stat(fromAbs);
    } catch {
      throw new HttpError(404, `Not found: ${from}`);
    }
    if (from === to) return { moved: 0, updated: [] };
    // A case-only rename (Ann → ann) is fine; anything else must not overwrite.
    if (fs.existsSync(toAbs) && from.toLowerCase() !== to.toLowerCase()) throw new HttpError(409, `Something already exists at ${to}`);
    if (stat.isDirectory() && (to.toLowerCase() + '/').startsWith(from.toLowerCase() + '/')) throw new HttpError(400, 'A folder cannot move inside itself');
    if (stat.isFile() && from.toLowerCase().endsWith('.md') !== to.toLowerCase().endsWith('.md')) throw new HttpError(400, 'Keep the .md extension when renaming a note');

    const idx = await this.index();
    const renames = planRename(idx.files, from, to);
    if (!renames.size) throw new HttpError(400, 'Nothing to rename');
    const resolver = createResolver(idx.notes, idx.files);
    const count = nameCounter(idx.files, renames);

    // Rewrite links first (in the notes' current locations), then move.
    const updated: string[] = [];
    for (const n of idx.notes) {
      const abs = path.join(this.root, n.path);
      const raw = await fsp.readFile(abs, 'utf8');
      const { text, changed } = rewriteLinks(raw, resolver, renames, count);
      if (changed) {
        await this.keep?.(n.path, text, 'rename');
        await fsp.writeFile(abs, text, 'utf8');
        updated.push(renames.get(n.path) ?? n.path);
      }
    }
    for (const file of idx.files.filter((f) => /\.canvas$/i.test(f))) {
      const abs = path.join(this.root, file);
      const next = renameInCanvas(await fsp.readFile(abs, 'utf8'), resolver, renames, count);
      if (next !== null) {
        await fsp.writeFile(abs, next, 'utf8');
        updated.push(renames.get(file) ?? file);
      }
    }
    // Move file by file: on Windows a watched folder can't be renamed as a whole.
    for (const [oldRel, newRel] of renames) {
      const dest = path.join(this.root, newRel);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.rename(path.join(this.root, oldRel), dest);
    }
    if (stat.isDirectory()) await this.removeEmptyDirs(fromAbs);

    const vis = await this.readVisibility();
    const nextVis = { hidden: renamePaths(vis.hidden, from, to), shown: renamePaths(vis.shown, from, to) };
    if (JSON.stringify(nextVis) !== JSON.stringify(vis)) await this.writeJson(this.visibilityPath, nextVis);
    const hs = await this.readHealthSettings();
    if (hs.ignoreMentions.length) {
      const nextIgnore = renamePaths(hs.ignoreMentions, from, to);
      if (JSON.stringify(nextIgnore) !== JSON.stringify(hs.ignoreMentions)) await this.writeJson(this.healthPath, { ignoreMentions: nextIgnore });
    }
    const covers = await this.readCategoryImages();
    const nextCovers = Object.fromEntries(Object.entries(covers).map(([k, v]) => [k, renamePaths([v], from, to)[0]]));
    if (JSON.stringify(nextCovers) !== JSON.stringify(covers)) await this.writeJson(this.imagesPath, { categories: nextCovers });

    this.cache = null;
    this.events.emit('renamed', { renames, from, to });
    return { moved: renames.size, updated };
  }

  /** Text of notes already read for a search, until they change. */
  private texts = new Map<string, { mtime: number; body: string }>();

  async search(query: string): Promise<SearchHit[]> {
    const { notes } = await this.index();
    const live = notes.filter((n) => !n.drawing);
    for (let i = 0; i < live.length; i += 64)
      await Promise.all(
        live.slice(i, i + 64).map(async (n) => {
          if (this.texts.get(n.path)?.mtime === n.mtime) return;
          const raw = await fsp.readFile(path.join(this.root, n.path), 'utf8').catch(() => '');
          this.texts.set(n.path, { mtime: n.mtime, body: splitFrontmatter(raw).body });
        }),
      );
    return searchNotes(live.map((n) => ({ path: n.path, title: n.title, aliases: n.aliases, body: this.texts.get(n.path)?.body ?? '' })), query);
  }

  // ---- Find and replace ---------------------------------------------------------

  /** Every note the words are in. Nothing is changed. */
  async findReplace(o: ReplaceOptions): Promise<ReplaceHit[]> {
    const { notes } = await this.index();
    const out: ReplaceHit[] = [];
    const live = notes.filter((n) => !n.drawing);
    for (let i = 0; i < live.length; i += 64)
      await Promise.all(
        live.slice(i, i + 64).map(async (n) => {
          const abs = path.join(this.root, n.path);
          const mtime = (await fsp.stat(abs)).mtimeMs;
          const r = replaceIn(await fsp.readFile(abs, 'utf8'), o);
          if (r.count || r.kept) out.push({ path: n.path, title: n.title, count: r.count, kept: r.kept, sample: r.sample, mtime });
        }),
      );
    return out.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  }

  private lastReplace: { path: string; before: string; after: string }[] = [];

  /** Changes the chosen notes, leaving any that were edited since they were looked at. */
  async replaceAll(o: ReplaceOptions, chosen: { path: string; mtime: number }[]): Promise<{ changed: string[]; skipped: string[] }> {
    const known = new Set((await this.index()).notes.filter((n) => !n.drawing).map((n) => n.path));
    const changed: string[] = [];
    const skipped: string[] = [];
    const done: typeof this.lastReplace = [];
    this.lastReplace = done;
    for (const c of chosen) {
      if (!known.has(c.path) || (await fsp.stat(path.join(this.root, c.path))).mtimeMs !== c.mtime) {
        skipped.push(c.path);
        continue;
      }
      const before = await fsp.readFile(path.join(this.root, c.path), 'utf8');
      const { text, count } = replaceIn(before, o);
      if (!count) continue;
      await this.write(c.path, text, 'replace');
      done.push({ path: c.path, before, after: text });
      changed.push(c.path);
    }
    return { changed, skipped };
  }

  /** Puts back what the last find and replace changed, except notes edited since. */
  async undoReplace(): Promise<{ changed: string[]; skipped: string[] }> {
    const changed: string[] = [];
    const skipped: string[] = [];
    for (const { path: rel, before, after } of this.lastReplace) {
      const now = await fsp.readFile(path.join(this.root, rel), 'utf8').catch(() => null);
      if (now !== after) skipped.push(rel);
      else {
        await this.write(rel, before, 'restore');
        changed.push(rel);
      }
    }
    this.lastReplace = [];
    return { changed, skipped };
  }

  // ---- Vault health -----------------------------------------------------------

  private get healthPath() {
    return path.join(this.root, '.worldforge', 'health.json');
  }

  private async readHealthSettings(): Promise<{ ignoreMentions: string[] }> {
    try {
      const raw = JSON.parse(await fsp.readFile(this.healthPath, 'utf8')) as { ignoreMentions?: unknown };
      return { ignoreMentions: Array.isArray(raw.ignoreMentions) ? raw.ignoreMentions.filter((x): x is string => typeof x === 'string') : [] };
    } catch {
      return { ignoreMentions: [] };
    }
  }

  /** Broken links, empty notes, orphans, duplicate names and unlinked mentions. */
  async health(): Promise<HealthReport & { ignored: string[] }> {
    const idx = await this.index();
    const templates = (await this.templatesFolder()).toLowerCase() + '/';
    const notes = idx.notes.filter((n) => !n.drawing && !n.path.toLowerCase().startsWith(templates));
    const bodies = await Promise.all(notes.map((n) => fsp.readFile(path.join(this.root, n.path), 'utf8')));
    const settings = await this.readHealthSettings();
    const report = buildHealth(
      notes.map((n, i) => ({ path: n.path, title: n.title, aliases: n.aliases, body: bodies[i], hub: n.home || /\b(home|index|hub|overview|journal)\b/i.test(n.title) })),
      createResolver(idx.notes, idx.files),
      settings,
    );
    return { ...report, ignored: settings.ignoreMentions };
  }

  /** Links the first plain mention of `phrase` in `notePath` to the note at `targetPath`. */
  async linkMention(notePath: string, phrase: string, targetPath: string): Promise<boolean> {
    const idx = await this.index();
    if (!idx.notes.some((n) => n.path === targetPath)) throw new HttpError(404, `Not found: ${targetPath}`);
    const name = basename(targetPath).replace(/\.md$/i, '');
    const unique = idx.notes.filter((n) => basename(n.path).replace(/\.md$/i, '').toLowerCase() === name.toLowerCase()).length === 1;
    const raw = await this.read(notePath);
    const next = linkFirstMention(raw, phrase, unique ? name : targetPath.replace(/\.md$/i, ''));
    if (next == null) return false;
    await this.write(notePath, next);
    return true;
  }

  /** Turns "[Name]" in a note into a real link, to the note of that name if there is one. */
  async linkBracket(notePath: string, text: string): Promise<boolean> {
    const idx = await this.index();
    const hit = createResolver(idx.notes, idx.files).note(text);
    const name = hit ? basename(hit).replace(/\.md$/i, '') : text;
    const unique = !hit || idx.notes.filter((n) => basename(n.path).replace(/\.md$/i, '').toLowerCase() === name.toLowerCase()).length === 1;
    const raw = await this.read(notePath);
    const next = bracketToLink(raw, text, unique ? name : hit!.replace(/\.md$/i, ''));
    if (next === raw) return false;
    await this.write(notePath, next);
    return true;
  }

  /** Stops suggesting links to a note (or brings suggestions back). */
  async ignoreMentions(targetPath: string, ignore: boolean): Promise<void> {
    const settings = await this.readHealthSettings();
    const set = new Set(settings.ignoreMentions);
    if (ignore) set.add(targetPath);
    else set.delete(targetPath);
    await this.writeJson(this.healthPath, { ignoreMentions: [...set].sort() });
  }

  /**
   * Deletes a note, attachment or folder by moving it into the vault's .trash folder (where
   * Obsidian's own trash goes), keeping its path inside, so it can be restored. Links to it are
   * left as they are and show as missing.
   */
  async trash(rel: string): Promise<{ path: string; trashed: string; files: number }> {
    const abs = this.resolve(rel);
    const from = path.relative(this.root, abs).split(path.sep).join('/');
    if (from.split('/')[0].toLowerCase() === '.worldforge') throw new HttpError(400, 'Worldforge’s own settings can’t be deleted here');
    let stat: fs.Stats;
    try {
      stat = await fsp.stat(abs);
    } catch {
      throw new HttpError(404, `Not found: ${from}`);
    }
    // .trash/<path>, or .trash/<path> 2, 3… if something by that name was deleted before.
    const ext = stat.isFile() ? path.posix.extname(from) : '';
    const stem = from.slice(0, from.length - ext.length);
    let trashed = `.trash/${from}`;
    for (let n = 2; fs.existsSync(path.join(this.root, trashed)); n++) trashed = `.trash/${stem} ${n}${ext}`;
    const files = await this.moveTree(abs, path.join(this.root, trashed));
    this.cache = null;
    return { path: from, trashed, files };
  }

  /** Puts something deleted with trash() back where it was. */
  async restore(trashed: string, rel: string): Promise<{ path: string }> {
    const src = path.resolve(this.root, trashed);
    const trashRoot = path.join(this.root, '.trash');
    if (typeof trashed !== 'string' || !src.startsWith(trashRoot + path.sep)) throw new HttpError(400, 'Not in the vault’s trash');
    if (!fs.existsSync(src)) throw new HttpError(404, 'It is no longer in the trash');
    const dest = this.resolve(rel);
    if (fs.existsSync(dest)) throw new HttpError(409, `Something already exists at ${rel}`);
    await this.moveTree(src, dest);
    // Tidy the folders it leaves empty in the trash.
    for (let dir = path.dirname(src); dir.startsWith(trashRoot + path.sep); dir = path.dirname(dir)) {
      try {
        await fsp.rmdir(dir);
      } catch {
        break;
      }
    }
    this.cache = null;
    return { path: path.relative(this.root, dest).split(path.sep).join('/') };
  }

  /** Moves a file, or a folder file by file (on Windows a watched folder can't be renamed whole). Returns the file count. */
  private async moveTree(src: string, dest: string): Promise<number> {
    const stat = await fsp.stat(src);
    if (stat.isFile()) {
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.rename(src, dest);
      return 1;
    }
    let count = 0;
    await fsp.mkdir(dest, { recursive: true });
    for (const e of await fsp.readdir(src, { withFileTypes: true })) {
      count += await this.moveTree(path.join(src, e.name), path.join(dest, e.name));
    }
    await this.removeEmptyDirs(src);
    return count;
  }

  private async removeEmptyDirs(dir: string): Promise<void> {
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) if (e.isDirectory()) await this.removeEmptyDirs(path.join(dir, e.name));
    try {
      await fsp.rmdir(dir);
    } catch {
      // not empty (or held open): leave it
    }
  }

  private resolveNote(rel: string): string {
    if (!rel?.toLowerCase().endsWith('.md')) throw new HttpError(400, 'Notes must be .md files');
    return this.resolve(rel);
  }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
