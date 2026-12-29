import React, { useState } from 'react';
import { X, Star, Mail, Building, Phone, Calendar, Paperclip, MessageSquare, StickyNote } from 'lucide-react';
import { Contact, EmailMessage } from '../types/mail';

interface ContactCardModalProps {
  contact: Contact | null;
  isOpen: boolean;
  onClose: () => void;
  onToggleVip: (contactId: string) => void;
  onSaveNotes: (contactId: string, notes: string) => void;
  emailsWithContact: EmailMessage[];
  onOpenEmail: (email: EmailMessage) => void;
}

export const ContactCardModal: React.FC<ContactCardModalProps> = ({
  contact,
  isOpen,
  onClose,
  onToggleVip,
  onSaveNotes,
  emailsWithContact,
  onOpenEmail
}) => {
  if (!isOpen || !contact) return null;

  const [notes, setNotes] = useState(contact.notes);
  const [isEditingNotes, setIsEditingNotes] = useState(false);

  const handleSave = () => {
    onSaveNotes(contact.id, notes);
    setIsEditingNotes(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm select-none">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-200">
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
                    contact.vip ? 'text-amber-400 fill-amber-400' : 'text-slate-500 hover:text-amber-400'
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
          {/* Metadata Grid */}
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

          {/* Private Contact Notes */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5" />
                <span>Private Sovereign Dossier (SQLCipher only)</span>
              </span>
              {!isEditingNotes && (
                <button
                  onClick={() => setIsEditingNotes(true)}
                  className="text-amber-400 hover:underline text-[11px]"
                >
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
                  <button
                    onClick={() => setIsEditingNotes(false)}
                    className="px-2 py-1 rounded text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSave}
                    className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-medium"
                  >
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
