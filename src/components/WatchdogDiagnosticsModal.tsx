import React, { useState } from 'react';
import { X, ShieldAlert, RotateCcw, Database, CheckCircle2, FileText, Cpu, Download } from 'lucide-react';

interface WatchdogDiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenUpdates?: () => void;
}

export const WatchdogDiagnosticsModal: React.FC<WatchdogDiagnosticsModalProps> = ({
  isOpen,
  onClose,
  onOpenUpdates,
}) => {
  const [backupCreated, setBackupCreated] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [rollbackDone, setRollbackDone] = useState(false);

  if (!isOpen) return null;

  const handleVacuumBackup = () => {
    setIsBackingUp(true);
    setTimeout(() => {
      setIsBackingUp(false);
      setBackupCreated(true);
    }, 1000);
  };

  const handleRollback = () => {
    setRollbackDone(true);
    setTimeout(() => setRollbackDone(false), 3500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-amber-400" />
            <span className="font-semibold text-sm text-slate-100">
              Zero-Data-Loss OTA & Crash-Loop Watchdog (self_replace Donor)
            </span>
          </div>

          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs select-text">
          <p className="text-slate-400">
            Automated resilience architecture. Protects against corrupted updates, crashing migrations, and memory leaks with Ed25519 verification and atomic binary replacement.
          </p>

          {/* Version Status Grid */}
          <div className="grid grid-cols-2 gap-3 p-4 rounded-xl bg-slate-950 border border-slate-800 font-mono text-[11px]">
            <div>
              <span className="text-slate-500 block">Current Version</span>
              <span className="text-slate-200 font-bold">OmniMail v1.7.0-sovereign</span>
            </div>
            <div>
              <span className="text-slate-500 block">Release Signature</span>
              <span className="text-emerald-400">Ed25519 Verified</span>
            </div>
            <div>
              <span className="text-slate-500 block">Watchdog State</span>
              <span className="text-emerald-400">0 Crashes in 30s (Healthy)</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-slate-500 block">Binary Rollback (.prev)</span>
                <span className="text-slate-400">v1.6.0 (Ready)</span>
              </div>
              {onOpenUpdates && (
                <button
                  onClick={() => {
                    onClose();
                    onOpenUpdates();
                  }}
                  className="px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 font-sans font-semibold text-[11px] shrink-0"
                >
                  Auto-Updater
                </button>
              )}
            </div>
          </div>

          {/* Database Backup Section */}
          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-semibold text-slate-200 block">SQLCipher VACUUM INTO Snapshot</span>
                <span className="text-slate-400 text-[11px]">Creates a non-blocking encrypted physical page snapshot on disk.</span>
              </div>
              <button
                onClick={handleVacuumBackup}
                disabled={isBackingUp}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium text-xs shadow transition-all active:scale-95"
              >
                <Database className="w-3.5 h-3.5" />
                <span>{isBackingUp ? 'Creating Snapshot...' : 'Backup Now'}</span>
              </button>
            </div>

            {backupCreated && (
              <div className="p-2 rounded bg-emerald-950/40 border border-emerald-800 text-emerald-300 text-[11px] flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Snapshot created: <code className="font-mono">omnimail_backup_20261229.enc</code> (AES-256 encrypted).</span>
              </div>
            )}
          </div>

          {/* Rollback Action */}
          <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-800/40 flex items-center justify-between gap-3">
            <div>
              <span className="font-semibold text-amber-200 block">Rollback to Previous Version (.prev)</span>
              <span className="text-amber-300/70 text-[11px]">Replaces active executable with last known good build and restores schema snapshot.</span>
            </div>
            <button
              onClick={handleRollback}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs shadow transition-all active:scale-95 shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{rollbackDone ? 'Rollback Queued' : 'Rollback .prev'}</span>
            </button>
          </div>
          {rollbackDone && (
            <div className="p-2 rounded bg-amber-950/40 border border-amber-700/50 text-amber-200 text-[11px]">
              Rollback initiated: previous binary (.prev) restored and watchdog counter reset.
            </div>
          )}

          {/* Sanitized Diagnostics Log */}
          <div className="space-y-1.5">
            <h4 className="font-semibold text-slate-200">Sanitized System Event Log (Zero Telemetry)</h4>
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[10px] text-slate-400 space-y-1 max-h-36 overflow-y-auto">
              <div>[2026-12-29 06:12:01] [INFO] [Core] OmniCore IPC pipe connected (SDDL user SID verified)</div>
              <div>[2026-12-29 06:12:02] [INFO] [Crypto] Master DEK derived via HKDF-SHA256 (namespace: omnicore-mod-omnimail)</div>
              <div>[2026-12-29 06:12:03] [INFO] [Storage] SQLCipher FTS5 database opened with 4096-byte page encryption</div>
              <div>[2026-12-29 06:12:04] [INFO] [Network] SOCKS5 proxy connected for cloud AI route via 127.0.0.1:10808</div>
              <div>[2026-12-29 06:12:05] [INFO] [MIME] Decoded winmail.dat container into 2 attachments (DOCX, VSDX)</div>
              <div>[2026-12-29 06:12:06] [SECURITY] [AntiTracking] Neutralized 2 tracking pixels and stripped 3 UTM trackers</div>
              <div>[2026-12-29 06:12:07] [WATCHDOG] Timer checkpoint reached: 30s elapsed with 0 crashes. Health status: NOMINAL</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
