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

// Buffer launch events (jump list, --compose, mailto, hotkey) received between
// page load and React effect subscription so nothing is lost on cold start.
const QUEUED_CHANNELS = ['app:open-command-palette', 'app:open-compose', 'app:open-mailto'];
const queuedEvents = {};
const subscribers = {};
for (const channel of QUEUED_CHANNELS) {
  queuedEvents[channel] = [];
  subscribers[channel] = [];
  ipcRenderer.on(channel, (_event, payload) => {
    if (subscribers[channel].length > 0) {
      for (const callback of subscribers[channel].slice()) {
        try {
          callback(payload);
        } catch {
          // Renderer callback errors must not break IPC delivery.
        }
      }
    } else {
      queuedEvents[channel].push(payload === undefined ? null : payload);
    }
  });
}

function subscribeQueued(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  subscribers[channel].push(callback);
  const pending = queuedEvents[channel].splice(0);
  for (const payload of pending) {
    try {
      callback(payload);
    } catch {
      // Renderer callback errors must not break IPC delivery.
    }
  }
  return () => {
    const index = subscribers[channel].indexOf(callback);
    if (index >= 0) subscribers[channel].splice(index, 1);
  };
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
  onOpenCommandPalette: (callback) => subscribeQueued('app:open-command-palette', () => callback()),
  onOpenCompose: (callback) => subscribeQueued('app:open-compose', () => callback()),
  onOpenMailto: (callback) => subscribeQueued('app:open-mailto', (url) => callback(String(url || ''))),
  getPlatform: () => process.platform,
  keystore: {
    available: () => ipcRenderer.invoke('keystore:available'),
    getOrCreateSecret: () => ipcRenderer.invoke('keystore:get-or-create'),
  },
});
