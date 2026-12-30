import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  FileText,
  ShieldAlert,
  AlertTriangle,
  CheckCircle,
  Copy,
  Download,
  Calendar,
  CheckSquare,
  X,
  FileDiff,
  ExternalLink,
  Lock,
  Upload,
  Edit3,
  Info,
  ScanText,
  GitCompareArrows,
  Loader2,
} from 'lucide-react';
import {
  AttachedDocument,
  ContractRiskAudit,
  SemanticDocMailDiff,
  DocSecretAuditResult,
  MeetingAgendaResult,
  ExtractedDocTask,
  auditContractRisks,
  compareDocWithEmailThread,
  scanDocumentForSecretsAndPii,
  generateMeetingAgendaFromDoc,
  extractTasksFromDocument,
  formatDocumentAuditReportMarkdown,
  computeDocumentHash,
  pluralizeRu,
} from '../logic/documentIntelligence';
import type { EmailMessage } from '../types/mail';
import { computeDocumentRedlineDiff } from '../logic/documentDiff';
import { extractDocumentTextFromBytes, runImageOcr } from '../logic/binaryDocParser';

interface DocumentInspectorModalProps {
  document: AttachedDocument;
  emailContext?: EmailMessage | null;
  onClose: () => void;
  onInsertQuoteToDraft?: (quote: string) => void;
  onPushTasksToBoard?: (tasks: ExtractedDocTask[]) => void;
  onOpenDraft?: (subject: string, body: string) => void;
}

type InspectorTab = 'text' | 'risks' | 'diff' | 'redline' | 'secrets' | 'agenda';

const BINARY_EXT_RE = /\.(pdf|docx?|xlsx?|pptx?|vsdx|zip|tar|gz|rar|7z|dat|bin)$/i;

function triggerBlobDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const DocumentInspectorModal: React.FC<DocumentInspectorModalProps> = ({
  document: doc,
  emailContext,
  onClose,
  onInsertQuoteToDraft,
  onPushTasksToBoard,
  onOpenDraft,
}) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('risks');
  const [selectedQuote, setSelectedQuote] = useState<string>('');
  const [copiedHash, setCopiedHash] = useState(false);
  const [customText, setCustomText] = useState<string | null>(null);
  const [isEditingText, setIsEditingText] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState('');
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [v2Text, setV2Text] = useState('');
  const [v2FileName, setV2FileName] = useState<string | null>(null);
  const textUploadRef = useRef<HTMLInputElement>(null);
  const ocrUploadRef = useRef<HTMLInputElement>(null);
  const v2UploadRef = useRef<HTMLInputElement>(null);

  const effectiveText = customText !== null ? customText : doc.textSnippet;
  const effectiveHash = useMemo(
    () => (customText !== null ? computeDocumentHash(customText) : doc.hash),
    [customText, doc.hash]
  );

  const isBinaryFallback = useMemo(() => {
    if (customText !== null) return false;
    if (!BINARY_EXT_RE.test(doc.name)) return false;
    if (!emailContext?.bodyPlain) return !doc.textSnippet.trim();
    return doc.textSnippet.trim() === emailContext.bodyPlain.trim();
  }, [customText, doc.name, doc.textSnippet, emailContext]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const riskAudit: ContractRiskAudit = useMemo(() => {
    return auditContractRisks(effectiveText, doc.name);
  }, [effectiveText, doc.name]);

  const diffResult: SemanticDocMailDiff = useMemo(() => {
    const emailBody = emailContext ? `${emailContext.subject}\n${emailContext.bodyPlain}` : '';
    return compareDocWithEmailThread(
      effectiveText,
      emailBody,
      emailContext?.subject || doc.name,
      doc.name
    );
  }, [effectiveText, doc.name, emailContext]);

  const secretResult: DocSecretAuditResult = useMemo(() => {
    return scanDocumentForSecretsAndPii(effectiveText, doc.name);
  }, [effectiveText, doc.name]);

  const agendaResult: MeetingAgendaResult = useMemo(() => {
    return generateMeetingAgendaFromDoc(effectiveText, doc.name);
  }, [effectiveText, doc.name]);

  const extractedTasks: ExtractedDocTask[] = useMemo(() => {
    return extractTasksFromDocument(effectiveText, doc.name);
  }, [effectiveText, doc.name]);

  const handleCopyHash = async () => {
    try {
      await navigator.clipboard.writeText(effectiveHash);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 2000);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = effectiveHash;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedHash(true);
        setTimeout(() => setCopiedHash(false), 2000);
      } catch {
        // Ignore clipboard errors in restricted frames
      }
    }
  };

  const redlineDiff = useMemo(() => {
    if (!v2Text.trim()) return null;
    return computeDocumentRedlineDiff(effectiveText, v2Text);
  }, [effectiveText, v2Text]);

  const handleLoadTextFile = async (file?: File | null) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const extracted = await extractDocumentTextFromBytes(file.name, file.type, buf);
      setCustomText(extracted.text || (await file.text()));
      setIsEditingText(false);
    } catch {
      // Ignore unreadable file
    }
  };

  const handleRunOcrScan = async (file?: File | null) => {
    if (!file) return;
    setOcrBusy(true);
    setOcrError(null);
    setOcrProgress('Запуск Tesseract.js (RU+EN)...');
    try {
      const res = await runImageOcr(file, 'rus+eng', (pct, status) => {
        setOcrProgress(`${status}: ${pct}%`);
      });
      if (!res.text) {
        setOcrError('Tesseract.js OCR не обнаружил читаемый текст на изображении.');
      } else {
        setCustomText(res.text);
        setActiveTab('text');
        setIsEditingText(false);
        setOcrProgress(`OCR завершён (уверенность ${res.confidence}%)`);
      }
    } catch (err: unknown) {
      setOcrError(err instanceof Error ? err.message : 'Ошибка OCR распознавания.');
    } finally {
      setOcrBusy(false);
    }
  };

  const handleLoadV2File = async (file?: File | null) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const extracted = await extractDocumentTextFromBytes(file.name, file.type, buf);
      setV2Text(extracted.text || (await file.text()));
      setV2FileName(file.name);
    } catch {
      // ignore
    }
  };

  const handleDownloadIcs = () => {
    triggerBlobDownload(
      `meeting_${doc.name.replace(/\.[^/.]+$/, '')}.ics`,
      agendaResult.icsContent,
      'text/calendar;charset=utf-8'
    );
  };

  const handleExportMarkdownReport = () => {
    const md = formatDocumentAuditReportMarkdown(riskAudit, diffResult, {
      secretResult,
      docHash: effectiveHash,
      category: doc.category || 'document',
    });
    triggerBlobDownload(
      `Audit_Report_${doc.name.replace(/\.[^/.]+$/, '')}.md`,
      md,
      'text/markdown;charset=utf-8'
    );
  };

  const handleDownloadRaw = () => {
    triggerBlobDownload(
      customText !== null ? `${doc.name}.txt` : doc.name,
      effectiveText,
      'text/plain;charset=utf-8'
    );
  };

  const wordCount = effectiveText.split(/\s+/).filter(Boolean).length;
  const readTimeMin = Math.max(1, Math.ceil(wordCount / 180));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-2 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Инспектор документа ${doc.name}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex flex-col h-[92vh] w-full max-w-5xl rounded-2xl border border-slate-800 bg-slate-950 text-slate-200 shadow-2xl overflow-hidden">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/80 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-950/60 text-indigo-400">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="truncate text-sm font-semibold tracking-tight text-slate-100">
                  {doc.name}
                </h3>
                <span className="shrink-0 rounded-md border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-mono uppercase text-slate-300">
                  {doc.category || 'document'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                <span>{(doc.sizeBytes / 1024).toFixed(1)} KB</span>
                <span aria-hidden="true">·</span>
                <span>
                  {wordCount} {pluralizeRu(wordCount, 'слово', 'слова', 'слов')} (~{readTimeMin} мин)
                </span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={handleCopyHash}
                  className="flex items-center gap-1 hover:text-indigo-300 transition-colors"
                  title="Копировать SHA-256 хэш документа"
                  aria-label="Копировать SHA-256 хэш документа"
                >
                  <Lock className="h-3 w-3 text-emerald-400" />
                  <span className="truncate max-w-[125px]">{effectiveHash.slice(0, 14)}...</span>
                  {copiedHash ? (
                    <CheckCircle className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleExportMarkdownReport}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 hover:text-white transition-colors whitespace-nowrap"
              title="Экспортировать полный отчет аудита в Markdown"
            >
              <Download className="h-3.5 w-3.5 text-indigo-400" />
              <span className="hidden sm:inline">Отчет .MD</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadRaw}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 hover:text-white transition-colors whitespace-nowrap"
              title="Скачать текст документа"
            >
              <Download className="h-3.5 w-3.5 text-slate-400" />
              <span className="hidden sm:inline">Файл</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть инспектор документа"
              title="Закрыть (Esc)"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-100 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs — concise labels so all 5 fit cleanly on desktop */}
        <div className="flex items-center gap-1 border-b border-slate-800 bg-slate-900/40 px-3 text-xs font-medium overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab('risks')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'risks'
                ? 'border-indigo-400 text-indigo-200 bg-indigo-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Риски</span>
            <span
              className={`ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                riskAudit.overallRiskScore > 50
                  ? 'bg-rose-950 text-rose-300 border border-rose-800/70'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {riskAudit.overallRiskScore}/100
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('diff')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'diff'
                ? 'border-sky-400 text-sky-200 bg-sky-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileDiff className="h-3.5 w-3.5" />
            <span>Сверка с письмом</span>
            {diffResult.discrepancies.length > 0 && (
              <span className="ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums bg-amber-950 text-amber-300 border border-amber-800/70">
                {diffResult.discrepancies.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('redline')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'redline'
                ? 'border-amber-400 text-amber-200 bg-amber-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <GitCompareArrows className="h-3.5 w-3.5" />
            <span>Сравнить версии</span>
            {redlineDiff && (
              <span className="ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums bg-slate-800 text-amber-300">
                {redlineDiff.similarityPercent}%
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('secrets')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'secrets'
                ? 'border-emerald-400 text-emerald-200 bg-emerald-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Утечки и PII</span>
            <span
              className={`ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                secretResult.isClean
                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/70'
                  : 'bg-rose-950 text-rose-300 border border-rose-800/70'
              }`}
            >
              {secretResult.isClean
                ? 'Чисто'
                : `${secretResult.findings.length} ${pluralizeRu(
                    secretResult.findings.length,
                    'утечка',
                    'утечки',
                    'утечек'
                  )}`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('agenda')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'agenda'
                ? 'border-violet-400 text-violet-200 bg-violet-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>Повестка и задачи</span>
            <span className="ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums bg-slate-800 text-slate-300">
              {extractedTasks.length}{' '}
              {pluralizeRu(extractedTasks.length, 'задача', 'задачи', 'задач')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('text')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'text'
                ? 'border-slate-300 text-slate-100 bg-slate-800/50'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Текст документа</span>
          </button>
        </div>

        {/* Binary Fallback Notice */}
        {(isBinaryFallback || customText !== null) && (
          <div className="px-4 py-2 border-b border-slate-800 bg-slate-900/60 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-300 min-w-0">
              <Info className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="truncate">
                {customText !== null
                  ? 'Анализируется вручную вставленный / загруженный текст документа.'
                  : 'Бинарный файл без встроенного текста — анализируется текст сопроводительного письма.'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <input
                ref={textUploadRef}
                type="file"
                accept=".txt,.md,.csv,.json,.eml,.ics"
                className="hidden"
                onChange={(e) => {
                  void handleLoadTextFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => textUploadRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
              >
                <Upload className="h-3 w-3" />
                <span>Загрузить .TXT/.MD</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('text');
                  setIsEditingText(true);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-950/60 px-2 py-1 text-[11px] text-indigo-200 hover:bg-indigo-900/70"
              >
                <Edit3 className="h-3 w-3" />
                <span>Вставить текст</span>
              </button>
            </div>
          </div>
        )}

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* TAB 1: RISKS */}
          {activeTab === 'risks' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-2">
                    <ShieldAlert
                      className={`h-5 w-5 shrink-0 ${
                        riskAudit.overallRiskScore > 60
                          ? 'text-rose-400'
                          : riskAudit.overallRiskScore > 30
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                      }`}
                    />
                    <span className="text-xs sm:text-sm font-semibold uppercase tracking-wide text-slate-100">
                      Индекс юридического и финансового риска
                    </span>
                  </div>
                  <span className="font-mono text-base font-bold text-slate-100 tabular-nums shrink-0">
                    {riskAudit.overallRiskScore} / 100
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      riskAudit.overallRiskScore > 60
                        ? 'bg-rose-500'
                        : riskAudit.overallRiskScore > 30
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(5, riskAudit.overallRiskScore))}%` }}
                  />
                </div>
                <p className="mt-2.5 text-xs text-slate-400 leading-relaxed">
                  Проверено локально: безлимитная ответственность, пени выше 0.1%/день, одностороннее изменение
                  условий, автопродление с коротким окном, иностранная подсудность, запрет найма (non-solicitation).
                </p>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 tabular-nums">
                  Обнаруженные красные флаги ({riskAudit.redFlags.length})
                </h4>

                {riskAudit.redFlags.length === 0 ? (
                  <div className="flex items-center gap-3 rounded-xl border border-emerald-800/50 bg-emerald-950/25 p-4 text-emerald-200">
                    <CheckCircle className="h-5 w-5 text-emerald-400 shrink-0" />
                    <div>
                      <div className="text-sm font-medium">Критических кабальных условий не обнаружено</div>
                      <div className="text-xs text-emerald-300/80 mt-0.5">
                        Текст соответствует сбалансированным условиям стандартных коммерческих соглашений.
                      </div>
                    </div>
                  </div>
                ) : (
                  riskAudit.redFlags.map((flag) => (
                    <div
                      key={flag.id}
                      className={`rounded-xl border p-3.5 space-y-2 ${
                        flag.severity === 'critical'
                          ? 'border-rose-800/60 bg-rose-950/20 text-rose-100'
                          : flag.severity === 'warning'
                          ? 'border-amber-800/60 bg-amber-950/20 text-amber-100'
                          : 'border-sky-800/60 bg-sky-950/20 text-sky-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span className="text-xs font-semibold truncate">{flag.title}</span>
                        </div>
                        <span className="rounded-md border border-current/30 px-1.5 py-0.5 text-[10px] font-mono uppercase shrink-0">
                          {flag.severity}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300 leading-relaxed">{flag.explanation}</div>
                      <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-[11px] font-mono italic text-slate-300">
                        «{flag.clauseSnippet}»
                      </div>
                      <div className="text-[11px] font-medium text-emerald-300">
                        Рекомендация: {flag.suggestedAlternative}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {riskAudit.favorablePoints.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3.5 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                    Сбалансированные положения
                  </div>
                  <ul className="space-y-1 text-xs text-slate-300">
                    {riskAudit.favorablePoints.map((pt, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CheckCircle className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: DIFF */}
          {activeTab === 'diff' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-300 leading-relaxed">
                <div className="font-semibold text-slate-100 mb-1">
                  Сверка условий документа с телом переписки
                </div>
                {emailContext ? (
                  <div>
                    Сравнивается с письмом:{' '}
                    <span className="text-indigo-300 font-medium">{emailContext.subject}</span> от{' '}
                    <span className="text-slate-100">{emailContext.from.name}</span>
                  </div>
                ) : (
                  <div>Письмо-контекст не выбрано. Выполнен базовый семантический анализ структуры.</div>
                )}
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 tabular-nums">
                  Выявленные разногласия ({diffResult.discrepancies.length})
                </h4>

                {diffResult.discrepancies.length === 0 ? (
                  <div className="flex items-center gap-3 rounded-xl border border-emerald-800/50 bg-emerald-950/25 p-4 text-emerald-200">
                    <CheckCircle className="h-5 w-5 text-emerald-400 shrink-0" />
                    <div>
                      <div className="text-sm font-medium">Прямых расхождений с перепиской не найдено</div>
                      <div className="text-xs text-emerald-300/80 mt-0.5">
                        Суммы, сроки и условия в документе согласуются с контекстом переписки.
                      </div>
                    </div>
                  </div>
                ) : (
                  diffResult.discrepancies.map((disc) => (
                    <div key={disc.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-amber-300">
                          {disc.aspect}: {disc.summary}
                        </span>
                        <span
                          className={`rounded-md text-[10px] font-mono px-1.5 py-0.5 border uppercase shrink-0 ${
                            disc.severity === 'high'
                              ? 'border-rose-800 bg-rose-950 text-rose-300'
                              : 'border-amber-800 bg-amber-950 text-amber-300'
                          }`}
                        >
                          {disc.severity}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                          <div className="text-[10px] font-mono text-slate-400 uppercase mb-1">В документе:</div>
                          <div className="text-slate-100 font-mono text-[11px] leading-relaxed">
                            {disc.docValue}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                          <div className="text-[10px] font-mono text-slate-400 uppercase mb-1">В переписке:</div>
                          <div className="text-slate-100 font-mono text-[11px] leading-relaxed">
                            {disc.emailValue}
                          </div>
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-400">{disc.recommendation}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 2B: REDLINE CONTRACT DIFF (v1 vs v2 powered by jsdiff) */}
          {activeTab === 'redline' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                      <GitCompareArrows className="h-4 w-4 text-amber-400" />
                      <span>Redline-сравнение версий документа (v1 → v2)</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Пословное сравнение редакций договора на движке <code className="text-indigo-300">jsdiff</code>. Загрузите PDF/DOCX/TXT или вставьте новую редакцию v2.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={v2UploadRef}
                      type="file"
                      accept=".txt,.md,.pdf,.docx,.xlsx,.csv,.json"
                      className="hidden"
                      onChange={(e) => {
                        void handleLoadV2File(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => v2UploadRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-900/60"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{v2FileName ? `v2: ${v2FileName}` : 'Загрузить файл v2'}</span>
                    </button>
                    {!v2Text && (
                      <button
                        type="button"
                        onClick={() => setV2Text(effectiveText)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                      >
                        Копировать v1 для правки
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  value={v2Text}
                  onChange={(e) => setV2Text(e.target.value)}
                  rows={5}
                  placeholder="Вставьте текст новой редакции (v2) или загрузите файл выше, чтобы увидеть все скрытые правки контрагента..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200 outline-none focus:border-amber-500"
                />
              </div>

              {redlineDiff ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                    <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                      <span className="text-slate-500 block text-[10px]">СХОДСТВО</span>
                      <span className="text-slate-100 font-bold">{redlineDiff.similarityPercent}%</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-emerald-950/30 border border-emerald-800/50">
                      <span className="text-emerald-400 block text-[10px]">ДОБАВЛЕНО</span>
                      <span className="text-emerald-200 font-bold">+{redlineDiff.addedWords} слов</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-rose-950/30 border border-rose-800/50">
                      <span className="text-rose-400 block text-[10px]">УДАЛЕНО</span>
                      <span className="text-rose-200 font-bold">-{redlineDiff.removedWords} слов</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                      <span className="text-slate-500 block text-[10px]">ПРАВОК</span>
                      <span className="text-amber-300 font-bold">{redlineDiff.changedBlocks}</span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap select-text max-h-[45vh] overflow-y-auto">
                    {redlineDiff.hunks.map((hunk, i) => (
                      <span
                        key={i}
                        className={
                          hunk.added
                            ? 'bg-emerald-900/60 text-emerald-200 px-0.5 rounded'
                            : hunk.removed
                            ? 'bg-rose-900/60 text-rose-200 line-through px-0.5 rounded'
                            : 'text-slate-300'
                        }
                      >
                        {hunk.value}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-6 text-center rounded-xl border border-dashed border-slate-800 text-xs text-slate-500">
                  Вставьте текст версии v2 или загрузите файл контрагента — здесь появится цветной Redline Diff.
                </div>
              )}
            </div>
          )}

          {/* TAB 3: SECRETS & PII */}
          {activeTab === 'secrets' && (
            <div className="space-y-4">
              <div
                className={`rounded-xl border p-4 ${
                  secretResult.isClean
                    ? 'border-emerald-800/60 bg-emerald-950/25 text-emerald-200'
                    : 'border-rose-800/60 bg-rose-950/25 text-rose-200'
                }`}
              >
                <div className="flex items-center gap-3">
                  {secretResult.isClean ? (
                    <CheckCircle className="h-6 w-6 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-6 w-6 text-rose-400 shrink-0" />
                  )}
                  <div>
                    <div className="text-sm font-semibold">
                      {secretResult.isClean
                        ? 'Pre-Flight Safe: утечек не обнаружено'
                        : `Обнаружено ${secretResult.findings.length} ${pluralizeRu(
                            secretResult.findings.length,
                            'потенциальная утечка',
                            'потенциальные утечки',
                            'потенциальных утечек'
                          )}`}
                    </div>
                    <div className="text-xs mt-1 text-slate-300 leading-relaxed">
                      {secretResult.isClean
                        ? 'API-ключи AWS, приватные RSA/PGP ключи, открытые пароли, внутренние IP-адреса и номера карт не найдены.'
                        : 'Перед отправкой документа контрагенту скройте или удалите конфиденциальные токены.'}
                    </div>
                  </div>
                </div>
              </div>

              {secretResult.findings.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Обнаруженные конфиденциальные данные
                  </h4>
                  {secretResult.findings.map((finding) => (
                    <div
                      key={finding.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-rose-300 font-semibold uppercase">{finding.type}</span>
                          <span className="text-slate-400">· {finding.explanation}</span>
                        </div>
                        <div className="rounded-md font-mono text-slate-200 text-[11px] bg-slate-950 px-2.5 py-1 border border-slate-800">
                          Маскировка: {finding.maskedSnippet}
                        </div>
                      </div>
                      <span className="rounded-md border border-rose-800 bg-rose-950 px-1.5 py-0.5 text-[10px] font-mono text-rose-300 uppercase shrink-0">
                        {finding.severity}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: AGENDA & TASKS */}
          {activeTab === 'agenda' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Calendar className="h-5 w-5 text-violet-400 shrink-0" />
                    <h4 className="text-sm font-semibold text-slate-100 truncate">{agendaResult.title}</h4>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadIcs}
                    className="flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-950/60 px-3 py-1.5 text-xs font-medium text-violet-200 hover:bg-violet-900/70 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Скачать .ICS</span>
                  </button>
                </div>
                <div className="text-xs text-slate-400 font-mono tabular-nums">
                  Длительность: {agendaResult.durationMinutes} мин · Формат: календарное приглашение RFC 5545
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Вопросы повестки дня:
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-200">
                    {agendaResult.topics.map((t, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-violet-400 font-mono tabular-nums">{idx + 1}.</span>
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckSquare className="h-5 w-5 text-emerald-400 shrink-0" />
                    <h4 className="text-sm font-semibold text-slate-100 tabular-nums">
                      Извлеченные задачи ({extractedTasks.length})
                    </h4>
                  </div>
                  {onPushTasksToBoard && extractedTasks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onPushTasksToBoard(extractedTasks)}
                      className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/60 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-900/70 transition-colors whitespace-nowrap shrink-0"
                    >
                      <CheckCircle className="h-3.5 w-3.5" />
                      <span>Добавить на Канбан</span>
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {extractedTasks.map((task) => (
                    <div
                      key={task.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-medium text-slate-100">{task.title}</div>
                        <div className="text-slate-400 text-[11px] font-mono">
                          Дедлайн: {task.deadline} · Ответственный: {task.assignee}
                        </div>
                      </div>
                      <span
                        className={`rounded-md text-[10px] font-mono px-1.5 py-0.5 border uppercase shrink-0 ${
                          task.priority === 'high'
                            ? 'border-rose-800 bg-rose-950 text-rose-300'
                            : 'border-slate-700 bg-slate-900 text-slate-300'
                        }`}
                      >
                        {task.priority}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: RAW TEXT / EDIT + TESSERACT OCR */}
          {activeTab === 'text' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  {isEditingText
                    ? 'Вставьте или отредактируйте текст договора — все вкладки пересчитаются автоматически:'
                    : 'Выделите фрагмент текста для цитирования в ответе или запустите OCR-сканер:'}
                </span>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <input
                    ref={ocrUploadRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/bmp"
                    className="hidden"
                    onChange={(e) => {
                      void handleRunOcrScan(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={ocrBusy}
                    onClick={() => ocrUploadRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-950/50 px-2.5 py-1 text-xs text-emerald-200 hover:bg-emerald-900/70 disabled:opacity-50 transition-colors"
                    title="Локальное OCR-распознавание сканов и фото (Tesseract.js RU+EN)"
                  >
                    {ocrBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanText className="h-3.5 w-3.5" />}
                    <span>{ocrBusy ? ocrProgress || 'OCR...' : 'OCR скан (RU+EN)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingText((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700 transition-colors"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>{isEditingText ? 'Готово' : 'Редактировать'}</span>
                  </button>
                  {selectedQuote && onInsertQuoteToDraft && !isEditingText && (
                    <button
                      type="button"
                      onClick={() => onInsertQuoteToDraft(selectedQuote)}
                      className="flex items-center gap-1.5 rounded-lg border border-indigo-500/50 bg-indigo-950/70 px-2.5 py-1 text-xs text-indigo-200 hover:bg-indigo-900 transition-colors"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Вставить цитату</span>
                    </button>
                  )}
                </div>
              </div>
              {ocrError && (
                <div className="rounded-lg border border-rose-800/60 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                  {ocrError}
                </div>
              )}
              {!ocrBusy && ocrProgress && !ocrError && (
                <div className="rounded-lg border border-emerald-800/50 bg-emerald-950/25 px-3 py-1.5 text-[11px] font-mono text-emerald-300">
                  {ocrProgress}
                </div>
              )}

              {isEditingText ? (
                <textarea
                  value={effectiveText}
                  onChange={(e) => setCustomText(e.target.value)}
                  rows={16}
                  aria-label="Текст документа для анализа"
                  placeholder="Вставьте текст договора, счёта или ТЗ для мгновенного локального анализа рисков, утечек и задач..."
                  className="w-full rounded-xl border border-indigo-500/50 bg-slate-950 p-4 font-mono text-xs text-slate-200 leading-relaxed outline-none focus:border-indigo-400"
                />
              ) : (
                <div
                  className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-300 leading-relaxed whitespace-pre-wrap select-text max-h-[60vh] overflow-y-auto"
                  onMouseUp={() => {
                    const sel = window.getSelection()?.toString().trim() || '';
                    setSelectedQuote(sel);
                  }}
                >
                  {effectiveText || 'Текст документа отсутствует. Нажмите «Редактировать» или загрузите .txt/.md файл.'}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900/80 px-4 py-3">
          <div className="text-[11px] text-slate-500 font-mono truncate">
            ID: <span className="text-slate-300">{doc.id}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenDraft && (
              <button
                type="button"
                onClick={() =>
                  onOpenDraft(
                    `Re: ${doc.name}`,
                    `Здравствуйте!\n\nОзнакомился с документом «${doc.name}» (SHA-256: ${effectiveHash.slice(
                      0,
                      16
                    )}).\n\nНаправляю комментарии:\n\nС уважением,`
                  )
                }
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors"
              >
                Черновик ответа
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white transition-colors"
            >
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
