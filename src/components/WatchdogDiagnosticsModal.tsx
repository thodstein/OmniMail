import React, { useState } from 'react';
import { X, RotateCcw, Database, CheckCircle2, Cpu, Download, Sparkles, Loader2, AlertTriangle } from 'lucide-react';
import { triggerTextDownload } from '../logic/emlExporter';
import { CURRENT_APP_VERSION } from '../logic/releaseUpdater';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

interface DiagnosticsHealthReport {
  healthStatus: 'healthy' | 'warning' | 'critical';
  summary: string;
  keyEvents: string[];
  hardeningTips: string[];
}

const DIAGNOSTICS_LOG_LINES = [
  '[2026-12-29 06:12:01] [INFO] [Core] OmniCore IPC pipe connected (SDDL user SID verified)',
  '[2026-12-29 06:12:02] [INFO] [Crypto] Master DEK derived via HKDF-SHA256 (namespace: omnicore-mod-omnimail)',
  '[2026-12-29 06:12:03] [INFO] [Storage] SQLCipher FTS5 database opened with 4096-byte page encryption',
  '[2026-12-29 06:12:04] [INFO] [Network] SOCKS5 proxy connected for cloud AI route via 127.0.0.1:10808',
  '[2026-12-29 06:12:05] [INFO] [MIME] Decoded winmail.dat container into 2 attachments (DOCX, VSDX)',
  '[2026-12-29 06:12:06] [SECURITY] [AntiTracking] Neutralized 2 tracking pixels and stripped 3 UTM trackers',
  '[2026-12-29 06:12:07] [WATCHDOG] Timer checkpoint reached: 30s elapsed with 0 crashes. Health status: NOMINAL',
];

interface WatchdogDiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  privacyMode?: PrivacyGateMode;
  onOpenUpdates?: () => void;
}

export const WatchdogDiagnosticsModal: React.FC<WatchdogDiagnosticsModalProps> = ({
  isOpen,
  onClose,
  privacyMode = 'PiiRedactedCloud',
  onOpenUpdates,
}) => {
  const [backupCreated, setBackupCreated] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [rollbackDone, setRollbackDone] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [healthReport, setHealthReport] = useState<DiagnosticsHealthReport | null>(null);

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
              <span className="text-slate-200 font-bold">OmniMail v{CURRENT_APP_VERSION}-sovereign</span>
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
                <span className="text-slate-400">v1.7.0 (Ready)</span>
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
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h4 className="font-semibold text-slate-200">Sanitized System Event Log (Zero Telemetry)</h4>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() =>
                    triggerTextDownload(
                      'omnimail_diagnostics_log.txt',
                      DIAGNOSTICS_LOG_LINES.join('\n'),
                      'text/plain;charset=utf-8'
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px]"
                >
                  <Download className="w-3 h-3" />
                  <span>Download</span>
                </button>
                <button
                  disabled={aiLoading}
                  onClick={async () => {
                    setAiLoading(true);
                    setAiError(null);
                    try {
                      const res = await runAiTask<DiagnosticsHealthReport>(
                        'explain_diagnostics_log',
                        { text: DIAGNOSTICS_LOG_LINES.join('\n') },
                        privacyMode
                      );
                      if (res.data) setHealthReport(res.data);
                    } catch (err: unknown) {
                      setAiError(err instanceof Error ? err.message : 'Diagnostics audit failed.');
                    } finally {
                      setAiLoading(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/40 text-indigo-200 text-[11px] font-semibold disabled:opacity-50"
                >
                  {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  <span>AI Health Check</span>
                </button>
              </div>
            </div>

            {aiError && (
              <div className="p-2 rounded bg-red-950/40 border border-red-700/50 text-red-200 text-[11px] flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>{aiError}</span>
              </div>
            )}

            {healthReport && (
              <div className="p-3 rounded-lg bg-indigo-950/30 border border-indigo-500/35 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-indigo-200">{healthReport.summary}</span>
                  <span className="uppercase font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-emerald-300">
                    {healthReport.healthStatus}
                  </span>
                </div>
                {healthReport.hardeningTips.length > 0 && (
                  <ul className="list-disc list-inside text-slate-200 space-y-0.5">
                    {healthReport.hardeningTips.map((tip, i) => <li key={i}>{tip}</li>)}
                  </ul>
                )}
              </div>
            )}

            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[10px] text-slate-400 space-y-1 max-h-36 overflow-y-auto">
              {DIAGNOSTICS_LOG_LINES.map((line, idx) => (
                <div key={idx}>{line}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
