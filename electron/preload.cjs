// Bridge between the dashboard page and the Mac app. The page never gets Node
// access; it only sees window.crupidsDesktop.
const { contextBridge, ipcRenderer } = require('electron');

function unwrap(res) {
  if (!res || !res.ok) throw new Error(res?.error || 'Desktop storage error');
  return res;
}

contextBridge.exposeInMainWorld('crupidsDesktop', {
  isDesktop: true,
  platform: process.platform,
  store: {
    loadAll: () => unwrap(ipcRenderer.sendSync('store:loadAll')).data,
    set: (key, value) => {
      unwrap(ipcRenderer.sendSync('store:set', String(key), String(value)));
    },
    remove: (key) => {
      unwrap(ipcRenderer.sendSync('store:remove', String(key)));
    },
  },
  getInfo: () => ipcRenderer.invoke('app:info'),
  showDataFolder: () => ipcRenderer.invoke('app:showDataFolder'),
  changeDataFolder: () => ipcRenderer.invoke('app:changeDataFolder'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  focusWindow: () => ipcRenderer.invoke('app:focusWindow'),
  onUpdateStatus: (cb) => {
    const listener = (_e, status) => cb(status);
    ipcRenderer.on('update:status', listener);
    return () => ipcRenderer.removeListener('update:status', listener);
  },
});
