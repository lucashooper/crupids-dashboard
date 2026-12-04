const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, net, protocol, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Vault } = require('./vault.cjs');
const { checkForUpdates, installPending, startAutoUpdates, getUpdateState } = require('./updater.cjs');

const APP_NAME = 'Crupids Dashboard';
const DIST_DIR = path.join(__dirname, '..', 'dist');
const START_URL = 'app://dashboard/dashboard.html';

app.setName(APP_NAME);

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

// ---------- settings (where the data folder lives, window size) ----------

const configFile = () => path.join(app.getPath('userData'), 'config.json');

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configFile(), 'utf8'));
  } catch {
    return {};
  }
}

function writeConfig(patch) {
  const next = { ...readConfig(), ...patch };
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify(next, null, 2));
  return next;
}

function defaultDataDir() {
  return process.env.CRUPIDS_DATA_DIR || path.join(os.homedir(), APP_NAME);
}

let vault = null;

function openVault() {
  const dir = readConfig().dataDir || defaultDataDir();
  vault = new Vault(dir);
  console.info('[vault] using', dir);
  return vault;
}

// ---------- IPC used by the dashboard (see electron/preload.cjs) ----------

ipcMain.on('store:loadAll', (e) => {
  try {
    e.returnValue = { ok: true, data: vault.loadAll() };
  } catch (err) {
    e.returnValue = { ok: false, error: err.message };
  }
});

ipcMain.on('store:set', (e, key, value) => {
  try {
    vault.set(key, value);
    e.returnValue = { ok: true };
  } catch (err) {
    console.error('[vault] write failed', key, err);
    e.returnValue = { ok: false, error: err.message };
  }
});

ipcMain.on('store:remove', (e, key) => {
  try {
    vault.remove(key);
    e.returnValue = { ok: true };
  } catch (err) {
    e.returnValue = { ok: false, error: err.message };
  }
});

function prettyPath(p) {
  const home = os.homedir();
  return p && p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p;
}

ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  dataDir: vault?.dir,
  dataDirDisplay: prettyPath(vault?.dir),
  update: getUpdateState(),
  packaged: app.isPackaged,
}));

ipcMain.handle('app:showDataFolder', () => shell.openPath(vault.dir));
ipcMain.handle('app:changeDataFolder', () => changeDataFolder());
ipcMain.handle('update:check', () => checkForUpdates({ manual: true, inApp: true }));
ipcMain.handle('update:install', () => installPending());

async function changeDataFolder() {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  const res = await dialog.showOpenDialog(win, {
    title: 'Choose a folder for your dashboard data',
    buttonLabel: 'Use This Folder',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: vault.dir,
  });
  if (res.canceled || !res.filePaths[0]) return { changed: false, dataDir: vault.dir };
  const target = res.filePaths[0];
  if (path.resolve(target) === path.resolve(vault.dir)) return { changed: false, dataDir: vault.dir };

  const targetVault = new Vault(target);
  if (targetVault.isEmpty()) {
    vault.copyTo(target);
  } else {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['Open Its Data', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      message: 'That folder already has dashboard data',
      detail: 'The dashboard will switch to the data in that folder. Your current folder is left untouched.',
    });
    if (response !== 0) return { changed: false, dataDir: vault.dir };
  }
  writeConfig({ dataDir: target });
  openVault();
  mainWindow?.webContents.reload();
  return { changed: true, dataDir: vault.dir };
}

// ---------- window ----------

let mainWindow = null;
let quitting = false;

function showMainWindow() {
  if (!mainWindow) return createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (process.platform === 'darwin') app.focus({ steal: true });
}

ipcMain.handle('app:focusWindow', () => showMainWindow());

function createWindow() {
  const saved = readConfig().window || {};
  mainWindow = new BrowserWindow({
    width: saved.width || 1440,
    height: saved.height || 920,
    x: saved.x,
    y: saved.y,
    minWidth: 900,
    minHeight: 600,
    title: APP_NAME,
    backgroundColor: '#000000',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
      // Keep habit reminders on time while the window is hidden.
      backgroundThrottling: false,
    },
  });
  if (saved.maximized) mainWindow.maximize();

  mainWindow.once('ready-to-show', () => mainWindow.show());

  const saveBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    writeConfig({ window: { ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() } });
  };
  mainWindow.on('close', (e) => {
    saveBounds();
    // On Mac, closing the window keeps the app running (so reminders still fire).
    if (process.platform === 'darwin' && !quitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Links to YouTube/articles etc. open in the normal browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://')) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.loadURL(START_URL);
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: 'about' },
              { label: 'Check for Updates…', click: () => checkForUpdates({ manual: true }) },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'Show Data Folder', accelerator: 'CmdOrCtrl+Shift+D', click: () => shell.openPath(vault.dir) },
        { label: 'Change Data Folder…', click: () => changeDataFolder() },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload', label: 'Reload (re-read data folder)' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        {
          label: 'Releases on GitHub',
          click: () => shell.openExternal('https://github.com/lucashooper/crupids-dashboard/releases'),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- startup ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showMainWindow());

  app.whenReady().then(async () => {
    nativeTheme.themeSource = 'dark';

    // Offer to move into /Applications so in-app updates can replace the app.
    if (process.platform === 'darwin' && app.isPackaged && !app.isInApplicationsFolder()) {
      const { response } = await dialog.showMessageBox({
        type: 'question',
        buttons: ['Move to Applications', 'Not Now'],
        defaultId: 0,
        cancelId: 1,
        message: 'Move Crupids Dashboard to your Applications folder?',
        detail: 'This lets the app update itself from inside the app.',
      });
      if (response === 0) {
        try {
          if (app.moveToApplicationsFolder()) return; // relaunches from /Applications
        } catch (err) {
          dialog.showErrorBox('Could not move the app', err.message);
        }
      }
    }

    openVault();

    protocol.handle('app', (request) => {
      let pathname = decodeURIComponent(new URL(request.url).pathname);
      if (pathname === '/' || pathname === '') pathname = '/dashboard.html';
      const file = path.normalize(path.join(DIST_DIR, pathname));
      if (!file.startsWith(DIST_DIR + path.sep)) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    });

    buildMenu();
    createWindow();
    startAutoUpdates();

    app.on('activate', () => showMainWindow());
  });

  app.on('before-quit', () => {
    quitting = true;
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
