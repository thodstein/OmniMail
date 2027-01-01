import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Send,
  Paperclip,
  Lock,
  Sparkles,
  AlertTriangle,
  Clock,
  ChevronDown,
  Loader2,
  Bold,
  Italic,
  Quote,
  List,
  Code,
  FileText,
  CalendarClock,
  Wand2,
  BookmarkPlus,
  Mic,
  MicOff,
} from 'lucide-react';
import { Account, EmailMessage, PgpKey, QuickSnippet } from '../types/mail';
import {
  checkForgottenAttachments,
  checkSecretLeaks,
  checkExternalDomainWarning,
} from '../logic/preSendGuardrails';
import { clearsignText, encryptAndSignText } from '../logic/openpgpCrypto';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { RichTextComposeEditor } from './RichTextComposeEditor';
import { formatBytesCompact } from '../logic/releaseUpdater';

const DRAFT_STORAGE_KEY = 'omnimail_active_compose_draft_v1';

interface ComposeModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  activeAccount: Account;
  pgpKeys?: PgpKey[];
  initialReplyTo?: EmailMessage | null;
  initialToPrefill?: string[] | null;
  initialSubjectPrefill?: string | null;
  initialBodyPrefill?: string | null;
  initialAttachments?: Array<{ name: string; size: number; type: string; contentBase64?: string }> | null;
  snippets: QuickSnippet[];
  signatures: Record<string, string>;
  privacyMode: PrivacyGateMode;
  onSend: (message: {
    accountId: string;
    to: string[];
    subject: string;
    bodyHtml: string;
    bodyPlainOverride?: string;
    attachments: Array<{ name: string; size: number; type: string; contentBase64?: string }>;
    encryptE2ee: boolean;
  }) => void;
  onScheduleSend: (message: {
    accountId: string;
    to: string[];
    subject: string;
    bodyHtml: string;
    sendAt: string;
  }) => void;
  onSaveDraft?: (draft: {
    accountId: string;
    to: string[];
    subject: string;
    bodyPlain: string;
  }) => void;
  onAutoSaveDraft?: (draft: {
    draftId: string;
    accountId: string;
    to: string[];
    subject: string;
    bodyPlain: string;
  }) => void;
  onDiscardDraft?: (draftId: string) => void;
}

