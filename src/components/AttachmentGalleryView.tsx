import React, { useState } from 'react';
import { Paperclip, FileText, Download, FileSpreadsheet, FileArchive, Search, AlertTriangle, ShieldCheck, Loader2 } from 'lucide-react';
import { EmailMessage } from '../types/mail';
import { triggerTextDownload } from '../logic/emlExporter';
import { scanAttachmentRisk } from '../logic/dnsAndTemplates';
import { computeAttachmentStats, exportAttachmentsRegistryCsv } from '../logic/vaultAndAudit';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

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
}

export const AttachmentGalleryView: React.FC<AttachmentGalleryViewProps> = ({
  emails,
  privacyMode = 'PiiRedactedCloud',
  onOpenEmail
}) => {
  const [filterType, setFilterType] = useState<'all' | 'pdf' | 'office' | 'archive' | 'risky'>('all');
  const [sortBy, setSortBy] = useState<'largest' | 'name' | 'newest'>('largest');
  const [search, setSearch] = useState('');
  const [audits, setAudits] = useState<Record<string, AttachmentAuditResult>>({});
  const [auditLoadingKey, setAuditLoadingKey] = useState<string | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Collect all attachments with email parent metadata
  const allAttachments: Array<{
    id: string;
    name: string;
    size: number;
    type: string;
    isTnefExtracted?: boolean;
    parentEmail: EmailMessage;
  }> = [];

  for (const email of emails) {
    for (const att of email.attachments) {
      allAttachments.push({
        ...att,
        parentEmail: email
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
      if (search && !att.name.toLowerCase().includes(search.toLowerCase())) {
        return false;
      }
      if (filterType === 'pdf') return att.name.toLowerCase().endsWith('.pdf');
      if (filterType === 'office') return att.name.match(/\.(docx?|xlsx?|pptx?)$/i);
      if (filterType === 'archive') return att.name.match(/\.(zip|tar|gz|dat|vsdx)$/i);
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
      setAuditError(err instanceof Error ? err.message : 'Attachment audit failed.');
    } finally {
      setAuditLoadingKey(null);
    }
  };

  const getFileIcon = (name: string) => {
    if (name.endsWith('.pdf')) return <FileText className="w-6 h-6 text-red-400" />;
    if (name.match(/\.(xlsx?|csv)$/i)) return <FileSpreadsheet className="w-6 h-6 text-emerald-400" />;
    if (name.match(/\.(zip|dat|vsdx)$/i)) return <FileArchive className="w-6 h-6 text-amber-400" />;
    return <FileText className="w-6 h-6 text-indigo-400" />;
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-950 p-6 overflow-y-auto select-none">
      <div className="max-w-4xl mx-auto w-full space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300">
              <Paperclip className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-100 tracking-tight">
                Attachment Vault & File Registry
              </h2>
              <p className="text-xs text-slate-400">
                Centralized catalog of all received files, documents, and TNEF unpacked attachments.
              </p>
            </div>
          </div>
          <button
            onClick={() =>
              triggerTextDownload(
                'omnimail_attachments_registry.csv',
                exportAttachmentsRegistryCsv(registryEntries),
                'text/csv;charset=utf-8'
              )
            }
            disabled={allAttachments.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>

        {/* Summary Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div className="text-slate-400 text-[10px] uppercase tracking-wider">Total Files</div>
            <div className="text-lg font-mono font-bold text-slate-100">{stats.totalCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div className="text-slate-400 text-[10px] uppercase tracking-wider">Total Size</div>
            <div className="text-lg font-mono font-bold text-sky-300">{stats.totalMb} MB</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div className="text-slate-400 text-[10px] uppercase tracking-wider">Risky Extensions</div>
            <div className={`text-lg font-mono font-bold ${stats.riskyCount > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>{stats.riskyCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div className="text-slate-400 text-[10px] uppercase tracking-wider">TNEF Unpacked</div>
            <div className="text-lg font-mono font-bold text-indigo-300">{stats.tnefCount}</div>
          </div>
        </div>

        {auditError && (
          <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-700/50 text-red-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{auditError}</span>
          </div>
        )}

        {/* Filters & Search */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search file name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex items-center gap-1 text-xs flex-wrap">
            <button
              onClick={() => setFilterType('all')}
              className={`px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                filterType === 'all' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All ({allAttachments.length})
            </button>
            <button
              onClick={() => setFilterType('pdf')}
              className={`px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                filterType === 'pdf' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              PDFs
            </button>
            <button
              onClick={() => setFilterType('office')}
              className={`px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                filterType === 'office' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Office
            </button>
            <button
              onClick={() => setFilterType('archive')}
              className={`px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                filterType === 'archive' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Archives
            </button>
            <button
              onClick={() => setFilterType('risky')}
              className={`px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                filterType === 'risky' ? 'bg-amber-600 text-white' : 'text-amber-300/80 hover:text-amber-200'
              }`}
            >
              Risky ({stats.riskyCount})
            </button>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'largest' | 'name' | 'newest')}
              className="ml-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-300 outline-none"
              aria-label="Sort attachments"
            >
              <option value="largest">Largest</option>
              <option value="newest">Newest</option>
              <option value="name">Name</option>
            </select>
          </div>
        </div>

        {/* Grid of Attachments */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((att, idx) => {
            const risk = scanAttachmentRisk(att.name);
            const attKey = `${att.parentEmail.id}:${att.id}:${idx}`;
            const audit = audits[attKey];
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
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                          risk.riskLevel === 'danger'
                            ? 'bg-red-950/80 text-red-300 border-red-700/60'
                            : 'bg-amber-950/80 text-amber-300 border-amber-700/50'
                        }`}
                        title={risk.reason}
                      >
                        <AlertTriangle className="w-2.5 h-2.5" />
                        {risk.riskLevel === 'danger' ? 'High Risk' : 'Caution'}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                    {(att.size / 1024).toFixed(0)} KB {att.isTnefExtracted && '· Unpacked from winmail.dat'}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate mt-1">
                    From: {att.parentEmail.from.name} ({att.parentEmail.subject})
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
                    <span>Risk: {audit.riskScore}/100</span>
                  </div>
                  {audit.findings.length > 0 && (
                    <ul className="list-disc list-inside space-y-0.5 text-slate-200">
                      {audit.findings.map((f, fi) => <li key={fi}>{f}</li>)}
                    </ul>
                  )}
                  <div className="text-slate-300"><strong>Action:</strong> {audit.recommendedAction}</div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80 flex-wrap">
                <button
                  onClick={() => onOpenEmail(att.parentEmail)}
                  className="text-[11px] text-indigo-400 hover:underline"
                >
                  View Message →
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleAuditAttachment(attKey, att)}
                    disabled={auditLoadingKey === attKey}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/35 text-indigo-200 text-[11px] font-medium disabled:opacity-50"
                  >
                    {auditLoadingKey === attKey ? <Loader2 className="w-3 h-3 animate-spin" /> : <ShieldCheck className="w-3 h-3" />}
                    <span>AI Audit</span>
                  </button>
                  <button
                    onClick={() =>
                      triggerTextDownload(
                        `${att.name}.txt`,
                        `OmniMail Attachment Manifest\nFile: ${att.name}\nSize: ${att.size} bytes\nFrom: ${att.parentEmail.from.email}\nSubject: ${att.parentEmail.subject}\n`,
                        'text/plain;charset=utf-8'
                      )
                    }
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                </div>
              </div>
            </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
