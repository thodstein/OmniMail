export interface DesktopUpdaterStatus {
  state: 'checking' | 'available' | 'up_to_date' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  percent?: number;
  message?: string;
}

export interface DesktopKeystoreBridge {
  available: () => Promise<boolean>;
  getOrCreateSecret: () => Promise<{ available: boolean; secret: string | null; error?: string }>;
}

export interface DesktopUpdaterBridge {
  isDesktop: boolean;
  checkForUpdates: () => Promise<{ ok: boolean; error?: string }>;
  quitAndInstall: () => Promise<{ ok: boolean }>;
  showNotification?: (title: string, body: string) => Promise<{ ok: boolean }>;
  setUnreadBadge?: (count: number) => Promise<{ ok: boolean }>;
  getPlatform?: () => string;
  keystore?: DesktopKeystoreBridge;
  onStatus: (cb: (status: DesktopUpdaterStatus) => void) => () => void;
  onOpenCommandPalette?: (cb: () => void) => () => void;
  onOpenCompose?: (cb: () => void) => () => void;
  onOpenMailto?: (cb: (url: string) => void) => () => void;
}

declare global {
  interface Window {
    omnimailUpdater?: DesktopUpdaterBridge;
  }
}
