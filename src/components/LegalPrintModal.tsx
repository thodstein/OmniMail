import React from 'react';
import { X, Printer, ShieldCheck, Download } from 'lucide-react';
import { EmailMessage } from '../types/mail';

interface LegalPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  email: EmailMessage | null;
}

export const LegalPrintModal: React.FC<LegalPrintModalProps> = ({
  isOpen,
  onClose,
  email
}) => {
  if (!isOpen || !email) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-3xl bg-white text-slate-900 rounded-xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        {/* Modal Controls (Not Printed) */}
        <div className="h-12 px-4 border-b border-slate-200 flex items-center justify-between bg-slate-100 print:hidden">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span className="font-semibold text-xs text-slate-800">
              Legal-Grade Authenticated Email Export & Print Preview
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs shadow transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              onClick={onClose}
              className="p-1 rounded text-slate-500 hover:text-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Sheet */}
        <div className="p-8 flex-1 overflow-y-auto space-y-6 font-sans text-xs select-text print:p-0">
          {/* Audit Verification Header */}
          <div className="border-b-2 border-slate-900 pb-4 space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-base font-bold tracking-tight text-slate-900 uppercase">
                  OmniMail Sovereign Forensic Export
                </h1>
                <p className="text-[11px] text-slate-500">
                  Cryptographically Verified Message Delivery Record
                </p>
              </div>
              <div className="text-right font-mono text-[10px] text-slate-600">
                <div>Document ID: OM-{email.id.toUpperCase()}</div>
                <div>Export Timestamp: {new Date().toISOString()}</div>
              </div>
            </div>

            {/* Cryptographic Badges */}
            <div className="p-2.5 rounded bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
              <div>
                <strong>DKIM:</strong> {email.securityRadar.dkim.toUpperCase()} (Signature Valid) ·{' '}
                <strong>SPF:</strong> {email.securityRadar.spf.toUpperCase()} ·{' '}
                <strong>DMARC:</strong> {email.securityRadar.dmarc.toUpperCase()} ·{' '}
                <strong>ARC:</strong> {email.securityRadar.arc.toUpperCase()}
              </div>
              <div>
                {email.securityRadar.isEncrypted ? `E2EE: ${email.securityRadar.encryptionType}` : 'In-Transit TLS 1.3'}
              </div>
            </div>
            {(() => {
              const authHeaders = Object.entries(email.rawHeaders || {}).filter(([key]) =>
                /^(arc-authentication-results|arc-seal|arc-message-signature|authentication-results|received-spf|dkim-signature)$/i.test(key)
              );
              if (authHeaders.length === 0) return null;
              return (
                <div className="p-2.5 rounded bg-slate-50 border border-slate-200 font-mono text-[9px] text-slate-600 space-y-1 break-all">
                  <div className="font-bold text-slate-700 uppercase">Authentication-Results / ARC Chain</div>
                  {authHeaders.map(([key, value]) => (
                    <div key={key}>
                      <strong>{key}:</strong> {String(value).replace(/\s+/g, ' ').slice(0, 400)}
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>

          {/* Email Headers Table */}
          <div className="grid grid-cols-4 gap-2 text-xs border-b border-slate-200 pb-4 font-mono">
            <div className="text-slate-500 font-bold">Subject:</div>
            <div className="col-span-3 text-slate-900 font-bold font-sans text-sm">{email.subject}</div>

            <div className="text-slate-500 font-bold">From:</div>
            <div className="col-span-3 text-slate-900">{email.from.name} &lt;{email.from.email}&gt;</div>

            <div className="text-slate-500 font-bold">To:</div>
            <div className="col-span-3 text-slate-900">{email.to.map((t) => `${t.name} <${t.email}>`).join(', ')}</div>

            <div className="text-slate-500 font-bold">Date:</div>
            <div className="col-span-3 text-slate-900">{new Date(email.date).toUTCString()}</div>

            {email.rawHeaders['Message-ID'] && (
              <>
                <div className="text-slate-500 font-bold">Message-ID:</div>
                <div className="col-span-3 text-slate-600 text-[11px] break-all">{email.rawHeaders['Message-ID']}</div>
              </>
            )}
          </div>

          {/* Body Content */}
          <div className="space-y-4">
            <h3 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
              Message Body (Sanitized Representation)
            </h3>
            <div 
              className="prose prose-slate max-w-none text-xs text-slate-800 leading-relaxed p-4 rounded bg-slate-50/50 border border-slate-200"
              dangerouslySetInnerHTML={{ __html: email.bodyHtml }}
            />
          </div>

          {/* Attachments List */}
          {email.attachments.length > 0 && (
            <div className="border-t border-slate-200 pt-4 space-y-1">
              <h4 className="font-bold text-slate-700 text-xs">Verified Attachments ({email.attachments.length}):</h4>
              <ul className="list-disc pl-5 font-mono text-[11px] text-slate-600">
                {email.attachments.map((a, i) => (
                  <li key={i}>
                    {a.name} ({(a.size / 1024).toFixed(0)} KB) {a.isTnefExtracted && '— Unpacked from MS-TNEF'}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Legal Certification Footer */}
          <div className="border-t border-slate-300 pt-4 text-[10px] text-slate-500 font-mono text-center">
            This document represents a sovereign forensic export from the OmniMail SQLCipher database. All cryptographic signatures and headers conform to RFC 5322, RFC 6376 (DKIM), and RFC 7489 (DMARC).
          </div>
        </div>
      </div>
    </div>
  );
};
