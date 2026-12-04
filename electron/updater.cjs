// In-app updates for the Mac app.
//
// Checks GitHub Releases for a newer version, downloads the zip for this Mac's
// chip, swaps the app bundle in place and relaunches. This works for builds
// that are not signed with an Apple Developer ID (Squirrel/electron-updater
// refuses those), so no reinstall and no Terminal is needed.

const { app, dialog, net, shell, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');

const REPO = 'lucashooper/crupids-dashboard';
const RELEASES_URL = `https://github.com/${REPO}/releases`;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

let state = { status: 'idle', message: '', latest: null, progress: null };
let busy = false;
let pendingRelease = null;

function broadcast(patch) {
  state = { ...state, ...patch };
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('update:status', state);
    if (typeof state.progress === 'number') win.setProgressBar(state.progress);
    else win.setProgressBar(-1);
  }
}

function parseVersion(v) {
  const m = String(v || '').trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? m.slice(1).map(Number) : null;
}

function isNewer(remote, local) {
  const a = parseVersion(remote);
  const b = parseVersion(local);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

function appBundlePath() {
  // .../Crupids Dashboard.app/Contents/MacOS/Crupids Dashboard
  return path.resolve(path.dirname(process.execPath), '..', '..');
}

function pickAsset(release) {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const zips = (release.assets || []).filter((a) => a.name.endsWith('.zip'));
  return (
    zips.find((a) => a.name.includes(`-${arch}.zip`)) ||
    zips.find((a) => a.name.includes('universal')) ||
    null
  );
}

async function fetchLatestRelease() {
  const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'CrupidsDashboard-Updater' },
    cache: 'no-store',
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub returned ${res.status}`);
  return res.json();
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr || err.message));
      else resolve(stdout);
    });
  });
}

async function download(url, dest, total) {
  const res = await net.fetch(url, { headers: { 'User-Agent': 'CrupidsDashboard-Updater' } });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const size = Number(res.headers.get('content-length')) || total || 0;
  const out = fs.createWriteStream(dest);
  const reader = res.body.getReader();
  let received = 0;
  let lastPct = -1;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.length;
      if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
      if (size) {
        const pct = Math.floor((received / size) * 100);
        if (pct !== lastPct) {
          lastPct = pct;
          broadcast({ status: 'downloading', message: `Downloading update… ${pct}%`, progress: received / size });
        }
      }
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
}

function canSelfUpdate() {
  if (process.platform !== 'darwin' || !app.isPackaged) {
    return { ok: false, reason: 'Updates install automatically only in the packaged Mac app.' };
  }
  const bundle = appBundlePath();
  if (!bundle.endsWith('.app')) return { ok: false, reason: 'Could not find the app bundle.' };
  if (bundle.includes('/AppTranslocation/') || bundle.startsWith('/Volumes/')) {
    return { ok: false, reason: 'Move Crupids Dashboard into your Applications folder first, then try again.' };
  }
  try {
    fs.accessSync(path.dirname(bundle), fs.constants.W_OK);
    fs.accessSync(bundle, fs.constants.W_OK);
  } catch {
    return { ok: false, reason: `macOS won't let the app replace itself in ${path.dirname(bundle)}.` };
  }
  return { ok: true, bundle };
}

async function installRelease(release) {
  const check = canSelfUpdate();
  if (!check.ok) throw new Error(check.reason);
  const asset = pickAsset(release);
  if (!asset) throw new Error('This release has no Mac download for your chip yet.');

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'crupids-update-'));
  const zip = path.join(work, asset.name);
  await download(asset.browser_download_url, zip, asset.size);

  broadcast({ status: 'installing', message: 'Unpacking update…', progress: 2 });
  const extractDir = path.join(work, 'extracted');
  fs.mkdirSync(extractDir);
  await run('/usr/bin/ditto', ['-x', '-k', zip, extractDir]);
  const newApp = fs.readdirSync(extractDir).find((n) => n.endsWith('.app'));
  if (!newApp) throw new Error('The downloaded update did not contain the app.');
  const newAppPath = path.join(extractDir, newApp);
  if (!fs.existsSync(path.join(newAppPath, 'Contents', 'Info.plist'))) {
    throw new Error('The downloaded update looks incomplete.');
  }
  await run('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', newAppPath]).catch(() => {});

  // A tiny helper that waits for this app to quit, swaps the bundle and relaunches.
  const script = path.join(work, 'swap.sh');
  fs.writeFileSync(
    script,
    `#!/bin/bash
PID="$1"; OLD="$2"; NEW="$3"; LOG="$4"
for i in $(seq 1 300); do kill -0 "$PID" 2>/dev/null || break; sleep 0.1; done
BACKUP="$OLD.previous-version"
rm -rf "$BACKUP"
if mv "$OLD" "$BACKUP" && /usr/bin/ditto "$NEW" "$OLD"; then
  rm -rf "$BACKUP"
  echo "updated $(date)" >> "$LOG"
else
  echo "update failed, restoring $(date)" >> "$LOG"
  rm -rf "$OLD"; mv "$BACKUP" "$OLD"
fi
/usr/bin/xattr -dr com.apple.quarantine "$OLD" 2>/dev/null
open "$OLD"
rm -rf "$(dirname "$(dirname "$NEW")")"
`,
    { mode: 0o755 },
  );
  const log = path.join(app.getPath('userData'), 'update.log');
  spawn('/bin/bash', [script, String(process.pid), check.bundle, newAppPath, log], {
    detached: true,
    stdio: 'ignore',
  }).unref();

  broadcast({ status: 'restarting', message: 'Restarting to finish the update…', progress: null });
  setTimeout(() => app.quit(), 300);
}

