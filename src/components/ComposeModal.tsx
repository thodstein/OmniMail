import React, { useState, useEffect } from 'react';
import { 
  X, 
  Send, 
  Paperclip, 
  Lock, 
  Sparkles, 
  AlertTriangle, 
  ShieldAlert, 
  Plus, 
  Clock, 
  ChevronDown,
  Trash2,
  Check
} from 'lucide-react';
import { Account, EmailMessage } from '../types/mail';
import { checkForgottenAttachments, checkSecretLeaks, checkExternalDomainWarning } from '../logic/preSendGuardrails';

interface ComposeModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  activeAccount: Account;
  initialReplyTo?: EmailMessage | null;
  onSend: (message: {
    accountId: string;
    to: string[];
    subject: string;
    bodyHtml: string;
    attachments: Array<{ name: string; size: number; type: string }>;
    encryptE2ee: boolean;
  }) => void;
}

export const ComposeModal: React.FC<ComposeModalProps> = ({
  isOpen,
  onClose,
  accounts,
  activeAccount,
  initialReplyTo,
  onSend
}) => {
  const [selectedAccountId, setSelectedAccountId] = useState(activeAccount.id);
  const [toInput, setToInput] = useState('');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [attachments, setAttachments] = useState<Array<{ name: string; size: number; type: string }>>([]);
  const [encryptE2ee, setEncryptE2ee] = useState(false);
  const [draftSavedTime, setDraftSavedTime] = useState<string>('Just now');
  const [showGuardrailWarning, setShowGuardrailWarning] = useState<string | null>(null);
  const [showAliasPicker, setShowAliasPicker] = useState(false);

  // Initialize reply fields if present
  useEffect(() => {
    if (initialReplyTo) {
      setToInput(initialReplyTo.from.email);
      setSubject(initialReplyTo.subject.startsWith('Re:') ? initialReplyTo.subject : `Re: ${initialReplyTo.subject}`);
      setBodyText(`\n\n--- On ${new Date(initialReplyTo.date).toLocaleDateString()}, ${initialReplyTo.from.name} wrote:\n> ${initialReplyTo.bodyPlain.slice(0, 200)}...`);
    } else {
      setToInput('');
      setSubject('');
      setBodyText('');
      setAttachments([]);
    }
    setShowGuardrailWarning(null);
  }, [initialReplyTo, isOpen]);

  // Draft auto-save simulation every 5 seconds
  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => {
      setDraftSavedTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }, 5000);
    return () => clearInterval(interval);
  }, [isOpen, bodyText, subject]);

  if (!isOpen) return null;

  const currentAccount = accounts.find((a) => a.id === selectedAccountId) || activeAccount;

  const handleAddAlias = (suffix: string) => {
    const parts = currentAccount.email.split('@');
    if (parts.length === 2) {
      const alias = `${parts[0]}+${suffix}@${parts[1]}`;
      alert(`Suffix alias generated: ${alias}`);
    }
    setShowAliasPicker(false);
  };

  const handleAddDemoAttachment = () => {
    setAttachments((prev) => [
      ...prev,
      {
        name: `Project_Report_${Date.now().toString().slice(-4)}.pdf`,
        size: 245000,
        type: 'application/pdf'
      }
    ]);
  };

  const handleRemoveAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAttemptSend = () => {
    if (!toInput.trim()) {
      alert('Please enter at least one recipient email address.');
      return;
    }

    // 1. Guardrail Check: Forgotten Attachments
    const attachmentCheck = checkForgottenAttachments(bodyText, attachments.length);
    if (attachmentCheck.hasForgottenAttachment) {
      setShowGuardrailWarning(
        `Pre-Send Guardrail: You mentioned "${attachmentCheck.triggerPhrase}" in the email body, but no files are attached. Attach a file or click Send Anyway.`
      );
      return;
    }

    // 2. Guardrail Check: Secret & Credential Leaks
    const secretCheck = checkSecretLeaks(bodyText);
    if (secretCheck.hasSecretLeak) {
      setShowGuardrailWarning(
        `Security Alert: Leaked credential detected (${secretCheck.leakType}: "${secretCheck.matchedSnippet}"). Review before sending!`
      );
      return;
    }

    // 3. Guardrail Check: Corporate domain to external addresses
    const recipients = toInput.split(',').map((e) => e.trim());
    const domainCheck = checkExternalDomainWarning(currentAccount.email, recipients);
    if (domainCheck.hasExternalRecipients && !showGuardrailWarning) {
      setShowGuardrailWarning(
        `Compliance Notice: You are sending an email from corporate account (${currentAccount.email}) to external address (${domainCheck.externalList.join(', ')}). Proceed?`
      );
      return;
    }

    // If passed guardrails or user confirmed
    executeSend();
  };

  const executeSend = () => {
    onSend({
      accountId: currentAccount.id,
      to: toInput.split(',').map((s) => s.trim()),
      subject: subject || '(No Subject)',
      bodyHtml: `<div style="font-family: sans-serif; line-height: 1.6;">${bodyText.replace(/\n/g, '<br/>')}</div>`,
      attachments,
      encryptE2ee
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-slate-100">
              {initialReplyTo ? 'Reply to Message' : 'New Message'}
            </span>
            <span className="text-[10px] font-mono text-slate-500">
              Draft saved at {draftSavedTime}
            </span>
          </div>

          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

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
          {/* From Account & Suffix Alias Picker */}
          <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-mono">From:</span>
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 outline-none focus:border-indigo-500 font-mono text-xs"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.email})
                  </option>
                ))}
              </select>
            </div>

            <div className="relative">
              <button
                onClick={() => setShowAliasPicker(!showAliasPicker)}
                className="flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300 font-mono"
              >
                <span>+ Alias Shield</span>
                <ChevronDown className="w-3 h-3" />
              </button>

              {showAliasPicker && (
                <div className="absolute right-0 top-full mt-1 w-48 bg-slate-950 border border-slate-700 rounded-lg p-1.5 shadow-xl z-20 text-xs">
                  <div className="text-[10px] text-slate-500 font-mono p-1">Generate Suffix Alias:</div>
                  <button onClick={() => handleAddAlias('newsletter')} className="w-full text-left p-1 rounded hover:bg-slate-800 text-slate-300 text-xs">
                    +newsletter (News & Digests)
                  </button>
                  <button onClick={() => handleAddAlias('orders')} className="w-full text-left p-1 rounded hover:bg-slate-800 text-slate-300 text-xs">
                    +orders (Shopping & Invoices)
                  </button>
                  <button onClick={() => handleAddAlias('temp')} className="w-full text-left p-1 rounded hover:bg-slate-800 text-slate-300 text-xs">
                    +temp (Disposables)
                  </button>
                </div>
              )}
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

          {/* Message Text Area */}
          <textarea
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            placeholder="Write your email here. Try typing 'во вложении' or 'attached' without attaching a file to test Pre-Send Guardrails..."
            rows={10}
            className="w-full bg-slate-950/40 border border-slate-800 rounded-lg p-3 text-sm text-slate-200 outline-none focus:border-indigo-500 font-sans leading-relaxed resize-none"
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
                    <span className="text-[10px] text-slate-500 font-mono">({(att.size / 1024).toFixed(0)} KB)</span>
                    <button
                      onClick={() => handleRemoveAttachment(idx)}
                      className="ml-1 text-slate-400 hover:text-red-400"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Toolbar */}
        <div className="h-14 px-4 border-t border-slate-800 bg-slate-950 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {/* Attach button */}
            <button
              onClick={handleAddDemoAttachment}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800 transition-colors"
              title="Attach File"
            >
              <Paperclip className="w-3.5 h-3.5 text-slate-400" />
              <span>Attach</span>
            </button>

            {/* OpenPGP Encryption Toggle */}
            <button
              onClick={() => setEncryptE2ee(!encryptE2ee)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-mono border transition-colors ${
                encryptE2ee
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-700/60'
                  : 'bg-slate-900 text-slate-400 hover:text-slate-200 border-slate-800'
              }`}
              title="Toggle OpenPGP Autocrypt 1.1 end-to-end encryption"
            >
              <Lock className="w-3 h-3" />
              <span>{encryptE2ee ? 'PGP: Encrypted' : 'PGP: Off'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              Discard
            </button>
            <button
              onClick={handleAttemptSend}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30 transition-all active:scale-95"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Message</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
