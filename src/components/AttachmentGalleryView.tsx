import React, { useState } from 'react';
import {
  Paperclip,
  FileText,
  Download,
  FileSpreadsheet,
  FileArchive,
  Search,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { EmailMessage } from '../types/mail';
import { triggerTextDownload } from '../logic/emlExporter';
import { scanAttachmentRisk } from '../logic/dnsAndTemplates';
import { computeAttachmentStats, exportAttachmentsRegistryCsv } from '../logic/vaultAndAudit';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { DocumentInspectorModal } from './DocumentInspectorModal';
import {
  AttachedDocument,
  ExtractedDocTask,
  computeAttachmentFingerprint,
  classifyDocumentCategory,
  safeDecodeBase64Utf8,
} from '../logic/documentIntelligence';

interface AttachmentAuditResult {
  verdict: 'safe' | 'caution' | 'quarantine';
  riskScore: number;
  findings: string[];
  recommendedAction: string;
}

interface AttachmentGalleryViewProps {
  emails: EmailMessage[];
  privacyMode?: PrivacyGateMode;
  onOpenEmail: (email: EmailMessage) => void;
  onOpenDraft?: (email: EmailMessage, subject: string, body: string) => void;
  onPushTasksToBoard?: (email: EmailMessage, tasks: ExtractedDocTask[]) => void;
}

const CATEGORY_LABELS: Record<AttachedDocument['category'], string> = {
  contract: 'Договор',
  invoice: 'Счёт / Акт',
  spec: 'ТЗ / Спец.',
  legal: 'Юрид.',
  table: 'Таблица',
  report: 'Отчёт',
  memo: 'Календарь / Заметка',
  other: 'Файл',
};

function downloadAttachmentRealOrManifest(
  att: { name: string; size: number; type: string; contentBase64?: string; textContent?: string },
  docHash: string,
  parentEmail: EmailMessage
) {
  if (att.contentBase64) {
    try {
      const cleaned = att.contentBase64.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
      const padLen = (4 - (cleaned.length % 4)) % 4;
      const bin = atob(cleaned + '='.repeat(padLen));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: att.type || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    } catch {
      // fall through to text / manifest fallback
    }
  }
  if (att.textContent) {
    triggerTextDownload(att.name, att.textContent, att.type || 'text/plain;charset=utf-8');
    return;
  }
  triggerTextDownload(
    `${att.name}.manifest.txt`,
    `OmniMail Attachment Manifest\nFile: ${att.name}\nSize: ${att.size} bytes\nSHA-256: ${docHash}\nFrom: ${parentEmail.from.email}\nSubject: ${parentEmail.subject}\n`,
    'text/plain;charset=utf-8'
  );
}

export const AttachmentGalleryView: React.FC<AttachmentGalleryViewProps> = ({
  emails,
  privacyMode = 'PiiRedactedCloud',
  onOpenEmail,
  onOpenDraft,
  onPushTasksToBoard,
}) => {
  const [filterType, setFilterType] = useState<
    'all' | 'contracts' | 'invoices' | 'specs' | 'pdf' | 'office' | 'archive' | 'risky'
  >('all');
  const [sortBy, setSortBy] = useState<'largest' | 'name' | 'newest'>('largest');
  const [search, setSearch] = useState('');
  const [audits, setAudits] = useState<Record<string, AttachmentAuditResult>>({});
  const [auditLoadingKey, setAuditLoadingKey] = useState<string | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [inspectingDoc, setInspectingDoc] = useState<{ doc: AttachedDocument; parent: EmailMessage } | null>(null);

  const allAttachments: Array<{
    id: string;
    name: string;
    size: number;
    type: string;
    isTnefExtracted?: boolean;
    textContent?: string;
    contentBase64?: string;
    parentEmail: EmailMessage;
  }> = [];

  for (const email of emails) {
    for (const att of email.attachments) {
      allAttachments.push({
        ...att,
        parentEmail: email,
      });
    }
  }

  const registryEntries = allAttachments.map((a) => ({
    name: a.name,
    size: a.size,
    type: a.type,
    isTnefExtracted: a.isTnefExtracted,
    fromEmail: a.parentEmail.from.email,
    subject: a.parentEmail.subject,
  }));
  const stats = computeAttachmentStats(registryEntries);

  const filtered = allAttachments
    .filter((att) => {
      if (
        search &&
        !att.name.toLowerCase().includes(search.toLowerCase()) &&
        !att.parentEmail.subject.toLowerCase().includes(search.toLowerCase())
      ) {
        return false;
      }
      const cat = classifyDocumentCategory(att.name, att.type);
      if (filterType === 'contracts') return cat === 'contract';
      if (filterType === 'invoices') return cat === 'invoice';
      if (filterType === 'specs') return cat === 'spec';
      if (filterType === 'pdf') return att.name.toLowerCase().endsWith('.pdf');
      if (filterType === 'office') return Boolean(att.name.match(/\.(docx?|xlsx?|pptx?)$/i));
      if (filterType === 'archive') return Boolean(att.name.match(/\.(zip|tar|gz|dat|vsdx)$/i));
      if (filterType === 'risky') return scanAttachmentRisk(att.name).isRisky;
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'newest') return Date.parse(b.parentEmail.date) - Date.parse(a.parentEmail.date);
      return b.size - a.size;
    });

  const handleAuditAttachment = async (attKey: string, att: (typeof allAttachments)[number]) => {
    setAuditLoadingKey(attKey);
    setAuditError(null);
    try {
      const r = att.parentEmail.securityRadar;
      const context = [
        `Filename: ${att.name}`,
        `Size: ${att.size} bytes`,
        `MIME: ${att.type || 'unknown'}`,
        `TNEF Unpacked: ${att.isTnefExtracted ? 'yes (from winmail.dat)' : 'no'}`,
        `From: ${att.parentEmail.from.name} <${att.parentEmail.from.email}>`,
        `Subject: ${att.parentEmail.subject}`,
        `Auth: DKIM=${r.dkim}, SPF=${r.spf}, DMARC=${r.dmarc}, Spoof=${r.hasHomoglyphSpoof}, Mismatch=${r.fromReplyToMismatch}`,
      ].join('\n');
      const res = await runAiTask<AttachmentAuditResult>('audit_attachment_safety', { text: context }, privacyMode);
      if (res.data) setAudits((prev) => ({ ...prev, [attKey]: res.data! }));
    } catch (err: unknown) {
      setAuditError(err instanceof Error ? err.message : 'Ошибка аудита вложения.');
    } finally {
      setAuditLoadingKey(null);
    }
  };

  const getFileIcon = (name: string) => {
    const lower = name.toLowerCase();
    if (lower.endsWith('.pdf')) return <FileText className="w-6 h-6 text-red-400" />;
    if (lower.match(/\.(xlsx?|csv)$/)) return <FileSpreadsheet className="w-6 h-6 text-emerald-400" />;
    if (lower.match(/\.(zip|dat|vsdx|tar|gz)$/)) return <FileArchive className="w-6 h-6 text-amber-400" />;
    return <FileText className="w-6 h-6 text-indigo-400" />;
  };

  const hasActiveFilter = filterType !== 'all' || search.trim().length > 0;

  return (
    <div className="flex-1 flex flex-col bg-slate-950 p-4 sm:p-6 overflow-y-auto select-none">
      <div className="max-w-5xl mx-auto w-full space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-indigo-400">
              <Paperclip className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-100 tracking-tight">
                Хранилище вложений
              </h2>
              <p className="text-xs text-slate-400">
                Реестр всех полученных файлов, документов и распакованных TNEF-вложений.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              triggerTextDownload(
                'omnimail_attachments_registry.csv',
                exportAttachmentsRegistryCsv(registryEntries),
                'text/csv;charset=utf-8'
              )
            }
            disabled={allAttachments.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium disabled:opacity-40 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Экспорт CSV</span>
          </button>
        </div>

        {/* Summary Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div className="text-slate-400 text-[10px] uppercase tracking-wider">Всего файлов</div>
            <div className="text-lg font-mono font-bold text-slate-100 tabular-nums mt-0.5">{stats.totalCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div className="text-slate-400 text-[10px] uppercase tracking-wider">Общий объём</div>
            <div className="text-lg font-mono font-bold text-sky-300 tabular-nums mt-0.5">{stats.totalMb} MB</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div className="text-slate-400 text-[10px] uppercase tracking-wider">Рисковые файлы</div>
            <div className={`text-lg font-mono font-bold tabular-nums mt-0.5 ${stats.riskyCount > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
              {stats.riskyCount}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div className="text-slate-400 text-[10px] uppercase tracking-wider">TNEF (winmail.dat)</div>
            <div className="text-lg font-mono font-bold text-indigo-300 tabular-nums mt-0.5">{stats.tnefCount}</div>
          </div>
        </div>

        {auditError && (
          <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-700/50 text-red-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{auditError}</span>
          </div>
        )}

        {/* Filters, Search & Sort Toolbar */}
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="w-4 h-4 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Поиск по имени файла или теме письма..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Поиск вложений"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'largest' | 'name' | 'newest')}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500"
                aria-label="Сортировка вложений"
              >
                <option value="largest">Сначала крупные</option>
                <option value="newest">Сначала новые</option>
                <option value="name">По имени (А–Я)</option>
              </select>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setFilterType('all');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Сброс</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs flex-wrap pt-2 border-t border-slate-800/70">
            {(
              [
                { id: 'all', label: `Все (${allAttachments.length})`, active: 'bg-indigo-600 text-white' },
                { id: 'contracts', label: 'Договоры', active: 'bg-amber-600 text-white' },
                { id: 'invoices', label: 'Счета и акты', active: 'bg-emerald-600 text-white' },
                { id: 'specs', label: 'ТЗ / Спец.', active: 'bg-sky-600 text-white' },
                { id: 'pdf', label: 'PDF', active: 'bg-indigo-600 text-white' },
                { id: 'office', label: 'Office', active: 'bg-indigo-600 text-white' },
                { id: 'archive', label: 'Архивы', active: 'bg-indigo-600 text-white' },
                {
                  id: 'risky',
                  label: `Риски (${stats.riskyCount})`,
                  active: 'bg-amber-600 text-white',
                  inactive: 'text-amber-300/85 hover:text-amber-200 hover:bg-amber-950/40',
                },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilterType(btn.id)}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  filterType === btn.id
                    ? btn.active
                    : ('inactive' in btn && btn.inactive) || 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        {/* Empty State */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-center space-y-3">
            <Paperclip className="w-8 h-8 text-slate-600 mx-auto" />
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-200">
                {allAttachments.length === 0 ? 'Вложений пока нет' : 'Файлы по фильтру не найдены'}
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {allAttachments.length === 0
                  ? 'Синхронизируйте почтовый ящик или откройте локальное хранилище Vault, чтобы увидеть файлы.'
                  : 'Попробуйте изменить поисковый запрос или сбросить выбранную категорию.'}
              </p>
            </div>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setFilterType('all');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Сбросить фильтры</span>
              </button>
            )}
          </div>
        ) : (
          /* Grid of Attachments */
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filtered.map((att, idx) => {
              const risk = scanAttachmentRisk(att.name);
              const attKey = `${att.parentEmail.id}:${att.id}:${idx}`;
              const audit = audits[attKey];
              const decodedBase64 = safeDecodeBase64Utf8(att.contentBase64);
              const ownText = att.textContent || decodedBase64;
              const textSnippet = ownText || att.parentEmail.bodyPlain || '';
              const docHash = computeAttachmentFingerprint(att.name, att.size, att.type, ownText);
              const docCategory = classifyDocumentCategory(att.name, ownText || att.type);

              return (
                <div
                  key={attKey}
                  className={`p-4 rounded-xl bg-slate-900/60 border transition-all flex flex-col justify-between gap-3 text-xs ${
                    risk.riskLevel === 'danger'
                      ? 'border-red-700/60'
                      : risk.riskLevel === 'warning'
                      ? 'border-amber-700/50'
                      : 'border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 shrink-0">
                      {getFileIcon(att.name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-100 truncate text-sm">
                          {att.name}
                        </span>
                        {risk.isRisky && (
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono border ${
                              risk.riskLevel === 'danger'
                                ? 'bg-red-950/80 text-red-300 border-red-700/60'
                                : 'bg-amber-950/80 text-amber-300 border-amber-700/50'
                            }`}
                            title={risk.reason}
                          >
                            <AlertTriangle className="w-2.5 h-2.5" />
                            {risk.riskLevel === 'danger' ? 'Опасно' : 'Осторожно'}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                        {(att.size / 1024).toFixed(0)} KB
                        {att.isTnefExtracted && ' · из winmail.dat'}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-1">
                        От: {att.parentEmail.from.name} ({att.parentEmail.subject})
                      </div>
                    </div>
                  </div>

                  {audit && (
                    <div
                      className={`p-2.5 rounded-lg border text-[11px] space-y-1 select-text ${
                        audit.verdict === 'quarantine'
                          ? 'bg-red-950/35 border-red-700/50 text-red-100'
                          : audit.verdict === 'caution'
                          ? 'bg-amber-950/35 border-amber-700/50 text-amber-100'
                          : 'bg-emerald-950/30 border-emerald-700/40 text-emerald-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                        <span className="uppercase font-bold">{audit.verdict}</span>
                        <span className="tabular-nums">Риск: {audit.riskScore}/100</span>
                      </div>
                      {audit.findings.length > 0 && (
                        <ul className="list-disc list-inside space-y-0.5 text-slate-200">
                          {audit.findings.map((f, fi) => (
                            <li key={fi}>{f}</li>
                          ))}
                        </ul>
                      )}
                      <div className="text-slate-300">
                        <strong>Рекомендация:</strong> {audit.recommendedAction}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1 font-mono text-[10px] text-slate-500 tabular-nums">
                    <span className="px-1.5 py-0.5 rounded-md border border-slate-800 bg-slate-950 text-slate-300">
                      {CATEGORY_LABELS[docCategory]}
                    </span>
                    <span title={docHash}>SHA-256: {docHash.slice(0, 12)}...</span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onOpenEmail(att.parentEmail)}
                      className="text-[11px] text-indigo-400 hover:underline whitespace-nowrap"
                    >
                      К письму →
                    </button>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          setInspectingDoc({
                            doc: {
                              id: att.id,
                              name: att.name,
                              type: att.type || 'text/plain',
                              sizeBytes: att.size,
                              textSnippet,
                              category: docCategory,
                              hash: docHash,
                              addedAt: new Date().toISOString(),
                            },
                            parent: att.parentEmail,
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/35 text-indigo-200 text-[11px] font-medium transition-colors"
                        title="Открыть инспектор рисков, сверки и утечек"
                      >
                        <ShieldCheck className="w-3 h-3 text-indigo-400" />
                        <span>Аудит</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAuditAttachment(attKey, att)}
                        disabled={auditLoadingKey === attKey}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium disabled:opacity-50 transition-colors"
                        title="Проверка безопасности расширения и отправителя"
                      >
                        {auditLoadingKey === attKey ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3 h-3 text-emerald-400" />
                        )}
                        <span>Скан</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadAttachmentRealOrManifest(att, docHash, att.parentEmail)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium transition-colors"
                        title={att.contentBase64 || att.textContent ? 'Скачать файл' : 'Скачать метаданные файла'}
                      >
                        <Download className="w-3 h-3" />
                        <span>Скачать</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {inspectingDoc && (
        <DocumentInspectorModal
          document={inspectingDoc.doc}
          emailContext={inspectingDoc.parent}
          onClose={() => setInspectingDoc(null)}
          onPushTasksToBoard={
            onPushTasksToBoard
              ? (tasks) => {
                  onPushTasksToBoard(inspectingDoc.parent, tasks);
                  setInspectingDoc(null);
                }
              : undefined
          }
          onOpenDraft={(subject, body) => {
            if (onOpenDraft) {
              onOpenDraft(inspectingDoc.parent, subject, body);
            } else {
              onOpenEmail(inspectingDoc.parent);
            }
            setInspectingDoc(null);
          }}
        />
      )}
    </div>
  );
};
