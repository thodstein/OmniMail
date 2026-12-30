import React, { useRef, useState } from 'react';
import { X, Shield, Plus, Copy, Check, Trash2, ToggleLeft, ToggleRight, Search, Download, Upload, Sparkles, Loader2, AlertTriangle } from 'lucide-react';
import { Account, PrivacyAlias } from '../types/mail';
import { exportAliasesToJson } from '../logic/aliasAndExport';
import { triggerTextDownload } from '../logic/emlExporter';
import { parseAliasesImportJson } from '../logic/vaultAndAudit';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

interface AliasExposureReport {
  privacyScore: number;
  summary: string;
  atRiskLabels: string[];
  recommendations: string[];
}

interface AliasShieldModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  aliases: PrivacyAlias[];
  privacyMode?: PrivacyGateMode;
  onCreateAlias: (alias: Omit<PrivacyAlias, 'id' | 'createdAt' | 'emailsReceived'>) => void;
  onImportAliases?: (imported: PrivacyAlias[]) => void;
  onToggleAlias: (id: string) => void;
  onDeleteAlias: (id: string) => void;
}

export const AliasShieldModal: React.FC<AliasShieldModalProps> = ({
  isOpen,
  onClose,
  accounts,
  aliases,
  privacyMode = 'PiiRedactedCloud',
  onCreateAlias,
  onImportAliases,
  onToggleAlias,
  onDeleteAlias,
}) => {
  const importRef = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState('');
  const [provider, setProvider] = useState<PrivacyAlias['provider']>('SimpleLogin');
  const [targetAccountId, setTargetAccountId] = useState(accounts[0]?.id || 'acc_personal');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditReport, setAuditReport] = useState<AliasExposureReport | null>(null);

  const activeCount = aliases.filter((a) => a.active).length;
  const visibleAliases = aliases.filter((a) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      a.label.toLowerCase().includes(q) ||
      a.address.toLowerCase().includes(q) ||
      a.provider.toLowerCase().includes(q)
    );
  });

  if (!isOpen) return null;

  const generateAddress = () => {
    const slug = (label || 'shield').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'alias';
    const rand = Math.random().toString(36).slice(2, 6);
    if (provider === 'SimpleLogin') return `${slug}.${rand}@slmail.me`;
    if (provider === 'Addy.io') return `${slug}-${rand}@anonaddy.me`;
    if (provider === 'ForwardEmail') return `${slug}.${rand}@omnimail-fwd.net`;
    const target = accounts.find((a) => a.id === targetAccountId);
    const [user, domain] = (target?.email || 'user@example.com').split('@');
    return `${user}+${slug}${rand}@${domain}`;
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    onCreateAlias({
      address: generateAddress(),
      label: label.trim(),
      provider,
      targetAccountId,
      active: true,
    });
    setLabel('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-200">
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-sm text-slate-100">
              Alias Shield (SimpleLogin / Addy.io / +Suffix)
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {onImportAliases && (
              <>
                <input
                  ref={importRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const text = await file.text();
                    const res = parseAliasesImportJson(text, targetAccountId);
                    if (res.error) {
                      setAuditError(res.error);
                    } else {
                      setAuditError(null);
                      onImportAliases(res.aliases);
                    }
                    e.target.value = '';
                  }}
                />
                <button
                  onClick={() => importRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium"
                  title="Import aliases from JSON backup"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Import</span>
                </button>
              </>
            )}
            <button
              onClick={() => {
                triggerTextDownload(
                  'omnimail_aliases_backup.json',
                  exportAliasesToJson(aliases),
                  'application/json;charset=utf-8'
                );
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium"
              title="Export alias registry as JSON backup"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export</span>
            </button>
            <button
              disabled={auditLoading || aliases.length === 0}
              onClick={async () => {
                setAuditLoading(true);
                setAuditError(null);
                try {
                  const text = aliases
                    .map((a) => `- ${a.label} (${a.provider}) | active=${a.active} | received=${a.emailsReceived}`)
                    .join('\n');
                  const res = await runAiTask<AliasExposureReport>('audit_alias_exposure', { text }, privacyMode);
                  if (res.data) setAuditReport(res.data);
                } catch (err: unknown) {
                  setAuditError(err instanceof Error ? err.message : 'Alias audit failed.');
                } finally {
                  setAuditLoading(false);
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/40 text-indigo-200 text-xs font-semibold disabled:opacity-50"
            >
              {auditLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">AI Audit</span>
            </button>
            <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 flex-1 overflow-y-auto space-y-4 text-xs">
          <p className="text-slate-400">
            Generate masked email aliases per service to hide your real inbox address and kill spam instantly by pausing a leaked alias.
          </p>

          {auditError && (
            <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-700/50 text-red-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{auditError}</span>
            </div>
          )}

          {auditReport && (
            <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/35 space-y-2 select-text">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-semibold text-indigo-200">{auditReport.summary}</span>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-emerald-300">
                  Hygiene: {auditReport.privacyScore}/100
                </span>
              </div>
              {auditReport.atRiskLabels.length > 0 && (
                <div className="text-[11px] text-amber-200">
                  <strong>Watch closely:</strong> {auditReport.atRiskLabels.join(' · ')}
                </div>
              )}
              {auditReport.recommendations.length > 0 && (
                <ul className="list-disc list-inside text-[11px] text-slate-200 space-y-0.5">
                  {auditReport.recommendations.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              )}
            </div>
          )}

          <form onSubmit={handleAdd} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="font-semibold text-slate-200">Create Masked Alias</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                placeholder="Service label (e.g. Shopping, Bank)"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500"
              />
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as PrivacyAlias['provider'])}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200 outline-none"
              >
                <option value="SimpleLogin">SimpleLogin Mask</option>
                <option value="Addy.io">Addy.io Relay</option>
                <option value="ForwardEmail">ForwardEmail</option>
                <option value="suffix">Native +Suffix Alias</option>
              </select>
              <select
                value={targetAccountId}
                onChange={(e) => setTargetAccountId(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200 outline-none"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>{acc.name}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Generate Alias</span>
              </button>
            </div>
          </form>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="font-semibold text-slate-200">
                Active &amp; Paused Aliases ({activeCount} active / {aliases.length - activeCount} paused)
              </h3>
              <div className="relative w-full sm:w-52">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search aliases..."
                  className="w-full bg-slate-950 border border-slate-800 rounded px-7 py-1 text-[11px] text-slate-200 outline-none focus:border-emerald-500"
                />
              </div>
            </div>
            {visibleAliases.map((a) => (
              <div
                key={a.id}
                className={`p-3 rounded-lg border flex items-center justify-between gap-3 ${
                  a.active ? 'bg-slate-950 border-slate-800' : 'bg-slate-950/40 border-slate-800/40 opacity-60'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-slate-100">{a.label}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                      {a.provider}
                    </span>
                    <span className="text-[10px] text-slate-500">{a.emailsReceived} received</span>
                  </div>
                  <div className="font-mono text-[11px] text-emerald-300 truncate select-text">{a.address}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(a.address);
                      setCopiedId(a.id);
                      setTimeout(() => setCopiedId(null), 1500);
                    }}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                    title="Copy alias address"
                  >
                    {copiedId === a.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    onClick={() => onToggleAlias(a.id)}
                    className="p-1 text-slate-400 hover:text-slate-100"
                    title={a.active ? 'Pause alias (block incoming mail)' : 'Resume alias'}
                  >
                    {a.active ? <ToggleRight className="w-5 h-5 text-emerald-400" /> : <ToggleLeft className="w-5 h-5 text-slate-600" />}
                  </button>
                  <button
                    onClick={() => onDeleteAlias(a.id)}
                    className="p-1.5 text-slate-500 hover:text-red-400"
                    title="Delete alias"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
