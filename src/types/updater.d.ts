export interface DesktopUpdaterStatus {
  state: 'checking' | 'available' | 'up_to_date' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  percent?: number;
  message?: string;
}

export interface DesktopUpdaterBridge {
  isDesktop: boolean;
  checkForUpdates: () => Promise<{ ok: boolean; error?: string }>;
  quitAndInstall: () => Promise<{ ok: boolean }>;
  showNotification?: (title: string, body: string) => Promise<{ ok: boolean }>;
  onStatus: (cb: (status: DesktopUpdaterStatus) => void) => () => void;
}

declare global {
  interface Window {
    omnimailUpdater?: DesktopUpdaterBridge;
  }
}
