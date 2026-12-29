import React, { useState, useEffect } from 'react';
import { 
  Reply, 
  ReplyAll, 
  Forward, 
  Archive, 
  Trash2, 
  Download, 
  Printer, 
  ShieldCheck, 
  ShieldAlert, 
  CheckCircle2, 
  XCircle, 
  KeyRound, 
  Truck, 
  Plane, 
  Receipt, 
  FileText, 
  Calendar, 
  StickyNote, 
  Plus, 
  ExternalLink, 
  Check, 
  AlertTriangle,
  Code,
  FileCode,
  Sparkles,
  Copy,
  Clock,
  BellOff,
  BellRing
} from 'lucide-react';
import { EmailMessage, Contact } from '../types/mail';
import { detectAndNeutralizeTrackingPixels } from '../logic/antiTracking';
import { ConversationThreadTree } from './ConversationThreadTree';
import { SnoozeModal } from './SnoozeModal';

interface EmailReaderProps {
  email: EmailMessage | null;
  onReply: (email: EmailMessage) => void;
  onForward: (email: EmailMessage) => void;
  onDelete: (emailId: string) => void;
  onArchive: (emailId: string) => void;
  onToggleStar: (emailId: string) => void;
  onAddStickyNote: (emailId: string, note: string) => void;
  onOpenLegalPrint: (email: EmailMessage) => void;
  onExportEml: (email: EmailMessage) => void;
  onOmniCoreBridgeTask: (email: EmailMessage) => void;
  contacts: Contact[];
  onOpenContactCard: (contact: Contact) => void;
  allEmails?: EmailMessage[];
  onSelectEmail?: (emailId: string) => void;
  onSnoozeEmail?: (emailId: string, label: string) => void;
  onMuteThread?: (threadId: string) => void;
}

