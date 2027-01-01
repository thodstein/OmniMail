import { apiFetch, apiUrl } from '../services/apiClient';
import React, { useEffect, useState } from 'react';
import {
  X,
  Database,
  CheckCircle2,
  Cpu,
  Download,
  Sparkles,
  Loader2,
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { triggerTextDownload } from '../logic/emlExporter';
import { CURRENT_APP_VERSION } from '../logic/releaseUpdater';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

interface DiagnosticsHealthReport {
  healthStatus: 'healthy' | 'warning' | 'critical';
  summary: string;
  keyEvents: string[];
  hardeningTips: string[];
}

interface LiveDiagnosticsSnapshot {
  checkedAt: string;
  aiOnline: boolean;
  aiModel: string;
  aiCooldownSec: number;
  mcpOnline: boolean;
  mcpIndexedEmails: number;
  telegramConfigured: boolean;
  releaseRepo: string;
  storageUsageMb: number | null;
  storageQuotaMb: number | null;
  webGpuAvailable: boolean;
  biometricAvailable: boolean;
  serviceWorkerActive: boolean;
  logs: string[];
}

interface WatchdogDiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  privacyMode?: PrivacyGateMode;
  onOpenUpdates?: () => void;
  onOpenBackup?: () => void;
}

export const WatchdogDiagnosticsModal: React.FC<WatchdogDiagnosticsModalProps> = ({
  isOpen,
  onClose,
  privacyMode = 'PiiRedactedCloud',
  onOpenUpdates,
  onOpenBackup,
}) => {
  const [snapshot, setSnapshot] = useState<LiveDiagnosticsSnapshot | null>(null);
  const [probing, setProbing] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [healthReport, setHealthReport] = useState<DiagnosticsHealthReport | null>(null);

  const runLiveDiagnostics = async () => {
    setProbing(true);
    const ts = new Date().toISOString();
    const logs: string[] = [`[${ts}] [PROBE] Starting live runtime diagnostics for OmniMail v${CURRENT_APP_VERSION}`];

    let aiOnline = false;
    let aiModel = 'unavailable';
    let aiCooldownSec = 0;
    let mcpOnline = false;
    let mcpIndexedEmails = 0;
    let telegramConfigured = false;
    let releaseRepo = 'thodstein/OmniMail';
    let storageUsageMb: number | null = null;
    let storageQuotaMb: number | null = null;

    try {
      const [aiRes, mcpRes, alertRes, relRes] = await Promise.all([
        apiFetch('/api/ai/status').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        apiFetch('/api/mcp/tools').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        apiFetch('/api/alerts/config').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        apiFetch('/api/releases/config').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);

      if (aiRes) {
        aiOnline = Boolean(aiRes.configured || aiRes.envFallbackConfigured);
        aiModel = String(aiRes.model || 'hybrid');
        aiCooldownSec = Number(aiRes.cooldownRemainingSec || 0);
        logs.push(`[${ts}] [AI] Backend reachable · model=${aiModel} · configured=${aiOnline} · cooldown=${aiCooldownSec}s`);
      } else {
        logs.push(`[${ts}] [AI] Backend status endpoint unreachable (offline mode active)`);
      }

      if (mcpRes?.ok) {
        mcpOnline = true;
        mcpIndexedEmails = Number(mcpRes.indexedEmails || 0);
        logs.push(`[${ts}] [MCP] Streamable HTTP /mcp active · tools=${(mcpRes.tools || []).length} · indexedEmails=${mcpIndexedEmails}`);
      } else {
        logs.push(`[${ts}] [MCP] MCP server probe unavailable`);
      }

      if (alertRes) {
        telegramConfigured = Boolean(alertRes.telegramConfigured);
        logs.push(`[${ts}] [ALERTS] Telegram bot configured=${telegramConfigured}`);
      }

      if (relRes?.defaultRepo) {
        releaseRepo = String(relRes.defaultRepo);
        logs.push(`[${ts}] [UPDATER] GitHub Release channel target=${releaseRepo}`);
      }
    } catch {
      logs.push(`[${ts}] [WARN] Network probe interrupted`);
    }

    try {
      if (navigator.storage && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        if (typeof est.usage === 'number') storageUsageMb = Number((est.usage / (1024 * 1024)).toFixed(2));
        if (typeof est.quota === 'number') storageQuotaMb = Number((est.quota / (1024 * 1024)).toFixed(0));
        logs.push(`[${ts}] [STORAGE] IndexedDB usage=${storageUsageMb ?? 0} MB / quota=${storageQuotaMb ?? 0} MB`);
      }
    } catch {
      // ignore storage estimate failure
    }

    const webGpuAvailable = typeof navigator !== 'undefined' && 'gpu' in navigator;
    let biometricAvailable = false;
    try {
      if (typeof PublicKeyCredential !== 'undefined' && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
        biometricAvailable = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      }
    } catch {
      biometricAvailable = false;
    }
    const serviceWorkerActive = Boolean(typeof navigator !== 'undefined' && navigator.serviceWorker?.controller);
    logs.push(
      `[${ts}] [CLIENT] WebGPU=${webGpuAvailable} · WebAuthnPlatform=${biometricAvailable} · ServiceWorker=${serviceWorkerActive} · Online=${navigator.onLine}`
    );

    setSnapshot({
      checkedAt: ts,
      aiOnline,
      aiModel,
      aiCooldownSec,
      mcpOnline,
      mcpIndexedEmails,
      telegramConfigured,
      releaseRepo,
      storageUsageMb,
      storageQuotaMb,
      webGpuAvailable,
      biometricAvailable,
      serviceWorkerActive,
      logs,
    });
    setProbing(false);
  };

  useEffect(() => {
    if (isOpen) {
      setHealthReport(null);
      setAiError(null);
      void runLiveDiagnostics();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleExportReport = () => {
    if (!snapshot) return;
    triggerTextDownload(
      `omnimail_diagnostics_${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(snapshot, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleExplainLogsWithAi = async () => {
    if (!snapshot) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await runAiTask<DiagnosticsHealthReport>(
        'explain_diagnostics_log',
        { text: snapshot.logs.join('\n') },
        privacyMode
      );
      if (res.data) {
        setHealthReport(res.data);
      } else {
        setAiError('AI diagnostics returned an empty report.');
      }
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Diagnostics AI analysis failed.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[86vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-amber-400" />
            <span className="font-semibold text-sm text-slate-100">
              Live Runtime Watchdog &amp; System Diagnostics
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void runLiveDiagnostics()}
              disabled={probing}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 border border-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${probing ? 'animate-spin' : ''}`} />
              <span>Re-Probe</span>
            </button>
            <button onClick={onClose} aria-label="Close diagnostics" className="p-1 rounded text-slate-400 hover:text-slate-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs select-text">
          <p className="text-slate-400">
            Real-time probe of local Express backend health, MCP server, IndexedDB AES-GCM vault quota, WebGPU local AI readiness, and WebAuthn platform biometrics.
          </p>

          {/* Live Status Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-slate-950 border border-slate-800 font-mono text-[11px]">
            <div>
              <span className="text-slate-500 block">Build Version</span>
              <span className="text-slate-200 font-bold">v{CURRENT_APP_VERSION}</span>
            </div>
            <div>
              <span className="text-slate-500 block">AI Backend</span>
              <span className={snapshot?.aiOnline ? 'text-emerald-400' : 'text-amber-300'}>
                {snapshot ? (snapshot.aiOnline ? `ONLINE (${snapshot.aiModel})` : 'OFFLINE / LOCAL') : 'Probing...'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">MCP Server (/mcp)</span>
              <span className={snapshot?.mcpOnline ? 'text-emerald-400' : 'text-amber-300'}>
                {snapshot ? (snapshot.mcpOnline ? `ACTIVE (${snapshot.mcpIndexedEmails} msgs)` : 'UNREACHABLE') : 'Probing...'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">IndexedDB Vault</span>
              <span className="text-indigo-300">
                {snapshot?.storageUsageMb !== null && snapshot?.storageUsageMb !== undefined
                  ? `${snapshot.storageUsageMb} MB / ${snapshot.storageQuotaMb ?? '?'} MB`
                  : 'AES-GCM-256'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">WebGPU / Biometrics</span>
              <span className="text-slate-200">
                {snapshot
                  ? `${snapshot.webGpuAvailable ? 'WebGPU ✓' : 'No WebGPU'} · ${snapshot.biometricAvailable ? 'Passkey ✓' : 'No Passkey'}`
                  : 'Checking...'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Release Channel</span>
              <span className="text-emerald-300 truncate block">{snapshot?.releaseRepo || 'thodstein/OmniMail'}</span>
            </div>
          </div>

          {/* Real Backup & Update Actions */}
          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <Database className="w-4 h-4 text-indigo-400 shrink-0" />
              <div>
                <span className="font-semibold text-slate-200 block">Encrypted Vault Backup &amp; Release Updater</span>
                <span className="text-slate-400 text-[11px]">
                  Export an AES-GCM-256 .omnivault archive or verify GitHub release SHA-256 checksums.
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {onOpenBackup && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBackup();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs"
                >
                  Open Vault Backup
                </button>
              )}
              {onOpenUpdates && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenUpdates();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 font-semibold text-xs"
                >
                  Check Updates
                </button>
              )}
            </div>
          </div>

          {/* Live Telemetry Log Console */}
          <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
            <div className="h-9 px-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-slate-300 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Live Probe Transcript</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={aiLoading || !snapshot}
                  onClick={() => void handleExplainLogsWithAi()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-indigo-300 text-[11px] font-medium disabled:opacity-50"
                >
                  {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  <span>AI Audit</span>
                </button>
                <button
                  type="button"
                  disabled={!snapshot}
                  onClick={handleExportReport}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] disabled:opacity-50"
                >
                  <Download className="w-3 h-3" />
                  <span>Export JSON</span>
                </button>
              </div>
            </div>
            <pre className="p-3 font-mono text-[11px] text-slate-300 overflow-x-auto max-h-48 leading-relaxed">
              {(snapshot?.logs || ['Running live probes...']).join('\n')}
            </pre>
          </div>

          {aiError && (
            <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/50 text-red-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{aiError}</span>
            </div>
          )}

          {healthReport && (
            <div className="p-4 rounded-xl bg-indigo-950/30 border border-indigo-500/40 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-indigo-200 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>AI System Health Summary ({healthReport.healthStatus.toUpperCase()})</span>
                </span>
              </div>
              <p className="text-slate-300 leading-relaxed">{healthReport.summary}</p>
              {healthReport.hardeningTips?.length > 0 && (
                <ul className="list-disc pl-4 space-y-1 text-slate-400">
                  {healthReport.hardeningTips.map((tip, i) => (
                    <li key={i}>{tip}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
