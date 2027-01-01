import React, { useState, useEffect } from 'react';
import {
  X,
  Star,
  Building,
  Phone,
  Calendar,
  MessageSquare,
  StickyNote,
  Sparkles,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { Contact, EmailMessage } from '../types/mail';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

interface ContactInsights {
  relationshipSummary: string;
  communicationTone: 'formal' | 'collaborative' | 'urgent' | 'casual';
  openLoops: string[];
  suggestedNextStep: string;
}

interface ContactCategoryResult {
  suggestedGroup: string;
  recommendVip: boolean;
  confidence: number;
  dossierNote: string;
  reason: string;
}

interface ContactCardModalProps {
  contact: Contact | null;
  isOpen: boolean;
  privacyMode: PrivacyGateMode;
  onClose: () => void;
  onToggleVip: (contactId: string) => void;
  onSaveNotes: (contactId: string, notes: string) => void;
  emailsWithContact: EmailMessage[];
  onOpenEmail: (email: EmailMessage) => void;
}

export const ContactCardModal: React.FC<ContactCardModalProps> = ({
  contact,
  isOpen,
  privacyMode,
  onClose,
  onToggleVip,
  onSaveNotes,
  emailsWithContact,
  onOpenEmail,
}) => {
  const [notes, setNotes] = useState(contact?.notes || '');
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [insights, setInsights] = useState<ContactInsights | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);
  const [categoryResult, setCategoryResult] = useState<ContactCategoryResult | null>(null);
  const [categoryLoading, setCategoryLoading] = useState(false);

  useEffect(() => {
    setNotes(contact?.notes || '');
    setIsEditingNotes(false);
    setInsights(null);
    setInsightsError(null);
    setCategoryResult(null);
  }, [contact?.id, contact?.notes]);

  if (!isOpen || !contact) return null;

  const handleSave = () => {
    onSaveNotes(contact.id, notes);
    setIsEditingNotes(false);
  };

  const handleAnalyzeRelationship = async () => {
    if (emailsWithContact.length === 0) {
      setInsightsError('No email history available for this contact.');
      return;
    }
    setInsightsLoading(true);
    setInsightsError(null);
    try {
      const history = emailsWithContact
        .slice(0, 8)
        .map((m) => `Date: ${m.date}\nSubject: ${m.subject}\nBody: ${m.bodyPlain.slice(0, 450)}`)
        .join('\n\n---\n\n');
      const res = await runAiTask<ContactInsights>(
        'contact_insights',
        { sender: `${contact.name} <${contact.email}>`, text: history },
        privacyMode
      );
      if (res.data) setInsights(res.data);
    } catch (err: unknown) {
      setInsightsError(err instanceof Error ? err.message : 'Relationship analysis failed.');
    } finally {
      setInsightsLoading(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm select-none">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="p-5 border-b border-slate-800 bg-slate-950 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-indigo-600 to-sky-500 flex items-center justify-center text-lg font-bold text-white shadow-md">
              {contact.name.slice(0, 1)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-100">{contact.name}</h3>
                <button
                  onClick={() => onToggleVip(contact.id)}
                  className={`p-1 rounded transition-colors ${
                    contact.vip ? 'text-amber-400' : 'text-slate-500 hover:text-amber-400'
                  }`}
                  title={contact.vip ? 'VIP Contact (Bypasses Quiet Hours)' : 'Mark as VIP'}
                >
                  <Star className={`w-4 h-4 ${contact.vip ? 'fill-amber-400' : ''}`} />
                </button>
              </div>
              <div className="text-xs text-slate-400 font-mono">{contact.email}</div>
            </div>
          </div>

          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Details Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs select-text">
          <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-slate-950 border border-slate-800">
            {contact.organization && (
              <div className="flex items-center gap-2 text-slate-300">
                <Building className="w-4 h-4 text-indigo-400" />
                <span>{contact.organization}</span>
              </div>
            )}
            {contact.phone && (
              <div className="flex items-center gap-2 text-slate-300">
                <Phone className="w-4 h-4 text-emerald-400" />
                <span>{contact.phone}</span>
              </div>
            )}
            <div className="flex items-center gap-2 text-slate-300">
              <Calendar className="w-4 h-4 text-sky-400" />
              <span>First seen: {contact.firstSeen}</span>
            </div>
            <div className="flex items-center gap-2 text-slate-300">
              <MessageSquare className="w-4 h-4 text-purple-400" />
              <span>{contact.totalEmails} messages exchanged</span>
            </div>
          </div>

          {/* AI Relationship Intelligence (#13) */}
          <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/30 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-semibold text-indigo-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                <span>AI Relationship Dossier</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={async () => {
                    setCategoryLoading(true);
                    setInsightsError(null);
                    try {
                      const history = emailsWithContact
                        .slice(0, 6)
                        .map((m) => `${m.subject}: ${m.bodyPlain.slice(0, 220)}`)
                        .join('\n---\n');
                      const res = await runAiTask<ContactCategoryResult>(
                        'categorize_contact',
                        {
                          sender: `${contact.name} <${contact.email}>`,
                          organization: contact.organization || 'unknown',
                          text: history || `Contact name: ${contact.name}, email: ${contact.email}`,
                        },
                        privacyMode
                      );
                      if (res.data) setCategoryResult(res.data);
                    } catch (err: unknown) {
                      setInsightsError(err instanceof Error ? err.message : 'Contact classification failed.');
                    } finally {
                      setCategoryLoading(false);
                    }
                  }}
                  disabled={categoryLoading}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 disabled:opacity-50 text-emerald-200 text-[11px] font-semibold"
                >
                  {categoryLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Star className="w-3 h-3" />}
                  <span>AI Auto-Tag</span>
                </button>
                <button
                  onClick={handleAnalyzeRelationship}
                  disabled={insightsLoading}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-semibold"
                >
                  {insightsLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  <span>{insights ? 'Refresh' : 'Analyze History'}</span>
                </button>
              </div>
            </div>

            {categoryResult && (
              <div className="p-2.5 rounded-lg bg-slate-950 border border-emerald-700/40 space-y-1.5 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/50 font-mono text-[10px]">
                      {categoryResult.suggestedGroup}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {categoryResult.confidence}% conf
                    </span>
                    {categoryResult.recommendVip && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700/50">
                        VIP Recommended
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {categoryResult.recommendVip && !contact.vip && (
                      <button
                        onClick={() => onToggleVip(contact.id)}
                        className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-semibold"
                      >
                        Mark VIP
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setNotes(categoryResult.dossierNote);
                        onSaveNotes(contact.id, categoryResult.dossierNote);
                      }}
                      className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold"
                    >
                      Save Note
                    </button>
                  </div>
                </div>
                <div className="text-slate-300">{categoryResult.reason}</div>
                <div className="text-slate-400 font-mono text-[10px]">{categoryResult.dossierNote}</div>
              </div>
            )}

            {insightsError && (
              <div className="p-2 rounded bg-red-500/10 border border-red-500/30 text-red-200 flex items-start gap-1.5 text-[11px]">
                <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                <span>{insightsError}</span>
              </div>
            )}

            {insights && (
              <div className="space-y-2 text-[11px] text-slate-200">
                <div className="flex items-center gap-2">
                  <span className="uppercase font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-indigo-300 text-[10px]">
                    Tone: {insights.communicationTone}
                  </span>
                </div>
                <p className="leading-relaxed">{insights.relationshipSummary}</p>
                {insights.openLoops.length > 0 && (
                  <div>
                    <div className="text-[10px] uppercase text-amber-300 font-semibold mb-0.5">Open Loops</div>
                    <ul className="list-disc list-inside space-y-0.5 text-amber-200">
                      {insights.openLoops.map((l, i) => <li key={i}>{l}</li>)}
                    </ul>
                  </div>
                )}
                <div className="p-2 rounded bg-slate-950 border border-slate-800 text-slate-300">
                  <strong className="text-emerald-300">Next Step:</strong> {insights.suggestedNextStep}
                </div>
              </div>
            )}
          </div>

          {/* Private Contact Notes */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5" />
                <span>Private Sovereign Dossier</span>
              </span>
              {!isEditingNotes && (
                <button onClick={() => setIsEditingNotes(true)} className="text-amber-400 hover:underline text-[11px]">
                  Edit Dossier
                </button>
              )}
            </div>

            {isEditingNotes ? (
              <div className="space-y-2">
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  className="w-full bg-slate-950 border border-amber-600/50 rounded p-2 text-slate-200 outline-none text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setIsEditingNotes(false)} className="px-2 py-1 rounded text-slate-400 hover:text-white">
                    Cancel
                  </button>
                  <button onClick={handleSave} className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-medium">
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <p className="p-3 rounded bg-slate-950 border border-slate-800 text-slate-300 leading-relaxed">
                {notes || 'No private notes recorded for this contact.'}
              </p>
            )}
          </div>

          {/* Recent Interaction History */}
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <h4 className="font-semibold text-slate-200">Recent Thread History</h4>
            {emailsWithContact.length === 0 ? (
              <p className="text-slate-500 text-xs">No active threads in current view.</p>
            ) : (
              <div className="space-y-1.5">
                {emailsWithContact.map((msg) => (
                  <button
                    key={msg.id}
                    onClick={() => {
                      onClose();
                      onOpenEmail(msg);
                    }}
                    className="w-full text-left p-2.5 rounded bg-slate-950 hover:bg-slate-800/80 border border-slate-800 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-200 truncate">{msg.subject}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {new Date(msg.date).toLocaleDateString([], { day: 'numeric', month: 'short' })}
                      </div>
                    </div>
                    <span className="text-[11px] text-indigo-400 shrink-0">Open →</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