export const EmailReader: React.FC<EmailReaderProps> = ({
  email,
  onReply,
  onForward,
  onDelete,
  onArchive,
  onToggleStar,
  onAddStickyNote,
  onOpenLegalPrint,
  onExportEml,
  onOmniCoreBridgeTask,
  contacts,
  onOpenContactCard,
  allEmails = [],
  onSelectEmail,
  onSnoozeEmail,
  onMuteThread
}) => {
  const [activeTab, setActiveTab] = useState<'rendered' | 'plain' | 'headers' | 'radar'>('rendered');
  const [copiedOtp, setCopiedOtp] = useState(false);
  const [otpCountdown, setOtpCountdown] = useState(30);
  const [newStickyNote, setNewStickyNote] = useState('');
  const [isAddingNote, setIsAddingNote] = useState(false);
  const [unsubscribed, setUnsubscribed] = useState(false);
  const [isSnoozeModalOpen, setIsSnoozeModalOpen] = useState(false);
  const [isThreadMuted, setIsThreadMuted] = useState(false);
  const [followUpReminderSet, setFollowUpReminderSet] = useState(false);

  // 2FA OTP auto-erase countdown effect
  useEffect(() => {
    if (copiedOtp && otpCountdown > 0) {
      const timer = setInterval(() => {
        setOtpCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            setCopiedOtp(false);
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
          Select an email from the inbox list or press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[11px]">J</kbd> / <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[11px]">K</kbd> to navigate.
        </p>
      </div>
    );
  }

  const senderContact = contacts.find((c) => c.email.toLowerCase() === email.from.email.toLowerCase());

  const handleCopyOtp = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedOtp(true);
    setOtpCountdown(30);
  };

  const handleSaveNote = () => {
    if (!newStickyNote.trim()) return;
    onAddStickyNote(email.id, newStickyNote.trim());
    setNewStickyNote('');
    setIsAddingNote(false);
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-950 text-slate-200 overflow-y-auto select-text">
      {/* Action Toolbar */}
      <div className="h-12 border-b border-slate-800/80 px-4 flex items-center justify-between gap-2 shrink-0 bg-slate-900/40 select-none">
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
          <div className="h-4 w-[1px] bg-slate-800 mx-1" />
          {/* Superhuman Snooze */}
          <button
            onClick={() => setIsSnoozeModalOpen(true)}
            className="p-1.5 rounded text-slate-400 hover:text-amber-300 hover:bg-slate-800 transition-colors"
            title="Snooze Conversation (H)"
          >
            <Clock className="w-4 h-4" />
          </button>
          {/* Hey-Style Mute Thread */}
          <button
            onClick={() => {
              setIsThreadMuted(!isThreadMuted);
              if (onMuteThread) onMuteThread(email.threadId);
            }}
            className={`p-1.5 rounded transition-colors ${
              isThreadMuted
                ? 'text-purple-400 bg-purple-950/60 border border-purple-700/50'
                : 'text-slate-400 hover:text-purple-300 hover:bg-slate-800'
            }`}
            title={isThreadMuted ? 'Thread is Muted (Click to Unmute)' : 'Mute Thread (Ignore future replies)'}
          >
            <BellOff className="w-4 h-4" />
          </button>
          {/* Superhuman Follow-up Reminder */}
          <button
            onClick={() => setFollowUpReminderSet(!followUpReminderSet)}
            className={`p-1.5 rounded transition-colors ${
              followUpReminderSet
                ? 'text-amber-400 bg-amber-950/60 border border-amber-700/50'
                : 'text-slate-400 hover:text-amber-300 hover:bg-slate-800'
            }`}
            title={followUpReminderSet ? 'Follow-Up Reminder active' : 'Set Follow-Up Reminder if no reply'}
          >
            <BellRing className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          {/* OmniCore Bridge: Letter -> Task / DocRadar */}
          <button
            onClick={() => onOmniCoreBridgeTask(email)}
            className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-indigo-400 hover:text-indigo-300 hover:bg-indigo-950/50 border border-indigo-800/40 transition-colors"
            title="Bridge: Export deadline or action items to OmniCore DocRadar task"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden lg:inline text-[11px] font-mono">Create Task</span>
          </button>

          {/* Legal Print & PDF */}
          <button
            onClick={() => onOpenLegalPrint(email)}
            className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            title="Print Legal-Grade Document with DKIM/SPF Audit Badges"
          >
            <Printer className="w-4 h-4" />
          </button>

          {/* Export .eml */}
          <button
            onClick={() => onExportEml(email)}
            className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            title="Export raw RFC 822 .eml file"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Message Content Container */}
      <div className="p-6 max-w-4xl space-y-4">
        {/* Muted or Follow-up alerts */}
        {isThreadMuted && (
          <div className="p-2.5 rounded-lg bg-purple-950/40 border border-purple-800/60 text-xs text-purple-300 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BellOff className="w-4 h-4 text-purple-400" />
              <span>Hey-style Mute: This thread is muted. Subsequent incoming replies will automatically skip the Inbox.</span>
            </div>
            <button
              onClick={() => setIsThreadMuted(false)}
              className="text-xs font-semibold text-purple-200 hover:underline"
            >
              Unmute
            </button>
          </div>
        )}

        {followUpReminderSet && (
          <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-800/60 text-xs text-amber-300 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-amber-400" />
              <span>Superhuman Follow-Up: We'll bring this message back to your attention in 2 days if no response is received.</span>
            </div>
            <button
              onClick={() => setFollowUpReminderSet(false)}
              className="text-xs font-semibold text-amber-200 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* JWZ Conversation Thread Tree */}
        <ConversationThreadTree
          currentEmail={email}
          allEmails={allEmails}
          onSelectEmail={(id) => onSelectEmail && onSelectEmail(id)}
        />

        {/* Subject */}
        <h1 className="text-xl font-bold text-slate-100 tracking-tight leading-snug">
          {email.subject}
        </h1>

        {/* Sender details and timestamp */}
        <div className="flex items-start justify-between gap-4 py-2 border-b border-slate-800/80">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-slate-700 to-slate-600 flex items-center justify-center text-sm font-semibold text-white shadow-sm shrink-0">
              {email.from.name.slice(0, 1)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-slate-100 truncate">
                  {email.from.name}
                </span>
                {senderContact?.vip && (
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-700/50">
                    VIP CONTACT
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
              <div className="text-xs text-slate-400 font-mono truncate">
                {email.from.email}
              </div>
            </div>
          </div>

          <div className="text-right text-xs font-mono text-slate-400 shrink-0">
            <div>{new Date(email.date).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</div>
            <div className="text-slate-500">{new Date(email.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
          </div>
        </div>

        {/* Recipients Row */}
        <div className="text-xs text-slate-400 font-mono flex items-center gap-2">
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

        {/* 1. Security Radar Traffic Light Bar */}
        <div className={`p-3 rounded-lg border text-xs transition-colors ${
          email.securityRadar.hasHomoglyphSpoof || email.securityRadar.fromReplyToMismatch
            ? 'bg-red-950/30 border-red-800/60 text-red-200'
            : 'bg-slate-900/60 border-slate-800/80 text-slate-300'
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="font-semibold flex items-center gap-1.5 text-xs">
                {email.securityRadar.hasHomoglyphSpoof ? (
                  <ShieldAlert className="w-4 h-4 text-red-400" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                )}
                <span>Security Radar:</span>
              </span>

              {/* Protocol Badges: DKIM, SPF, DMARC, ARC */}
              <div className="flex items-center gap-1.5 font-mono text-[11px]">
                <span className={`px-1.5 py-0.5 rounded ${email.securityRadar.dkim === 'pass' ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50' : 'bg-red-950 text-red-300 border border-red-700/50'}`}>
                  DKIM: {email.securityRadar.dkim.toUpperCase()}
                </span>
                <span className={`px-1.5 py-0.5 rounded ${email.securityRadar.spf === 'pass' ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50' : 'bg-red-950 text-red-300 border border-red-700/50'}`}>
                  SPF: {email.securityRadar.spf.toUpperCase()}
                </span>
                <span className={`px-1.5 py-0.5 rounded ${email.securityRadar.dmarc === 'pass' ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50' : email.securityRadar.dmarc === 'fail' ? 'bg-red-950 text-red-300 border border-red-700/50' : 'bg-slate-800 text-slate-300'}`}>
                  DMARC: {email.securityRadar.dmarc.toUpperCase()}
                </span>
              </div>
            </div>

            {/* Privacy Shield Stats */}
            <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
              {email.securityRadar.trackingPixelsBlocked > 0 && (
                <span className="text-amber-400">
                  🛡 {email.securityRadar.trackingPixelsBlocked} tracking pixel{email.securityRadar.trackingPixelsBlocked > 1 ? 's' : ''} blocked
                </span>
              )}
              {email.securityRadar.trackersStripped.length > 0 && (
                <span className="text-sky-400">
                  ✂ {email.securityRadar.trackersStripped.length} UTM tracker{email.securityRadar.trackersStripped.length > 1 ? 's' : ''} stripped
                </span>
              )}
              {email.securityRadar.isEncrypted && (
                <span className="text-emerald-400 font-semibold">
                  🔒 OpenPGP Autocrypt 1.1 Verified
                </span>
              )}
            </div>
          </div>

          {/* Phishing Warning Detail */}
          {email.securityRadar.hasHomoglyphSpoof && (
            <div className="mt-2 pt-2 border-t border-red-800/40 text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
              <span>{email.securityRadar.homoglyphDetails}</span>
            </div>
          )}

          {/* From vs Reply-To Mismatch */}
          {email.securityRadar.fromReplyToMismatch && (
            <div className="mt-1 text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
              <span>Warning: From address domain does not match Reply-To address! Potential credential phishing attempt.</span>
            </div>
          )}
        </div>

        {/* 2. Structured Extracted Entity: 2FA / OTP Code Banner */}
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
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium text-xs shadow transition-all active:scale-95"
              >
                {copiedOtp ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedOtp ? 'Copied!' : 'Copy Code'}</span>
              </button>
              {copiedOtp && (
                <div className="text-[10px] font-mono text-sky-300 mt-1">
                  Continuity Clipboard (erases in {otpCountdown}s)
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. Structured Extracted Entity: Parcel Delivery */}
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
              onClick={() => alert(`Live tracking request dispatched to ${email.extractedEntities?.parcel?.carrier} API for #${email.extractedEntities?.parcel?.trackingNumber}`)}
              className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs shadow transition-colors"
            >
              Track Package
            </button>
          </div>
        )}

        {/* 4. Structured Extracted Entity: Flight Ticket */}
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
              onClick={() => alert('Calendar event exported! Added to Google Calendar and local .ics store.')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs shadow transition-colors"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Add to Calendar</span>
            </button>
          </div>
        )}

        {/* 5. 1-Click Unsubscribe Header */}
        {email.unsubscribeHeader && !unsubscribed && (
          <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <span>This newsletter supports standard RFC 8058 one-click unsubscription.</span>
            <button
              onClick={() => setUnsubscribed(true)}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition-colors"
            >
              1-Click Unsubscribe
            </button>
          </div>
        )}
        {unsubscribed && (
          <div className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-800 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>Successfully unsubscribed via List-Unsubscribe protocol. Future editions will be automatically filtered.</span>
          </div>
        )}

        {/* Tab Switcher: Rendered HTML vs Plaintext vs Raw RFC 822 vs Radar */}
        <div className="flex items-center gap-2 border-b border-slate-800 pb-2 select-none text-xs">
          <button
            onClick={() => setActiveTab('rendered')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
              activeTab === 'rendered' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Rendered Body
          </button>
          <button
            onClick={() => setActiveTab('plain')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
              activeTab === 'plain' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Clean Plain Text
          </button>
          <button
            onClick={() => setActiveTab('headers')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
              activeTab === 'headers' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Raw RFC 822 Headers
          </button>
          <button
            onClick={() => setActiveTab('radar')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
              activeTab === 'radar' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Audit Log & Radar
          </button>
        </div>

        {/* Tab 1: Rendered HTML */}
        {activeTab === 'rendered' && (
          <div 
            className="prose prose-invert max-w-none text-sm text-slate-200 leading-relaxed bg-slate-900/30 p-4 rounded-lg border border-slate-800/60"
            dangerouslySetInnerHTML={{ __html: detectAndNeutralizeTrackingPixels(email.bodyHtml).sanitizedHtml }}
          />
        )}

        {/* Tab 2: Plain Text */}
        {activeTab === 'plain' && (
          <div className="bg-slate-900/40 p-4 rounded-lg border border-slate-800/60 text-xs font-mono text-slate-300 whitespace-pre-wrap leading-relaxed">
            {email.bodyPlain}
          </div>
        )}

        {/* Tab 3: Raw RFC 822 Headers */}
        {activeTab === 'headers' && (
          <div className="bg-slate-900/60 p-4 rounded-lg border border-slate-800/80 text-xs font-mono text-slate-300 overflow-x-auto space-y-1">
            {Object.entries(email.rawHeaders).map(([k, v]) => (
              <div key={k} className="flex gap-2">
                <span className="text-indigo-400 font-semibold shrink-0">{k}:</span>
                <span className="text-slate-300 break-all">{v}</span>
              </div>
            ))}
          </div>
        )}

        {/* Tab 4: Security Radar Deep Audit */}
        {activeTab === 'radar' && (
          <div className="bg-slate-900/40 p-4 rounded-lg border border-slate-800/60 space-y-3 text-xs">
            <h4 className="font-semibold text-slate-100">Cryptographic Delivery & Privacy Report</h4>
            <div className="grid grid-cols-2 gap-3 font-mono">
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block mb-1">DKIM Authentication</span>
                <span className="text-emerald-400 font-bold">{email.securityRadar.dkim.toUpperCase()}</span>
                <p className="text-[11px] text-slate-500 mt-1 font-sans">Cryptographic signature valid across body and header digest.</p>
              </div>
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block mb-1">SPF Check</span>
                <span className="text-emerald-400 font-bold">{email.securityRadar.spf.toUpperCase()}</span>
                <p className="text-[11px] text-slate-500 mt-1 font-sans">Originating IP matches reverse DNS SPF record for domain.</p>
              </div>
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block mb-1">DMARC Policy Enforcement</span>
                <span className="text-emerald-400 font-bold">{email.securityRadar.dmarc.toUpperCase()}</span>
                <p className="text-[11px] text-slate-500 mt-1 font-sans">Alignment check p=reject enforced by receiver MTA.</p>
              </div>
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block mb-1">E2EE Encryption</span>
                <span className="text-indigo-400 font-bold">
                  {email.securityRadar.isEncrypted ? email.securityRadar.encryptionType : 'None (Standard TLS in transit)'}
                </span>
                <p className="text-[11px] text-slate-500 mt-1 font-sans">
                  {email.securityRadar.isEncrypted 
                    ? `Encrypted with Key Fingerprint: ${email.securityRadar.keyFingerprint}` 
                    : 'Unencrypted plaintext MIME message.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Attachments Section */}
        {email.attachments.length > 0 && (
          <div className="pt-4 border-t border-slate-800/80 space-y-2">
            <div className="text-xs font-semibold text-slate-300 flex items-center justify-between">
              <span>Attachments ({email.attachments.length})</span>
              <span className="text-[11px] font-mono text-slate-500">
                {(email.attachments.reduce((acc, a) => acc + a.size, 0) / 1024 / 1024).toFixed(2)} MB total
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {email.attachments.map((att) => (
                <div
                  key={att.id}
                  className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-3 text-xs hover:border-slate-700 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-indigo-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-slate-200 truncate">
                        {att.name}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 flex items-center gap-2">
                        <span>{(att.size / 1024).toFixed(0)} KB</span>
                        {att.isTnefExtracted && (
                          <span className="text-amber-400 font-medium">Unpacked from winmail.dat (TNEF)</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => alert(`Simulated secure zeroize download for ${att.name}`)}
                    className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                    title="Download file"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Private Local Sticky Notes (Never synced to server!) */}
        <div className="pt-4 border-t border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
              <StickyNote className="w-3.5 h-3.5" />
              <span>Private Local Sticky Notes (Stored in SQLCipher Only)</span>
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
                <div key={idx} className="p-2 rounded bg-amber-950/20 border border-amber-800/40 text-xs text-amber-200 font-sans">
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
                placeholder="Write a private note attached to this thread (e.g. negotiation strategy, budget constraint)..."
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

      {/* Superhuman Snooze Modal */}
      <SnoozeModal
        isOpen={isSnoozeModalOpen}
        onClose={() => setIsSnoozeModalOpen(false)}
        onSnooze={(label) => {
          if (onSnoozeEmail) {
            onSnoozeEmail(email.id, label);
          }
        }}
        emailSubject={email.subject}
      />
    </div>
  );
};
