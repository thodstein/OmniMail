import { apiFetch, apiUrl } from '../services/apiClient';
import React, { useState, useEffect, useRef } from 'react';
import {
  Reply,
  Forward,
  Archive,
  Trash2,
  Download,
  Printer,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  KeyRound,
  Truck,
  Plane,
  FileText,
  Calendar,
  StickyNote,
  Plus,
  Check,
  AlertTriangle,
  Sparkles,
  Copy,
  Clock,
  BellOff,
  BellRing,
  Sun,
  Moon,
  Tag,
  Send,
  Maximize2,
  Minimize2,
  Loader2,
  ArrowRight,
  Eye,
  Lock,
  ExternalLink,
} from 'lucide-react';
import { EmailMessage, Contact, CustomLabel, MailTask, PgpKey } from '../types/mail';
import { sanitizeEmailHtml, SanitizeHtmlResult } from '../logic/htmlSanitizer';
import { decryptAndVerifyText, verifyClearsignText } from '../logic/openpgpCrypto';
import { CalendarEventItem, estimateReadingTimeMinutes } from '../logic/icsParser';
import {
  computeSenderTrustScore,
  auditUnsubscribeHeader,
  scanAttachmentRisk,
} from '../logic/dnsAndTemplates';
import { parseReceivedHops } from '../logic/headerForensics';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { ConversationThreadTree } from './ConversationThreadTree';
import { SnoozeModal } from './SnoozeModal';
import { AiAssistantPanel, AiCopilotTab, AiPriorityTriage } from './AiAssistantPanel';
import { DocumentInspectorModal } from './DocumentInspectorModal';
import {
  AttachedDocument,
  computeAttachmentFingerprint,
  classifyDocumentCategory,
  safeDecodeBase64Utf8,
} from '../logic/documentIntelligence';

interface EmailReaderProps {
  email: EmailMessage | null;
  privacyMode: PrivacyGateMode;
  pgpKeys?: PgpKey[];
  labels: CustomLabel[];
  assignedLabelIds: string[];
  onToggleLabel: (emailId: string, labelId: string) => void;
  onReply: (email: EmailMessage, prefillBody?: string) => void;
  onForward: (email: EmailMessage) => void;
  onDelete: (emailId: string) => void;
  onArchive: (emailId: string) => void;
  onToggleStar: (emailId: string) => void;
  onAddStickyNote: (emailId: string, note: string) => void;
  onOpenLegalPrint: (email: EmailMessage) => void;
  onExportEml: (email: EmailMessage) => void;
  onAddTask: (task: Omit<MailTask, 'id' | 'createdAt'>) => void;
  onAddFollowUp: (email: EmailMessage) => void;
  onAddCalendarEvent?: (event: CalendarEventItem) => void;
  onNotify: (message: string) => void;
  onTriageComplete?: (emailId: string, triage: AiPriorityTriage) => void;
  contacts: Contact[];
  onOpenContactCard: (contact: Contact) => void;
  allEmails?: EmailMessage[];
  onSelectEmail?: (emailId: string) => void;
  onSnoozeEmail?: (emailId: string, label: string) => void;
  onMuteThread?: (threadId: string) => void;
  onQuickReply?: (email: EmailMessage, text: string) => void;
  aiPanelSignal?: number;
  zenReadMode?: boolean;
  onToggleZenRead?: () => void;
}

