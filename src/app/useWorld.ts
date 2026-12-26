/** Everything pages are drawn from, worked out from the vault's index: links, visibility, categories, folders. */
import { useCallback, useEffect, useMemo } from 'react';
import { api, boardHref, folderHref, newHref, noteHref } from '../api';
import type { LiveLookups } from '../components/livePreview';
import { calendarNote } from '../../shared/calendar';
import { boardName } from '../../shared/canvas';
import { initPreviews, setPreviewSource } from '../../shared/interactive';
import { allCategoryNodes, categorize, findCategoryCover, findCategoryNode, folderTree, nodeOfFolder, type PageContext } from '../../shared/layout';
import { plain } from '../../shared/maps';
import { samePlayer, type RenderEnv } from '../../shared/markdown';
import { relationIndex } from '../../shared/relations';
import { createResolver } from '../../shared/resolver';
import { categoryOf, type NoteMeta, type VaultIndex, type VaultInfo } from '../../shared/types';
import { findHome, type View } from './route';

const noteHrefOf = (n: NoteMeta | null) => (n ? noteHref(n.path) : null);

export function useWorld({ info, index, notePath, view, playerView, viewAs }: { info: VaultInfo | null; index: VaultIndex | null; notePath: string | null; view: View; playerView: boolean; viewAs: string | null }) {
  const resolver = useMemo(() => (index ? createResolver(index.notes, index.files) : null), [index]);
  const meta = index?.notes.find((n) => n.path === notePath) ?? null;
  const templatesPrefix = (info?.templatesFolder ?? '_templates').toLowerCase() + '/';

  // In player view, everything behaves as on the published site.
  const isVisible = useCallback(
    (n: NoteMeta | undefined) =>
      !!n &&
      (!playerView ||
        ((n.publish || (!!viewAs && !!n.revealTo?.some((p) => samePlayer(p, viewAs)))) && !n.gm && !n.drawing && !n.path.toLowerCase().startsWith(templatesPrefix))),
    [playerView, viewAs, templatesPrefix],
  );
  const players = useMemo(() => {
    const names = new Map<string, string>();
    for (const p of [...(info?.players ?? []), ...(index?.notes ?? []).flatMap((n) => n.forPlayers ?? [])]) {
      if (!names.has(p.toLowerCase())) names.set(p.toLowerCase(), p);
    }
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  }, [info, index]);

  const ctx = useMemo<PageContext | null>(() => {
    if (!resolver || !index) return null;
    const byPath = new Map(index.notes.map((n) => [n.path, n]));
    const env: RenderEnv = {
      resolveNote: (target) => {
        const p = resolver.note(target);
        if (p) return isVisible(byPath.get(p)) ? { href: noteHref(p), title: byPath.get(p)?.title ?? p } : null;
        const board = playerView || !/\.canvas$/i.test(target) ? null : resolver.file(target);
        if (board) return { href: boardHref(board), title: boardName(board) };
        // A link to a folder opens its page. The player site has no folder pages.
        const folder = playerView || resolver.file(target) ? null : resolver.folder(target);
        return folder ? { href: folderHref(folder), title: folder.slice(folder.lastIndexOf('/') + 1) } : null;
      },
      resolveFile: (target) => {
        const p = resolver.file(target);
        return p && !(playerView && /\.canvas$/i.test(p)) ? api.fileUrl(p) : null;
      },
      missingHref: playerView ? undefined : (target) => newHref(target),
      toggleTasks: !playerView,
      sourceLines: true,
    };
    const home = findHome(index.notes);
    return {
      env,
      worldTitle: info?.name ?? 'World',
      homeHref: home ? noteHref(home.path) : '#/world',
      timelineHref: '#/timeline',
      notes: index.notes.filter(isVisible),
      calendarHref: playerView ? noteHrefOf(calendarNote(index.notes.filter(isVisible))) : '#/calendar',
      graphHref: '#/graph',
      webHref: (p) => `#/graph/${encodeURIComponent(p)}`,
      familyHref: (p) => (p ? `#/families/${encodeURIComponent(p)}` : '#/families'),
      sessionsHref: '#/sessions',
      viewer: playerView ? viewAs : null,
      relations: relationIndex(index.notes, { player: playerView, visible: (p) => isVisible(byPath.get(p)) }),
      categoryHref: (slug) => `#/category/${slug}`,
      noteHref: (p) => (isVisible(byPath.get(p)) ? noteHref(p) : null),
      fileUrl: (target) => (target ? env.resolveFile(target) : null),
      lookup: (target) => {
        const p = resolver.note(target);
        const n = p ? byPath.get(p) : undefined;
        return n && isVisible(n) ? n : null;
      },
      // Player view matches the published site, which hides subfolder names.
      subfolders: !playerView,
      categoryImage: (slugPath, folder) => {
        const p = findCategoryCover(slugPath, folder, { chosen: index.categoryImages, files: index.files, notes: index.notes, visible: (n) => isVisible(n) });
        return p ? api.fileUrl(p) : null;
      },
    };
  }, [resolver, index, isVisible, playerView, viewAs, info]);
  // Live preview in the editor finds links and images the same way the preview does.
  const liveLookups = useMemo<LiveLookups>(
    () => ({
      note: (target) => ctx?.env.resolveNote(target) ?? null,
      missing: (target) => newHref(target),
      file: (target) => ctx?.env.resolveFile(target) ?? null,
    }),
    [ctx],
  );

  // Hover previews for links in the Read view (same cards as the published site).
  useEffect(() => {
    if (!index || !ctx) return;
    const byPath = new Map(index.notes.map((n) => [n.path, n]));
    setPreviewSource((href) => {
      if (!href.startsWith('#/note/')) return null;
      const n = byPath.get(decodeURIComponent(href.slice(7)));
      if (!n || !isVisible(n)) return null;
      const s = n.summary ? plain(n.summary) : n.excerpt;
      const i = ctx.fileUrl(n.image ?? n.banner);
      return { t: n.title, k: categoryOf(n).kind, ...(s ? { s } : {}), ...(i ? { i } : {}) };
    });
    initPreviews();
  }, [index, ctx, isVisible]);

  const visibleNotes = useMemo(
    () => (index?.notes ?? []).filter((n) => isVisible(n) && !n.drawing && !n.path.toLowerCase().startsWith(templatesPrefix)),
    [index, isVisible, templatesPrefix],
  );
  const homeMeta = index ? findHome(index.notes) : undefined;
  const categories = useMemo(() => categorize(visibleNotes.filter((n) => n !== homeMeta)), [visibleNotes, homeMeta]);

  const mentions = useMemo(() => {
    if (!meta) return [];
    return visibleNotes.filter((n) => n !== homeMeta && (playerView ? n.publicLinks : n.links).includes(meta.path));
  }, [meta, visibleNotes, playerView, homeMeta]);

  const recent = useMemo(() => [...visibleNotes].filter((n) => n !== homeMeta).sort((a, b) => b.mtime - a.mtime).slice(0, 8), [visibleNotes, homeMeta]);
  const homeData = useMemo(() => ({ categories, recent }), [categories, recent]);

  // The Files tab's tree, and each folder's own page.
  const folders = useMemo(() => folderTree(playerView ? visibleNotes : index?.notes ?? []), [index, playerView, visibleNotes]);
  const categoryNodes = useMemo(() => allCategoryNodes(categories), [categories]);
  // The category or folder in view.
  const categoryNode = useMemo(() => {
    if (view.kind === 'folder') return nodeOfFolder([folders], view.path);
    return view.kind === 'category' && ctx ? findCategoryNode(categories, view.slug, ctx.subfolders) : null;
  }, [view, categories, ctx, folders]);
  // Folder pages share their cover with the category page for the same folder.
  const coverSlug = useCallback((node: { slugPath: string; folder: string | null }) => {
    if (node.slugPath !== node.folder) return node.slugPath;
    return categoryNodes.find((c) => c.folder === node.folder)?.slugPath ?? null;
  }, [categoryNodes]);

  return { resolver, meta, templatesPrefix, isVisible, players, ctx, liveLookups, visibleNotes, homeMeta, categories, mentions, recent, homeData, folders, categoryNode, coverSlug };
}
