import React, { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, CheckCircle2, AlertTriangle, X, Rocket } from 'lucide-react';
import type { DesktopUpdaterStatus } from '../types/updater';

type UiState = DesktopUpdaterStatus['state'] | 'idle';

interface View {
  state: UiState;
  version?: string;
  percent: number;
  message?: string;
  visible: boolean;
}

const HIDDEN: View = { state: 'idle', percent: 0, visible: false };

/**
 * Global, always-mounted update progress. The Electron main process already
 * performs differential downloads (blockmap) and emits `updater:status` with
 * a 0–100 percent value via preload; this component makes progress explicit
 * and offers the restart action. No-op in a plain browser (no bridge).
 */
export const UpdateProgressToast: React.FC = () => {
  const [view, setView] = useState<View>(HIDDEN);
  const hideTimer = useRef<number | null>(null);

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.omnimailUpdater : undefined;
    if (!bridge?.onStatus) return undefined;

    const clearHide = () => {
      if (hideTimer.current !== null) {
        window.clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }
    };

    const unsubscribe = bridge.onStatus((s: DesktopUpdaterStatus) => {
      clearHide();
      const percent = typeof s.percent === 'number' ? Math.max(0, Math.min(100, Math.round(s.percent))) : 0;
      if (s.state === 'up_to_date') {
        setView({ state: 'up_to_date', percent: 100, visible: true });
        hideTimer.current = window.setTimeout(() => setView(HIDDEN), 3500);
        return;
      }
      if (s.state === 'error') {
        // Keep errors visible until the user dismisses them.
        setView({ state: 'error', percent: 0, message: s.message, visible: true });
        return;
      }
      setView({
        state: s.state,
        version: s.version,
        percent: s.state === 'downloaded' ? 100 : percent,
        message: s.message,
        visible: true,
      });
    });

    return () => {
      unsubscribe();
      clearHide();
    };
  }, []);

  if (!view.visible || view.state === 'idle') return null;

  const restart = () => {
    void window.omnimailUpdater?.quitAndInstall?.();
  };
  const dismiss = () => setView(HIDDEN);

  const downloading = view.state === 'downloading' || view.state === 'available' || view.state === 'checking';

  return (
    <div
      data-no-translate="true"
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[140] w-[min(92vw,360px)] rounded-2xl border border-slate-700/80 bg-slate-900/95 p-4 shadow-2xl backdrop-blur"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
          {view.state === 'downloaded' ? (
            <Rocket className="h-5 w-5" />
          ) : view.state === 'error' ? (
            <AlertTriangle className="h-5 w-5 text-red-400" />
          ) : view.state === 'up_to_date' ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-400" />
          ) : (
            <Download className="h-5 w-5" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-white">
              {view.state === 'checking' && 'Проверка обновлений…'}
              {view.state === 'available' && `Найдена версия ${view.version || ''}`}
              {view.state === 'downloading' && `Загрузка обновления ${view.version || ''}`}
              {view.state === 'downloaded' && `Обновление ${view.version || ''} готово`}
              {view.state === 'up_to_date' && 'У вас актуальная версия'}
              {view.state === 'error' && 'Ошибка обновления'}
            </p>
            {view.state !== 'downloaded' && (
              <button
                type="button"
                onClick={dismiss}
                aria-label="Скрыть"
                className="rounded-md p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {downloading && (
            <div className="mt-2.5">
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-[width] duration-300"
                  style={{ width: `${view.state === 'checking' ? 12 : view.percent}%` }}
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[10.5px] font-mono text-slate-400">
                <span className="inline-flex items-center gap-1">
                  {view.state === 'checking' && <RefreshCw className="h-3 w-3 animate-spin" />}
                  {view.state === 'downloading' ? 'дифференциальная загрузка' : 'подготовка'}
                </span>
                <span>{view.state === 'checking' ? '…' : `${view.percent}%`}</span>
              </div>
            </div>
          )}

          {view.state === 'downloaded' && (
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={restart}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-indigo-500"
              >
                <Rocket className="h-3.5 w-3.5" />
                Перезапустить и установить
              </button>
              <span className="text-[10.5px] text-slate-400">данные и настройки сохранятся</span>
            </div>
          )}

          {view.state === 'error' && (
            <p className="mt-1.5 break-words text-[11px] leading-snug text-red-300/90">
              {view.message || 'Не удалось загрузить обновление. Повторите позже.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
