import React, { useState } from 'react';
import { Paperclip, FileText, Download, FileSpreadsheet, FileArchive, Search, AlertTriangle } from 'lucide-react';
import { EmailMessage } from '../types/mail';
import { triggerTextDownload } from '../logic/emlExporter';
import { scanAttachmentRisk } from '../logic/dnsAndTemplates';

interface AttachmentGalleryViewProps {
  emails: EmailMessage[];
  onOpenEmail: (email: EmailMessage) => void;
}

export const AttachmentGalleryView: React.FC<AttachmentGalleryViewProps> = ({
  emails,
  onOpenEmail
}) => {
  const [filterType, setFilterType] = useState<'all' | 'pdf' | 'office' | 'archive'>('all');
  const [search, setSearch] = useState('');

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

  const filtered = allAttachments.filter((att) => {
    if (search && !att.name.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    if (filterType === 'pdf') return att.name.toLowerCase().endsWith('.pdf');
    if (filterType === 'office') return att.name.match(/\.(docx?|xlsx?|pptx?)$/i);
    if (filterType === 'archive') return att.name.match(/\.(zip|tar|gz|dat|vsdx)$/i);
    return true;
  });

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

          <div className="flex items-center gap-1 text-xs">
            <button
              onClick={() => setFilterType('all')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                filterType === 'all' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All Files ({allAttachments.length})
            </button>
            <button
              onClick={() => setFilterType('pdf')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                filterType === 'pdf' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              PDFs
            </button>
            <button
              onClick={() => setFilterType('office')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                filterType === 'office' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Docs & Sheets
            </button>
            <button
              onClick={() => setFilterType('archive')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                filterType === 'archive' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Archives & TNEF
            </button>
          </div>
        </div>

        {/* Grid of Attachments */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((att, idx) => {
            const risk = scanAttachmentRisk(att.name);
            return (
            <div
              key={idx}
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

              <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                <button
                  onClick={() => onOpenEmail(att.parentEmail)}
                  className="text-[11px] text-indigo-400 hover:underline"
                >
                  View Originating Message →
                </button>

                <button
                  onClick={() =>
                    triggerTextDownload(
                      `${att.name}.txt`,
                      `OmniMail Attachment Manifest\nFile: ${att.name}\nSize: ${att.size} bytes\nFrom: ${att.parentEmail.from.email}\nSubject: ${att.parentEmail.subject}\n`,
                      'text/plain;charset=utf-8'
                    )
                  }
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
              </div>
            </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
