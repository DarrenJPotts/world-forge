// Worldforge as a desktop app: Electron runs the Worldforge server inside the app,
// on 127.0.0.1, serving the built editor, and shows it in a window. The vault comes
// from a config file or a plain folder, chosen with File → Open and remembered.

import { app, BrowserWindow, dialog, Menu, session, shell, type MenuItemConstructorOptions } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from '../server/app';
import { configForFolder, readConfigFile, type WorldforgeConfig } from '../server/config';
import { DATA_DIR } from '../server/assistant-providers';
import { isNewer, readStaged, UPDATES_DIR } from './updates';
import type { RunningApp } from './loader';
import type { DesktopStatus } from '../shared/types';

/** The build the loader chose (loader.ts); `electron desktop/build/main.cjs` runs without one. */
const running: RunningApp = (globalThis as { __wfApp?: RunningApp }).__wfApp ?? { dir: app.getAppPath(), build: 0, staged: false };

function desktopStatus(): DesktopStatus {
  const staged = readStaged();
  return { build: running.build, staged: running.staged, ready: isNewer(staged, running.build) && staged.build !== running.failed ? staged.build : null };
}

/** Run before a restart for an update (the window's close event doesn't fire on app.exit). */
let beforeRestart = () => {};

async function restartForUpdate() {
  // Floating windows save their typing first (the main window's page already has).
  await Promise.all([...floats.values()].map((w) => w.webContents.executeJavaScript('window.__wfFlush && window.__wfFlush()').catch(() => {})));
  beforeRestart();
  app.relaunch({ args: process.argv.slice(1) });
  app.exit(0);
}

// ---- Floating windows: one page in a small window, which can stay above other programs
// (to read notes while Foundry or another game is open). The page runs as /?pane=float. ----
let origin = '';
const floats = new Map<number, BrowserWindow>();
const WEB_PREFS = { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true } as const;

interface FloatState {
  hash: string;
  bounds?: { x?: number; y?: number; width: number; height: number };
  onTop?: boolean;
}

/**
 * Always on top: keep a window above other programs (the highest level, so it also stays above
 * a full-screen game), or stop. Tells its page and the Window menu. New floating windows
 * start the way the last one was set.
 */
