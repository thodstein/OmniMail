import { apiFetch, apiUrl } from '../services/apiClient';
import React, { useState } from 'react';
import {
  X,
  RefreshCw,
  Download,
  Smartphone,
  Monitor,
  ShieldCheck,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Loader2,
  GitBranch,
  FileCode2,
  Clock,
} from 'lucide-react';
import {
  CURRENT_APP_VERSION,
  GithubReleaseInfo,
  UpdateChannel,
  UpdaterConfig,
  classifyReleaseAssets,
  formatBytesCompact,
  isSafeHttpsUrl,
  isValidGithubRepo,
} from '../logic/releaseUpdater';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { enqueueAndroidApkDownload, isAllowedApkDownloadUrl } from '../services/nativeIntents';

export type UpdateCheckStatus =
  | 'idle'
  | 'checking'
  | 'unconfigured'
  | 'repo_not_found'
  | 'no_releases'
  | 'up_to_date'
  | 'update_available'
  | 'error';

export interface ReleaseCheckResult {
  status: UpdateCheckStatus;
  repo?: string;
  latest: GithubReleaseInfo | null;
  releases: GithubReleaseInfo[];
  error?: string;
}

interface ReleaseDigest {
  headline: string;
  highlights: string[];
  securityFixes: string[];
  breakingChanges: string[];
  upgradeUrgency: 'recommended' | 'optional' | 'critical';
}

interface ReleaseUpdaterModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: UpdaterConfig;
  onUpdateConfig: (next: UpdaterConfig) => void;
  checkResult: ReleaseCheckResult;
  onCheckNow: (overrideConfig?: UpdaterConfig) => Promise<void>;
  privacyMode: PrivacyGateMode;
  swUpdateReady: boolean;
  onApplySwUpdate: () => void;
  desktopUpdate?: import('../types/updater').DesktopUpdaterStatus | null;
  onInstallDesktopUpdate?: () => void;
}

