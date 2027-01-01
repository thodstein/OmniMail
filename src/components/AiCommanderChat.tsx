import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  CheckCheck,
  ClipboardList,
  Filter,
  FolderArchive,
  History,
  Loader2,
  Mail,
  Mic,
  MicOff,
  PenLine,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  X,
  Paperclip,
  FileText,
  FileDiff,
  Calendar,
  Lock,
  Download,
  AlertTriangle,
  UploadCloud,
  CheckCircle,
  Scale,
  Inbox,
  FileBarChart2,
  SlidersHorizontal,
} from 'lucide-react';
import { CustomLabel, EmailMessage, WorkspaceMode } from '../types/mail';
import { HybridAiSettings, DEFAULT_HYBRID_AI_SETTINGS } from '../logic/aiRouterConfig';
import {
  CommanderChatTurn,
  MailCommandAction,
  resolveTargetEmails,
} from '../logic/aiCommander';
import {
  AttachedDocument,
  parseRawDocumentFile,
  computeDocumentHash,
  computeAttachmentFingerprint,
  classifyDocumentCategory,
  safeDecodeBase64Utf8,
  pluralizeRu,
} from '../logic/documentIntelligence';
import { PrivacyGateMode, runAiCommander } from '../services/aiClient';
import { DocumentInspectorModal } from './DocumentInspectorModal';

export interface CommanderChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  model?: string;
  provider?: 'gemini' | 'custom_fallback' | 'local_offline';
  toolsUsed?: string[];
  threatsNeutralized?: number;
  piiRedactedCount?: number;
  actions?: MailCommandAction[];
  actionStatuses?: Record<string, { state: 'pending' | 'executed' | 'dismissed'; summary?: string }>;
}

interface AiCommanderChatProps {
  variant: 'drawer' | 'full';
  isOpen?: boolean;
  onClose?: () => void;
  emails: EmailMessage[];
  selectedEmail: EmailMessage | null;
  labels: CustomLabel[];
  workspaceMode: WorkspaceMode;
  privacyMode: PrivacyGateMode;
  hybridAiSettings?: HybridAiSettings;
  messages: CommanderChatMessage[];
  onMessagesChange: React.Dispatch<React.SetStateAction<CommanderChatMessage[]>>;
  onExecuteAction: (action: MailCommandAction) => Promise<string> | string;
  onOpenEmail?: (email: EmailMessage) => void;
  onNotify?: (msg: string) => void;
}

interface MacroWorkflow {
  id: string;
  label: string;
  prompt: string;
  icon: React.FC<{ className?: string }>;
}

const MACRO_WORKFLOWS: MacroWorkflow[] = [
  {
    id: 'doc_audit',
    label: 'Аудит договора',
    icon: Scale,
    prompt: 'Проанализируй договор на риски, штрафы и кабальные условия',
  },
  {
    id: 'doc_diff',
    label: 'Сверка с письмом',
    icon: FileDiff,
    prompt: 'Сравни условия договора с перепиской и найди расхождения по суммам и срокам',
  },
  {
    id: 'doc_tasks',
    label: 'Задачи',
    icon: ClipboardList,
    prompt: 'Извлеки задачи и поручения из документа на Канбан-доску',
  },
  {
    id: 'doc_secrets',
    label: 'Утечки PII',
    icon: ShieldCheck,
    prompt: 'Проверь документ на утечки API-ключей, паролей и PII перед отправкой',
  },
  {
    id: 'doc_summary',
    label: 'Бриф',
    icon: FileBarChart2,
    prompt: 'Сделай краткое резюме документа с ключевыми датами и финансами',
  },
  {
    id: 'tone_calibrate',
    label: 'Тон письма',
    icon: SlidersHorizontal,
    prompt: 'Откалибруй тон черновика письма, сделай его дипломатичным и твердым',
  },
  {
    id: 'doc_agenda',
    label: 'Повестка .ICS',
    icon: Calendar,
    prompt: 'Сформируй повестку встречи по документу и подготовь .ics календарь',
  },
  {
    id: 'doc_template',
    label: 'Шаблон',
    icon: FileText,
    prompt: 'Создай шаблон двуязычного соглашения об оказании услуг',
  },
  {
    id: 'unread_focus',
    label: 'Непрочитанные',
    icon: Inbox,
    prompt: 'Покажи все непрочитанные письма во входящих и выдели важные',
  },
  {
    id: 'clean_spoof',
    label: 'Фишинг в корзину',
    icon: ShieldAlert,
    prompt: 'Найди подозрительные фишинговые или поддельные письма и перемести их в корзину',
  },
];

