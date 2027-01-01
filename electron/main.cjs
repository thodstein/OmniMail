const {
  app,
  BrowserWindow,
  shell,
  ipcMain,
  Tray,
  Menu,
  Notification,
  nativeImage,
  safeStorage,
  globalShortcut,
  session,
} = require('electron');
const path = require('path');
const fs = require('fs');
const net = require('net');
const http = require('http');
const crypto = require('crypto');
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
let desktopSettings = { autoLaunch: false, globalHotkey: true };
let globalHotkeyRegistered = false;
let keystorePromise = null;
const pendingRendererEvents = [];

function desktopSettingsPath() {
  return path.join(app.getPath('userData'), 'desktop-settings.json');
}

function loadDesktopSettings() {
  try {
    const raw = fs.readFileSync(desktopSettingsPath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.autoLaunch === 'boolean') {
      desktopSettings.autoLaunch = parsed.autoLaunch;
    }
    if (parsed && typeof parsed.globalHotkey === 'boolean') {
      desktopSettings.globalHotkey = parsed.globalHotkey;
    }
  } catch {
    // No settings file yet — defaults apply.
  }
}

function saveDesktopSettings() {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(desktopSettingsPath(), JSON.stringify(desktopSettings, null, 2), 'utf8');
  } catch {
    // Settings persistence is best-effort; memory state still applies.
  }
}

function applyAutoLaunch(enabled) {
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
      args: ['--hidden'],
    });
  } catch {
    // Auto-launch unsupported on this platform/session.
  }
}

function dispatchRendererEvent(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send(channel, payload);
    return;
  }
  pendingRendererEvents.push({ channel, payload });
}

function flushRendererEvents() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  while (pendingRendererEvents.length > 0) {
    const next = pendingRendererEvents.shift();
    mainWindow.webContents.send(next.channel, next.payload);
  }
}

function installCspHeaders() {
  try {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...(details.responseHeaders || {}) };
      const hasCsp = Object.keys(headers).some((key) => key.toLowerCase() === 'content-security-policy');
      if (!hasCsp) {
        headers['Content-Security-Policy'] = [
          [
            "default-src 'self'",
            "script-src 'self' 'wasm-unsafe-eval' https://apis.google.com",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' data: https://fonts.gstatic.com",
            "img-src 'self' data: blob: https:",
            "connect-src 'self' https: http://127.0.0.1:* http://localhost:* ws: wss:",
            "worker-src 'self' blob:",
            "frame-src 'self' https:",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
          ].join('; '),
        ];
      }
      callback({ responseHeaders: headers });
    });
  } catch {
    // Header injection unavailable in this environment.
  }
}

function keystoreFilePath() {
  return path.join(app.getPath('userData'), 'vault-keystore.bin');
}

function setupKeystoreHandlers() {
  ipcMain.handle('keystore:available', () => {
    try {
      return Boolean(safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  });

  const getOrCreateKeystoreSecret = async () => {
    if (!safeStorage.isEncryptionAvailable()) {
      return { available: false, secret: null };
    }
    const file = keystoreFilePath();
    if (fs.existsSync(file)) {
      try {
        const encrypted = fs.readFileSync(file);
        if (encrypted.length === 0) {
          return { available: false, secret: null, error: 'OS keystore file is empty or corrupted.' };
        }
        const secret = safeStorage.decryptString(encrypted);
        if (typeof secret === 'string' && secret.length >= 32) {
          return { available: true, secret };
        }
        // Never overwrite an existing keystore: that would destroy access to the vault.
        return { available: false, secret: null, error: 'OS keystore secret is invalid.' };
      } catch (err) {
        return {
          available: false,
          secret: null,
          error: err && err.message ? String(err.message) : 'Unable to decrypt OS keystore.',
        };
      }
    }
    const secret = crypto.randomBytes(32).toString('base64');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const encrypted = safeStorage.encryptString(secret);
    const tmpFile = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    try {
      fs.writeFileSync(tmpFile, encrypted, { mode: 0o600 });
      fs.renameSync(tmpFile, file);
    } catch (err) {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // Temp cleanup is best-effort.
      }
      throw err;
    }
    return { available: true, secret };
  };

  ipcMain.handle('keystore:get-or-create', () => {
    if (!keystorePromise) {
      keystorePromise = getOrCreateKeystoreSecret().catch((err) => {
        keystorePromise = null;
        return {
          available: false,
          secret: null,
          error: err && err.message ? String(err.message) : 'OS keystore unavailable.',
        };
      });
    }
    return keystorePromise;
  });
}

function setupBadgeHandler() {
  ipcMain.handle('badge:set', (_event, rawCount) => {
    const count = Math.max(0, Math.floor(Number(rawCount) || 0));
    try {
      app.setBadgeCount(count);
    } catch {
      // Badge count unsupported on this platform.
    }
    if (process.platform === 'win32' && mainWindow && !mainWindow.isDestroyed()) {
      try {
        if (count > 0) {
          const source = loadAppIcon('tray.png');
          const icon = source.isEmpty() ? loadAppIcon('icon.png') : source;
          if (!icon.isEmpty()) {
            mainWindow.setOverlayIcon(icon.resize({ width: 16, height: 16 }), `${count} unread`);
          }
        } else {
          mainWindow.setOverlayIcon(null, '');
        }
      } catch {
        // Overlay icon unsupported on this platform.
      }
    }
    if (appTray) {
      try {
        appTray.setToolTip(count > 0 ? `OmniMail — ${count} unread` : `OmniMail Sovereign v${app.getVersion()}`);
      } catch {
        // Tray tooltip update failed.
      }
    }
    return { ok: true };
  });
}

function setupJumpList() {
  if (process.platform !== 'win32') return;
  try {
    const iconPath = path.join(__dirname, 'icon.ico');
    app.setUserTasks([
      {
        program: process.execPath,
        arguments: '--compose',
        iconPath,
        iconIndex: 0,
        title: 'Новое письмо',
        description: 'Открыть OmniMail с новым письмом',
      },
      {
        program: process.execPath,
        arguments: '',
        iconPath,
        iconIndex: 0,
        title: 'Открыть OmniMail',
        description: 'Перейти к входящим сообщениям',
      },
    ]);
  } catch {
    // Jump lists are Windows-only and may be disabled by policy.
  }
}

function registerGlobalShortcuts() {
  if (desktopSettings.globalHotkey === false) {
    globalHotkeyRegistered = false;
    return false;
  }
  try {
    globalHotkeyRegistered = globalShortcut.register('CommandOrControl+K', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      dispatchRendererEvent('app:open-command-palette');
    });
  } catch {
    globalHotkeyRegistered = false;
  }
  return globalHotkeyRegistered;
}