function setOnTop(win: BrowserWindow, on: boolean) {
  win.setAlwaysOnTop(on, 'screen-saver');
  void win.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('wf-ontop', { detail: ${on} }))`).catch(() => {});
  if (floats.has(win.id)) writeSettings({ ...readSettings(), floatOnTop: on });
  syncOnTopMenu(win);
}

/** The Window menu's Always on Top tick follows the window in front. */
function syncOnTopMenu(win: BrowserWindow | null) {
  const item = Menu.getApplicationMenu()?.getMenuItemById('on-top');
  if (item && win && !win.isDestroyed()) item.checked = win.isAlwaysOnTop();
}
app.on('browser-window-focus', (_e, win) => syncOnTopMenu(win));

function openFloat(state: FloatState) {
  if (!origin || !state.hash.startsWith('#/')) return;
  const saved = readSettings();
  const size = state.bounds ?? saved.floatSize;
  const onTop = state.onTop ?? saved.floatOnTop === true;
  const win = new BrowserWindow({
    width: size?.width ?? 560,
    height: size?.height ?? 760,
    x: state.bounds?.x,
    y: state.bounds?.y,
    minWidth: 320,
    minHeight: 220,
    title: 'Worldforge',
    backgroundColor: '#0c0e0f',
    icon: WINDOW_ICON,
    autoHideMenuBar: true,
    webPreferences: WEB_PREFS,
  });
  floats.set(win.id, win);
  guardWindow(win);
  if (onTop) win.setAlwaysOnTop(true, 'screen-saver');
  // The next floating window opens at this one's size.
  win.on('close', () => {
    const s = readSettings();
    const { width, height } = win.getNormalBounds();
    s.floatSize = { width, height };
    writeSettings(s);
  });
  win.on('closed', () => floats.delete(win.id));
  void win.loadURL(`${origin}/?pane=float&win=${win.id}${onTop ? '&top=1' : ''}${state.hash}`);
}

/** The floating windows open now, to bring back after a restart. */
function floatStates(): FloatState[] {
  return [...floats.values()].map((w) => {
    let hash = '#/world';
    try {
      hash = new URL(w.webContents.getURL()).hash || hash;
    } catch {
      // keep the default
    }
    return { hash, bounds: w.getNormalBounds(), onTop: w.isAlwaysOnTop() };
  });
}

/**
 * The same rules for every window: web links open in the normal browser and the window only
 * shows Worldforge; right-click gives spelling suggestions and Cut, Copy and Paste.
 */
function guardWindow(win: BrowserWindow) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(origin)) void shell.openExternal(url);
    else if (url.startsWith(origin)) return { action: 'allow' };
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith(origin)) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  // Pages with their own menu (tabs, the sidebar) prevent this one.
  win.webContents.on('context-menu', (_e, p) => {
    const items: MenuItemConstructorOptions[] = [];
    if (p.misspelledWord) {
      for (const word of p.dictionarySuggestions.slice(0, 6)) items.push({ label: word, click: () => win.webContents.replaceMisspelling(word) });
      if (!p.dictionarySuggestions.length) items.push({ label: 'No suggestions', enabled: false });
      items.push({ label: 'Add to Dictionary', click: () => win.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' });
    }
    if (p.isEditable) {
      items.push({ role: 'undo', enabled: p.editFlags.canUndo }, { role: 'redo', enabled: p.editFlags.canRedo }, { type: 'separator' });
      items.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste }, { role: 'selectAll' });
    } else if (p.selectionText.trim()) items.push({ role: 'copy' });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
}

/** Tell the page when `npm run desktop:update` stages a newer build. */
function watchForUpdates(win: BrowserWindow) {
  try {
    fs.mkdirSync(UPDATES_DIR, { recursive: true });
    let timer: NodeJS.Timeout | undefined;
    const watcher = fs.watch(UPDATES_DIR, (_e, name) => {
      if (name !== 'current.json') return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (desktopStatus().ready && !win.isDestroyed()) void win.webContents.executeJavaScript("window.dispatchEvent(new Event('wf-update'))").catch(() => {});
      }, 500);
    });
    win.on('closed', () => watcher.close());
  } catch (e) {
    console.error('Worldforge: cannot watch for updates', e);
  }
}

/** What to open: a worldforge config file, or a vault folder with default settings. */
interface Target {
  kind: 'config' | 'folder';
  path: string;
}

interface DesktopSettings {
  last?: Target;
  recent: Target[];
  bounds?: { x?: number; y?: number; width: number; height: number; maximized?: boolean };
  /** Spellcheck in the editor (View → Check Spelling); on unless turned off. */
  spellcheck?: boolean;
  /** Size of the last floating window closed, for the next one. */
  floatSize?: { width: number; height: number };
  /** Whether new floating windows start Always on top (as the last one was set). */
  floatOnTop?: boolean;
  /** Floating windows open when the app last closed, to open again. */
  floats?: FloatState[];
}

/**
 * The desktop app's own port, so the editor's saved view settings (kept per address)
 * last between launches. Another free port is used when it is busy.
 */
const DESKTOP_PORT = 4319;
const SETTINGS_FILE = path.join(DATA_DIR, 'desktop.json');
/**
 * The windows' icon. A quick update brings its own, since only a full install can change the
 * one inside the .exe. Windows can't read an icon packed in the .asar, where the .exe's matches anyway.
 */
const ICON_FILE = path.join(running.dir, 'dist', 'worldforge.ico');
const WINDOW_ICON = !ICON_FILE.includes('.asar') && fs.existsSync(ICON_FILE) ? ICON_FILE : undefined;

function readSettings(): DesktopSettings {
  try {
    const s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) as DesktopSettings;
    return { ...s, recent: Array.isArray(s.recent) ? s.recent : [] };
  } catch {
    return { recent: [] };
  }
}

function writeSettings(s: DesktopSettings) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2) + '\n', 'utf8');
}

const sameTarget = (a: Target, b: Target) => a.kind === b.kind && path.resolve(a.path).toLowerCase() === path.resolve(b.path).toLowerCase();

function remember(target: Target) {
  const s = readSettings();
  s.last = target;
  s.recent = [target, ...s.recent.filter((t) => !sameTarget(t, target))].slice(0, 8);
  writeSettings(s);
}

function configFor(target: Target): WorldforgeConfig {
  const config =
    target.kind === 'config'
      ? readConfigFile(target.path)
      : configForFolder(target.path, path.join(DATA_DIR, 'sites', path.basename(target.path)));
  return { ...config, port: DESKTOP_PORT };
}

const label = (t: Target) => (t.kind === 'config' ? `${path.basename(t.path)} (config)` : path.basename(t.path));

/** --config <file> or --vault <folder> on the command line, for shortcuts and testing. */
function targetFromArgs(argv: string[]): Target | null {
  const at = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : null;
  };
  const config = at('--config');
  if (config) return { kind: 'config', path: path.resolve(config) };
  const vault = at('--vault');
  return vault ? { kind: 'folder', path: path.resolve(vault) } : null;
}

async function chooseFolder(win?: BrowserWindow): Promise<Target | null> {
  const opts = { title: 'Open a vault folder', properties: ['openDirectory'] as Array<'openDirectory'>, buttonLabel: 'Open vault' };
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return r.canceled || !r.filePaths[0] ? null : { kind: 'folder', path: r.filePaths[0] };
}

async function chooseConfig(win?: BrowserWindow): Promise<Target | null> {
  const opts = {
    title: 'Open a Worldforge config file',
    properties: ['openFile'] as Array<'openFile'>,
    filters: [{ name: 'Worldforge config', extensions: ['json'] }],
    defaultPath: DATA_DIR,
  };
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return r.canceled || !r.filePaths[0] ? null : { kind: 'config', path: r.filePaths[0] };
}

/** Switch vaults: remember the choice and start the app again on it. */
function openTarget(target: Target) {
  remember(target);
  // Floating windows belong to the vault being left.
  writeSettings({ ...readSettings(), floats: [] });
  app.relaunch({ args: process.argv.slice(1).filter((a, i, all) => a !== '--config' && a !== '--vault' && all[i - 1] !== '--config' && all[i - 1] !== '--vault') });
  app.exit(0);
}

function buildMenu(win: BrowserWindow, target: Target, config: WorldforgeConfig) {
  const recent = readSettings().recent.filter((t) => !sameTarget(t, target));
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        { label: 'Open Vault Folder…', accelerator: 'CmdOrCtrl+O', click: async () => { const t = await chooseFolder(win); if (t) openTarget(t); } },
        { label: 'Open Config File…', click: async () => { const t = await chooseConfig(win); if (t) openTarget(t); } },
        { label: 'Open Recent', enabled: recent.length > 0, submenu: recent.map((t) => ({ label: label(t), click: () => openTarget(t) })) },
        { type: 'separator' },
        { label: 'Show Vault in Explorer', click: () => void shell.openPath(config.vault) },
        { label: 'Show Settings Folder', click: () => void shell.openPath(DATA_DIR) },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        {
          label: 'Check Spelling',
          type: 'checkbox',
          checked: readSettings().spellcheck !== false,
          click: (item) => {
            session.defaultSession.setSpellCheckerEnabled(item.checked);
            writeSettings({ ...readSettings(), spellcheck: item.checked });
          },
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        {
          label: 'Open Page in Floating Window',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: (_item, focused) => {
            const w = focused instanceof BrowserWindow ? focused : win;
            let hash = '#/world';
            try {
              hash = new URL(w.webContents.getURL()).hash || hash;
            } catch {
              // keep the default
            }
            openFloat({ hash });
          },
        },
        {
          id: 'on-top',
          label: 'Always on Top',
          type: 'checkbox',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: (item, focused) => {
            if (focused instanceof BrowserWindow) setOnTop(focused, item.checked);
          },
        },
        { type: 'separator' },
        { role: 'minimize' },
        { role: 'close' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Worldforge on GitHub', click: () => void shell.openExternal('https://github.com/DarrenJPotts/world-forge#readme') },
        { type: 'separator' },
        { label: running.build ? `Build of ${new Date(running.build).toLocaleString()}${running.staged ? ' (quick update)' : ''}` : 'Development build', enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

let mainWindow: BrowserWindow | null = null;

async function start() {
  const settings = readSettings();
  let target = targetFromArgs(process.argv) ?? settings.last ?? null;
  if (!target) {
    const pick = await dialog.showMessageBox({
      type: 'question',
      title: 'Worldforge',
      message: 'Open a vault',
      detail: 'Pick the folder of an Obsidian vault (or a campaign folder inside one), or a Worldforge config file with your site settings.',
      buttons: ['Open Vault Folder…', 'Open Config File…', 'Quit'],
      cancelId: 2,
    });
    target = pick.response === 0 ? await chooseFolder() : pick.response === 1 ? await chooseConfig() : null;
    if (!target) return app.quit();
  }

  let config: WorldforgeConfig;
  let port: number;
  try {
    config = configFor(target);
    ({ port } = await startServer(config, {
      staticDir: path.join(running.dir, 'dist'),
      siteKit: async () => path.join(running.dir, 'dist', 'site-kit'),
      fallback: true,
      desktop: {
        status: desktopStatus,
        restart: () => void restartForUpdate(),
        openWindow: (hash) => openFloat({ hash }),
        openFolder: (dir) => void shell.openPath(dir),
        setOnTop: (id, on) => {
          const w = BrowserWindow.fromId(id);
          if (!w || w.isDestroyed()) return false;
          setOnTop(w, on);
          return true;
        },
      },
    }));
  } catch (e) {
    const r = await dialog.showMessageBox({
      type: 'error',
      title: 'Worldforge',
      message: `Could not open ${label(target)}`,
      detail: (e as Error).message,
      buttons: ['Open Another Vault…', 'Quit'],
      cancelId: 1,
    });
    if (r.response === 0) {
      const next = await chooseFolder();
      if (next) return openTarget(next);
    }
    // Forget a vault that can't be opened, so the next launch asks again.
    if (settings.last && sameTarget(settings.last, target)) writeSettings({ ...settings, last: undefined });
    return app.quit();
  }
  remember(target);

  const b = settings.bounds;
  const win = new BrowserWindow({
    width: b?.width ?? 1440,
    height: b?.height ?? 920,
    x: b?.x,
    y: b?.y,
    minWidth: 800,
    minHeight: 500,
    title: `Worldforge — ${path.basename(config.vault)}`,
    backgroundColor: '#0c0e0f',
    icon: WINDOW_ICON,
    autoHideMenuBar: false,
    webPreferences: WEB_PREFS,
  });
  mainWindow = win;
  session.defaultSession.setSpellCheckerEnabled(settings.spellcheck !== false);
  if (b?.maximized) win.maximize();
  // Keep the vault's name in the title; the page sets its own.
  win.on('page-title-updated', (e) => e.preventDefault());

  origin = `http://127.0.0.1:${port}`;
  guardWindow(win);

  // Closing the main window remembers its place and the floating windows, then closes them too.
  const saveBounds = () => {
    const s = readSettings();
    s.bounds = { ...win.getNormalBounds(), maximized: win.isMaximized() };
    s.floats = floatStates();
    writeSettings(s);
  };
  win.on('close', saveBounds);
  win.on('closed', () => {
    for (const f of floats.values()) if (!f.isDestroyed()) f.close();
  });
  beforeRestart = saveBounds;
  watchForUpdates(win);

  buildMenu(win, target, config);
  await win.loadURL(`${origin}/#/world`);
  console.log(`Worldforge desktop: ${config.vault} on ${origin}`);
  for (const f of settings.floats ?? []) if (f && typeof f.hash === 'string') openFloat(f);
}

// A separate Worldforge home (WORLDFORGE_HOME) is a separate app, with its own window and lock.
if (process.env.WORLDFORGE_HOME) app.setPath('userData', path.join(DATA_DIR, 'electron'));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(start, (e) => {
    dialog.showErrorBox('Worldforge', String(e));
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
}

