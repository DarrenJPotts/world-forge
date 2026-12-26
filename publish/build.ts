/**
 * Builds a static, read-only player site from the vault.
 *
 * Only published notes are included (`publish: true`, a publish folder, or the
 * home note), never `gm: true` notes, drawings or templates. Secret blocks, GM
 * heading sections, %% comments %%, HTML comments, gm_/secret_ fields and GM
 * map pins are removed, and links to unpublished notes become plain text, so
 * the site never reveals that a hidden article exists.
 *
 * Player editions: `npm run site:build -- --player Ilsa` (or `--players` for
 * every player in the config, plus the shared site) builds a copy into
 * <outDir>-ilsa that also has the `:::secret for=Ilsa` blocks and the notes
 * with `reveal_to: [Ilsa]`.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../server/config';
import { Vault } from '../server/vault';
import { createResolver, basename } from '../shared/resolver';
import { escapeHtml, samePlayer, slugify, type RenderEnv } from '../shared/markdown';
import { build as esbuild } from 'esbuild';
import {
  allCategoryNodes, categorize, findCategoryCover, renderArticlePage, renderCategoryPage, renderHomePage,
  renderFamiliesPage, renderRelationsPage, renderSessionsPage, renderTimelinePage, timelineData, type PageContext,
} from '../shared/layout';
import { calendarNote } from '../shared/calendar';
import { categoryOf, type NoteMeta } from '../shared/types';
import { plain } from '../shared/maps';
import { isHandout } from '../shared/handout';
import { relationIndex } from '../shared/relations';
import { families } from '../shared/family';
import { sessionList } from '../shared/sessions';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const MARKER = '.worldforge-site';

const FONTS = [
  ['@fontsource/im-fell-english/files/im-fell-english-latin-400-normal.woff2', 'IM Fell English', 400, 'normal'],
  ['@fontsource/eb-garamond/files/eb-garamond-latin-500-italic.woff2', 'EB Garamond', 500, 'italic'],
  ['@fontsource/eb-garamond/files/eb-garamond-latin-600-italic.woff2', 'EB Garamond', 600, 'italic'],
  ['@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff2', 'EB Garamond', 400, 'normal'],
  ['@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff2', 'EB Garamond', 400, 'italic'],
  ['@fontsource/eb-garamond/files/eb-garamond-latin-600-normal.woff2', 'EB Garamond', 600, 'normal'],
] as const;

/** Only for sites that show a handout. */
const HANDOUT_FONTS = [
  ['@fontsource/im-fell-english/files/im-fell-english-latin-400-italic.woff2', 'IM Fell English', 400, 'italic'],
  ['@fontsource/tangerine/files/tangerine-latin-700-normal.woff2', 'Tangerine', 700, 'normal'],
  ['@fontsource/caveat/files/caveat-latin-500-normal.woff2', 'Caveat', 500, 'normal'],
  ['@fontsource/homemade-apple/files/homemade-apple-latin-400-normal.woff2', 'Homemade Apple', 400, 'normal'],
  ['@fontsource/reenie-beanie/files/reenie-beanie-latin-400-normal.woff2', 'Reenie Beanie', 400, 'normal'],
  ['@fontsource/special-elite/files/special-elite-latin-400-normal.woff2', 'Special Elite', 400, 'normal'],
  ['@fontsource/rye/files/rye-latin-400-normal.woff2', 'Rye', 400, 'normal'],
  ['@fontsource/unifrakturcook/files/unifrakturcook-latin-700-normal.woff2', 'UnifrakturCook', 700, 'normal'],
  ['@fontsource/noto-sans-runic/files/noto-sans-runic-runic-400-normal.woff2', 'Noto Sans Runic', 400, 'normal'],
  ['@fontsource/noto-sans-ogham/files/noto-sans-ogham-ogham-400-normal.woff2', 'Noto Sans Ogham', 400, 'normal'],
] as const;

const config = loadConfig();
const baseOutDir = config.site.outDir;
const siteTitle = config.site.title;
/** The edition being built: its folder, and the player it is for (null: the shared site). */
let outDir = baseOutDir;
let viewer: string | null = null;