function handleLaunchArguments(argv) {
  const args = Array.isArray(argv) ? argv : [];
  if (args.includes('--compose')) {
    dispatchRendererEvent('app:open-compose');
  }
}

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
  const startHidden = process.argv.includes('--hidden');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: !startHidden,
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

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (!(input.control || input.meta) || input.alt) return;
    if (typeof input.key !== 'string' || input.key.toLowerCase() !== 'k') return;
    if (globalHotkeyRegistered) return;
    event.preventDefault();
    dispatchRendererEvent('app:open-command-palette');
  });

  mainWindow.webContents.on('did-finish-load', () => {
    flushRendererEvents();
  });

  if (startHidden) {
    mainWindow.once('ready-to-show', () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
    });
  }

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
    appTray.setToolTip(`OmniMail Sovereign v${app.getVersion()}`);
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show OmniMail',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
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
      {
        label: 'Start with Windows',
        type: 'checkbox',
        checked: Boolean(desktopSettings.autoLaunch),
        click: (menuItem) => {
          desktopSettings.autoLaunch = Boolean(menuItem.checked);
          saveDesktopSettings();
          applyAutoLaunch(desktopSettings.autoLaunch);
        },
      },
      {
        label: 'Global Ctrl+K shortcut',
        type: 'checkbox',
        checked: desktopSettings.globalHotkey !== false,
        click: (menuItem) => {
          desktopSettings.globalHotkey = Boolean(menuItem.checked);
          saveDesktopSettings();
          if (desktopSettings.globalHotkey) {
            if (!registerGlobalShortcuts()) {
              desktopSettings.globalHotkey = false;
              saveDesktopSettings();
            }
          } else {
            try {
              globalShortcut.unregister('CommandOrControl+K');
            } catch {
              // ignore
            }
            globalHotkeyRegistered = false;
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
  app.on('second-instance', (_event, commandLine) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    handleLaunchArguments(commandLine);
    const mailtoArg = Array.isArray(commandLine)
      ? commandLine.find((arg) => typeof arg === 'string' && arg.toLowerCase().startsWith('mailto:'))
      : null;
    if (mailtoArg) dispatchRendererEvent('app:open-mailto', mailtoArg);
  });
}

app.setAsDefaultProtocolClient('mailto');

app.on('open-url', (event, url) => {
  event.preventDefault();
  if (url && url.startsWith('mailto:')) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
    dispatchRendererEvent('app:open-mailto', url);
  }
});

app.whenReady().then(async () => {
  try {
    app.setAppUserModelId('app.omnimail.sovereign');
  } catch {
    // AppUserModelId only affects Windows notification grouping.
  }
  loadDesktopSettings();
  applyAutoLaunch(desktopSettings.autoLaunch);
  installCspHeaders();
  setupKeystoreHandlers();
  setupBadgeHandler();
  await createWindow();
  setupAutoUpdater();
  setupTrayAndNotifications();
  setupJumpList();
  registerGlobalShortcuts();
  handleLaunchArguments(process.argv);
  const mailtoArg = process.argv.find((arg) => typeof arg === 'string' && arg.toLowerCase().startsWith('mailto:'));
  if (mailtoArg) dispatchRendererEvent('app:open-mailto', mailtoArg);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('before-quit', () => {
  stopEmbeddedBackend();
});

app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll();
  } catch {
    // ignore
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    stopEmbeddedBackend();
    app.quit();
  }
});
