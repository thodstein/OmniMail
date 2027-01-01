const { app, BrowserWindow, shell, ipcMain, Tray, Menu, Notification, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const net = require('net');
const http = require('http');
const { fork } = require('child_process');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  // Optional in unpacked development environments
}

let mainWindow = null;
let appTray = null;
let embeddedServerProcess = null;
let embeddedServerUrl = null;

function isSafeExternalUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 3000;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

function waitForHealth(url, timeoutMs = 10000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const attempt = () => {
      const req = http.get(`${url}/api/ai/status`, (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 500);
      });
      req.on('error', () => {
        if (Date.now() - start >= timeoutMs) resolve(false);
        else setTimeout(attempt, 200);
      });
      req.setTimeout(1500, () => {
        req.destroy();
        if (Date.now() - start >= timeoutMs) resolve(false);
        else setTimeout(attempt, 200);
      });
    };
    attempt();
  });
}

async function startEmbeddedBackend() {
  if (embeddedServerUrl) return embeddedServerUrl;
  const serverEntry = path.join(__dirname, '..', 'dist-server', 'server.cjs');
  const distDir = path.join(__dirname, '..', 'dist');
  if (!fs.existsSync(serverEntry)) {
    return null;
  }

  try {
    const port = await findFreePort();
    const url = `http://127.0.0.1:${port}`;
    embeddedServerProcess = fork(serverEntry, [], {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        OMNIMAIL_BIND_HOST: '127.0.0.1',
        OMNIMAIL_STATIC_DIR: distDir,
      },
      stdio: 'ignore',
    });
    embeddedServerProcess.on('exit', () => {
      embeddedServerProcess = null;
      embeddedServerUrl = null;
    });

    const ready = await waitForHealth(url, 10000);
    if (ready) {
      embeddedServerUrl = url;
      return url;
    }
    return null;
  } catch {
    return null;
  }
}

function stopEmbeddedBackend() {
  if (embeddedServerProcess && !embeddedServerProcess.killed) {
    try {
      embeddedServerProcess.kill('SIGTERM');
    } catch {
      // ignore
    }
    embeddedServerProcess = null;
  }
}

function loadAppIcon(filename) {
  const iconPath = path.join(__dirname, filename);
  if (fs.existsSync(iconPath)) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) return img;
  }
  return nativeImage.createEmpty();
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

  autoUpdater.on('checking-for-update', () => sendUpdaterStatus({ state: 'checking' }));
  autoUpdater.on('update-available', (info) =>
    sendUpdaterStatus({ state: 'available', version: info && info.version ? String(info.version) : '' })
  );
  autoUpdater.on('update-not-available', () => sendUpdaterStatus({ state: 'up_to_date' }));
  autoUpdater.on('download-progress', (progress) =>
    sendUpdaterStatus({ state: 'downloading', percent: Math.round(Number((progress && progress.percent) || 0)) })
  );
  autoUpdater.on('update-downloaded', (info) =>
    sendUpdaterStatus({ state: 'downloaded', version: info && info.version ? String(info.version) : '' })
  );
  autoUpdater.on('error', (err) =>
    sendUpdaterStatus({
      state: 'error',
      message: err && err.message ? String(err.message) : 'Desktop update check failed.',
    })
  );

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

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 5000);
  setInterval(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 6 * 60 * 60 * 1000);
}

async function createWindow() {
  const windowIcon = loadAppIcon('icon.png');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0b0f17',
    icon: windowIcon.isEmpty() ? undefined : windowIcon,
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
    await mainWindow.loadURL(remoteUrl);
    return;
  }

  const localBackendUrl = await startEmbeddedBackend();
  if (localBackendUrl) {
    await mainWindow.loadURL(localBackendUrl);
  } else {
    await mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function setupTrayAndNotifications() {
  ipcMain.handle('notify:show', (_event, payload) => {
    try {
      if (Notification.isSupported()) {
        const title = String((payload && payload.title) || 'OmniMail').slice(0, 120);
        const body = String((payload && payload.body) || '').slice(0, 400);
        const note = new Notification({ title, body, icon: loadAppIcon('icon.png') });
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
    const trayIcon = loadAppIcon('tray.png');
    appTray = new Tray(trayIcon.isEmpty() ? loadAppIcon('icon.png') : trayIcon);
    appTray.setToolTip('OmniMail Sovereign v2.6.0');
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

app.whenReady().then(async () => {
  await createWindow();
  setupAutoUpdater();
  setupTrayAndNotifications();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('before-quit', () => {
  stopEmbeddedBackend();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    stopEmbeddedBackend();
    app.quit();
  }
});
