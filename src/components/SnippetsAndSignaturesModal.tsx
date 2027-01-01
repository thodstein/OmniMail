import React, { useState } from 'react';
import { X, FileText, PenLine, Plus, Trash2, Check, Search, Sparkles, Loader2, Plane, Copy } from 'lucide-react';
import { Account, QuickSnippet } from '../types/mail';
import { filterSnippets } from '../logic/aliasAndExport';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';

interface SnippetsAndSignaturesModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  snippets: QuickSnippet[];
  signatures: Record<string, string>;
  privacyMode?: PrivacyGateMode;
  onUpdateSnippets: (next: QuickSnippet[]) => void;
  onUpdateSignature: (accountId: string, text: string) => void;
}

export const SnippetsAndSignaturesModal: React.FC<SnippetsAndSignaturesModalProps> = ({
  isOpen,
  onClose,
  accounts,
  snippets,
  signatures,
  privacyMode = 'PiiRedactedCloud',
  onUpdateSnippets,
  onUpdateSignature,
}) => {
  const [tab, setTab] = useState<'snippets' | 'signatures' | 'ooo'>('snippets');
  const [name, setName] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<QuickSnippet['category']>('business');
  const [savedAccId, setSavedAccId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [polishingAccId, setPolishingAccId] = useState<string | null>(null);
  const [oooEnabled, setOooEnabled] = useState<boolean>(() => {
    try { return JSON.parse(localStorage.getItem('omnimail_ooo_enabled') || 'false'); } catch { return false; }
  });
  const [oooNotes, setOooNotes] = useState('');
  const [oooTone, setOooTone] = useState<'professional' | 'warm' | 'concise'>('professional');
  const [oooBody, setOooBody] = useState<string>(() => {
    try { return localStorage.getItem('omnimail_ooo_body') || ''; } catch { return ''; }
  });
  const [oooLoading, setOooLoading] = useState(false);
  const [oooCopied, setOooCopied] = useState(false);

  const visibleSnippets = filterSnippets(snippets, searchQuery);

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
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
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
              <span>Signatures</span>
            </button>
            <button
              onClick={() => setTab('ooo')}
              className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded ${
                tab === 'ooo' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Plane className="w-3.5 h-3.5" />
              <span>Out-of-Office</span>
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

              {/* AI Snippet Generator */}
              <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/30 space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-indigo-200">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  <span>AI Template Writer</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="Describe template (e.g. 'Polite decline for cold sales pitch')..."
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-500"
                  />
                  <button
                    disabled={aiLoading || !aiPrompt.trim()}
                    onClick={async () => {
                      setAiLoading(true);
                      setAiError(null);
                      try {
                        const res = await runAiTask<{ name: string; shortcut: string; category: QuickSnippet['category']; body: string }>(
                          'generate_snippet',
                          { instruction: aiPrompt.trim() },
                          privacyMode
                        );
                        if (res.data) {
                          setName(res.data.name);
                          setShortcut(res.data.shortcut);
                          setCategory(res.data.category);
                          setBody(res.data.body);
                          setAiPrompt('');
                        }
                      } catch (err: unknown) {
                        setAiError(err instanceof Error ? err.message : 'AI template generation failed.');
                      } finally {
                        setAiLoading(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold shrink-0"
                  >
                    {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>Generate</span>
                  </button>
                </div>
                {aiError && <div className="text-[11px] text-red-300">{aiError}</div>}
              </div>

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

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter snippets by name, /shortcut, or text..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-2">
                {visibleSnippets.map((s) => (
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
          ) : tab === 'signatures' ? (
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
                    <div className="flex items-center gap-2">
                      {savedAccId === acc.id && (
                        <span className="flex items-center gap-1 text-[10px] text-emerald-400">
                          <Check className="w-3 h-3" /> Saved
                        </span>
                      )}
                      <button
                        disabled={polishingAccId === acc.id}
                        onClick={async () => {
                          setPolishingAccId(acc.id);
                          setAiError(null);
                          try {
                            const res = await runAiTask(
                              'signature_polish',
                              {
                                sender: `${acc.name} <${acc.email}> (${acc.provider.toUpperCase()})`,
                                instruction: signatures[acc.id] || 'Clean, minimal sovereign professional signature',
                              },
                              privacyMode
                            );
                            if (res.text) {
                              onUpdateSignature(acc.id, res.text);
                              setSavedAccId(acc.id);
                              setTimeout(() => setSavedAccId((prev) => (prev === acc.id ? null : prev)), 1500);
                            }
                          } catch (err: unknown) {
                            setAiError(err instanceof Error ? err.message : 'Signature polish failed.');
                          } finally {
                            setPolishingAccId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/30 text-indigo-200 text-[10px] font-medium disabled:opacity-50"
                      >
                        {polishingAccId === acc.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                        <span>AI Polish</span>
                      </button>
                    </div>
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
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                <div>
                  <div className="font-semibold text-slate-100">Vacation &amp; Out-of-Office Auto-Responder</div>
                  <div className="text-[11px] text-slate-400">Draft a polished auto-reply with AI and save it locally for your inbox.</div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={oooEnabled}
                    onChange={(e) => {
                      setOooEnabled(e.target.checked);
                      localStorage.setItem('omnimail_ooo_enabled', JSON.stringify(e.target.checked));
                    }}
                    className="rounded border-slate-600 bg-slate-900 text-emerald-500"
                  />
                  <span className={oooEnabled ? 'text-emerald-400' : 'text-slate-400'}>
                    {oooEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                </label>
              </div>

              <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/30 space-y-2.5">
                <div className="flex items-center gap-1.5 font-semibold text-indigo-200">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  <span>AI Auto-Responder Writer</span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={oooNotes}
                    onChange={(e) => setOooNotes(e.target.value)}
                    placeholder="e.g. Away Jan 15–22 in Istanbul, urgent issues → cto@corp.internal"
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-500"
                  />
                  <select
                    value={oooTone}
                    onChange={(e) => setOooTone(e.target.value as 'professional' | 'warm' | 'concise')}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200 outline-none"
                  >
                    <option value="professional">Professional</option>
                    <option value="warm">Warm</option>
                    <option value="concise">Concise</option>
                  </select>
                  <button
                    disabled={oooLoading || !oooNotes.trim()}
                    onClick={async () => {
                      setOooLoading(true);
                      setAiError(null);
                      try {
                        const acc = accounts[0];
                        const res = await runAiTask(
                          'draft_out_of_office',
                          {
                            sender: acc ? `${acc.name} <${acc.email}>` : 'OmniMail User',
                            tone: oooTone,
                            instruction: oooNotes.trim(),
                          },
                          privacyMode
                        );
                        if (res.text) {
                          setOooBody(res.text);
                          localStorage.setItem('omnimail_ooo_body', res.text);
                        }
                      } catch (err: unknown) {
                        setAiError(err instanceof Error ? err.message : 'OOO draft failed.');
                      } finally {
                        setOooLoading(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold shrink-0"
                  >
                    {oooLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>Generate OOO</span>
                  </button>
                </div>
                {aiError && <div className="text-[11px] text-red-300">{aiError}</div>}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-300">Saved Auto-Reply Text</span>
                  <button
                    disabled={!oooBody.trim()}
                    onClick={() => {
                      navigator.clipboard?.writeText(oooBody).catch(() => {});
                      setOooCopied(true);
                      setTimeout(() => setOooCopied(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200"
                  >
                    {oooCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{oooCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={oooBody}
                  onChange={(e) => {
                    setOooBody(e.target.value);
                    localStorage.setItem('omnimail_ooo_body', e.target.value);
                  }}
                  placeholder="Enter or generate your Out-of-Office message..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 outline-none resize-none"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