function assertSafeOutDir(vaultRoot: string) {
  const rel = path.relative(outDir, vaultRoot);
  const outContainsVault = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  if (outContainsVault) throw new Error(`Refusing to build: the output folder ${outDir} contains the vault.`);
  if (outDir === path.parse(outDir).root || outDir === process.cwd()) throw new Error(`Refusing to use ${outDir} as the output folder.`);
  if (fs.existsSync(outDir) && fs.readdirSync(outDir).length && !fs.existsSync(path.join(outDir, MARKER))) {
    throw new Error(`Refusing to overwrite ${outDir}: it is not empty and was not made by Worldforge.`);
  }
}

/** Which editions to build, from the command line. */
function editions(): (string | null)[] {
  const args = process.argv.slice(2);
  const named: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--player' && args[i + 1]) named.push(args[++i]);
    else if (args[i].startsWith('--player=')) named.push(args[i].slice(9));
  }
  if (args.includes('--players')) {
    if (!config.site.players.length) throw new Error('No players in the config: add "players": ["Name", …] under "site".');
    return [null, ...config.site.players];
  }
  return named.length ? named : [null];
}

async function main() {
  const vault = new Vault(config.vault, { watch: false, publish: config.site });
  const index = await vault.index();
  for (const edition of editions()) {
    viewer = edition;
    outDir = edition ? `${baseOutDir}-${slugify(edition) || 'player'}` : baseOutDir;
    await buildEdition(vault, index);
  }
}

/**
 * Optional password: every page's content and the search index are encrypted
 * (AES-256-GCM with a key from PBKDF2-SHA-256) and decrypted in the browser.
 * WORLDFORGE_SITE_PASSWORD_<PLAYER> (e.g. _ILSA) for one edition, else
 * WORLDFORGE_SITE_PASSWORD, else "password" in the config.
 */
