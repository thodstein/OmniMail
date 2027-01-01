const { contextBridge, ipcRenderer } = require('electron');

const VALID_CHANNELS = new Set([
  'checking',
  'available',
  'up_to_date',
  'downloading',
  'downloaded',
  'error',
]);

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('omnimailUpdater', {
  isDesktop: true,
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  quitAndInstall: () => ipcRenderer.invoke('updater:install'),
  showNotification: (title, body) =>
    ipcRenderer.invoke('notify:show', {
      title: String(title || 'OmniMail'),
      body: String(body || ''),
    }),
  setUnreadBadge: (count) => ipcRenderer.invoke('badge:set', Number(count) || 0),
  onStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    return subscribe('updater:status', (payload) => {
      if (payload && VALID_CHANNELS.has(payload.state)) {
        callback(payload);
      }
    });
  },
  onOpenCommandPalette: (callback) => subscribe('app:open-command-palette', () => callback()),
  onOpenCompose: (callback) => subscribe('app:open-compose', () => callback()),
  onOpenMailto: (callback) => subscribe('app:open-mailto', (url) => callback(String(url || ''))),
  getPlatform: () => process.platform,
  keystore: {
    available: () => ipcRenderer.invoke('keystore:available'),
    getOrCreateSecret: () => ipcRenderer.invoke('keystore:get-or-create'),
  },
});