export const ReleaseUpdaterModal: React.FC<ReleaseUpdaterModalProps> = ({
  isOpen,
  onClose,
  config,
  onUpdateConfig,
  checkResult,
  onCheckNow,
  privacyMode,
  swUpdateReady,
  onApplySwUpdate,
  desktopUpdate,
  onInstallDesktopUpdate,
}) => {
  const [repoInput, setRepoInput] = useState(config.repo);
  const [digest, setDigest] = useState<ReleaseDigest | null>(null);
  const [digestLoading, setDigestLoading] = useState(false);
  const [digestError, setDigestError] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [checksumMap, setChecksumMap] = useState<Record<string, string> | null>(null);
  const [checksumLoading, setChecksumLoading] = useState(false);
  const [checksumError, setChecksumError] = useState<string | null>(null);
  const [apkDownloading, setApkDownloading] = useState(false);
  const [apkProgress, setApkProgress] = useState(0);
  const [apkQueued, setApkQueued] = useState(false);
  const [apkError, setApkError] = useState<string | null>(null);

  const handleDownloadApk = async (url: string, version: string) => {
    if (!isAllowedApkDownloadUrl(url)) {
      setApkError('Release asset URL is not on an allowed GitHub host.');
      return;
    }
    const filename = `OmniMail-${version}-android.apk`;
    setApkQueued(false);
    if (enqueueAndroidApkDownload(url, filename)) {
      setApkQueued(true);
      setApkProgress(100);
      setApkError(null);
      return;
    }
    setApkDownloading(true);
    setApkProgress(0);
    setApkError(null);
    try {
      const res = await fetch(url);
      if (!res.ok || !res.body) {
        throw new Error(`APK download failed (HTTP ${res.status}).`);
      }
      const total = Number(res.headers.get('content-length')) || 0;
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          const pct = total > 0
            ? Math.min(99, Math.round((received / total) * 100))
            : Math.min(95, Math.round(received / (100 * 1024)));
          setApkProgress(pct);
        }
      }
      const blob = new Blob(chunks as BlobPart[], { type: 'application/vnd.android.package-archive' });
      setApkProgress(100);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `OmniMail-${version}-android.apk`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    } catch (err: unknown) {
      setApkError(err instanceof Error ? err.message : 'APK download failed.');
    } finally {
      setApkDownloading(false);
    }
  };

  React.useEffect(() => {
    setRepoInput(config.repo);
  }, [config.repo, isOpen]);

  React.useEffect(() => {
    setDigest(null);
    setDigestError(null);
    setChecksumMap(null);
    setChecksumError(null);
  }, [checkResult.latest?.tag]);

  if (!isOpen) return null;

  const trimmedRepo = repoInput.trim();
  const repoValid = !trimmedRepo || isValidGithubRepo(trimmedRepo);
  const activeRepo = isValidGithubRepo(config.repo) ? config.repo.trim() : '';
  const latest = checkResult.latest;
  const classified = latest ? classifyReleaseAssets(latest.assets) : null;
  const actionsUrl = activeRepo
    ? `https://github.com/${activeRepo}/actions/workflows/release.yml`
    : '';
  const releasesPageUrl = activeRepo
    ? `https://github.com/${activeRepo}/releases`
    : '';

  const handleSaveAndCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (trimmedRepo && !isValidGithubRepo(trimmedRepo)) {
      setInputError('Enter repository in "owner/repo" format (e.g. myuser/omnimail).');
      return;
    }
    setInputError(null);
    const nextConfig: UpdaterConfig = { ...config, repo: trimmedRepo };
    onUpdateConfig(nextConfig);
    await onCheckNow(nextConfig);
  };

  const handleSummarizeRelease = async () => {
    if (!latest) return;
    setDigestLoading(true);
    setDigestError(null);
    try {
      const res = await runAiTask<ReleaseDigest>(
        'summarize_release',
        {
          subject: latest.tag,
          text: latest.body || `${latest.name} (${latest.tag})`,
        },
        privacyMode
      );
      if (res.data) setDigest(res.data);
    } catch (err: unknown) {
      setDigestError(err instanceof Error ? err.message : 'Release notes summary failed.');
    } finally {
      setDigestLoading(false);
    }
  };

  const statusBadge = () => {
    switch (checkResult.status) {
      case 'checking':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-950/60 border border-indigo-700/50 text-indigo-300 text-[11px] font-mono">
            <Loader2 className="w-3 h-3 animate-spin" /> Checking...
          </span>
        );
      case 'update_available':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-600/60 text-emerald-300 text-[11px] font-mono font-semibold">
            <Download className="w-3 h-3" /> Update v{latest?.version} available
          </span>
        );
      case 'up_to_date':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-sky-950/50 border border-sky-700/50 text-sky-300 text-[11px] font-mono">
            <CheckCircle2 className="w-3 h-3" /> Up to date
          </span>
        );
      case 'repo_not_found':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-950/50 border border-amber-700/50 text-amber-300 text-[11px] font-mono">
            <AlertTriangle className="w-3 h-3" /> Repo not found / private
          </span>
        );
      case 'no_releases':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-mono">
            <Clock className="w-3 h-3" /> No published releases yet
          </span>
        );
      case 'error':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-950/60 border border-red-700/50 text-red-300 text-[11px] font-mono">
            <AlertTriangle className="w-3 h-3" /> Check failed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-400 text-[11px] font-mono">
            Ready to connect GitHub
          </span>
        );
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950 shrink-0">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-sm text-slate-100">
              Auto-Updater &amp; GitHub Releases (APK / Windows)
            </span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs select-text">
          {/* Desktop In-Place Update Banner (Windows electron-updater) */}
          {desktopUpdate && (desktopUpdate.state === 'downloading' || desktopUpdate.state === 'downloaded' || desktopUpdate.state === 'available') && (
            <div className="p-3 rounded-xl bg-sky-950/40 border border-sky-600/50 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sky-200">
                <Monitor className="w-4 h-4 text-sky-400 shrink-0" />
                <span>
                  {desktopUpdate.state === 'downloaded'
                    ? `Desktop update v${desktopUpdate.version || ''} downloaded and ready to install in-place.`
                    : desktopUpdate.state === 'downloading'
                    ? `Downloading desktop update in background: ${desktopUpdate.percent || 0}%`
                    : `New desktop version v${desktopUpdate.version || ''} found — downloading automatically.`}
                </span>
              </div>
              {desktopUpdate.state === 'downloaded' && onInstallDesktopUpdate && (
                <button
                  onClick={onInstallDesktopUpdate}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold shrink-0"
                >
                  Restart &amp; Install
                </button>
              )}
            </div>
          )}

          {/* Web/PWA SW Update Banner */}
          {swUpdateReady && (
            <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-600/50 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-emerald-200">
                <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>A newer web app build is cached and ready to activate.</span>
              </div>
              <button
                onClick={onApplySwUpdate}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shrink-0"
              >
                Reload &amp; Apply
              </button>
            </div>
          )}

          {/* Version & Status Summary */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-[11px] font-mono text-slate-500 uppercase tracking-wider">Installed Version</div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-base font-bold font-mono text-slate-100">v{CURRENT_APP_VERSION}</span>
                {statusBadge()}
              </div>
              {config.lastCheckedAt && (
                <div className="text-[10px] font-mono text-slate-500">
                  Last checked: {new Date(config.lastCheckedAt).toLocaleString()}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {(swUpdateReady || desktopUpdate?.state === 'downloaded') && (
                <button
                  onClick={() => {
                    if (desktopUpdate?.state === 'downloaded' && onInstallDesktopUpdate) {
                      onInstallDesktopUpdate();
                    } else {
                      onApplySwUpdate();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors shadow-sm"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Update App Now</span>
                </button>
              )}
              {!swUpdateReady &&
                desktopUpdate?.state !== 'downloaded' &&
                checkResult.status === 'update_available' &&
                classified &&
                (classified.androidApk || classified.windowsInstaller || classified.windowsPortable) && (
                  <a
                    href={
                      classified.windowsInstaller && isSafeHttpsUrl(classified.windowsInstaller.downloadUrl)
                        ? classified.windowsInstaller.downloadUrl
                        : classified.androidApk && isSafeHttpsUrl(classified.androidApk.downloadUrl)
                        ? classified.androidApk.downloadUrl
                        : classified.windowsPortable && isSafeHttpsUrl(classified.windowsPortable.downloadUrl)
                        ? classified.windowsPortable.downloadUrl
                        : '#'
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Update App Now</span>
                  </a>
                )}
              <button
                onClick={() => onCheckNow()}
                disabled={checkResult.status === 'checking' || !activeRepo}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white font-semibold transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkResult.status === 'checking' ? 'animate-spin' : ''}`} />
                <span>Check Now</span>
              </button>
            </div>
          </div>

          {/* GitHub Repository & Channel Settings */}
          <form onSubmit={handleSaveAndCheck} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="font-semibold text-slate-200 flex items-center justify-between gap-2">
              <span>GitHub Update Source &amp; Channel</span>
              {activeRepo && (
                <div className="flex items-center gap-2 text-[11px] font-normal">
                  <a
                    href={releasesPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300"
                  >
                    <span>Releases</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <span className="text-slate-700">|</span>
                  <a
                    href={actionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                  >
                    <span>Build APK/EXE</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={repoInput}
                onChange={(e) => {
                  setRepoInput(e.target.value);
                  setInputError(null);
                }}
                placeholder="owner/repo (e.g. username/omnimail)"
                className={`flex-1 bg-slate-900 border rounded-lg px-3 py-1.5 text-xs font-mono text-slate-100 outline-none ${
                  repoValid ? 'border-slate-700 focus:border-indigo-500' : 'border-red-500/70'
                }`}
              />
              <select
                value={config.channel}
                onChange={(e) => {
                  const next = { ...config, channel: e.target.value as UpdateChannel };
                  onUpdateConfig(next);
                }}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none"
                aria-label="Update channel"
              >
                <option value="stable">Stable</option>
                <option value="beta">Beta / Pre-release</option>
              </select>
              <button
                type="submit"
                disabled={checkResult.status === 'checking'}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold shrink-0"
              >
                Save &amp; Check
              </button>
            </div>

            {inputError && <div className="text-[11px] text-red-300">{inputError}</div>}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] text-slate-400">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.autoCheck}
                  onChange={(e) => onUpdateConfig({ ...config, autoCheck: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                />
                <span>Check automatically for new releases</span>
              </label>

              <div className="flex items-center gap-2">
                <span className="text-slate-500">Interval:</span>
                <select
                  value={config.intervalMinutes}
                  onChange={(e) => onUpdateConfig({ ...config, intervalMinutes: Number(e.target.value) })}
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200 outline-none"
                  aria-label="Auto-check interval"
                >
                  <option value={30}>Every 30 min</option>
                  <option value={360}>Every 6 hours</option>
                  <option value={1440}>Daily</option>
                  <option value={0}>Manual only</option>
                </select>
              </div>
            </div>
          </form>

          {/* Error Notice */}
          {checkResult.status === 'error' && checkResult.error && (
            <div className="p-3 rounded-lg bg-red-950/30 border border-red-700/50 text-red-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{checkResult.error}</span>
            </div>
          )}

          {/* One-Click Build Pipeline Card */}
          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
                <span>One-Click GitHub Builds Included</span>
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                .github/workflows/release.yml
              </span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Push this project to GitHub, open <strong className="text-slate-200">Actions → Build &amp; Release</strong>, and click <strong className="text-slate-200">Run workflow</strong> to compile <strong className="text-emerald-300">Android (.apk)</strong> and <strong className="text-sky-300">Windows (.exe installer &amp; portable)</strong> artifacts, generate <code className="text-indigo-300">SHA256SUMS.txt</code>, and publish directly to the <strong className="text-slate-200">Releases</strong> tab.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-200">Android APK (Capacitor)</div>
                  <div className="text-[10px] text-slate-500 font-mono truncate">capacitor.config.json · signed or debug</div>
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center gap-2.5">
                <Monitor className="w-4 h-4 text-sky-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-200">Windows Desktop (Electron)</div>
                  <div className="text-[10px] text-slate-500 font-mono truncate">electron-builder.yml · NSIS + portable</div>
                </div>
              </div>
            </div>
          </div>

          {/* Latest Release Downloads & AI Digest */}
          {latest && classified && (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-700/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-100">{latest.name}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                      {latest.tag}
                    </span>
                    {latest.prerelease && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                        BETA
                      </span>
                    )}
                  </div>
                  {latest.publishedAt && (
                    <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                      Published {new Date(latest.publishedAt).toLocaleDateString()}
                    </div>
                  )}
                </div>

                <button
                  onClick={handleSummarizeRelease}
                  disabled={digestLoading}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-indigo-200 text-[11px] font-semibold disabled:opacity-50"
                >
                  {digestLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  <span>AI Changelog Digest</span>
                </button>
              </div>

              {/* Platform Download Buttons */}
              <div className="flex flex-wrap gap-2">
                {classified.androidApk && isSafeHttpsUrl(classified.androidApk.downloadUrl) && (
                  <div className="space-y-1">
                    <button
                      type="button"
                      disabled={apkDownloading}
                      onClick={() =>
                        void handleDownloadApk(classified.androidApk!.downloadUrl, latest.version)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold"
                    >
                      {apkDownloading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Smartphone className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {apkDownloading
                          ? `Downloading APK… ${apkProgress}%`
                          : `Android APK (${formatBytesCompact(classified.androidApk.sizeBytes)})`}
                      </span>
                    </button>
                    {apkDownloading && (
                      <div className="w-full h-1.5 rounded bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all"
                          style={{ width: `${apkProgress}%` }}
                        />
                      </div>
                    )}
                    {apkError && (
                      <div className="text-[11px] text-red-300 flex items-center gap-1.5">
                        <span>{apkError}</span>
                        <a
                          href={classified.androidApk.downloadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline"
                        >
                          Direct link
                        </a>
                      </div>
                    )}
                    {apkQueued && (
                      <div className="text-[11px] text-emerald-300">
                        Download started in Android notifications. Open it to install the update.
                      </div>
                    )}
                    <div className="text-[10px] text-slate-500">
                      After download, open the APK from Files or notification and allow install from OmniMail.
                    </div>
                  </div>
                )}
                {classified.windowsInstaller && isSafeHttpsUrl(classified.windowsInstaller.downloadUrl) && (
                  <a
                    href={classified.windowsInstaller.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold"
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Windows Setup ({formatBytesCompact(classified.windowsInstaller.sizeBytes)})</span>
                  </a>
                )}
                {classified.windowsPortable && isSafeHttpsUrl(classified.windowsPortable.downloadUrl) && (
                  <a
                    href={classified.windowsPortable.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Windows Portable ({formatBytesCompact(classified.windowsPortable.sizeBytes)})</span>
                  </a>
                )}
                {classified.checksums && isSafeHttpsUrl(classified.checksums.downloadUrl) && (
                  <button
                    type="button"
                    disabled={checksumLoading}
                    onClick={async () => {
                      setChecksumLoading(true);
                      setChecksumError(null);
                      try {
                        const qs = new URLSearchParams({ url: classified.checksums!.downloadUrl });
                        const res = await apiFetch(`/api/releases/verify-checksum?${qs.toString()}`);
                        const json = await res.json().catch(() => ({}));
                        if (!res.ok || !json.ok) {
                          throw new Error(json.error || `HTTP ${res.status}`);
                        }
                        setChecksumMap(json.checksums || {});
                      } catch (err: unknown) {
                        setChecksumError(err instanceof Error ? err.message : 'Checksum fetch failed.');
                      } finally {
                        setChecksumLoading(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-mono text-[11px] disabled:opacity-50"
                  >
                    {checksumLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />}
                    <span>Verify SHA-256</span>
                  </button>
                )}
              </div>

              {checksumError && <div className="text-[11px] text-red-300">{checksumError}</div>}

              {checksumMap && (
                <div className="p-2.5 rounded-lg bg-slate-900 border border-emerald-700/40 font-mono text-[10px] space-y-1">
                  <div className="text-emerald-300 font-semibold">Official Release SHA-256 Checksums:</div>
                  {Object.entries(checksumMap).map(([fname, hash]) => (
                    <div key={fname} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-slate-300">
                      <span className="text-slate-100">{fname}</span>
                      <span className="text-slate-400 break-all">{hash}</span>
                    </div>
                  ))}
                </div>
              )}

              {digestError && <div className="text-[11px] text-red-300">{digestError}</div>}

              {digest && (
                <div className="p-3 rounded-lg bg-indigo-950/30 border border-indigo-500/30 space-y-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-indigo-200">{digest.headline}</span>
                    <span className="uppercase font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-emerald-300">
                      {digest.upgradeUrgency}
                    </span>
                  </div>
                  {digest.highlights.length > 0 && (
                    <ul className="list-disc list-inside text-slate-200 space-y-0.5">
                      {digest.highlights.map((h, i) => <li key={i}>{h}</li>)}
                    </ul>
                  )}
                  {digest.securityFixes.length > 0 && (
                    <div className="text-emerald-300">
                      <strong>Security:</strong> {digest.securityFixes.join(' · ')}
                    </div>
                  )}
                  {digest.breakingChanges.length > 0 && (
                    <div className="text-amber-300">
                      <strong>Breaking:</strong> {digest.breakingChanges.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {latest.body && (
                <pre className="p-3 rounded-lg bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-300 whitespace-pre-wrap max-h-40 overflow-y-auto">
                  {latest.body}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
