const { contextBridge, ipcRenderer } = require('electron');

const VALID_CHANNELS = new Set([
  'checking',
  'available',
  'up_to_date',
  'downloading',
  'downloaded',
  'error',
]);

contextBridge.exposeInMainWorld('omnimailUpdater', {
  isDesktop: true,
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  quitAndInstall: () => ipcRenderer.invoke('updater:install'),
  showNotification: (title, body) =>
    ipcRenderer.invoke('notify:show', {
      title: String(title || 'OmniMail'),
      body: String(body || ''),
    }),
  onStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => {
      if (payload && VALID_CHANNELS.has(payload.state)) {
        callback(payload);
      }
    };
    ipcRenderer.on('updater:status', handler);
    return () => ipcRenderer.removeListener('updater:status', handler);
  },
});
