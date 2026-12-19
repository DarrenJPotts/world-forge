// Worldforge as a desktop app: Electron runs the Worldforge server inside the app,
// on 127.0.0.1, serving the built editor, and shows it in a window. The vault comes
// from a config file or a plain folder, chosen with File → Open and remembered.

import { app, BrowserWindow, dialog, Menu, shell, type MenuItemConstructorOptions } from 'electron';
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

function restartForUpdate() {
  beforeRestart();
  app.relaunch({ args: process.argv.slice(1) });
  app.exit(0);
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
}

/**
 * The desktop app's own port, so the editor's saved view settings (kept per address)
 * last between launches. Another free port is used when it is busy.
 */
const DESKTOP_PORT = 4319;
const SETTINGS_FILE = path.join(DATA_DIR, 'desktop.json');
const DEV_ICON = path.join(app.getAppPath(), 'desktop', 'resources', 'icon.png');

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
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }],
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
    ({ port } = await startServer(config, { staticDir: path.join(running.dir, 'dist'), fallback: true, desktop: { status: desktopStatus, restart: restartForUpdate } }));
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
    backgroundColor: '#14101a',
    // The installed app takes its icon from the .exe; this is for `npm run desktop`.
    icon: fs.existsSync(DEV_ICON) ? DEV_ICON : undefined,
    autoHideMenuBar: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  mainWindow = win;
  if (b?.maximized) win.maximize();
  // Keep the vault's name in the title; the page sets its own.
  win.on('page-title-updated', (e) => e.preventDefault());

  const origin = `http://127.0.0.1:${port}`;
  // Links to the web open in the normal browser; the window only ever shows Worldforge.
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

  const saveBounds = () => {
    const s = readSettings();
    s.bounds = { ...win.getNormalBounds(), maximized: win.isMaximized() };
    writeSettings(s);
  };
  win.on('close', saveBounds);
  beforeRestart = saveBounds;
  watchForUpdates(win);

  buildMenu(win, target, config);
  await win.loadURL(`${origin}/#/world`);
  console.log(`Worldforge desktop: ${config.vault} on ${origin}`);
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