function makeLock(edition: string | null) {
  const envKey = edition ? `WORLDFORGE_SITE_PASSWORD_${slugify(edition).replace(/-/g, '_').toUpperCase()}` : '';
  const password = (envKey && process.env[envKey]) || process.env.WORLDFORGE_SITE_PASSWORD || config.site.password;
  if (!password) return null;
  const iter = 310000;
  const saltBytes = crypto.randomBytes(16);
  const key = crypto.pbkdf2Sync(password, saltBytes, iter, 32, 'sha256');
  return {
    salt: saltBytes.toString('base64'),
    iter,
    seal(text: string) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const ct = Buffer.concat([cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
      return { iv: iv.toString('base64'), ct: ct.toString('base64') };
    },
  };
}

async function buildEdition(vault: Vault, index: Awaited<ReturnType<Vault['index']>>) {
  assertSafeOutDir(vault.root);
  const lock = makeLock(viewer);
  const templatesPrefix = (await vault.templatesFolder()).toLowerCase() + '/';
  const revealed = (n: NoteMeta) => !!viewer && !!n.revealTo?.some((p) => samePlayer(p, viewer!));
  const published = index.notes
    .filter((n) => (n.publish || revealed(n)) && !n.gm && !n.drawing && !n.path.toLowerCase().startsWith(templatesPrefix))
    .sort((a, b) => a.title.localeCompare(b.title));
  const pubSet = new Set(published.map((n) => n.path));
  const home = published.find((n) => n.home) ?? null;
  const articles = published.filter((n) => n !== home);

  // Page file names
  const hrefOf = new Map<string, string>();
  const used = new Set(['index', 'timeline', 'search', 'sessions', 'relations', 'families']);
  for (const n of published) {
    if (n === home) {
      hrefOf.set(n.path, 'index.html');
      continue;
    }
    const base = slugify(basename(n.path).replace(/\.md$/i, '')) || 'article';
    let slug = base;
    for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`;
    used.add(slug);
    hrefOf.set(n.path, `${slug}.html`);
  }

  // Attachments are copied only when a published page actually shows or links them.
  const resolver = createResolver(index.notes, index.files);
  const assets = new Map<string, string>();
  const assetNames = new Set<string>();
  const assetUrl = (file: string) => {
    let name = assets.get(file);
    if (!name) {
      const b = basename(file);
      const dot = b.lastIndexOf('.');
      const stem = slugify(dot > 0 ? b.slice(0, dot) : b) || 'file';
      const ext = dot > 0 ? b.slice(dot).toLowerCase() : '';
      name = `${stem}${ext}`;
      for (let i = 2; assetNames.has(name); i++) name = `${stem}-${i}${ext}`;
      assetNames.add(name);
      assets.set(file, name);
    }
    return `assets/${name}`;
  };

  const titles = new Map(index.notes.map((n) => [n.path, n.title]));
  const env: RenderEnv = {
    viewer,
    resolveNote: (target) => {
      const p = resolver.note(target);
      return p && pubSet.has(p) ? { href: hrefOf.get(p)!, title: titles.get(p) ?? p } : null;
    },
    resolveFile: (target) => {
      const p = resolver.file(target);
      // Whiteboards are the game master's own, even when a published note links to one.
      return p && !/\.(md|canvas)$/i.test(p) ? assetUrl(p) : null;
    },
  };

  const categories = categorize(articles);
  const timeline = timelineData(published, { player: true });
  const hasTimeline = timeline.events.length + timeline.eras.length > 0;
  const byPath = new Map(index.notes.map((n) => [n.path, n]));
  const ctx: PageContext = {
    env,
    worldTitle: siteTitle,
    homeHref: 'index.html',
    viewer,
    notes: published,
    calendarHref: hrefOf.get(calendarNote(published)?.path ?? '') ?? null,
    timelineHref: hasTimeline ? 'timeline.html' : null,
    // Players never see vault subfolder names: one flat page per category.
    subfolders: false,
    categoryImage: (slugPath, folder) => {
      const p = findCategoryCover(slugPath, folder, { chosen: index.categoryImages, files: index.files, notes: index.notes, visible: (n) => pubSet.has(n.path) });
      return p ? env.resolveFile(p) : null;
    },
    categoryHref: (slugPath) => `category-${slugPath.replace(/\//g, '--')}.html`,
    noteHref: (p) => hrefOf.get(p) ?? null,
    fileUrl: (target) => (target ? env.resolveFile(target) : null),
    lookup: (target) => {
      const p = resolver.note(target);
      return p && pubSet.has(p) ? byPath.get(p) ?? null : null;
    },
  };
  // Relationships between published notes only; GM-only relations never reach players.
  ctx.relations = relationIndex(index.notes, { player: true, visible: (p) => pubSet.has(p) && hrefOf.has(p) });
  const hasFamilies = families(ctx.relations).length > 0;
  const hasGraph = [...ctx.relations.values()].some((r) => r.length) || published.some((n) => n.publicLinks.some((p) => pubSet.has(p)));
  ctx.graphHref = hasGraph ? 'relations.html' : null;
  ctx.webHref = (p) => (hasGraph && hrefOf.has(p) ? `relations.html#web=${hrefOf.get(p)}` : null);
  ctx.familyHref = (p) => (hasFamilies ? `families.html${p ? `#person-${hrefOf.get(p)?.replace(/\.html$/, '')}` : ''}` : null);
  // Player recaps are published even when the session notes are private (not gm: true ones).
  const sessions = sessionList(index.notes.filter((n) => !n.gm && !n.path.toLowerCase().startsWith(templatesPrefix)));
  const hasSessions = sessions.some((s) => s.recap?.player);
  ctx.sessionsHref = hasSessions ? 'sessions.html' : null;
  const recent = [...articles].sort((a, b) => b.mtime - a.mtime).slice(0, 8);

  const robots = config.site.indexable ? '' : '<meta name="robots" content="noindex, nofollow">\n';
  const page = (opts: { title: string; main: string; active?: string }) => {
    const fullTitle = opts.title === siteTitle ? siteTitle : `${opts.title} · ${siteTitle}`;
    const body = `<header class="wf-topbar">
<a class="wf-brand" href="index.html">${escapeHtml(siteTitle)}</a>${viewer ? `<span class="wf-edition" title="This copy of the site includes what only ${escapeHtml(viewer)} knows">${escapeHtml(viewer)}’s edition</span>` : ''}
<nav class="wf-menu" aria-label="Categories">
${categories.map((c) => `<a href="${ctx.categoryHref(c.slug)}"${opts.active === c.slug ? ' aria-current="page"' : ''}>${escapeHtml(c.label)}</a>`).join('\n')}
${ctx.timelineHref ? `<a href="timeline.html"${opts.active === 'Timeline' ? ' aria-current="page"' : ''}>Timeline</a>` : ''}
${ctx.calendarHref ? `<a href="${ctx.calendarHref}">Calendar</a>` : ''}
${ctx.sessionsHref ? `<a href="sessions.html"${opts.active === 'Sessions' ? ' aria-current="page"' : ''}>Session log</a>` : ''}
${ctx.graphHref ? `<a href="relations.html"${opts.active === 'Relationships' ? ' aria-current="page"' : ''}>Relationships</a>` : ''}
</nav>
<div class="wf-search"><input id="wf-search" type="search" placeholder="Search the world…" aria-label="Search articles" autocomplete="off"><div id="wf-results" class="wf-results" hidden></div></div>
</header>
${opts.main}
<footer class="wf-footer">${escapeHtml(siteTitle)} · Made with Worldforge</footer>
`;
    const headHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${robots}<title>${escapeHtml(lock ? siteTitle : fullTitle)}</title>
<link rel="stylesheet" href="theme.css">
<link rel="stylesheet" href="site.css">
</head>
`;
    if (lock) {
      // Locked: the page holds only the encrypted content and a password form.
      const sealed = lock.seal(JSON.stringify({ title: fullTitle, body }));
      return `${headHtml}<body class="wf-lock-page">
<main class="wf-lock"><form id="wf-lock-form" class="wf-lock-box"><div class="wf-lock-title">${escapeHtml(siteTitle)}</div><label for="wf-lock-pw">This world is private. Enter the password to open it.</label><input id="wf-lock-pw" type="password" autocomplete="current-password" required><label class="wf-lock-check"><input id="wf-lock-remember" type="checkbox"> Remember on this device</label><button type="submit">Open</button><p id="wf-lock-msg" role="status"></p></form></main>
<script src="search-index.js"></script>
<script>window.WF_LOCK=${JSON.stringify({ salt: lock.salt, iter: lock.iter, ...sealed })}</script>
<script src="lock.js"></script>
</body>
</html>
`;
    }
    return `${headHtml}<body>
${body}<script src="search-index.js"></script>
<script src="site.js"></script>
<script>window.WF_AUTO_INIT=true</script>
<script src="interactive.js"></script>
</body>
</html>
`;
  };

  const mentionsOf = (n: NoteMeta) => published.filter((o) => o !== home && o.publicLinks.includes(n.path));

  // Empty the folder rather than delete it: on Windows a folder that a terminal or
  // Explorer has open cannot be removed (EBUSY), but its contents can.
  await fsp.mkdir(outDir, { recursive: true });
  for (const entry of await fsp.readdir(outDir)) await fsp.rm(path.join(outDir, entry), { recursive: true, force: true });
  await fsp.mkdir(path.join(outDir, 'assets'), { recursive: true });
  await fsp.mkdir(path.join(outDir, 'fonts'), { recursive: true });
  await fsp.writeFile(path.join(outDir, MARKER), 'Built by Worldforge. This folder is replaced on every build.\n');

  for (const n of articles) {
    const raw = await vault.read(n.path);
    const { html } = renderArticlePage(n, raw, ctx, { player: true, mentions: mentionsOf(n) });
    await fsp.writeFile(path.join(outDir, hrefOf.get(n.path)!), page({ title: n.title, main: html, active: categoryOf(n).slug }));
  }

  const homeHtml = renderHomePage(home ? { meta: home, raw: await vault.read(home.path) } : null, ctx, { player: true, categories, recent }).html;
  await fsp.writeFile(path.join(outDir, 'index.html'), page({ title: siteTitle, main: homeHtml }));

  const nodes = allCategoryNodes(categories, ctx.subfolders);
  for (const node of nodes) {
    await fsp.writeFile(path.join(outDir, ctx.categoryHref(node.slugPath)), page({ title: node.label, main: renderCategoryPage(node, ctx), active: node.trail[0].slugPath }));
  }
  if (hasSessions) {
    await fsp.writeFile(path.join(outDir, 'sessions.html'), page({ title: 'Session log', main: renderSessionsPage(sessions, ctx, { player: true }), active: 'Sessions' }));
  }
  if (hasGraph) {
    await fsp.writeFile(path.join(outDir, 'relations.html'), page({ title: 'Relationships', main: renderRelationsPage(ctx, { player: true }), active: 'Relationships' }));
  }
  if (hasFamilies) {
    await fsp.writeFile(path.join(outDir, 'families.html'), page({ title: 'Family trees', main: renderFamiliesPage(ctx), active: 'Relationships' }));
  }
  if (hasTimeline) {
    await fsp.writeFile(path.join(outDir, 'timeline.html'), page({ title: 'Timeline', main: renderTimelinePage(timeline, ctx), active: 'Timeline' }));
  }

  // Also the data for hover previews: summary (or the public excerpt) and card image.
  const search = articles.map((n) => {
    const img = ctx.fileUrl(n.image ?? n.banner);
    const s = n.summary ? plain(n.summary) : n.excerpt;
    return { t: n.title, a: n.aliases, k: categoryOf(n).kind, h: hrefOf.get(n.path), ...(s ? { s } : {}), ...(img ? { i: img } : {}) };
  });
  await fsp.writeFile(
    path.join(outDir, 'search-index.js'),
    lock ? `window.WF_SEARCH_LOCKED=${JSON.stringify(lock.seal(JSON.stringify(search)))};\n` : `window.WF_SEARCH=${JSON.stringify(search).replace(/</g, '\\u003c')};\n`,
  );
  if (lock) await fsp.copyFile(path.join(here, 'lock.js'), path.join(outDir, 'lock.js'));

  // Hosting extras: GitHub Pages serves the folder as is; both it and Netlify use 404.html.
  await fsp.writeFile(path.join(outDir, '.nojekyll'), '');
  await fsp.writeFile(path.join(outDir, 'robots.txt'), config.site.indexable ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n');
  await fsp.writeFile(
    path.join(outDir, '404.html'),
    page({ title: 'Not found', main: `<div class="wa-article"><div class="wa-layout no-sidebar"><div class="wa-main"><p class="wa-empty">This page is not part of the world (or not yet). <a href="index.html">Back to the start</a>.</p></div></div></div>` }),
  );

  for (const [file, name] of assets) await fsp.copyFile(vault.resolve(file), path.join(outDir, 'assets', name));

  let fontCss = '';
  const hasHandouts = articles.some((n) => isHandout(n.type));
  for (const [src, family, weight, style] of [...FONTS, ...(hasHandouts ? HANDOUT_FONTS : [])]) {
    const file = basename(src);
    await fsp.copyFile(path.join(root, 'node_modules', src), path.join(outDir, 'fonts', file));
    fontCss += `@font-face{font-family:'${family}';font-weight:${weight};font-style:${style};font-display:swap;src:url(fonts/${file}) format('woff2')}\n`;
  }
  const sheets = ['theme-art.css', 'theme.css', ...(hasHandouts ? ['handout.css'] : [])];
  const css = await Promise.all(sheets.map((f) => fsp.readFile(path.join(root, 'shared', f), 'utf8')));
  await fsp.writeFile(path.join(outDir, 'theme.css'), fontCss + css.join('\n'));
  await fsp.copyFile(path.join(here, 'site.css'), path.join(outDir, 'site.css'));
  await fsp.copyFile(path.join(here, 'site.js'), path.join(outDir, 'site.js'));
  await esbuild({
    entryPoints: [path.join(root, 'shared', 'interactive.ts')],
    outfile: path.join(outDir, 'interactive.js'),
    bundle: true,
    format: 'iife',
    minify: true,
    target: 'es2019',
    logLevel: 'warning',
  });

  console.log(
    `${viewer ? `[${viewer}] ` : ''}Published ${articles.length + (home ? 1 : 0)} article(s), ${categories.length} categories, ${timeline.events.length} timeline event(s), ${timeline.eras.length} era(s) and ${assets.size} attachment(s) to ${outDir}`,
  );
  if (lock) console.log('Password protection is on: page content and search are encrypted (images and attachments are not).');
  console.log(`Kept ${index.notes.length - published.length} note(s) private (not published, gm: true, drawings or templates).`);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