async function promptAndInstall(release, parent) {
  const notes = String(release.body || '').trim().slice(0, 1200);
  const { response } = await dialog.showMessageBox(parent, {
    type: 'info',
    buttons: ['Update and Restart', 'Later'],
    defaultId: 0,
    cancelId: 1,
    message: `Crupids Dashboard ${release.tag_name.replace(/^v/, '')} is available`,
    detail: `You have ${app.getVersion()}. Your data stays where it is.${notes ? `\n\nWhat's new:\n${notes}` : ''}`,
  });
  if (response !== 0) {
    broadcast({ status: 'available', message: `Version ${release.tag_name.replace(/^v/, '')} is ready to install.` });
    return;
  }
  try {
    await installRelease(release);
  } catch (err) {
    broadcast({ status: 'error', message: err.message, progress: null });
    const { response: r } = await dialog.showMessageBox(parent, {
      type: 'warning',
      buttons: ['OK', 'Open Downloads Page'],
      message: "The update couldn't be installed",
      detail: err.message,
    });
    if (r === 1) shell.openExternal(RELEASES_URL);
  }
}

async function checkForUpdates({ manual = false, inApp = false } = {}) {
  if (busy) return state;
  busy = true;
  const parent = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  try {
    broadcast({ status: 'checking', message: 'Checking for updates…', progress: null });
    const release = await fetchLatestRelease();
    if (!release || !isNewer(release.tag_name, app.getVersion())) {
      broadcast({ status: 'up-to-date', message: `You're on the latest version (${app.getVersion()}).`, latest: release?.tag_name || null });
      if (manual && !inApp) {
        await dialog.showMessageBox(parent, {
          type: 'info',
          message: "You're up to date",
          detail: `Crupids Dashboard ${app.getVersion()} is the newest version.`,
        });
      }
      return state;
    }
    pendingRelease = release;
    broadcast({
      status: 'available',
      message: `Version ${release.tag_name.replace(/^v/, '')} is available.`,
      latest: release.tag_name,
      notes: String(release.body || '').trim().slice(0, 600),
    });
    // The in-app banner handles it; only the app-menu check uses a native dialog.
    if (manual && !inApp) await promptAndInstall(release, parent);
  } catch (err) {
    broadcast({ status: 'error', message: `Couldn't check for updates: ${err.message}`, progress: null });
    if (manual && !inApp) {
      await dialog.showMessageBox(parent, { type: 'warning', message: "Couldn't check for updates", detail: err.message });
    }
  } finally {
    busy = false;
  }
  return state;
}

async function installPending() {
  if (busy) return state;
  if (!pendingRelease) await checkForUpdates({ manual: true, inApp: true });
  if (!pendingRelease) return state;
  busy = true;
  try {
    await installRelease(pendingRelease);
  } catch (err) {
    broadcast({ status: 'error', message: `Update failed: ${err.message}`, progress: null });
  } finally {
    busy = false;
  }
  return state;
}

function startAutoUpdates() {
  if (!app.isPackaged) return;
  setTimeout(() => checkForUpdates(), 8000);
  setInterval(() => checkForUpdates(), CHECK_EVERY_MS);
}

module.exports = { checkForUpdates, installPending, startAutoUpdates, getUpdateState: () => state, isNewer };
