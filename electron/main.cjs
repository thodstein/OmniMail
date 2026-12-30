const { app, BrowserWindow, shell, ipcMain, Tray, Menu, Notification, nativeImage } = require('electron');
const path = require('path');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  // Optional in unpacked development environments
}

let mainWindow = null;
let appTray = null;

function isSafeExternalUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function sendUpdaterStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:status', payload);
  }
}

function setupAutoUpdater() {
  if (!autoUpdater || !app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendUpdaterStatus({ state: 'checking' });
  });
  autoUpdater.on('update-available', (info) => {
    sendUpdaterStatus({ state: 'available', version: info && info.version ? String(info.version) : '' });
  });
  autoUpdater.on('update-not-available', () => {
    sendUpdaterStatus({ state: 'up_to_date' });
  });
  autoUpdater.on('download-progress', (progress) => {
    sendUpdaterStatus({
      state: 'downloading',
      percent: Math.round(Number((progress && progress.percent) || 0)),
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    sendUpdaterStatus({ state: 'downloaded', version: info && info.version ? String(info.version) : '' });
  });
  autoUpdater.on('error', (err) => {
    sendUpdaterStatus({
      state: 'error',
      message: err && err.message ? String(err.message) : 'Desktop update check failed.',
    });
  });

  ipcMain.handle('updater:check', async () => {
    try {
      await autoUpdater.checkForUpdates();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message ? String(err.message) : 'Check failed.' };
    }
  });

  ipcMain.handle('updater:install', () => {
    autoUpdater.quitAndInstall(false, true);
    return { ok: true };
  });

  // Check on startup and every 6 hours automatically
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 5000);
  setInterval(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 6 * 60 * 60 * 1000);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0b0f17',
    title: 'OmniMail — Sovereign Secure Mail Client',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const remoteUrl = process.env.OMNIMAIL_DESKTOP_URL;
  if (remoteUrl && isSafeExternalUrl(remoteUrl)) {
    mainWindow.loadURL(remoteUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function setupTrayAndNotifications() {
  ipcMain.handle('notify:show', (_event, payload) => {
    try {
      if (Notification.isSupported()) {
        const title = String((payload && payload.title) || 'OmniMail').slice(0, 120);
        const body = String((payload && payload.body) || '').slice(0, 400);
        const note = new Notification({ title, body });
        note.on('click', () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          }
        });
        note.show();
        return { ok: true };
      }
      return { ok: false };
    } catch {
      return { ok: false };
    }
  });

  if (appTray) return;
  try {
    const emptyIcon = nativeImage.createEmpty();
    appTray = new Tray(emptyIcon);
    appTray.setToolTip('OmniMail Sovereign v2.0.0');
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show OmniMail',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        label: 'Check Updates',
        click: () => {
          if (autoUpdater && app.isPackaged) {
            autoUpdater.checkForUpdates().catch(() => {});
          }
        },
      },
      { type: 'separator' },
      { label: 'Quit OmniMail', click: () => app.quit() },
    ]);
    appTray.setContextMenu(contextMenu);
    appTray.on('double-click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
  } catch {
    // Tray optional on headless CI displays
  }
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.setAsDefaultProtocolClient('mailto');

app.on('open-url', (event, url) => {
  event.preventDefault();
  if (url && url.startsWith('mailto:') && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  createWindow();
  setupAutoUpdater();
  setupTrayAndNotifications();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
