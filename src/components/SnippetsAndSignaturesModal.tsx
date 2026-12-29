import React, { useState } from 'react';
import { X, FileText, PenLine, Plus, Trash2, Check } from 'lucide-react';
import { Account, QuickSnippet } from '../types/mail';

interface SnippetsAndSignaturesModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  snippets: QuickSnippet[];
  signatures: Record<string, string>;
  onUpdateSnippets: (next: QuickSnippet[]) => void;
  onUpdateSignature: (accountId: string, text: string) => void;
}

export const SnippetsAndSignaturesModal: React.FC<SnippetsAndSignaturesModalProps> = ({
  isOpen,
  onClose,
  accounts,
  snippets,
  signatures,
  onUpdateSnippets,
  onUpdateSignature,
}) => {
  const [tab, setTab] = useState<'snippets' | 'signatures'>('snippets');
  const [name, setName] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<QuickSnippet['category']>('business');
  const [savedAccId, setSavedAccId] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAddSnippet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !body.trim()) return;
    const cleanShortcut = (shortcut.trim() || `/${name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)}`);
    onUpdateSnippets([
      ...snippets,
      {
        id: `snip_${Date.now()}`,
        name: name.trim(),
        shortcut: cleanShortcut.startsWith('/') ? cleanShortcut : `/${cleanShortcut}`,
        body: body.trim(),
        category,
      },
    ]);
    setName('');
    setShortcut('');
    setBody('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-200">
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setTab('snippets')}
              className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded ${
                tab === 'snippets' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Quick Snippets ({snippets.length})</span>
            </button>
            <button
              onClick={() => setTab('signatures')}
              className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded ${
                tab === 'signatures' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <PenLine className="w-3.5 h-3.5" />
              <span>Account Signatures</span>
            </button>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex-1 overflow-y-auto space-y-4 text-xs">
          {tab === 'snippets' ? (
            <>
              <p className="text-slate-400">
                Reusable reply templates available inside the Composer. Supports dynamic tokens: <code className="text-indigo-300">{'{{sender_name}}'}</code>, <code className="text-indigo-300">{'{{my_name}}'}</code>, <code className="text-indigo-300">{'{{date}}'}</code>.
              </p>

              <form onSubmit={handleAddSnippet} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Snippet name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 outline-none"
                  />
                  <input
                    type="text"
                    placeholder="/shortcut"
                    value={shortcut}
                    onChange={(e) => setShortcut(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-indigo-300 outline-none"
                  />
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as QuickSnippet['category'])}
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200 outline-none"
                  >
                    <option value="business">Business</option>
                    <option value="personal">Personal</option>
                    <option value="support">Support</option>
                    <option value="security">Security</option>
                  </select>
                </div>
                <textarea
                  rows={3}
                  placeholder="Template text..."
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 outline-none resize-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Save Snippet</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {snippets.map((s) => (
                  <div key={s.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-100">{s.name}</span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300">
                          {s.shortcut}
                        </span>
                      </div>
                      <button
                        onClick={() => onUpdateSnippets(snippets.filter((item) => item.id !== s.id))}
                        className="p-1 text-slate-500 hover:text-red-400"
                        title="Delete snippet"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400 whitespace-pre-wrap select-text">{s.body}</p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <p className="text-slate-400">
                Configure per-account signatures automatically inserted into outgoing drafts when you switch the sender identity.
              </p>
              {accounts.map((acc) => (
                <div key={acc.id} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: acc.color }} />
                      <span className="font-semibold text-slate-100">{acc.name}</span>
                      <span className="text-[11px] font-mono text-slate-400">{acc.email}</span>
                    </div>
                    {savedAccId === acc.id && (
                      <span className="flex items-center gap-1 text-[10px] text-emerald-400">
                        <Check className="w-3 h-3" /> Saved
                      </span>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={signatures[acc.id] || ''}
                    onChange={(e) => {
                      onUpdateSignature(acc.id, e.target.value);
                      setSavedAccId(acc.id);
                      setTimeout(() => setSavedAccId((prev) => (prev === acc.id ? null : prev)), 1200);
                    }}
                    placeholder={`Best regards,\n${acc.name}`}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-2 text-xs font-mono text-slate-200 outline-none resize-none"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