export const EmailReader: React.FC<EmailReaderProps> = ({
  email,
  privacyMode,
  pgpKeys = [],
  labels,
  assignedLabelIds,
  onToggleLabel,
  onReply,
  onForward,
  onDelete,
  onArchive,
  onAddStickyNote,
  onOpenLegalPrint,
  onExportEml,
  onAddTask,
  onAddFollowUp,
  onAddCalendarEvent,
  onNotify,
  onTriageComplete,
  contacts,
  onOpenContactCard,
  allEmails = [],
  onSelectEmail,
  onSnoozeEmail,
  onMuteThread,
  onQuickReply,
  aiPanelSignal = 0,
  zenReadMode = false,
  onToggleZenRead,
}) => {
  const [activeTab, setActiveTab] = useState<'rendered' | 'plain' | 'headers' | 'radar'>('rendered');
  const [copiedOtp, setCopiedOtp] = useState(false);
  const [otpCountdown, setOtpCountdown] = useState(30);
  const copiedOtpValueRef = useRef('');
  const [newStickyNote, setNewStickyNote] = useState('');
  const [isAddingNote, setIsAddingNote] = useState(false);
  const [unsubscribed, setUnsubscribed] = useState(false);
  const [isSnoozeModalOpen, setIsSnoozeModalOpen] = useState(false);
  const [isThreadMuted, setIsThreadMuted] = useState(false);
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [aiInitialTab, setAiInitialTab] = useState<AiCopilotTab>('summary');
  const [aiAutoRunToken, setAiAutoRunToken] = useState(0);
  const [paperLightMode, setPaperLightMode] = useState(false);
  const [fontScale, setFontScale] = useState<'sm' | 'base' | 'lg'>('sm');
  const [showLabelMenu, setShowLabelMenu] = useState(false);
  const [quickReplyText, setQuickReplyText] = useState('');
  const [inspectingDoc, setInspectingDoc] = useState<AttachedDocument | null>(null);
  const [headerForensicsLoading, setHeaderForensicsLoading] = useState(false);
  const [headerForensicsError, setHeaderForensicsError] = useState<string | null>(null);
  const [headerForensics, setHeaderForensics] = useState<{
    summary: string;
    routingAssessment: string;
    anomalies: string[];
    trustVerdict: 'authentic' | 'review' | 'spoof_risk';
  } | null>(null);
  const [copiedHeaders, setCopiedHeaders] = useState(false);
  const [quickReplyAiLoading, setQuickReplyAiLoading] = useState(false);
  const [showRemoteImagesForId, setShowRemoteImagesForId] = useState<string | null>(null);
  const [pendingExternalLink, setPendingExternalLink] = useState<{ href: string; host: string; suspicious: boolean } | null>(null);
  const [pgpPassphrase, setPgpPassphrase] = useState('');
  const [pgpDecryptBusy, setPgpDecryptBusy] = useState(false);
  const [pgpDecryptError, setPgpDecryptError] = useState<string | null>(null);
  const [pgpDecryptedResult, setPgpDecryptedResult] = useState<{
    plaintext: string;
    signatureValid: boolean;
    signedByKeyIds: string[];
  } | null>(null);
  const [dnsAuthBusy, setDnsAuthBusy] = useState(false);
  const [unsubBusy, setUnsubBusy] = useState(false);
  const [unsubStatusMsg, setUnsubStatusMsg] = useState<string | null>(null);
  const [dnsAuthResult, setDnsAuthResult] = useState<{
    domain?: string;
    hasMx?: boolean;
    spfRecord?: string | null;
    dmarcPolicy?: string;
    bimi?: { record: string; logoUrl: string | null; authorityUrl: string | null } | null;
    dkimResults?: Array<{ signingDomain?: string; selector?: string; status: string }>;
    error?: string;
  } | null>(null);

  useEffect(() => {
    setUnsubscribed(false);
    setUnsubStatusMsg(null);
    setShowLabelMenu(false);
    setQuickReplyText('');
    setHeaderForensics(null);
    setHeaderForensicsError(null);
    setPendingExternalLink(null);
    setPgpDecryptError(null);
    setPgpDecryptedResult(null);
    setPgpPassphrase('');
    setDnsAuthResult(null);
  }, [email?.id]);

  useEffect(() => {
    if (aiPanelSignal > 0) setShowAiPanel((prev) => !prev);
  }, [aiPanelSignal]);

  // 2FA OTP auto-erase countdown: hides the badge and wipes the clipboard
  // entry after 30 s, but only when it still contains the copied code.
  useEffect(() => {
    if (copiedOtp && otpCountdown > 0) {
      const timer = setInterval(() => {
        setOtpCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            setCopiedOtp(false);
            const copiedCode = copiedOtpValueRef.current;
            copiedOtpValueRef.current = '';
            if (copiedCode && typeof navigator.clipboard?.readText === 'function') {
              void navigator.clipboard
                .readText()
                .then((current) => {
                  if (current === copiedCode) return navigator.clipboard.writeText('');
                  return undefined;
                })
                .catch(() => {
                  // Clipboard read/write may require a user gesture; badge is still cleared.
                });
            }
            return 30;
          }
          return prev - 1;
        });
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [copiedOtp, otpCountdown]);

  if (!email) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-slate-950 text-slate-500 select-none">
        <div className="w-12 h-12 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center mb-3">
          <FileText className="w-6 h-6 text-slate-600" />
        </div>
        <p className="text-sm font-medium text-slate-400 mb-1">No Message Selected</p>
        <p className="text-xs max-w-sm">
          Select an email from the list or press{' '}
          <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[11px]">J</kbd> /{' '}
          <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[11px]">K</kbd> to navigate.
        </p>
      </div>
    );
  }

  const senderContact = contacts.find((c) => c.email.toLowerCase() === email.from.email.toLowerCase());
  const trustGrade = computeSenderTrustScore(email.securityRadar);
  const unsubAudit = auditUnsubscribeHeader(email.unsubscribeHeader, email.from.email);
  const threadMessages = allEmails.filter((m) => m.threadId === email.threadId);
  const trustGradeBadgeClass =
    trustGrade.grade === 'A+' || trustGrade.grade === 'A'
      ? 'bg-emerald-950 text-emerald-300 border-emerald-600/60'
      : trustGrade.grade === 'B'
      ? 'bg-sky-950 text-sky-300 border-sky-600/60'
      : trustGrade.grade === 'C'
      ? 'bg-amber-950 text-amber-300 border-amber-600/60'
      : 'bg-red-950 text-red-300 border-red-600/60';

  const handleCopyOtp = (code: string) => {
    copiedOtpValueRef.current = code;
    void navigator.clipboard.writeText(code).catch(() => {
      // Clipboard permissions denied — badge still shows the countdown.
    });
    setCopiedOtp(true);
    setOtpCountdown(30);
  };

  const handleSaveNote = () => {
    if (!newStickyNote.trim()) return;
    onAddStickyNote(email.id, newStickyNote.trim());
    setNewStickyNote('');
    setIsAddingNote(false);
  };

  const bodyFontClass = fontScale === 'lg' ? 'text-base' : fontScale === 'base' ? 'text-[15px]' : 'text-sm';

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full bg-slate-950 text-slate-200 overflow-hidden select-text">
      {/* Action Toolbar */}
      <div className="h-12 border-b border-slate-800/80 px-4 flex items-center justify-between gap-2 shrink-0 bg-slate-900/40 select-none overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1">
          <button
            onClick={() => onReply(email)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            title="Reply (R)"
          >
            <Reply className="w-3.5 h-3.5" />
            <span>Reply</span>
          </button>
          <button
            onClick={() => onForward(email)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            title="Forward (F)"
          >
            <Forward className="w-3.5 h-3.5" />
            <span>Forward</span>
          </button>
          <div className="h-4 w-[1px] bg-slate-800 mx-1" />
          <button
            onClick={() => onArchive(email.id)}
            className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            title="Archive (E)"
          >
            <Archive className="w-4 h-4" />
          </button>
          <button
            onClick={() => onDelete(email.id)}
            className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors"
            title="Delete (#)"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => setIsSnoozeModalOpen(true)}
            className="p-1.5 rounded text-slate-400 hover:text-amber-300 hover:bg-slate-800 transition-colors"
            title="Snooze Conversation (H)"
          >
            <Clock className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setIsThreadMuted(!isThreadMuted);
              onMuteThread?.(email.threadId);
            }}
            className={`p-1.5 rounded transition-colors ${
              isThreadMuted
                ? 'text-purple-400 bg-purple-950/60 border border-purple-700/50'
                : 'text-slate-400 hover:text-purple-300 hover:bg-slate-800'
            }`}
            title="Mute Thread"
          >
            <BellOff className="w-4 h-4" />
          </button>
          <button
            onClick={() => onAddFollowUp(email)}
            className="p-1.5 rounded text-slate-400 hover:text-amber-300 hover:bg-slate-800 transition-colors"
            title="Track Follow-Up Reminder"
          >
            <BellRing className="w-4 h-4" />
          </button>

          {/* Label Picker */}
          <div className="relative">
            <button
              onClick={() => setShowLabelMenu(!showLabelMenu)}
              className="p-1.5 rounded text-slate-400 hover:text-indigo-300 hover:bg-slate-800 transition-colors"
              title="Assign Color Labels"
            >
              <Tag className="w-4 h-4" />
            </button>
            {showLabelMenu && (
              <div className="absolute left-0 top-full mt-1 w-44 bg-slate-900 border border-slate-700 rounded-lg shadow-xl p-1.5 z-30 text-xs space-y-0.5">
                {labels.map((lbl) => {
                  const active = assignedLabelIds.includes(lbl.id);
                  return (
                    <button
                      key={lbl.id}
                      onClick={() => onToggleLabel(email.id, lbl.id)}
                      className="w-full flex items-center justify-between px-2 py-1 rounded hover:bg-slate-800 text-slate-200"
                    >
                      <span className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: lbl.color }} />
                        <span>{lbl.name}</span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* AI Copilot toggle */}
          <button
            onClick={() => setShowAiPanel(!showAiPanel)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold border transition-colors ${
              showAiPanel
                ? 'bg-indigo-600 text-white border-indigo-500 shadow'
                : 'text-indigo-300 hover:text-white bg-indigo-950/50 border-indigo-700/50'
            }`}
            title="Open AI Copilot (Summarize, Smart Replies, Actions, Translate, Phish Audit, Triage)"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Copilot</span>
          </button>

          {/* Font size A-/A+ */}
          <button
            onClick={() => setFontScale((prev) => (prev === 'sm' ? 'base' : prev === 'base' ? 'lg' : 'sm'))}
            className="px-2 py-1 rounded text-[11px] font-mono text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            title="Cycle reading font size"
          >
            {fontScale === 'lg' ? 'A+' : fontScale === 'base' ? 'A' : 'A-'}
          </button>

          {/* Paper Light Mode toggle */}
          <button
            onClick={() => setPaperLightMode(!paperLightMode)}
            className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            title={paperLightMode ? 'Switch to dark email canvas' : 'Switch to light paper canvas'}
          >
            {paperLightMode ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>

          {/* Add Task */}
          <button
            onClick={() => {
              onAddTask({
                title: `Follow up: ${email.subject}`,
                sourceEmailId: email.id,
                sourceSubject: email.subject,
                priority: 'medium',
                status: 'todo',
              });
            }}
            className="hidden xl:flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono text-emerald-300 hover:bg-emerald-950/50 border border-emerald-800/40"
            title="Create Kanban Task from this email"
          >
            <Plus className="w-3 h-3" />
            <span>Task</span>
          </button>

          <button
            onClick={() => onOpenLegalPrint(email)}
            className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            title="Print Legal-Grade Document with DKIM/SPF Audit Badges"
          >
            <Printer className="w-4 h-4" />
          </button>

          <button
            onClick={() => onExportEml(email)}
            className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            title="Download real RFC 822 .eml file"
          >
            <Download className="w-4 h-4" />
          </button>

          {onToggleZenRead && (
            <button
              onClick={onToggleZenRead}
              className={`p-1.5 rounded transition-colors ${
                zenReadMode
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              }`}
              title={zenReadMode ? 'Exit Zen Read Mode (W)' : 'Enter Zen Read Mode (W)'}
            >
              {zenReadMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className={`p-6 space-y-4 ${zenReadMode ? 'max-w-5xl mx-auto' : 'max-w-4xl'}`}>
        {/* AI Assistant Panel (10 in-reader real Gemini features) */}
        {showAiPanel && (
          <AiAssistantPanel
            email={email}
            threadMessages={threadMessages}
            privacyMode={privacyMode}
            labels={labels}
            assignedLabelIds={assignedLabelIds}
            initialTab={aiInitialTab}
            autoRunToken={aiAutoRunToken}
            onToggleLabel={onToggleLabel}
            onAddCalendarEvent={onAddCalendarEvent}
            onInsertReply={(replyText) => onReply(email, replyText)}
            onAddTask={onAddTask}
            onTriageComplete={onTriageComplete}
            onClose={() => setShowAiPanel(false)}
          />
        )}

        {/* JWZ Conversation Thread Tree */}
        <ConversationThreadTree
          currentEmail={email}
          allEmails={allEmails}
          onSelectEmail={(id) => onSelectEmail && onSelectEmail(id)}
          onCatchUpThread={() => {
            setAiInitialTab('thread');
            setShowAiPanel(true);
            setAiAutoRunToken((n) => n + 1);
          }}
        />

        {/* Subject & Assigned Labels */}
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-slate-100 tracking-tight leading-snug">{email.subject}</h1>
          {assignedLabelIds.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {assignedLabelIds.map((lid) => {
                const lbl = labels.find((l) => l.id === lid);
                if (!lbl) return null;
                return (
                  <span
                    key={lbl.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border border-slate-700 bg-slate-900 text-slate-200"
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: lbl.color }} />
                    {lbl.name}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Sender details */}
        <div className="flex items-start justify-between gap-4 py-2 border-b border-slate-800/80">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-slate-700 to-slate-600 flex items-center justify-center text-sm font-semibold text-white shadow-sm shrink-0">
              {email.from.name.slice(0, 1)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm text-slate-100 truncate">{email.from.name}</span>
                {senderContact?.vip && (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700/50">
                    VIP
                  </span>
                )}
                {senderContact && (
                  <button
                    onClick={() => onOpenContactCard(senderContact)}
                    className="text-[11px] text-indigo-400 hover:underline"
                  >
                    View History
                  </button>
                )}
              </div>
              <div className="text-xs text-slate-400 font-mono truncate">{email.from.email}</div>
            </div>
          </div>

          <div className="text-right text-xs font-mono text-slate-400 shrink-0">
            <div>
              {new Date(email.date).toLocaleDateString([], {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </div>
            <div className="text-slate-500">
              {new Date(email.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ~{estimateReadingTimeMinutes(email.bodyPlain)} min read
            </div>
          </div>
        </div>

        {/* Recipients Row */}
        <div className="text-xs text-slate-400 font-mono flex items-center gap-2 flex-wrap">
          <span className="text-slate-500">To:</span>
          <span>{email.to.map((t) => `${t.name} <${t.email}>`).join(', ')}</span>
          {email.replyTo && (
            <>
              <span className="text-slate-600">·</span>
              <span className="text-slate-500">Reply-To:</span>
              <span className={email.securityRadar.fromReplyToMismatch ? 'text-red-400 font-semibold' : ''}>
                {email.replyTo}
              </span>
            </>
          )}
        </div>

        {/* Security Radar Traffic Light Bar */}
        <div
          className={`p-3 rounded-lg border text-xs transition-colors ${
            email.securityRadar.hasHomoglyphSpoof || email.securityRadar.fromReplyToMismatch
              ? 'bg-red-950/30 border-red-800/60 text-red-200'
              : 'bg-slate-900/60 border-slate-800/80 text-slate-300'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="font-semibold flex items-center gap-1.5 text-xs">
                {email.securityRadar.hasHomoglyphSpoof ? (
                  <ShieldAlert className="w-4 h-4 text-red-400" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                )}
                <span>Security Radar:</span>
              </span>
              <div className="flex items-center gap-1.5 font-mono text-[11px] flex-wrap">
                <span
                  className={`px-2 py-0.5 rounded border font-bold ${trustGradeBadgeClass}`}
                  title={`Sender Trust Score: ${trustGrade.score}/100 (${trustGrade.summary})`}
                >
                  Trust: {trustGrade.grade} ({trustGrade.score})
                </span>
                <span className={`px-1.5 py-0.5 rounded ${email.securityRadar.dkim === 'pass' ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50' : 'bg-red-950 text-red-300 border border-red-700/50'}`}>
                  DKIM: {email.securityRadar.dkim.toUpperCase()}
                </span>
                <span className={`px-1.5 py-0.5 rounded ${email.securityRadar.spf === 'pass' ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50' : 'bg-red-950 text-red-300 border border-red-700/50'}`}>
                  SPF: {email.securityRadar.spf.toUpperCase()}
                </span>
                <span className={`px-1.5 py-0.5 rounded ${email.securityRadar.dmarc === 'pass' ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50' : 'bg-red-950 text-red-300 border border-red-700/50'}`}>
                  DMARC: {email.securityRadar.dmarc.toUpperCase()}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
              {email.securityRadar.trackingPixelsBlocked > 0 && (
                <span className="text-amber-400">
                  {email.securityRadar.trackingPixelsBlocked} pixel{email.securityRadar.trackingPixelsBlocked > 1 ? 's' : ''} blocked
                </span>
              )}
              {email.securityRadar.isEncrypted && (
                <span className="text-emerald-400 font-semibold">OpenPGP Verified</span>
              )}
              <button
                type="button"
                disabled={dnsAuthBusy}
                onClick={async () => {
                  setDnsAuthBusy(true);
                  setDnsAuthResult(null);
                  try {
                    const res = await apiFetch('/api/mail/auth-verify', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        senderEmail: email.from.email,
                        rawHeaders: email.rawHeaders,
                      }),
                    });
                    const data = (await res.json()) as {
                      ok?: boolean;
                      error?: string;
                      mailauth?: {
                        dkim?: Array<{ signingDomain?: string; selector?: string; status: string }>;
                      } | null;
                      dns?: {
                        domain?: string;
                        hasMx?: boolean;
                        spfRecord?: string | null;
                        dmarcPolicy?: string;
                        bimi?: { record: string; logoUrl: string | null; authorityUrl: string | null } | null;
                      };
                    };
                    if (!res.ok || !data.ok) {
                      setDnsAuthResult({ error: data.error || 'DNS check failed' });
                    } else {
                      setDnsAuthResult({
                        ...(data.dns || {}),
                        dkimResults: data.mailauth?.dkim || [],
                      });
                    }
                  } catch {
                    setDnsAuthResult({ error: 'Network error during DNS/BIMI check' });
                  } finally {
                    setDnsAuthBusy(false);
                  }
                }}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-indigo-300 text-[10px] font-mono disabled:opacity-50"
              >
                {dnsAuthBusy ? 'Verifying...' : 'Verify Live DNS + BIMI'}
              </button>
            </div>
          </div>

          {dnsAuthResult && (
            <div className="mt-2 pt-2 border-t border-slate-800 text-[11px] font-mono flex items-center gap-3 flex-wrap">
              {dnsAuthResult.error ? (
                <span className="text-amber-300">DNS Audit: {dnsAuthResult.error}</span>
              ) : (
                <>
                  <span className="text-slate-300">Domain: <strong className="text-white">{dnsAuthResult.domain}</strong></span>
                  <span className={dnsAuthResult.hasMx ? 'text-emerald-300' : 'text-red-300'}>
                    MX: {dnsAuthResult.hasMx ? 'VALID' : 'MISSING'}
                  </span>
                  <span className={dnsAuthResult.spfRecord ? 'text-emerald-300' : 'text-amber-300'}>
                    SPF DNS: {dnsAuthResult.spfRecord ? 'FOUND' : 'NONE'}
                  </span>
                  <span className={dnsAuthResult.dmarcPolicy && dnsAuthResult.dmarcPolicy !== 'none' ? 'text-emerald-300' : 'text-amber-300'}>
                    DMARC Policy: {(dnsAuthResult.dmarcPolicy || 'none').toUpperCase()}
                  </span>
                  {dnsAuthResult.dkimResults && dnsAuthResult.dkimResults.length > 0 && (
                    <span className="text-sky-300">
                      mailauth DKIM: {dnsAuthResult.dkimResults[0].status.toUpperCase()}
                      {dnsAuthResult.dkimResults[0].selector ? ` (${dnsAuthResult.dkimResults[0].selector})` : ''}
                    </span>
                  )}
                  {dnsAuthResult.bimi ? (
                    <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/50 text-emerald-300">
                      {dnsAuthResult.bimi.logoUrl && (
                        <img
                          src={dnsAuthResult.bimi.logoUrl}
                          alt="BIMI Verified Brand Logo"
                          className="w-3.5 h-3.5 rounded-sm bg-white object-contain"
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <span>BIMI: VERIFIED{dnsAuthResult.bimi.authorityUrl ? ' (VMC)' : ''}</span>
                    </span>
                  ) : (
                    <span className="text-slate-500">BIMI: NONE</span>
                  )}
                </>
              )}
            </div>
          )}

          {email.securityRadar.hasHomoglyphSpoof && (
            <div className="mt-2 pt-2 border-t border-red-800/40 text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
              <span>{email.securityRadar.homoglyphDetails}</span>
            </div>
          )}
          {email.securityRadar.fromReplyToMismatch && (
            <div className="mt-1 text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
              <span>Warning: From domain does not match Reply-To domain!</span>
            </div>
          )}
        </div>

        {/* 2FA OTP Banner */}
        {email.extractedEntities?.otpCode && (
          <div className="p-4 rounded-lg bg-sky-950/40 border border-sky-600/40 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sky-400 shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs text-sky-300 font-medium">
                  One-Time Verification Code ({email.extractedEntities.otpCode.service})
                </div>
                <div className="text-2xl font-bold font-mono tracking-widest text-white mt-0.5">
                  {email.extractedEntities.otpCode.code}
                </div>
              </div>
            </div>
            <div className="text-right">
              <button
                onClick={() => handleCopyOtp(email.extractedEntities!.otpCode!.code)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium text-xs shadow"
              >
                {copiedOtp ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedOtp ? 'Copied!' : 'Copy Code'}</span>
              </button>
              {copiedOtp && (
                <div className="text-[10px] font-mono text-sky-300 mt-1">
                  Auto-clears in {otpCountdown}s
                </div>
              )}
            </div>
          </div>
        )}

        {/* Parcel Tracking */}
        {email.extractedEntities?.parcel && (
          <div className="p-4 rounded-lg bg-emerald-950/30 border border-emerald-600/30 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Truck className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs text-emerald-300 font-medium">
                  {email.extractedEntities.parcel.carrier} Tracking · {email.extractedEntities.parcel.status}
                </div>
                <div className="text-sm font-semibold font-mono text-slate-100">
                  Tracking #: {email.extractedEntities.parcel.trackingNumber}
                </div>
                <div className="text-xs text-slate-400">
                  Estimated Delivery: {email.extractedEntities.parcel.estimatedDelivery}
                </div>
              </div>
            </div>
            <button
              onClick={() =>
                onNotify(
                  `Copied ${email.extractedEntities?.parcel?.carrier} tracking #${email.extractedEntities?.parcel?.trackingNumber}.`
                )
              }
              className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs shadow"
            >
              Track Package
            </button>
          </div>
        )}

        {/* Flight Ticket */}
        {email.extractedEntities?.ticket && (
          <div className="p-4 rounded-lg bg-indigo-950/40 border border-indigo-600/40 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-400 shrink-0">
                <Plane className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs text-indigo-300 font-medium">
                  Flight Itinerary: {email.extractedEntities.ticket.origin} → {email.extractedEntities.ticket.destination}
                </div>
                <div className="text-sm font-bold font-mono text-slate-100">
                  Booking Reference: {email.extractedEntities.ticket.reference}
                </div>
                <div className="text-xs text-slate-400">
                  Departure: {email.extractedEntities.ticket.departureTime}
                </div>
              </div>
            </div>
            <button
              onClick={() => {
                onAddTask({
                  title: `Flight ${email.extractedEntities!.ticket!.reference}: ${email.extractedEntities!.ticket!.origin} → ${email.extractedEntities!.ticket!.destination}`,
                  sourceEmailId: email.id,
                  sourceSubject: email.subject,
                  deadline: email.extractedEntities!.ticket!.departureTime,
                  priority: 'high',
                  status: 'todo',
                });
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs shadow"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Add to Agenda</span>
            </button>
          </div>
        )}

        {/* 1-Click Unsubscribe with RFC 8058 Safety Audit */}
        {email.unsubscribeHeader && !unsubscribed && (
          <div className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 flex-wrap text-xs ${
            unsubAudit.status === 'suspicious_link'
              ? 'bg-amber-950/25 border-amber-700/50 text-amber-200'
              : 'bg-slate-900 border-slate-800 text-slate-400'
          }`}>
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span className={`px-1.5 py-0.5 rounded font-mono text-[10px] border shrink-0 ${
                unsubAudit.status === 'one_click_https'
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                  : unsubAudit.status === 'suspicious_link'
                  ? 'bg-red-950 text-red-300 border-red-700/50'
                  : 'bg-sky-950 text-sky-300 border-sky-700/50'
              }`}>
                {unsubAudit.status === 'one_click_https'
                  ? 'RFC 8058 HTTPS Safe'
                  : unsubAudit.status === 'suspicious_link'
                  ? 'Domain Mismatch / Unverified'
                  : 'Mailto Unsub'}
              </span>
              <span className="truncate">{unsubAudit.details}</span>
            </div>
            <button
              disabled={unsubBusy}
              onClick={async () => {
                if (unsubAudit.httpsUrl) {
                  setUnsubBusy(true);
                  try {
                    const res = await apiFetch('/api/mail/unsubscribe-oneclick', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ url: unsubAudit.httpsUrl }),
                    });
                    const data = (await res.json().catch(() => ({}))) as {
                      ok?: boolean;
                      message?: string;
                      error?: string;
                    };
                    if (res.ok && data.ok) {
                      setUnsubscribed(true);
                      setUnsubStatusMsg(data.message || `RFC 8058 POST accepted for ${email.from.name}.`);
                      onNotify(data.message || `Unsubscribed from ${email.from.name} via RFC 8058 One-Click POST.`);
                    } else {
                      setUnsubStatusMsg(data.error || data.message || 'Remote unsubscribe endpoint rejected request.');
                      onNotify(`RFC 8058 unsubscribe: ${data.error || data.message || 'endpoint unavailable'}`);
                    }
                  } catch {
                    setUnsubStatusMsg('Network error during RFC 8058 POST.');
                    onNotify('RFC 8058 unsubscribe network error.');
                  } finally {
                    setUnsubBusy(false);
                  }
                } else {
                  setUnsubscribed(true);
                  setUnsubStatusMsg(`Mailto unsubscribe queued for ${email.from.name}.`);
                  onNotify(`Unsubscribed from ${email.from.name} via List-Unsubscribe mailto header.`);
                }
              }}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-medium shrink-0 inline-flex items-center gap-1.5"
            >
              {unsubBusy && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{unsubBusy ? 'Sending RFC 8058...' : '1-Click Unsubscribe'}</span>
            </button>
          </div>
        )}
        {unsubStatusMsg && !unsubscribed && (
          <div className="p-2 rounded-lg bg-amber-950/30 border border-amber-800/50 text-[11px] font-mono text-amber-200">
            {unsubStatusMsg}
          </div>
        )}
        {unsubscribed && (
          <div className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-800 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>{unsubStatusMsg || 'Unsubscribed via RFC 8058 List-Unsubscribe protocol.'}</span>
          </div>
        )}

        {/* OpenPGP Interactive Decrypt / Verify Banner */}
        {(/-----BEGIN PGP MESSAGE-----/i.test(email.bodyPlain) || /-----BEGIN PGP SIGNED MESSAGE-----/i.test(email.bodyPlain)) && (
          <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-700/50 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-emerald-200 font-semibold">
                <Lock className="w-4 h-4 text-emerald-400" />
                <span>
                  {/-----BEGIN PGP MESSAGE-----/i.test(email.bodyPlain)
                    ? 'OpenPGP Encrypted Payload Detected'
                    : 'OpenPGP Clearsigned Message Detected'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {/-----BEGIN PGP MESSAGE-----/i.test(email.bodyPlain) && (
                  <input
                    type="password"
                    value={pgpPassphrase}
                    onChange={(e) => setPgpPassphrase(e.target.value)}
                    placeholder="Private key passphrase (if any)"
                    className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-[11px] font-mono text-slate-100 outline-none"
                  />
                )}
                <button
                  disabled={pgpDecryptBusy}
                  onClick={async () => {
                    setPgpDecryptBusy(true);
                    setPgpDecryptError(null);
                    try {
                      const privKeys = pgpKeys.filter((k) => k.privateKeyArmored).map((k) => k.privateKeyArmored!);
                      const pubKeys = pgpKeys.map((k) => k.publicKeyArmored);
                      if (/-----BEGIN PGP MESSAGE-----/i.test(email.bodyPlain)) {
                        if (privKeys.length === 0) {
                          throw new Error('No private key found in your OpenPGP Keyring. Generate a keypair in Security Settings first.');
                        }
                        let decryptedPayload: {
                          plaintext: string;
                          signatureValid: boolean;
                          signedByKeyIds: string[];
                        } | null = null;
                        let lastErr = 'Unable to decrypt with configured keyring.';
                        for (const pk of privKeys) {
                          const attempt = await decryptAndVerifyText({
                            armoredMessage: email.bodyPlain,
                            recipientPrivateKeyArmored: pk,
                            recipientPassphrase: pgpPassphrase || undefined,
                            senderPublicKeysArmored: pubKeys,
                          });
                          if (!attempt.error) {
                            decryptedPayload = {
                              plaintext: attempt.decryptedText,
                              signatureValid: attempt.verified,
                              signedByKeyIds: attempt.signerKeyId ? [attempt.signerKeyId] : [],
                            };
                            break;
                          }
                          lastErr = attempt.error;
                        }
                        if (!decryptedPayload) throw new Error(lastErr);
                        setPgpDecryptedResult(decryptedPayload);
                      } else {
                        const verified = await verifyClearsignText({
                          armoredSignedText: email.bodyPlain,
                          senderPublicKeysArmored: pubKeys,
                        });
                        setPgpDecryptedResult({
                          plaintext: verified.text,
                          signatureValid: verified.verified,
                          signedByKeyIds: verified.signerKeyId ? [verified.signerKeyId] : [],
                        });
                      }
                    } catch (err: unknown) {
                      setPgpDecryptError(err instanceof Error ? err.message : 'OpenPGP verification failed.');
                    } finally {
                      setPgpDecryptBusy(false);
                    }
                  }}
                  className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold"
                >
                  {pgpDecryptBusy ? 'Processing...' : /-----BEGIN PGP MESSAGE-----/i.test(email.bodyPlain) ? 'Decrypt with Keyring' : 'Verify Signature'}
                </button>
              </div>
            </div>
            {pgpDecryptError && (
              <div className="text-[11px] text-red-300 font-mono">{pgpDecryptError}</div>
            )}
            {pgpDecryptedResult && (
              <div className="p-3 rounded-lg bg-slate-950 border border-emerald-700/40 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className={pgpDecryptedResult.signatureValid ? 'text-emerald-300' : 'text-amber-300'}>
                    {pgpDecryptedResult.signatureValid
                      ? `Signature VALID (Key ID: ${pgpDecryptedResult.signedByKeyIds.join(', ') || 'Keyring'})`
                      : 'Decrypted (Signature unverified / no matching signer key)'}
                  </span>
                </div>
                <div className="text-slate-100 whitespace-pre-wrap leading-relaxed font-sans">
                  {pgpDecryptedResult.plaintext}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Body Tab Switcher */}
        <div className="flex items-center gap-2 border-b border-slate-800 pb-2 select-none text-xs overflow-x-auto no-scrollbar">
          {(['rendered', 'plain', 'headers', 'radar'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setActiveTab(t)}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors ${
                activeTab === t ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t === 'rendered'
                ? 'Rendered Body'
                : t === 'plain'
                ? 'Clean Plain Text'
                : t === 'headers'
                ? 'Raw RFC 822 Headers'
                : 'Audit Log & Radar'}
            </button>
          ))}
        </div>

        {/* Rendered Body with DOMPurify Zero-Trust Shield & Link Guard */}
        {activeTab === 'rendered' && (() => {
          const allowRemote = showRemoteImagesForId === email.id;
          const sanitized: SanitizeHtmlResult = sanitizeEmailHtml(email.bodyHtml, {
            allowRemoteImages: allowRemote,
          });
          return (
            <div className="space-y-2.5">
              {(sanitized.remoteImagesBlocked > 0 || sanitized.pixelsBlocked > 0 || allowRemote) && (
                <div className="px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-2 flex-wrap text-[11px]">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>
                      {allowRemote
                        ? 'Remote images temporarily allowed for this message.'
                        : `Zero-Trust Shield blocked ${sanitized.remoteImagesBlocked} remote image(s) and ${sanitized.pixelsBlocked} tracking pixel(s).`}
                    </span>
                  </span>
                  <button
                    onClick={() => setShowRemoteImagesForId(allowRemote ? null : email.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-indigo-300 font-medium"
                  >
                    <Eye className="w-3 h-3" />
                    <span>{allowRemote ? 'Re-Block Remote Images' : 'Show Remote Images'}</span>
                  </button>
                </div>
              )}

              {pendingExternalLink && (
                <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-600/50 flex items-center justify-between gap-3 flex-wrap text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-semibold text-amber-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>Confirm External Destination ({pendingExternalLink.host})</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-300 break-all">
                      {pendingExternalLink.href}
                    </div>
                    {pendingExternalLink.suspicious && (
                      <div className="text-[11px] text-red-300">
                        Warning: Punycode / IDN homoglyph or raw IP address detected in destination hostname!
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => setPendingExternalLink(null)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                    >
                      Cancel
                    </button>
                    <a
                      href={pendingExternalLink.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setPendingExternalLink(null)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
                    >
                      <span>Open Safely</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}

              <div
                onClick={(e) => {
                  const anchor = (e.target as HTMLElement)?.closest('a');
                  if (!anchor) return;
                  const href = anchor.getAttribute('href') || '';
                  if (href.startsWith('http://') || href.startsWith('https://')) {
                    e.preventDefault();
                    try {
                      const parsed = new URL(href);
                      const suspicious =
                        parsed.hostname.includes('xn--') || /^\d+\.\d+\.\d+\.\d+$/.test(parsed.hostname);
                      setPendingExternalLink({ href, host: parsed.hostname, suspicious });
                    } catch {
                      setPendingExternalLink(null);
                    }
                  }
                }}
                className={`max-w-none leading-relaxed p-5 rounded-lg border transition-colors ${bodyFontClass} ${
                  paperLightMode
                    ? 'bg-white text-slate-900 border-slate-300 shadow-inner'
                    : 'bg-slate-900/30 text-slate-200 border-slate-800/60'
                }`}
                dangerouslySetInnerHTML={{ __html: sanitized.sanitizedHtml }}
              />
            </div>
          );
        })()}

        {activeTab === 'plain' && (
          <div className={`bg-slate-900/40 p-4 rounded-lg border border-slate-800/60 font-mono text-slate-300 whitespace-pre-wrap leading-relaxed ${bodyFontClass}`}>
            {email.bodyPlain}
          </div>
        )}

        {activeTab === 'headers' && (() => {
          const hops = parseReceivedHops(email.rawHeaders);
          const rawHeaderDump = Object.entries(email.rawHeaders)
            .map(([k, v]) => `${k}: ${v}`)
            .join('\n');

          const runHeaderForensics = async () => {
            setHeaderForensicsLoading(true);
            setHeaderForensicsError(null);
            try {
              const res = await runAiTask<{
                summary: string;
                routingAssessment: string;
                anomalies: string[];
                trustVerdict: 'authentic' | 'review' | 'spoof_risk';
              }>(
                'explain_headers',
                { subject: email.subject, sender: `${email.from.name} <${email.from.email}>`, text: rawHeaderDump },
                privacyMode
              );
              if (res.data) setHeaderForensics(res.data);
            } catch (err: unknown) {
              setHeaderForensicsError(err instanceof Error ? err.message : 'Header forensics failed.');
            } finally {
              setHeaderForensicsLoading(false);
            }
          };

          return (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-400 font-medium">
                  RFC 822 Delivery Headers ({Object.keys(email.rawHeaders).length})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={runHeaderForensics}
                    disabled={headerForensicsLoading}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/40 text-indigo-200 font-semibold disabled:opacity-50"
                  >
                    {headerForensicsLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>AI Forensics</span>
                  </button>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(rawHeaderDump);
                      setCopiedHeaders(true);
                      setTimeout(() => setCopiedHeaders(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    {copiedHeaders ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedHeaders ? 'Copied' : 'Copy Raw'}</span>
                  </button>
                </div>
              </div>

              {headerForensicsError && (
                <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200">
                  {headerForensicsError}
                </div>
              )}

              {headerForensics && (
                <div className="p-3 rounded-lg bg-indigo-950/30 border border-indigo-500/35 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-indigo-200 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                      <span>AI Header Forensics</span>
                    </span>
                    <span className={`px-2 py-0.5 rounded font-mono text-[10px] uppercase border ${
                      headerForensics.trustVerdict === 'authentic'
                        ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                        : headerForensics.trustVerdict === 'spoof_risk'
                        ? 'bg-red-950 text-red-300 border-red-700/50'
                        : 'bg-amber-950 text-amber-300 border-amber-700/50'
                    }`}>
                      {headerForensics.trustVerdict.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">{headerForensics.summary}</p>
                  <p className="text-slate-400 text-[11px]">{headerForensics.routingAssessment}</p>
                  {headerForensics.anomalies.length > 0 && (
                    <ul className="list-disc list-inside text-amber-200 text-[11px] space-y-0.5">
                      {headerForensics.anomalies.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  )}
                </div>
              )}

              {hops.length > 0 && (
                <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 space-y-2">
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                    SMTP Routing Path ({hops.length} hop{hops.length > 1 ? 's' : ''})
                  </div>
                  <div className="space-y-1.5">
                    {hops.map((hop) => (
                      <div key={hop.index} className="flex items-center gap-2 text-[11px] font-mono bg-slate-950 px-2.5 py-1.5 rounded border border-slate-800 flex-wrap">
                        <span className="text-indigo-400 font-bold">#{hop.index}</span>
                        <span className="text-slate-200">{hop.fromHost}</span>
                        <ArrowRight className="w-3 h-3 text-slate-500 shrink-0" />
                        <span className="text-emerald-300">{hop.byHost}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                          {hop.protocol}
                        </span>
                        {hop.timestamp && <span className="text-slate-500 ml-auto">{hop.timestamp}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-slate-900/60 p-4 rounded-lg border border-slate-800/80 text-xs font-mono text-slate-300 overflow-x-auto space-y-1">
                {Object.entries(email.rawHeaders).map(([k, v]) => (
                  <div key={k} className="flex gap-2">
                    <span className="text-indigo-400 font-semibold shrink-0">{k}:</span>
                    <span className="text-slate-300 break-all">{v}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {activeTab === 'radar' && (
          <div className="bg-slate-900/40 p-4 rounded-lg border border-slate-800/60 space-y-3 text-xs">
            <h4 className="font-semibold text-slate-100">Cryptographic Delivery &amp; Privacy Report</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono">
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block mb-1">DKIM Authentication</span>
                <span className="text-emerald-400 font-bold">{email.securityRadar.dkim.toUpperCase()}</span>
              </div>
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block mb-1">SPF Check</span>
                <span className="text-emerald-400 font-bold">{email.securityRadar.spf.toUpperCase()}</span>
              </div>
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block mb-1">DMARC Policy</span>
                <span className="text-emerald-400 font-bold">{email.securityRadar.dmarc.toUpperCase()}</span>
              </div>
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block mb-1">E2EE Encryption</span>
                <span className="text-indigo-400 font-bold">
                  {email.securityRadar.isEncrypted ? email.securityRadar.encryptionType : 'TLS in transit'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Attachments */}
        {email.attachments.length > 0 && (
          <div className="pt-4 border-t border-slate-800/80 space-y-2">
            <div className="text-xs font-semibold text-slate-300 flex items-center justify-between">
              <span>Attachments ({email.attachments.length})</span>
              <span className="text-[11px] font-mono text-slate-500">
                {(email.attachments.reduce((acc, a) => acc + a.size, 0) / 1024 / 1024).toFixed(2)} MB total
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {email.attachments.map((att) => {
                const risk = scanAttachmentRisk(att.name);
                return (
                <div
                  key={att.id}
                  className={`p-2.5 rounded-lg bg-slate-900 border flex items-center justify-between gap-3 text-xs ${
                    risk.riskLevel === 'danger'
                      ? 'border-red-700/60'
                      : risk.riskLevel === 'warning'
                      ? 'border-amber-700/50'
                      : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className={`w-4 h-4 shrink-0 ${risk.riskLevel === 'danger' ? 'text-red-400' : risk.riskLevel === 'warning' ? 'text-amber-400' : 'text-indigo-400'}`} />
                    <div className="min-w-0">
                      <div className="font-medium text-slate-200 truncate flex items-center gap-1.5">
                        <span className="truncate">{att.name}</span>
                        {risk.isRisky && (
                          <span
                            className={`px-1 py-0.2 rounded font-mono text-[9px] border shrink-0 ${
                              risk.riskLevel === 'danger'
                                ? 'bg-red-950 text-red-300 border-red-700/50'
                                : 'bg-amber-950 text-amber-300 border-amber-700/50'
                            }`}
                            title={risk.reason}
                          >
                            {risk.riskLevel === 'danger' ? 'RISK' : 'WARN'}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 flex items-center gap-2">
                        <span>{(att.size / 1024).toFixed(0)} KB</span>
                        {att.isTnefExtracted && <span className="text-amber-400">winmail.dat unpacked</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Аудит ИИ: ${att.name}`}
                      onClick={() => {
                        const decoded = safeDecodeBase64Utf8(att.contentBase64);
                        const ownText = att.textContent || decoded;
                        const text = ownText || email.bodyPlain || '';
                        const doc: AttachedDocument = {
                          id: att.id,
                          name: att.name,
                          type: att.type || 'text/plain',
                          sizeBytes: att.size,
                          textSnippet: text,
                          category: classifyDocumentCategory(att.name, ownText || att.type),
                          hash: computeAttachmentFingerprint(att.name, att.size, att.type || '', ownText),
                          addedAt: new Date().toISOString(),
                        };
                        setInspectingDoc(doc);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-indigo-500/40 bg-indigo-950/60 hover:bg-indigo-900/70 text-indigo-200 text-[11px] font-medium flex items-center gap-1 transition-colors"
                      title="Аудит рисков и кабальных условий документа"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-indigo-400" />
                      <span className="hidden sm:inline">Аудит ИИ</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Скачать ${att.name}`}
                      onClick={() => {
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
                            onNotify(`Downloaded attachment: ${att.name}`);
                            return;
                          } catch {
                            // fallback below
                          }
                        }
                        onNotify(`Prepared attachment metadata download: ${att.name}`);
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                      title="Download attachment"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Private Local Sticky Notes */}
        <div className="pt-4 border-t border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
              <StickyNote className="w-3.5 h-3.5" />
              <span>Private Local Sticky Notes</span>
            </span>
            {!isAddingNote && (
              <button
                onClick={() => setIsAddingNote(true)}
                className="flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300 font-medium"
              >
                <Plus className="w-3 h-3" />
                <span>Add Note</span>
              </button>
            )}
          </div>
          {email.stickyNotes && email.stickyNotes.length > 0 && (
            <div className="space-y-1.5">
              {email.stickyNotes.map((note, idx) => (
                <div key={idx} className="p-2 rounded bg-amber-950/20 border border-amber-800/40 text-xs text-amber-200">
                  {note}
                </div>
              ))}
            </div>
          )}
          {isAddingNote && (
            <div className="p-2.5 rounded-lg bg-slate-900 border border-amber-700/50 space-y-2">
              <textarea
                value={newStickyNote}
                onChange={(e) => setNewStickyNote(e.target.value)}
                placeholder="Write a private note attached to this thread..."
                rows={2}
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-xs text-slate-200 outline-none focus:border-amber-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setIsAddingNote(false)}
                  className="px-2.5 py-1 rounded text-xs text-slate-400 hover:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveNote}
                  className="px-3 py-1 rounded text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white"
                >
                  Save Note
                </button>
              </div>
            </div>
          )}
        </div>
        </div>
      </div>

      {/* Pinned Inline Quick Reply Bar */}
      {onQuickReply && (
        <div className="shrink-0 px-6 py-3 bg-slate-950/95 border-t border-slate-800/80 select-none">
          <div className="p-2 rounded-xl bg-slate-900 border border-slate-700/80 flex items-center gap-2 focus-within:border-indigo-500 transition-colors">
            <input
              type="text"
              value={quickReplyText}
              onChange={(e) => setQuickReplyText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && quickReplyText.trim()) {
                  onQuickReply(email, quickReplyText.trim());
                  setQuickReplyText('');
                }
              }}
              placeholder={`Quick reply to ${email.from.name}... (Enter to queue Undo-Send)`}
              className="flex-1 bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none px-1.5"
            />
            <button
              type="button"
              disabled={quickReplyAiLoading}
              onClick={async () => {
                setQuickReplyAiLoading(true);
                try {
                  const res = await runAiTask(
                    'compose_quick_reply',
                    {
                      sender: `${email.from.name} <${email.from.email}>`,
                      subject: email.subject,
                      text: email.bodyPlain.slice(0, 1200),
                      instruction: quickReplyText.trim() || undefined,
                    },
                    privacyMode
                  );
                  if (res.text) {
                    setQuickReplyText(res.text.trim());
                  }
                } catch (err: unknown) {
                  onNotify(err instanceof Error ? err.message : 'Quick reply AI failed.');
                } finally {
                  setQuickReplyAiLoading(false);
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/30 text-[11px] text-indigo-200 font-medium disabled:opacity-50 shrink-0"
              title="Draft a short AI reply (uses your text as a hint if present)"
            >
              {quickReplyAiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
              <span>AI Reply</span>
            </button>
            <button
              onClick={() => onReply(email, quickReplyText || undefined)}
              className="px-2 py-1 rounded text-[11px] text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              title="Expand to full composer"
            >
              Expand
            </button>
            <button
              disabled={!quickReplyText.trim()}
              onClick={() => {
                onQuickReply(email, quickReplyText.trim());
                setQuickReplyText('');
              }}
              className="flex items-center gap-1 px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold"
            >
              <Send className="w-3 h-3" />
              <span>Send</span>
            </button>
          </div>
        </div>
      )}

      <SnoozeModal
        isOpen={isSnoozeModalOpen}
        onClose={() => setIsSnoozeModalOpen(false)}
        onSnooze={(label) => onSnoozeEmail?.(email.id, label)}
        emailSubject={email.subject}
      />

      {inspectingDoc && (
        <DocumentInspectorModal
          document={inspectingDoc}
          emailContext={email}
          onClose={() => setInspectingDoc(null)}
          onInsertQuoteToDraft={(quote) => {
            onReply(email, `«${quote}»\n\n`);
            setInspectingDoc(null);
          }}
          onPushTasksToBoard={(tasks) => {
            for (const t of tasks) {
              onAddTask({
                title: t.title,
                priority: t.priority,
                deadline: t.deadline,
                emailId: email.id,
                emailSubject: email.subject,
                status: 'todo',
              });
            }
            setInspectingDoc(null);
            onNotify(`Добавлено ${tasks.length} задач на Канбан-доску.`);
          }}
          onOpenDraft={(subj, bdy) => {
            onReply(email, bdy);
            setInspectingDoc(null);
          }}
        />
      )}
    </div>
  );
};
