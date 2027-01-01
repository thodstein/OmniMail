import { apiFetch, apiUrl } from '../services/apiClient';
import React, { useEffect, useState } from 'react';
import {
  X,
  Bell,
  Send,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Plus,
} from 'lucide-react';
import { AlertRuleConfig, AlertTriggerType } from '../logic/alertRules';
import {
  dispatchDesktopNotification,
  requestWebNotificationPermission,
} from '../services/pushAndVcard';

interface AlertsHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AlertRuleConfig;
  onUpdateConfig: (next: AlertRuleConfig) => void;
  onNotify: (msg: string) => void;
}

const TRIGGER_LABELS: Array<{ id: AlertTriggerType; label: string; desc: string }> = [
  { id: 'vip_sender', label: 'VIP Senders', desc: 'Alert immediately when a starred VIP contact emails you.' },
  { id: 'otp_detected', label: '2FA / OTP Codes', desc: 'Forward arrival notifications for login verification codes.' },
  { id: 'phishing_threat', label: 'Spoof & Phishing Radar', desc: 'Critical security warning when homoglyphs or Reply-To mismatch trigger.' },
  { id: 'urgent_keyword', label: 'Urgent Keywords', desc: 'Match custom keywords (e.g. urgent, outage, срочно).' },
];

export const AlertsHubModal: React.FC<AlertsHubModalProps> = ({
  isOpen,
  onClose,
  config,
  onUpdateConfig,
  onNotify,
}) => {
  const [telegramStatus, setTelegramStatus] = useState<{
    telegramConfigured: boolean;
    hasBotToken: boolean;
    hasDefaultChatId: boolean;
  } | null>(null);
  const [notifPermission, setNotifPermission] = useState<string>('default');
  const [overrideChatId, setOverrideChatId] = useState('');
  const [newKeyword, setNewKeyword] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTestResult(null);
    if (typeof Notification !== 'undefined') {
      setNotifPermission(Notification.permission);
    }
    apiFetch('/api/alerts/config')
      .then((r) => r.json())
      .then((d) => setTelegramStatus(d))
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const handleEnableBrowserPush = async () => {
    const res = await requestWebNotificationPermission();
    setNotifPermission(res);
    if (res === 'granted') {
      onNotify('Desktop / Web Push notifications enabled.');
    }
  };

  const handleSendTestAlert = async () => {
    setSendingTest(true);
    setTestResult(null);
    let desktopSent = false;
    if (config.desktopPushEnabled) {
      desktopSent = await dispatchDesktopNotification(
        'OmniMail Sovereign Alert Test',
        'Real-time VIP & Security Radar push pipeline is operational.'
      );
    }

    if (!config.telegramEnabled) {
      setTestResult({
        ok: true,
        text: desktopSent
          ? 'Desktop notification dispatched (Telegram forwarding disabled).'
          : 'Desktop alert checked. Enable browser notification permission or Telegram forwarding.',
      });
      setSendingTest(false);
      return;
    }

    try {
      const res = await apiFetch('/api/alerts/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'OmniMail Test Alert',
          body: 'Real-time Telegram Bot relay verified from OmniMail v2.0.0.',
          severity: 'info',
          ...(overrideChatId.trim() ? { chatId: overrideChatId.trim() } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setTestResult({
          ok: desktopSent,
          text: `Telegram: ${json.error || `HTTP ${res.status}`}${desktopSent ? ' · Desktop notification sent.' : ''}`,
        });
      } else {
        setTestResult({
          ok: true,
          text: `Telegram Bot alert delivered${desktopSent ? ' + Desktop push shown' : ''}.`,
        });
      }
    } catch (err: unknown) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Test alert failed.',
      });
    } finally {
      setSendingTest(false);
    }
  };

  const addKeyword = () => {
    const clean = newKeyword.trim();
    if (!clean) return;
    if (!config.urgentKeywords.includes(clean)) {
      onUpdateConfig({ ...config, urgentKeywords: [...config.urgentKeywords, clean] });
    }
    setNewKeyword('');
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[86vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950 shrink-0">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-400" />
            <span className="font-semibold text-sm text-slate-100">
              Real-Time Alerts (Telegram Bot &amp; Desktop Push)
            </span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs select-text">
          {/* Channels Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">Telegram Bot Relay</span>
                <span
                  className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                    telegramStatus?.telegramConfigured
                      ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                      : 'bg-slate-900 text-slate-400 border-slate-700'
                  }`}
                >
                  {telegramStatus?.telegramConfigured ? 'SERVER READY' : 'SECRET UNSET'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Uses server <code className="text-indigo-300">TELEGRAM_BOT_TOKEN</code> &amp; <code className="text-indigo-300">TELEGRAM_CHAT_ID</code> secrets. Never exposed to browser storage.
              </p>
              <label className="inline-flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.telegramEnabled}
                  onChange={(e) => onUpdateConfig({ ...config, telegramEnabled: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                />
                <span>Dispatch to Telegram</span>
              </label>
              <input
                type="text"
                value={overrideChatId}
                onChange={(e) => setOverrideChatId(e.target.value)}
                placeholder="Optional Chat ID override (numeric)"
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-[11px] text-slate-100 outline-none"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">Desktop &amp; Web Push</span>
                <span className="px-2 py-0.5 rounded font-mono text-[10px] bg-slate-900 border border-slate-700 text-slate-300 uppercase">
                  {notifPermission}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Uses native Windows Notification in Electron or Service Worker push notifications in browser.
              </p>
              <div className="flex items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.desktopPushEnabled}
                    onChange={(e) => onUpdateConfig({ ...config, desktopPushEnabled: e.target.checked })}
                    className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                  />
                  <span>Desktop Alert</span>
                </label>
                {notifPermission !== 'granted' && (
                  <button
                    onClick={handleEnableBrowserPush}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-indigo-300 font-medium"
                  >
                    Allow Permission
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Triggers */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">Alert Triggers</span>
              <label className="inline-flex items-center gap-2 text-[11px] text-emerald-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.redactSensitivePreview}
                  onChange={(e) => onUpdateConfig({ ...config, redactSensitivePreview: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-900 text-emerald-500"
                />
                <span>Hide sensitive snippet in alerts</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {TRIGGER_LABELS.map((tr) => (
                <label
                  key={tr.id}
                  className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-start gap-2.5 cursor-pointer hover:border-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={config.triggers[tr.id]}
                    onChange={(e) =>
                      onUpdateConfig({
                        ...config,
                        triggers: { ...config.triggers, [tr.id]: e.target.checked },
                      })
                    }
                    className="mt-0.5 rounded border-slate-600 bg-slate-950 text-indigo-500"
                  />
                  <div>
                    <div className="font-medium text-slate-200">{tr.label}</div>
                    <div className="text-[10px] text-slate-400">{tr.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            {/* Keywords */}
            <div className="pt-2 space-y-2">
              <div className="text-[11px] text-slate-400">Urgent Keywords:</div>
              <div className="flex flex-wrap gap-1.5">
                {config.urgentKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-slate-200"
                  >
                    {kw}
                    <button
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          urgentKeywords: config.urgentKeywords.filter((x) => x !== kw),
                        })
                      }
                      className="text-slate-500 hover:text-red-400"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newKeyword}
                  onChange={(e) => setNewKeyword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addKeyword()}
                  placeholder="Add keyword (e.g. deadline)"
                  className="flex-1 bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-[11px] text-slate-100 outline-none"
                />
                <button
                  onClick={addKeyword}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                >
                  <Plus className="w-3 h-3" /> Add
                </button>
              </div>
            </div>
          </div>

          {/* Test Footer */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Zero-leak notification templates active</span>
            </span>
            <button
              onClick={handleSendTestAlert}
              disabled={sendingTest}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingTest ? 'Dispatching...' : 'Send Test Alert'}</span>
            </button>
          </div>

          {testResult && (
            <div
              className={`p-2.5 rounded-lg border text-[11px] flex items-center gap-2 ${
                testResult.ok
                  ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-200'
                  : 'bg-amber-950/40 border-amber-700/50 text-amber-200'
              }`}
            >
              {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
              <span>{testResult.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