function actionIcon(type: MailCommandAction['type']) {
  switch (type) {
    case 'filter_search':
    case 'open_email':
      return <Filter className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    case 'archive_emails':
      return <FolderArchive className="w-3.5 h-3.5 text-indigo-400 shrink-0" />;
    case 'trash_emails':
      return <Trash2 className="w-3.5 h-3.5 text-rose-400 shrink-0" />;
    case 'create_task':
    case 'add_follow_up':
    case 'extract_document_tasks':
      return <ClipboardList className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    case 'apply_label':
      return <Tag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    case 'compose_draft':
    case 'insert_doc_summary_to_draft':
    case 'calibrate_tone':
      return <PenLine className="w-3.5 h-3.5 text-indigo-300 shrink-0" />;
    case 'create_sieve_rule':
      return <Sparkles className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
    case 'analyze_document':
      return <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />;
    case 'compare_document_with_mail':
      return <FileDiff className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    case 'audit_doc_secrets':
      return <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    case 'generate_agenda_from_doc':
      return <Calendar className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
    case 'generate_document_template':
    case 'export_doc_audit_report':
      return <FileText className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    default:
      return <CheckCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
  }
}

export const AiCommanderChat: React.FC<AiCommanderChatProps> = ({
  variant,
  isOpen = true,
  onClose,
  emails,
  selectedEmail,
  labels,
  workspaceMode,
  privacyMode,
  hybridAiSettings = DEFAULT_HYBRID_AI_SETTINGS,
  messages,
  onMessagesChange,
  onExecuteAction,
  onOpenEmail,
  onNotify,
}) => {
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [includeSelectedContext, setIncludeSelectedContext] = useState(true);
  const [autoExecuteSafeReads, setAutoExecuteSafeReads] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [inspectedDoc, setInspectedDoc] = useState<AttachedDocument | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isOpen]);

  useEffect(() => {
    if (variant === 'drawer' && isOpen) {
      const t = setTimeout(() => inputRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [variant, isOpen]);

  useEffect(() => {
    if (variant !== 'drawer' || !isOpen || !onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !inspectedDoc) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [variant, isOpen, onClose, inspectedDoc]);

  const mailboxStats = useMemo(() => {
    const unread = emails.filter((m) => m.folder === 'inbox' && !m.isRead).length;
    const spoofed = emails.filter(
      (m) => m.folder !== 'trash' && (m.securityRadar?.hasHomoglyphSpoof || m.securityRadar?.fromReplyToMismatch)
    ).length;
    return { total: emails.length, unread, spoofed };
  }, [emails]);

  if (variant === 'drawer' && !isOpen) return null;

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const doc = await parseRawDocumentFile(file);
        setAttachedDocs((prev) => [...prev.filter((d) => d.id !== doc.id), doc]);
        onNotify?.(`Документ «${doc.name}» загружен (${(doc.sizeBytes / 1024).toFixed(1)} KB).`);
      } catch (err: unknown) {
        onNotify?.(err instanceof Error ? err.message : 'Не удалось прочитать файл');
      }
    }
  };

  const handleAttachFromEmail = () => {
    if (!selectedEmail) {
      onNotify?.('Выберите письмо со вложением');
      return;
    }
    if (selectedEmail.attachments && selectedEmail.attachments.length > 0) {
      const att = selectedEmail.attachments[0];
      const decoded = safeDecodeBase64Utf8(att.contentBase64);
      const text = att.textContent || decoded || selectedEmail.bodyPlain || '';
      const docName = att.name || att.fileName || 'attachment';
      const docType = att.type || att.mimeType || 'text/plain';
      const docSize = att.size || att.sizeBytes || 0;
      const hash = computeAttachmentFingerprint(docName, docSize, docType, att.textContent || decoded);
      const doc: AttachedDocument = {
        id: att.id,
        name: docName,
        type: docType,
        sizeBytes: docSize,
        textSnippet: text,
        category: classifyDocumentCategory(docName, docType),
        hash,
        addedAt: new Date().toISOString(),
      };
      setAttachedDocs((prev) => [...prev.filter((d) => d.id !== doc.id), doc]);
      onNotify?.(`Вложение «${doc.name}» прикреплено из текущего письма.`);
    } else if (selectedEmail.bodyPlain && selectedEmail.bodyPlain.length > 30) {
      const doc: AttachedDocument = {
        id: `email_doc_${selectedEmail.id}`,
        name: `${selectedEmail.subject.slice(0, 30)}.eml`,
        type: 'message/rfc822',
        sizeBytes: selectedEmail.bodyPlain.length,
        textSnippet: selectedEmail.bodyPlain,
        category: classifyDocumentCategory(selectedEmail.subject, selectedEmail.bodyPlain),
        hash: computeDocumentHash(selectedEmail.bodyPlain),
        addedAt: new Date().toISOString(),
      };
      setAttachedDocs((prev) => [...prev.filter((d) => d.id !== doc.id), doc]);
      onNotify?.(`Тело письма «${selectedEmail.subject.slice(0, 20)}» загружено как документ.`);
    } else {
      onNotify?.('В текущем письме нет вложений или текста');
    }
  };

  const handleRemoveDoc = (id: string) => {
    setAttachedDocs((prev) => prev.filter((d) => d.id !== id));
  };

  const executeSingleAction = async (msgId: string, action: MailCommandAction) => {
    try {
      const resultSummary = await onExecuteAction(action);
      onMessagesChange((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                actionStatuses: {
                  ...(m.actionStatuses || {}),
                  [action.id]: { state: 'executed', summary: resultSummary },
                },
              }
            : m
        )
      );
    } catch (err: unknown) {
      onNotify?.(err instanceof Error ? err.message : 'Action execution failed.');
    }
  };

  const dismissSingleAction = (msgId: string, actionId: string) => {
    onMessagesChange((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              actionStatuses: {
                ...(m.actionStatuses || {}),
                [actionId]: { state: 'dismissed', summary: 'Отменено пользователем' },
              },
            }
          : m
      )
    );
  };

  const executeAllPendingInMessage = async (
    msgId: string,
    actions: MailCommandAction[],
    statuses?: CommanderChatMessage['actionStatuses']
  ) => {
    for (const act of actions) {
      const curState = statuses?.[act.id]?.state || 'pending';
      if (curState === 'pending') {
        await executeSingleAction(msgId, act);
      }
    }
  };

  const handleSendInstruction = async (overridePrompt?: string) => {
    const text = (overridePrompt ?? input).trim();
    if (!text || isThinking) return;

    const userMsg: CommanderChatMessage = {
      id: `cmd_u_${Date.now()}`,
      role: 'user',
      text: attachedDocs.length > 0 ? `[${attachedDocs.map((d) => d.name).join(', ')}] ${text}` : text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const historyTurns: CommanderChatTurn[] = messages.slice(-6).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    onMessagesChange((prev) => [...prev, userMsg]);
    if (!overridePrompt) setInput('');
    setIsThinking(true);

    try {
      const res = await runAiCommander({
        instruction: text,
        history: historyTurns,
        emails,
        selectedEmail: includeSelectedContext ? selectedEmail : null,
        attachedDocs,
        availableLabels: labels.map((l) => l.name),
        workspaceMode,
        privacyMode,
        hybridSettings: hybridAiSettings,
      });

      const initialStatuses: Record<string, { state: 'pending' | 'executed' | 'dismissed'; summary?: string }> = {};
      for (const act of res.actions) {
        initialStatuses[act.id] = { state: 'pending' };
      }

      if (autoExecuteSafeReads && res.actions.length > 0) {
        for (const act of res.actions) {
          const wouldLeaveFullView = variant === 'full' && (act.type === 'filter_search' || act.type === 'open_email');
          if (act.risk === 'safe_read' && !wouldLeaveFullView) {
            try {
              const summary = await onExecuteAction(act);
              initialStatuses[act.id] = { state: 'executed', summary };
            } catch {
              // Keep pending on error
            }
          }
        }
      }

      const assistantMsg: CommanderChatMessage = {
        id: `cmd_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: res.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        model: res.model,
        provider: res.provider,
        toolsUsed: res.toolsUsed,
        threatsNeutralized: res.threatsNeutralized,
        piiRedactedCount: res.piiRedactedCount,
        actions: res.actions,
        actionStatuses: initialStatuses,
      };

      onMessagesChange((prev) => [...prev, assistantMsg]);
    } catch (err: unknown) {
      const errMsg: CommanderChatMessage = {
        id: `cmd_err_${Date.now()}`,
        role: 'assistant',
        text: err instanceof Error ? err.message : 'Не удалось обработать команду. Проверьте настройки Privacy Gate.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      onMessagesChange((prev) => [...prev, errMsg]);
    } finally {
      setIsThinking(false);
    }
  };

  const handleToggleVoice = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      onNotify?.('Голосовой ввод не поддерживается этим браузером. Введите команду текстом.');
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRec() as {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      recognition.lang = 'ru-RU';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setIsListening(true);
      recognition.onresult = (event) => {
        const spoken = event.results?.[0]?.[0]?.transcript || '';
        if (spoken.trim()) {
          setInput((prev) => (prev ? `${prev.trim()} ${spoken.trim()}` : spoken.trim()));
        }
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const handleClearChat = () => {
    onMessagesChange([]);
    onNotify?.('История чата с AI-командиром очищена.');
  };

  const renderPanelContent = () => (
    <div
      className="relative flex flex-col h-full min-w-0 w-full overflow-hidden bg-slate-950 text-slate-200"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDraggingOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        void handleFileUpload(e.dataTransfer.files);
      }}
    >
      {/* Drag & drop overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/90 border-2 border-dashed border-indigo-500 backdrop-blur-sm p-4 text-center">
          <UploadCloud className="h-12 w-12 text-indigo-400 mb-2" />
          <h4 className="text-sm font-semibold text-slate-100">Перетащите документ или договор сюда</h4>
          <p className="text-xs text-slate-400 mt-1">PDF, DOCX, TXT, MD, JSON, CSV, EML, ICS</p>
        </div>
      )}

      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg border border-indigo-500/35 bg-indigo-950/70 flex items-center justify-center text-indigo-400 shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              AI Командир почты и документов
            </h2>
            <div className="text-[11px] text-slate-400 font-mono tabular-nums truncate">
              {mailboxStats.total} писем · {mailboxStats.unread} непроч. · {workspaceMode === 'live' ? 'Live' : 'Vault'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearChat}
              aria-label="Очистить историю чата"
              className="p-1.5 rounded-lg border border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-100 hover:bg-slate-700 transition-colors"
              title="Очистить историю чата"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          {variant === 'drawer' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть AI чат"
              className="p-1.5 rounded-lg border border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-100 hover:bg-slate-700 transition-colors"
              title="Закрыть AI чат (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Context & Policy Controls */}
      <div className="px-3 sm:px-4 py-2 border-b border-slate-800 bg-slate-950 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
        <label className="flex items-center gap-2 text-slate-300 cursor-pointer select-none min-w-0">
          <input
            type="checkbox"
            checked={includeSelectedContext}
            onChange={(e) => setIncludeSelectedContext(e.target.checked)}
            className="rounded border-slate-700 bg-slate-900 text-indigo-500"
          />
          <span className="truncate max-w-[235px]">
            Контекст:{' '}
            <span className="text-slate-400">
              {selectedEmail ? selectedEmail.subject : 'не выбрано'}
            </span>
          </span>
        </label>

        <label
          className="flex items-center gap-1.5 text-slate-400 cursor-pointer select-none shrink-0"
          title="Автоматически применять безопасный поиск и фильтры"
        >
          <input
            type="checkbox"
            checked={autoExecuteSafeReads}
            onChange={(e) => setAutoExecuteSafeReads(e.target.checked)}
            className="rounded border-slate-700 bg-slate-900 text-indigo-500"
          />
          <span className="whitespace-nowrap">Авто-фильтр</span>
        </label>
      </div>

      {/* Document Attachment Chips Bar */}
      {attachedDocs.length > 0 && (
        <div className="px-3 sm:px-4 py-2 border-b border-slate-800 bg-slate-900/40 flex flex-wrap items-center gap-2 shrink-0">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Документы ({attachedDocs.length}):
          </span>
          {attachedDocs.map((doc) => (
            <div
              key={doc.id}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs"
            >
              <FileText className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
              <button
                type="button"
                onClick={() => setInspectedDoc(doc)}
                className="max-w-[140px] truncate text-slate-200 hover:text-indigo-300 transition-colors font-medium text-left"
                title={`Открыть инспектор документа «${doc.name}»`}
              >
                {doc.name}
              </button>
              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                {(doc.sizeBytes / 1024).toFixed(0)}KB
              </span>
              <button
                type="button"
                onClick={() => handleRemoveDoc(doc.id)}
                aria-label={`Удалить ${doc.name}`}
                className="text-slate-500 hover:text-rose-400 ml-0.5"
                title="Удалить документ"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Quick Automation Macros — wrapped cleanly so ALL 10 are accessible without clipping */}
      <div className="px-3 sm:px-4 py-2 border-b border-slate-800/80 bg-slate-900/30 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {MACRO_WORKFLOWS.map((macro) => {
            const Icon = macro.icon;
            return (
              <button
                key={macro.id}
                type="button"
                disabled={isThinking}
                onClick={() => handleSendInstruction(macro.prompt)}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 hover:border-indigo-500/50 text-[11px] font-medium text-slate-300 hover:text-white whitespace-nowrap transition-colors disabled:opacity-50"
              >
                <Icon className="w-3 h-3 text-indigo-400 shrink-0" />
                <span>{macro.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Conversation History */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden min-w-0 w-full px-3 sm:px-4 py-4 space-y-4">
        {messages.length === 0 && (
          <div className="rounded-xl p-4 border border-slate-800 bg-slate-900/50 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
              <span>Суверенное управление почтой и документами</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Давайте команды по работе с ящиком и прикрепляйте договоры, акты или файлы для аудита рисков,
              проверки утечек, сверки с перепиской и формирования повесток встреч.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
              {[
                'Проанализируй договор на риски и штрафы',
                'Сравни условия договора с перепиской',
                'Извлеки задачи из документа на доску',
                'Откалибруй тон ответа на дипломатичный',
              ].map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => handleSendInstruction(example)}
                  className="text-left p-2.5 rounded-lg border border-slate-800 bg-slate-950 hover:bg-slate-800/80 hover:border-indigo-500/40 text-slate-300 hover:text-white transition-colors"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          const actions = msg.actions || [];
          const hasPending = actions.some((a) => (msg.actionStatuses?.[a.id]?.state || 'pending') === 'pending');

          return (
            <div key={msg.id} className={`flex flex-col gap-2 min-w-0 w-full ${isUser ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-full sm:max-w-[92%] break-words rounded-xl px-3.5 py-2.5 text-xs leading-relaxed border ${
                  isUser
                    ? 'border-indigo-500/40 bg-indigo-950/50 text-indigo-100'
                    : 'border-slate-800 bg-slate-900 text-slate-200'
                }`}
              >
                <div className="whitespace-pre-wrap break-words">{msg.text}</div>

                {!isUser && (msg.model || msg.toolsUsed?.length) && (
                  <div className="mt-2 pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-mono text-slate-500 break-all">
                    <span>{msg.model}</span>
                    {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>tools: {Array.from(new Set(msg.toolsUsed)).join(', ')}</span>
                      </>
                    )}
                    {typeof msg.piiRedactedCount === 'number' && msg.piiRedactedCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-400">PII masked: {msg.piiRedactedCount}</span>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Action Execution Plan Card */}
              {!isUser && actions.length > 0 && (
                <div className="w-full max-w-full sm:max-w-[95%] min-w-0 rounded-xl border border-slate-800 bg-slate-900/90 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-200 tabular-nums">
                      План действий ({actions.length})
                    </span>
                    {hasPending && actions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => executeAllPendingInMessage(msg.id, actions, msg.actionStatuses)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                      >
                        <Play className="w-3 h-3" />
                        <span>Выполнить все</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {actions.map((action) => {
                      const statusObj = msg.actionStatuses?.[action.id] || { state: 'pending' };
                      const matched =
                        action.type === 'filter_search' ||
                        action.type === 'create_sieve_rule' ||
                        action.type === 'compose_draft' ||
                        action.type.includes('document') ||
                        action.type.includes('doc') ||
                        action.type.includes('agenda') ||
                        action.type.includes('tone')
                          ? []
                          : resolveTargetEmails(emails, action.target, selectedEmail);

                      const needsApproval =
                        action.risk === 'requires_approval' ||
                        (workspaceMode === 'live' && action.type === 'archive_emails');

                      return (
                        <div
                          key={action.id}
                          className="rounded-lg p-2.5 border border-slate-800 bg-slate-950 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <div className="mt-0.5">{actionIcon(action.type)}</div>
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-slate-100">{action.title}</div>
                                <div className="text-[11px] text-slate-400 tabular-nums">
                                  {needsApproval
                                    ? 'Требует подтверждения'
                                    : action.risk === 'safe_read'
                                    ? 'Чтение / аудит'
                                    : 'Локальное изменение'}
                                  {matched.length > 0 ? ` · писем: ${matched.length}` : ''}
                                </div>
                              </div>
                            </div>

                            {statusObj.state === 'pending' ? (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => executeSingleAction(msg.id, action)}
                                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                    action.type === 'trash_emails'
                                      ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                      : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                  }`}
                                >
                                  Выполнить
                                </button>
                                <button
                                  type="button"
                                  onClick={() => dismissSingleAction(msg.id, action.id)}
                                  className="rounded-md px-2 py-1 border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] whitespace-nowrap shrink-0"
                                >
                                  Скрыть
                                </button>
                              </div>
                            ) : statusObj.state === 'executed' ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 whitespace-nowrap shrink-0">
                                <Check className="w-3.5 h-3.5" />
                                <span>Выполнено</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">Отменено</span>
                            )}
                          </div>

                          {/* 1. CONTRACT RISK AUDIT RESULT CARD */}
                          {action.type === 'analyze_document' && action.docAuditResult && (
                            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 space-y-2 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-200 tabular-nums">
                                  Индекс риска: {action.docAuditResult.overallRiskScore}/100
                                </span>
                                {attachedDocs.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setInspectedDoc(attachedDocs[0])}
                                    className="rounded-md border border-indigo-500/40 bg-indigo-950/60 px-2 py-0.5 text-[11px] text-indigo-200 hover:bg-indigo-900/70 transition-colors"
                                  >
                                    Инспектор рисков
                                  </button>
                                )}
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    action.docAuditResult.overallRiskScore > 60
                                      ? 'bg-rose-500'
                                      : action.docAuditResult.overallRiskScore > 30
                                      ? 'bg-amber-500'
                                      : 'bg-emerald-500'
                                  }`}
                                  style={{
                                    width: `${Math.min(100, Math.max(5, action.docAuditResult.overallRiskScore))}%`,
                                  }}
                                />
                              </div>
                              <div className="text-[11px] text-slate-300 space-y-1">
                                {action.docAuditResult.redFlags.slice(0, 3).map((f) => (
                                  <div key={f.id} className="flex items-start gap-1.5 text-slate-300">
                                    <AlertTriangle className="h-3 w-3 text-amber-400 shrink-0 mt-0.5" />
                                    <span>{f.title}: {f.explanation}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* 2. DOC-MAIL DIFF RESULT CARD */}
                          {action.type === 'compare_document_with_mail' && action.docCompareResult && (
                            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 space-y-2 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-200 tabular-nums">
                                  Выявлено расхождений: {action.docCompareResult.discrepancies.length}
                                </span>
                                {attachedDocs.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setInspectedDoc(attachedDocs[0])}
                                    className="rounded-md border border-sky-500/40 bg-sky-950/60 px-2 py-0.5 text-[11px] text-sky-200 hover:bg-sky-900/70 transition-colors"
                                  >
                                    Инспектор сверки
                                  </button>
                                )}
                              </div>
                              <div className="space-y-1 text-[11px]">
                                {action.docCompareResult.discrepancies.slice(0, 2).map((d) => (
                                  <div key={d.id} className="rounded-md border border-slate-800 bg-slate-950 p-1.5">
                                    <div className="text-amber-300 font-semibold">{d.aspect}: {d.summary}</div>
                                    <div className="text-slate-300">В документе: {d.docValue}</div>
                                    <div className="text-slate-400">В переписке: {d.emailValue}</div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* 3. SECRET AUDIT RESULT CARD */}
                          {action.type === 'audit_doc_secrets' && action.secretAuditResult && (
                            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 space-y-1.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  {action.secretAuditResult.isClean ? (
                                    <CheckCircle className="h-4 w-4 text-emerald-400" />
                                  ) : (
                                    <AlertTriangle className="h-4 w-4 text-rose-400" />
                                  )}
                                  <span className="font-semibold text-slate-200">
                                    {action.secretAuditResult.isClean
                                      ? 'Утечек токенов не обнаружено'
                                      : `Найдено ${action.secretAuditResult.findings.length} ${pluralizeRu(
                                          action.secretAuditResult.findings.length,
                                          'утечка',
                                          'утечки',
                                          'утечек'
                                        )}`}
                                  </span>
                                </div>
                                {attachedDocs.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setInspectedDoc(attachedDocs[0])}
                                    className="rounded-md border border-emerald-500/40 bg-emerald-950/60 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-900/70 transition-colors"
                                  >
                                    Инспектор утечек
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {/* 4. CALIBRATED TONE RESULT CARD */}
                          {action.type === 'calibrate_tone' && action.calibratedToneResult && (
                            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 space-y-2 text-xs">
                              <div className="text-indigo-300 font-semibold">
                                {action.calibratedToneResult.changeRationale}
                              </div>
                              <div className="rounded-md border border-slate-800 bg-slate-950 p-2 text-slate-300 font-mono text-[11px] whitespace-pre-wrap max-h-24 overflow-y-auto">
                                {action.calibratedToneResult.calibratedText}
                              </div>
                            </div>
                          )}

                          {/* 5. AGENDA (.ICS) RESULT CARD */}
                          {action.type === 'generate_agenda_from_doc' && action.meetingAgendaResult && (
                            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 space-y-2 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-200 truncate">
                                  {action.meetingAgendaResult.title} ({action.meetingAgendaResult.durationMinutes} мин)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const blob = new Blob([action.meetingAgendaResult!.icsContent], {
                                      type: 'text/calendar;charset=utf-8',
                                    });
                                    const url = URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = url;
                                    a.download = 'meeting_agenda.ics';
                                    document.body.appendChild(a);
                                    a.click();
                                    document.body.removeChild(a);
                                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                                  }}
                                  className="flex items-center gap-1 rounded-md border border-violet-500/40 bg-violet-950/60 px-2 py-0.5 text-[11px] text-violet-200 hover:bg-violet-900/70 transition-colors shrink-0"
                                >
                                  <Download className="h-3 w-3" />
                                  <span>.ICS</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {/* 6. EXTRACTED TASKS RESULT CARD */}
                          {action.type === 'extract_document_tasks' && action.extractedTasks && (
                            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 space-y-1.5 text-xs">
                              <div className="font-semibold text-slate-200 tabular-nums">
                                Извлечено задач: {action.extractedTasks.length}
                              </div>
                              <div className="space-y-1 text-[11px]">
                                {action.extractedTasks.slice(0, 3).map((t) => (
                                  <div
                                    key={t.id}
                                    className="flex items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-950 px-2 py-1"
                                  >
                                    <span className="text-slate-300 truncate">{t.title}</span>
                                    <span className="text-indigo-300 font-mono text-[10px] shrink-0">{t.deadline}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* 7. DRAFT BODY PREVIEW */}
                          {action.draftBody &&
                            (action.type === 'compose_draft' ||
                              action.type === 'insert_doc_summary_to_draft' ||
                              action.type === 'generate_document_template' ||
                              action.type === 'translate_document_or_mail') &&
                            statusObj.state === 'pending' && (
                              <div className="rounded-md p-2 bg-slate-900 border border-slate-800 text-[11px] text-slate-300 space-y-1">
                                <div className="text-slate-400">
                                  {action.draftSubject ? `Тема: ${action.draftSubject}` : 'Черновик сообщения:'}
                                </div>
                                <div className="line-clamp-4 whitespace-pre-wrap text-slate-200 font-mono">
                                  {action.draftBody}
                                </div>
                              </div>
                            )}

                          {/* Target emails preview */}
                          {matched.length > 0 && statusObj.state === 'pending' && (
                            <div className="pt-1.5 border-t border-slate-800/70 space-y-1">
                              {matched.slice(0, 2).map((em) => (
                                <button
                                  key={em.id}
                                  type="button"
                                  onClick={() => onOpenEmail?.(em)}
                                  className="w-full text-left flex items-center justify-between gap-2 rounded-md px-2 py-1 bg-slate-900/70 hover:bg-slate-800 text-[11px] text-slate-300 transition-colors"
                                >
                                  <span className="inline-flex items-center gap-1.5 truncate">
                                    <Mail className="w-3 h-3 text-slate-500 shrink-0" />
                                    <span className="font-medium text-slate-200 truncate">{em.from.name}</span>
                                    <span className="text-slate-400 truncate">— {em.subject}</span>
                                  </span>
                                  {em.securityRadar?.hasHomoglyphSpoof && (
                                    <ShieldAlert className="w-3 h-3 text-rose-400 shrink-0" />
                                  )}
                                </button>
                              ))}
                            </div>
                          )}

                          {statusObj.summary && statusObj.state === 'executed' && (
                            <div className="text-[11px] text-emerald-300/90">{statusObj.summary}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {isThinking && (
          <div className="flex items-center gap-2 text-xs text-slate-400 px-2">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
            <span>Анализирую почтовый ящик и документы...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.doc,.txt,.md,.json,.csv,.eml,.ics"
        className="hidden"
        onChange={(e) => {
          void handleFileUpload(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Prompt Input Footer */}
      <div className="p-3 border-t border-slate-800 bg-slate-900/60 shrink-0 space-y-2 min-w-0 w-full">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:text-white hover:bg-slate-700 transition-colors"
            title="Загрузить документ (PDF, DOCX, TXT, MD, JSON, CSV)"
          >
            <Paperclip className="h-3.5 w-3.5 text-indigo-400" />
            <span>Прикрепить документ</span>
          </button>
          {selectedEmail && (
            <button
              type="button"
              onClick={handleAttachFromEmail}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:text-white hover:bg-slate-700 transition-colors"
              title="Прикрепить вложение или текст из текущего письма"
            >
              <Mail className="h-3.5 w-3.5 text-slate-400" />
              <span>Из письма</span>
            </button>
          )}
        </div>

        <div className="flex items-end gap-2 rounded-xl border border-slate-800 bg-slate-950 focus-within:border-indigo-500 p-2 transition-colors min-w-0 w-full">
          <textarea
            ref={inputRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSendInstruction();
              }
            }}
            placeholder="Команда или вопрос по почте / документу..."
            aria-label="Указание для AI Командира почты"
            className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-100 placeholder-slate-500 resize-none outline-none leading-relaxed max-h-28"
          />

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleVoice}
              aria-label="Голосовое указание"
              className={`p-2 rounded-lg transition-colors border ${
                isListening
                  ? 'border-rose-600 bg-rose-600 text-white'
                  : 'border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-100 hover:bg-slate-700'
              }`}
              title="Голосовое указание"
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              type="button"
              disabled={isThinking || (!input.trim() && attachedDocs.length === 0)}
              onClick={() => void handleSendInstruction()}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Отправить</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 px-1 font-mono">
          <span className="whitespace-nowrap truncate">Enter — отправка · Drag & Drop файлы</span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 tabular-nums">
            <History className="w-3 h-3" />
            <span>
              {messages.length} {pluralizeRu(messages.length, 'сообщение', 'сообщения', 'сообщений')}
            </span>
          </span>
        </div>
      </div>

      {/* Document Inspector Modal */}
      {inspectedDoc && (
        <DocumentInspectorModal
          document={inspectedDoc}
          emailContext={selectedEmail}
          onClose={() => setInspectedDoc(null)}
          onInsertQuoteToDraft={(quote) => {
            setInput((prev) => (prev ? `${prev}\n\n«${quote}»` : `«${quote}»`));
            setInspectedDoc(null);
            onNotify?.('Цитата вставлена в поле ввода');
          }}
          onPushTasksToBoard={async (tasks) => {
            for (const t of tasks) {
              await onExecuteAction({
                id: `task_${Date.now()}_${t.id}`,
                type: 'create_task',
                title: `Добавить задачу: ${t.title}`,
                risk: 'safe_mutate',
                taskTitle: t.title,
                taskPriority: t.priority,
                taskDeadline: t.deadline,
              });
            }
            setInspectedDoc(null);
            onNotify?.(
              `Добавлено ${tasks.length} ${pluralizeRu(tasks.length, 'задача', 'задачи', 'задач')} на Канбан-доску.`
            );
          }}
          onOpenDraft={(subj, bdy) => {
            void onExecuteAction({
              id: `draft_${Date.now()}`,
              type: 'compose_draft',
              title: `Открыть черновик: ${subj}`,
              risk: 'requires_approval',
              draftSubject: subj,
              draftBody: bdy,
            });
            setInspectedDoc(null);
          }}
        />
      )}
    </div>
  );

  if (variant === 'full') {
    return (
      <div className="flex-1 min-w-0 w-full flex flex-col min-h-0 overflow-hidden bg-slate-950">
        <div className="flex-1 min-w-0 max-w-4xl w-full mx-auto flex flex-col min-h-0 overflow-hidden border-x border-slate-800">
          {renderPanelContent()}
        </div>
      </div>
    );
  }

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-40 flex justify-end bg-slate-950/40">
      <div className="flex-1" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-label="AI Командир почты"
        className="w-full sm:w-[460px] max-w-full h-full border-l border-slate-800 shadow-2xl flex flex-col bg-slate-950"
      >
        {renderPanelContent()}
      </aside>
    </div>
  );
};
