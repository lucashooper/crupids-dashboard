// Backup (export / import) for both versions, plus the Mac app's own settings
// (data folder, version, in-app updates).
import { isDesktopApp, storeGet, storeListKeys, storeSetLocal } from './optimisticStore.js';

const desktop = typeof window !== 'undefined' ? window.crupidsDesktop : null;

function collectAll() {
  const data = {};
  for (const key of storeListKeys('')) {
    const value = storeGet(key);
    if (value !== null && value !== undefined) data[key] = value;
  }
  return data;
}

function exportBackup() {
  const payload = {
    app: 'crupids-dashboard',
    format: 1,
    exportedAt: new Date().toISOString(),
    data: collectAll(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `crupids-dashboard-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus('backupStatus', `Exported ${Object.keys(payload.data).length} items.`);
}

function parseBackup(text) {
  const parsed = JSON.parse(text);
  if (parsed && typeof parsed === 'object' && parsed.app === 'crupids-dashboard' && parsed.data) {
    return parsed.data;
  }
  // Also accept a plain { key: value } dump.
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  throw new Error('This file is not a dashboard backup.');
}

async function importBackup(file) {
  try {
    const data = parseBackup(await file.text());
    const keys = Object.keys(data);
    if (!keys.length) throw new Error('The backup is empty.');
    const ok = window.confirm(
      `Import ${keys.length} items from this backup?\n\nItems with the same name (for example the same day's tasks) are replaced. Everything else is kept.`,
    );
    if (!ok) return;
    for (const key of keys) {
      let value = data[key];
      // Raw localStorage dumps store JSON strings.
      if (typeof value === 'string') {
        try {
          value = JSON.parse(value);
        } catch {
          /* keep as string */
        }
      }
      storeSetLocal(key, value);
    }
    setStatus('backupStatus', `Imported ${keys.length} items. Reloading…`);
    setTimeout(() => window.location.reload(), 600);
  } catch (err) {
    setStatus('backupStatus', err?.message || String(err), true);
  }
}

function setStatus(id, text, isError = false) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('auth-status--error', isError);
}

async function refreshDesktopInfo() {
  if (!desktop) return;
  const info = await desktop.getInfo();
  const version = document.getElementById('desktopVersion');
  const folder = document.getElementById('desktopDataDir');
  if (version) version.textContent = info.version;
  if (folder) {
    folder.textContent = info.dataDirDisplay || info.dataDir;
    folder.title = info.dataDir;
  }
  if (info.update?.message) setStatus('desktopUpdateStatus', info.update.message, info.update.status === 'error');
}

export function initDataTools() {
  document.getElementById('exportBackupBtn')?.addEventListener('click', exportBackup);
  const input = document.getElementById('importBackupInput');
  document.getElementById('importBackupBtn')?.addEventListener('click', () => input?.click());
  input?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) importBackup(file);
    e.target.value = '';
  });

  if (!isDesktopApp || !desktop) return;

  document.getElementById('desktopAppSection')?.classList.remove('hidden');
  const hint = document.getElementById('backupHint');
  if (hint) {
    hint.textContent =
      'Everything is already saved as files in your data folder. Use Import to bring over a backup exported from the web version.';
  }
  document.getElementById('desktopShowFolderBtn')?.addEventListener('click', () => desktop.showDataFolder());
  document.getElementById('desktopChangeFolderBtn')?.addEventListener('click', async () => {
    await desktop.changeDataFolder();
    refreshDesktopInfo();
  });
  document.getElementById('desktopCheckUpdatesBtn')?.addEventListener('click', () => desktop.checkForUpdates());
  desktop.onUpdateStatus((s) => {
    setStatus('desktopUpdateStatus', s.message, s.status === 'error');
    renderUpdateBanner(s);
  });
  desktop.getInfo().then((info) => info.update && renderUpdateBanner(info.update));
  document.getElementById('profilePicWrap')?.addEventListener('click', refreshDesktopInfo);
  refreshDesktopInfo();
}

// Floating "Update available" card for the Mac app.
let dismissedVersion = null;
function renderUpdateBanner(s) {
  let el = document.getElementById('updateBanner');
  const active = ['downloading', 'installing', 'restarting'].includes(s.status);
  const show = (s.status === 'available' && s.latest !== dismissedVersion) || active ||
    (s.status === 'error' && el && !el.classList.contains('hidden'));
  if (!show) {
    el?.classList.add('hidden');
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'updateBanner';
    el.className = 'update-banner';
    el.innerHTML = `
      <div class="update-banner__text">
        <strong class="update-banner__title"></strong>
        <span class="update-banner__msg"></span>
      </div>
      <div class="update-banner__actions">
        <button type="button" class="update-banner__later">Later</button>
        <button type="button" class="update-banner__go">Update now</button>
      </div>
      <div class="update-banner__bar"><span></span></div>`;
    document.body.appendChild(el);
    el.querySelector('.update-banner__later').addEventListener('click', () => {
      dismissedVersion = el.dataset.version;
      el.classList.add('hidden');
    });
    el.querySelector('.update-banner__go').addEventListener('click', () => desktop.installUpdate());
  }
  el.classList.remove('hidden');
  el.dataset.version = s.latest || '';
  const v = String(s.latest || '').replace(/^v/, '');
  el.querySelector('.update-banner__title').textContent =
    s.status === 'error' ? 'Update failed' : active ? 'Updating…' : `Update available${v ? ` · ${v}` : ''}`;
  el.querySelector('.update-banner__msg').textContent =
    s.status === 'available' ? 'Restarts the app. Your data stays put.' : s.message || '';
  el.querySelector('.update-banner__actions').classList.toggle('hidden', active);
  el.querySelector('.update-banner__go').textContent = s.status === 'error' ? 'Try again' : 'Update now';
  const bar = el.querySelector('.update-banner__bar');
  bar.classList.toggle('hidden', !active);
  bar.firstElementChild.style.width = typeof s.progress === 'number' && s.progress <= 1 ? `${Math.round(s.progress * 100)}%` : '100%';
}