export const ComposeModal: React.FC<ComposeModalProps> = ({
  isOpen,
  onClose,
  accounts,
  activeAccount,
  pgpKeys = [],
  initialReplyTo,
  initialToPrefill,
  initialSubjectPrefill,
  initialBodyPrefill,
  initialAttachments = null,
  snippets,
  signatures,
  privacyMode,
  onSend,
  onScheduleSend,
  onSaveDraft,
  onAutoSaveDraft,
  onDiscardDraft,
}) => {
  const [selectedAccountId, setSelectedAccountId] = useState(activeAccount.id);
  const [toInput, setToInput] = useState('');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [bodyRichHtml, setBodyRichHtml] = useState('');
  const [attachments, setAttachments] = useState<Array<{ name: string; size: number; type: string; contentBase64?: string }>>([]);
  const [encryptE2ee, setEncryptE2ee] = useState(false);
  const [pgpMode, setPgpMode] = useState<'off' | 'encrypt_sign' | 'clearsign'>('off');
  const [pgpPassphrase, setPgpPassphrase] = useState('');
  const [recipientArmoredKey, setRecipientArmoredKey] = useState('');
  const [sendingBusy, setSendingBusy] = useState(false);
  const [draftSavedTime, setDraftSavedTime] = useState<string>('Ready');
  const [showGuardrailWarning, setShowGuardrailWarning] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [showAliasPicker, setShowAliasPicker] = useState(false);
  const [showSnippetsPicker, setShowSnippetsPicker] = useState(false);
  const [showSchedulePicker, setShowSchedulePicker] = useState(false);
  const [scheduleDateTime, setScheduleDateTime] = useState('');
  const attachFileRef = useRef<HTMLInputElement>(null);

  // AI Composer, Tone Rewriter, Subject Optimizer & Clarity Coach
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiTone, setAiTone] = useState<'professional' | 'friendly' | 'concise' | 'executive'>('professional');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [subjectSuggestions, setSubjectSuggestions] = useState<{
    suggestions: string[];
    clarityScore: number;
    tip: string;
  } | null>(null);
  const [toneCoachResult, setToneCoachResult] = useState<{
    clarityScore: number;
    detectedTone: string;
    strengths: string[];
    improvements: string[];
    improvedDraft: string;
  } | null>(null);

  const [isDictating, setIsDictating] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const draftSessionIdRef = useRef<string>(`draft_compose_${Date.now()}`);
  const onAutoSaveDraftRef = useRef(onAutoSaveDraft);
  const draftSnapshotRef = useRef({ toInput: '', subject: '', bodyText: '', selectedAccountId: activeAccount.id });

  useEffect(() => {
    onAutoSaveDraftRef.current = onAutoSaveDraft;
  }, [onAutoSaveDraft]);

  useEffect(() => {
    draftSnapshotRef.current = { toInput, subject, bodyText, selectedAccountId };
  }, [toInput, subject, bodyText, selectedAccountId]);

  useEffect(() => {
    if (isOpen) {
      draftSessionIdRef.current = `draft_compose_${Date.now()}`;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      recognitionRef.current = null;
      setIsDictating(false);
    }
  }, [isOpen]);

  // Initialize reply / prefill / restored draft
  useEffect(() => {
    if (!isOpen) return;
    setValidationError(null);
    setShowGuardrailWarning(null);
    setAiError(null);
    setShowSchedulePicker(false);

    const sig = signatures[activeAccount.id] ? `\n\n--\n${signatures[activeAccount.id]}` : '';

    if (initialReplyTo) {
      setToInput(initialReplyTo.from.email);
      setSubject(
        initialReplyTo.subject.startsWith('Re:')
          ? initialReplyTo.subject
          : `Re: ${initialReplyTo.subject}`
      );
      const lead = initialBodyPrefill ? `${initialBodyPrefill}${sig}` : sig;
      setBodyText(
        `${lead}\n\n--- On ${new Date(initialReplyTo.date).toLocaleDateString()}, ${initialReplyTo.from.name} wrote:\n> ${initialReplyTo.bodyPlain.slice(0, 220)}...`
      );
    } else {
      let restored = false;
      try {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          setToInput(saved.toInput || '');
          setSubject(saved.subject || '');
          setBodyText(saved.bodyText || sig);
          setDraftSavedTime('Restored draft');
          setAttachments([]);
          restored = true;
        }
      } catch {
        // ignore storage error
      }
      if (!restored) {
        setToInput('');
        setSubject('');
        setBodyText(sig);
        setAttachments([]);
      }
    }

    if (!initialReplyTo && (initialToPrefill?.length || initialSubjectPrefill || initialBodyPrefill)) {
      if (initialToPrefill && initialToPrefill.length > 0) {
        setToInput(initialToPrefill.join(', '));
      }
      if (initialSubjectPrefill) {
        setSubject(initialSubjectPrefill);
      }
      if (initialBodyPrefill) {
        setBodyText(`${initialBodyPrefill}${sig}`);
      }
    }

    if (initialAttachments && initialAttachments.length > 0) {
      setAttachments(initialAttachments);
    }
  }, [
    initialReplyTo,
    initialToPrefill,
    initialSubjectPrefill,
    initialBodyPrefill,
    initialAttachments,
    isOpen,
    activeAccount.id,
  ]);

  // Stable 5s interval: latest field values and callback are read from refs so
  // typing does not reset the timer or spawn duplicate vault drafts.
  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => {
      const snapshot = draftSnapshotRef.current;
      if (!snapshot.toInput && !snapshot.subject && !snapshot.bodyText) return;
      try {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(snapshot));
        setDraftSavedTime(
          new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        );
      } catch {
        // localStorage unavailable: vault autosave below still runs.
      }
      onAutoSaveDraftRef.current?.({
        draftId: draftSessionIdRef.current,
        accountId: snapshot.selectedAccountId,
        to: snapshot.toInput.split(',').map((s) => s.trim()).filter(Boolean),
        subject: snapshot.subject || '(No Subject)',
        bodyPlain: snapshot.bodyText,
      });
    }, 5000);
    return () => clearInterval(interval);
  }, [isOpen]);

  if (!isOpen) return null;

  const currentAccount = accounts.find((a) => a.id === selectedAccountId) || activeAccount;

  const handleInsertFormatting = (prefix: string, suffix = '') => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = bodyText.slice(start, end) || 'text';
    const next = bodyText.slice(0, start) + prefix + selected + suffix + bodyText.slice(end);
    setBodyText(next);
    setTimeout(() => {
      el.focus();
      el.selectionStart = start + prefix.length;
      el.selectionEnd = start + prefix.length + selected.length;
    }, 10);
  };

  const handleInsertSnippet = (snippet: QuickSnippet) => {
    const senderName = initialReplyTo?.from.name || 'there';
    const rendered = snippet.body
      .replace(/\{\{sender_name\}\}/g, senderName)
      .replace(/\{\{my_name\}\}/g, currentAccount.name)
      .replace(/\{\{date\}\}/g, new Date().toLocaleDateString());
    setBodyText((prev) => (prev ? `${rendered}\n\n${prev}` : rendered));
    setShowSnippetsPicker(false);
  };

  const handleAddAlias = (suffix: string) => {
    const parts = currentAccount.email.split('@');
    if (parts.length === 2) {
      const alias = `${parts[0]}+${suffix}@${parts[1]}`;
      setBodyText((prev) => `${prev}\n[Reply-To Alias: ${alias}]`);
    }
    setShowAliasPicker(false);
  };

  const handleAiRewriteTone = async (tone: typeof aiTone) => {
    if (!bodyText.trim()) {
      setAiError('Write a rough draft first before rewriting its tone.');
      return;
    }
    setAiTone(tone);
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await runAiTask(
        'rewrite_tone',
        { text: bodyText, tone },
        privacyMode
      );
      if (res.text) setBodyText(res.text);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Tone rewrite failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleAiDraftFromPrompt = async () => {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await runAiTask(
        'compose_draft',
        {
          instruction: aiPrompt.trim(),
          tone: aiTone,
          sender: initialReplyTo ? `${initialReplyTo.from.name} <${initialReplyTo.from.email}>` : toInput,
          text: initialReplyTo?.bodyPlain.slice(0, 600) || '',
        },
        privacyMode
      );
      if (res.text) {
        setBodyText(res.text);
        setAiPrompt('');
      }
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'AI draft generation failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handlePolishSubject = async () => {
    if (!bodyText.trim() && !subject.trim()) {
      setAiError('Write a subject or draft body first to generate subject line options.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    setToneCoachResult(null);
    try {
      const res = await runAiTask<{ suggestions: string[]; clarityScore: number; tip: string }>(
        'polish_subject',
        { subject, text: bodyText },
        privacyMode
      );
      if (res.data) setSubjectSuggestions(res.data);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Subject optimization failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleToneCoach = async () => {
    if (!bodyText.trim()) {
      setAiError('Write a draft body first to run the Clarity & Empathy Coach.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    setSubjectSuggestions(null);
    try {
      const res = await runAiTask<{
        clarityScore: number;
        detectedTone: string;
        strengths: string[];
        improvements: string[];
        improvedDraft: string;
      }>('tone_coach', { subject, text: bodyText }, privacyMode);
      if (res.data) setToneCoachResult(res.data);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Clarity coach analysis failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleToggleDictation = () => {
    if (isDictating && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      setIsDictating(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceNotice('Voice dictation is not supported in this browser. Type rough notes above and click "Notes → Email".');
      return;
    }

    setVoiceNotice(null);
    setAiError(null);
    try {
      const recognition = new SpeechCtor();
      recognition.lang = navigator.language || 'ru-RU';
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        let spoken = '';
        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i]?.[0]?.transcript;
          if (item) spoken += `${item} `;
        }
        if (spoken.trim()) {
          setAiPrompt((prev) => `${prev ? `${prev.trim()} ` : ''}${spoken.trim()}`);
        }
      };
      recognition.onerror = (ev) => {
        setVoiceNotice(`Microphone status: ${ev.error || 'unavailable'}.`);
        setIsDictating(false);
      };
      recognition.onend = () => {
        setIsDictating(false);
      };
      recognition.start();
      recognitionRef.current = recognition;
      setIsDictating(true);
    } catch (err: unknown) {
      setVoiceNotice(err instanceof Error ? err.message : 'Unable to start microphone.');
      setIsDictating(false);
    }
  };

  const handleVoiceNotesToEmail = async () => {
    const rawNotes = aiPrompt.trim() || bodyText.trim();
    if (!rawNotes) {
      setAiError('Dictate or type shorthand notes first to expand into a polished email.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    setVoiceNotice(null);
    try {
      const res = await runAiTask(
        'voice_to_email',
        {
          instruction: rawNotes,
          tone: aiTone,
          sender: initialReplyTo ? `${initialReplyTo.from.name} <${initialReplyTo.from.email}>` : toInput,
        },
        privacyMode
      );
      if (res.text) {
        setBodyText(res.text);
        setAiPrompt('');
      }
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Voice-to-Email conversion failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleLocalFileAttach = async (file: File) => {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    const contentBase64 = btoa(binary);
    setAttachments((prev) => [
      ...prev,
      {
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        contentBase64,
      },
    ]);
  };

  const handleRemoveAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAttemptSend = () => {
    if (!toInput.trim()) {
      setValidationError('Please enter at least one recipient email address.');
      return;
    }
    setValidationError(null);

    const unreadableAttachments = attachments.filter((a) => !a.contentBase64);
    if (unreadableAttachments.length > 0) {
      setValidationError(
        `Cannot attach ${unreadableAttachments.map((a) => a.name).join(', ')}: file data was unavailable (shared files over 10 MB or unreadable by Android are skipped).`
      );
      return;
    }

    const attachmentCheck = checkForgottenAttachments(bodyText, attachments.length);
    if (attachmentCheck.hasForgottenAttachment) {
      setShowGuardrailWarning(
        `Pre-Send Guardrail: You mentioned "${attachmentCheck.triggerPhrase}" in the email body, but no files are attached.`
      );
      return;
    }

    const secretCheck = checkSecretLeaks(bodyText);
    if (secretCheck.hasSecretLeak) {
      setShowGuardrailWarning(
        `Security Alert: Leaked credential detected (${secretCheck.leakType}: "${secretCheck.matchedSnippet}"). Review before sending!`
      );
      return;
    }

    const recipients = toInput.split(',').map((e) => e.trim());
    const domainCheck = checkExternalDomainWarning(currentAccount.email, recipients);
    if (domainCheck.hasExternalRecipients && !showGuardrailWarning) {
      setShowGuardrailWarning(
        `Compliance Notice: Sending from corporate account (${currentAccount.email}) to external address (${domainCheck.externalList.join(', ')}).`
      );
      return;
    }

    void executeSend();
  };

  const executeSend = async () => {
    const recipients = toInput.split(',').map((s) => s.trim()).filter(Boolean);
    let finalPlain = bodyText;
    const isEncrypted = pgpMode !== 'off';

    if (pgpMode !== 'off') {
      setSendingBusy(true);
      setValidationError(null);
      try {
        const senderKey =
          pgpKeys.find((k) => k.email.toLowerCase() === currentAccount.email.toLowerCase() && k.privateKeyArmored) ||
          pgpKeys.find((k) => k.privateKeyArmored);

        if (pgpMode === 'clearsign') {
          if (!senderKey?.privateKeyArmored) {
            throw new Error('Generate or unlock a private OpenPGP keypair in Security Settings to clearsign messages.');
          }
          finalPlain = await clearsignText({
            plaintext: bodyText,
            senderPrivateKeyArmored: senderKey.privateKeyArmored,
            senderPassphrase: pgpPassphrase || undefined,
          });
        } else if (pgpMode === 'encrypt_sign') {
          const matchedPubKeys = recipients
            .map((r) => pgpKeys.find((k) => k.email.toLowerCase() === r.toLowerCase())?.publicKeyArmored)
            .filter((k): k is string => Boolean(k));
          if (recipientArmoredKey.trim()) {
            matchedPubKeys.push(recipientArmoredKey.trim());
          }
          if (matchedPubKeys.length === 0) {
            throw new Error('No recipient OpenPGP public key found in Keyring. Paste recipient .asc key or switch PGP mode to Clearsign.');
          }
          finalPlain = await encryptAndSignText({
            plaintext: bodyText,
            recipientPublicKeysArmored: matchedPubKeys,
            senderPrivateKeyArmored: senderKey?.privateKeyArmored,
            senderPassphrase: pgpPassphrase || undefined,
          });
        }
      } catch (err: unknown) {
        setValidationError(err instanceof Error ? err.message : 'OpenPGP encryption failed.');
        setSendingBusy(false);
        return;
      } finally {
        setSendingBusy(false);
      }
    }

    localStorage.removeItem(DRAFT_STORAGE_KEY);
    onDiscardDraft?.(draftSessionIdRef.current);
    const escapedHtml = finalPlain
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br/>');

    const outHtml = isEncrypted
      ? `<div style="font-family: monospace; line-height: 1.6;">${escapedHtml}</div>`
      : bodyRichHtml && bodyRichHtml.trim() && bodyRichHtml !== '<p></p>'
      ? `<div style="font-family: sans-serif; line-height: 1.6;">${bodyRichHtml}</div>`
      : `<div style="font-family: sans-serif; line-height: 1.6;">${escapedHtml}</div>`;

    onSend({
      accountId: currentAccount.id,
      to: recipients,
      subject: subject || '(No Subject)',
      bodyHtml: outHtml,
      bodyPlainOverride: finalPlain,
      attachments,
      encryptE2ee: encryptE2ee || isEncrypted,
    });
    onClose();
  };

  const handleConfirmSchedule = () => {
    if (!toInput.trim()) {
      setValidationError('Please enter a recipient before scheduling.');
      return;
    }
    if (!scheduleDateTime) {
      setValidationError('Select a date and time to send later.');
      return;
    }
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    onDiscardDraft?.(draftSessionIdRef.current);
    onScheduleSend({
      accountId: currentAccount.id,
      to: toInput.split(',').map((s) => s.trim()).filter(Boolean),
      subject: subject || '(No Subject)',
      bodyHtml: `<div style="font-family: sans-serif; line-height: 1.6;">${bodyText.replace(/\n/g, '<br/>')}</div>`,
      sendAt: new Date(scheduleDateTime).toISOString(),
    });
    onClose();
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-slate-100">
              {initialReplyTo ? 'Reply to Message' : 'New Message'}
            </span>
            <span className="text-[10px] font-mono text-slate-500">
              Draft: {draftSavedTime}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Inline Validation Error */}
        {validationError && (
          <div className="px-4 py-2 bg-red-950/80 border-b border-red-800/60 text-xs text-red-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{validationError}</span>
          </div>
        )}

        {/* Guardrail Warning Banner */}
        {showGuardrailWarning && (
          <div className="p-3 bg-amber-950/80 border-b border-amber-700/60 text-xs text-amber-200 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{showGuardrailWarning}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setShowGuardrailWarning(null)}
                className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 hover:text-white text-[11px]"
              >
                Edit
              </button>
              <button
                onClick={executeSend}
                className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-medium text-[11px]"
              >
                Send Anyway
              </button>
            </div>
          </div>
        )}

        {/* Form Body */}
        <div className="p-4 space-y-3 flex-1 overflow-y-auto select-text">
          {/* From Account & Snippets / Alias */}
          <div className="flex items-center justify-between flex-wrap gap-2 text-xs pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-mono">From:</span>
              <select
                value={selectedAccountId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedAccountId(nextId);
                }}
                className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 outline-none focus:border-indigo-500 font-mono text-xs"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.email})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-3">
              {/* Quick Snippets Picker */}
              <div className="relative">
                <button
                  onClick={() => {
                    setShowSnippetsPicker(!showSnippetsPicker);
                    setShowAliasPicker(false);
                  }}
                  className="flex items-center gap-1 text-[11px] text-amber-300 hover:text-amber-200 font-mono"
                >
                  <FileText className="w-3 h-3" />
                  <span>Snippets</span>
                </button>
                {showSnippetsPicker && (
                  <div className="absolute right-0 top-full mt-1 w-64 bg-slate-950 border border-slate-700 rounded-lg p-1.5 shadow-xl z-20 text-xs max-h-52 overflow-y-auto">
                    {snippets.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => handleInsertSnippet(s)}
                        className="w-full text-left p-1.5 rounded hover:bg-slate-800 text-slate-200 flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{s.name}</span>
                        <span className="font-mono text-[10px] text-indigo-400">{s.shortcut}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Alias Shield */}
              <div className="relative">
                <button
                  onClick={() => {
                    setShowAliasPicker(!showAliasPicker);
                    setShowSnippetsPicker(false);
                  }}
                  className="flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300 font-mono"
                >
                  <span>+ Alias</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
                {showAliasPicker && (
                  <div className="absolute right-0 top-full mt-1 w-48 bg-slate-950 border border-slate-700 rounded-lg p-1.5 shadow-xl z-20 text-xs">
                    <button onClick={() => handleAddAlias('newsletter')} className="w-full text-left p-1 rounded hover:bg-slate-800 text-slate-300">
                      +newsletter
                    </button>
                    <button onClick={() => handleAddAlias('orders')} className="w-full text-left p-1 rounded hover:bg-slate-800 text-slate-300">
                      +orders
                    </button>
                    <button onClick={() => handleAddAlias('temp')} className="w-full text-left p-1 rounded hover:bg-slate-800 text-slate-300">
                      +temp
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* To */}
          <div className="flex items-center gap-2 text-xs border-b border-slate-800 pb-2">
            <span className="text-slate-500 font-mono w-10">To:</span>
            <input
              type="text"
              placeholder="recipient@example.com (comma separated)"
              value={toInput}
              onChange={(e) => setToInput(e.target.value)}
              className="flex-1 bg-transparent border-none text-slate-200 placeholder-slate-500 outline-none font-mono text-xs"
            />
          </div>

          {/* Subject */}
          <div className="flex items-center gap-2 text-xs border-b border-slate-800 pb-2">
            <span className="text-slate-500 font-mono w-10">Subj:</span>
            <input
              type="text"
              placeholder="Subject line..."
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="flex-1 bg-transparent border-none text-slate-200 placeholder-slate-500 outline-none font-medium text-xs"
            />
          </div>

          {/* AI Compose & Tone Rewriter Bar (AI Feature #3) */}
          <div className="p-2.5 rounded-lg bg-indigo-950/30 border border-indigo-500/30 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAiDraftFromPrompt()}
                placeholder="Ask AI to draft email (e.g. 'Polite follow-up on Q4 budget')..."
                className="flex-1 min-w-[180px] bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-indigo-500"
              />
              <button
                onClick={handleToggleDictation}
                type="button"
                className={`px-2 py-1 rounded border text-[11px] font-medium flex items-center gap-1 transition-colors ${
                  isDictating
                    ? 'bg-red-600/20 border-red-500/60 text-red-200 animate-pulse'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
                title={isDictating ? 'Stop voice dictation' : 'Start voice dictation (Web Speech API)'}
              >
                {isDictating ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{isDictating ? 'Listening' : 'Dictate'}</span>
              </button>
              <button
                onClick={handleAiDraftFromPrompt}
                disabled={aiLoading || !aiPrompt.trim()}
                className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1"
              >
                {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                <span>Draft</span>
              </button>
            </div>
            {voiceNotice && (
              <div className="text-[11px] text-amber-300 bg-amber-950/30 border border-amber-700/40 rounded px-2 py-1">
                {voiceNotice}
              </div>
            )}
            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
              <span className="text-slate-400">Rewrite tone:</span>
              {(['professional', 'friendly', 'concise', 'executive'] as const).map((t) => (
                <button
                  key={t}
                  disabled={aiLoading}
                  onClick={() => handleAiRewriteTone(t)}
                  className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-indigo-200 capitalize disabled:opacity-50"
                >
                  {t}
                </button>
              ))}
              <button
                disabled={aiLoading}
                onClick={handlePolishSubject}
                className="px-2 py-0.5 rounded bg-sky-950/70 hover:bg-sky-900/70 border border-sky-700/50 text-sky-200 disabled:opacity-50 inline-flex items-center gap-1"
              >
                <Wand2 className="w-3 h-3" />
                <span>AI Subjects</span>
              </button>
              <button
                disabled={aiLoading}
                onClick={handleToneCoach}
                className="px-2 py-0.5 rounded bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-700/50 text-emerald-200 disabled:opacity-50 inline-flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                <span>Clarity Coach</span>
              </button>
              <button
                disabled={aiLoading}
                onClick={handleVoiceNotesToEmail}
                className="px-2 py-0.5 rounded bg-fuchsia-950/70 hover:bg-fuchsia-900/70 border border-fuchsia-700/50 text-fuchsia-200 disabled:opacity-50 inline-flex items-center gap-1"
                title="Convert dictated speech or shorthand notes into a polished email"
              >
                <Mic className="w-3 h-3" />
                <span>Notes → Email</span>
              </button>
            </div>
            {subjectSuggestions && (
              <div className="p-2.5 rounded-lg bg-slate-950 border border-sky-500/30 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between text-sky-300 font-semibold">
                  <span>Suggested Subject Lines (click to apply)</span>
                  <span className="font-mono text-[10px]">Clarity: {subjectSuggestions.clarityScore}/100</span>
                </div>
                <div className="flex flex-col gap-1">
                  {subjectSuggestions.suggestions.map((s, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                        setSubject(s);
                        setSubjectSuggestions(null);
                      }}
                      className="text-left px-2 py-1 rounded bg-slate-900 hover:bg-sky-950 border border-slate-800 text-slate-200"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <div className="text-[10px] text-slate-400">{subjectSuggestions.tip}</div>
              </div>
            )}
            {toneCoachResult && (
              <div className="p-2.5 rounded-lg bg-slate-950 border border-emerald-500/30 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-300">
                    Clarity Coach · Tone: {toneCoachResult.detectedTone}
                  </span>
                  <span className="font-mono text-[10px] text-emerald-200">
                    Score: {toneCoachResult.clarityScore}/100
                  </span>
                </div>
                {toneCoachResult.improvements.length > 0 && (
                  <ul className="list-disc list-inside text-slate-300 space-y-0.5">
                    {toneCoachResult.improvements.map((tip, idx) => <li key={idx}>{tip}</li>)}
                  </ul>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => {
                      setBodyText(toneCoachResult.improvedDraft);
                      setToneCoachResult(null);
                    }}
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                  >
                    Apply Improved Draft
                  </button>
                  <button
                    onClick={() => setToneCoachResult(null)}
                    className="px-2 py-1 rounded text-slate-400 hover:text-slate-200"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
            {aiError && <div className="text-[11px] text-red-300">{aiError}</div>}
          </div>

          {/* Real TipTap WYSIWYG Rich-Text Editor */}
          <RichTextComposeEditor
            value={bodyText}
            onChange={(plain, html) => {
              setBodyText(plain);
              setBodyRichHtml(html);
            }}
          />

          {/* Attachments Tray */}
          {attachments.length > 0 && (
            <div className="space-y-1 pt-1">
              <span className="text-[11px] font-mono text-slate-400">Attached Files:</span>
              <div className="flex flex-wrap gap-2">
                {attachments.map((att, idx) => (
                  <div key={idx} className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 text-xs text-slate-200 border border-slate-700">
                    <Paperclip className="w-3 h-3 text-indigo-400" />
                    <span>{att.name}</span>
                    <span className="text-[10px] text-slate-500 font-mono">({formatBytesCompact(att.size)})</span>
                    <button onClick={() => handleRemoveAttachment(idx)} className="ml-1 text-slate-400 hover:text-red-400">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* OpenPGP Encryption & Signing Options */}
          {pgpMode !== 'off' && (
            <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-700/50 space-y-2 text-xs">
              <div className="flex items-center justify-between text-emerald-300 font-semibold">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    {pgpMode === 'encrypt_sign'
                      ? 'OpenPGP Encrypt + Sign (openpgp.js AES-256)'
                      : 'OpenPGP Clearsign (Integrity Signature)'}
                  </span>
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  Private keys in keyring: {pgpKeys.filter((k) => k.privateKeyArmored).length}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="password"
                  value={pgpPassphrase}
                  onChange={(e) => setPgpPassphrase(e.target.value)}
                  placeholder="Signing key passphrase (optional)"
                  className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-[11px] font-mono text-slate-100 outline-none"
                />
                {pgpMode === 'encrypt_sign' && (
                  <input
                    type="text"
                    value={recipientArmoredKey}
                    onChange={(e) => setRecipientArmoredKey(e.target.value)}
                    placeholder="Paste recipient .asc public key (if not in Keyring)"
                    className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-[11px] font-mono text-slate-100 outline-none"
                  />
                )}
              </div>
            </div>
          )}

          {/* Send Later Picker */}
          {showSchedulePicker && (
            <div className="p-3 rounded-lg bg-slate-950 border border-amber-500/40 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-xs text-amber-200">
                <CalendarClock className="w-4 h-4 text-amber-400" />
                <span>Schedule send time:</span>
                <input
                  type="datetime-local"
                  value={scheduleDateTime}
                  onChange={(e) => setScheduleDateTime(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 outline-none"
                />
              </div>
              <button
                onClick={handleConfirmSchedule}
                className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
              >
                Confirm Schedule
              </button>
            </div>
          )}
        </div>

        {/* Footer Toolbar */}
        <div className="h-14 px-4 border-t border-slate-800 bg-slate-950 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <input
              ref={attachFileRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleLocalFileAttach(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => attachFileRef.current?.click()}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800 transition-colors"
            >
              <Paperclip className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden sm:inline">Attach File</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextMode =
                  pgpMode === 'off' ? 'encrypt_sign' : pgpMode === 'encrypt_sign' ? 'clearsign' : 'off';
                setPgpMode(nextMode);
                setEncryptE2ee(nextMode !== 'off');
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-mono border transition-colors ${
                pgpMode !== 'off'
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-700/60'
                  : 'bg-slate-900 text-slate-400 hover:text-slate-200 border-slate-800'
              }`}
              title="Cycle OpenPGP mode: Off -> Encrypt+Sign -> Clearsign"
            >
              <Lock className="w-3 h-3" />
              <span>
                {pgpMode === 'encrypt_sign'
                  ? 'PGP: Encrypt+Sign'
                  : pgpMode === 'clearsign'
                  ? 'PGP: Clearsign'
                  : 'PGP: Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowSchedulePicker(!showSchedulePicker)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs border transition-colors ${
                showSchedulePicker
                  ? 'bg-amber-950/60 text-amber-300 border-amber-600/50'
                  : 'bg-slate-900 text-slate-400 hover:text-slate-200 border-slate-800'
              }`}
              title="Send Later (Schedule)"
            >
              <Clock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Send Later</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onSaveDraft && (
              <button
                onClick={() => {
                  onSaveDraft({
                    accountId: currentAccount.id,
                    to: toInput.split(',').map((s) => s.trim()).filter(Boolean),
                    subject: subject || '(No Subject)',
                    bodyPlain: bodyText,
                  });
                  localStorage.removeItem(DRAFT_STORAGE_KEY);
                  onDiscardDraft?.(draftSessionIdRef.current);
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
                title="Save to Drafts folder"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Save Draft</span>
              </button>
            )}
            <button
              onClick={() => {
                localStorage.removeItem(DRAFT_STORAGE_KEY);
                onDiscardDraft?.(draftSessionIdRef.current);
                onClose();
              }}
              className="px-3 py-1.5 rounded text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              Discard
            </button>
            <button
              onClick={handleAttemptSend}
              disabled={sendingBusy}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white shadow-md shadow-indigo-600/30 transition-all active:scale-95"
            >
              {sendingBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>{sendingBusy ? 'Encrypting...' : 'Send'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
