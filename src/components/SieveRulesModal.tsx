import React, { useState } from 'react';
import {
  X,
  Filter,
  Plus,
  Trash2,
  Play,
  ToggleLeft,
  ToggleRight,
  Sparkles,
  Loader2,
  AlertTriangle,
  Code,
  Download,
  Eye,
} from 'lucide-react';
import { applySieveRules, SieveRule, SieveField, SieveOperator, SieveActionType } from '../logic/sieveRules';
import { exportSieveRulesScript } from '../logic/dnsAndTemplates';
import { triggerTextDownload } from '../logic/emlExporter';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { EmailMessage } from '../types/mail';

interface SieveRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
  rules: SieveRule[];
  emails?: EmailMessage[];
  onUpdateRules: (rules: SieveRule[]) => void;
  onRunBatchSieve: () => void;
  privacyMode: PrivacyGateMode;
}

interface AiCompiledRule {
  name: string;
  description: string;
  conditionField: string;
  conditionOperator: string;
  conditionValue: string;
  actionType: string;
  actionValue: string;
  sieveScript: string;
}

export const SieveRulesModal: React.FC<SieveRulesModalProps> = ({
  isOpen,
  onClose,
  rules,
  emails = [],
  onUpdateRules,
  onRunBatchSieve,
  privacyMode,
}) => {
  const [newRuleName, setNewRuleName] = useState('');
  const [newField, setNewField] = useState<SieveField>('from');
  const [newOperator, setNewOperator] = useState<SieveOperator>('contains');
  const [newValue, setNewValue] = useState('');
  const [newActionType, setNewActionType] = useState<SieveActionType>('setCategory');
  const [newActionTarget, setNewActionTarget] = useState('alerts');
  const [formError, setFormError] = useState<string | null>(null);
  const [dryRunMatches, setDryRunMatches] = useState<Array<{ subject: string; from: string; rules: string[] }> | null>(null);

  // AI Plain-English Rule Compiler (Inbox Zero donor — AI Feature #6)
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiCompiled, setAiCompiled] = useState<AiCompiledRule | null>(null);

  if (!isOpen) return null;

  const handleDryRunPreview = () => {
    const matches: Array<{ subject: string; from: string; rules: string[] }> = [];
    for (const msg of emails) {
      const res = applySieveRules(msg, rules);
      if (res.rulesApplied.length > 0) {
        matches.push({ subject: msg.subject, from: msg.from.email, rules: res.rulesApplied });
      }
    }
    setDryRunMatches(matches);
  };

  const handleToggleRule = (id: string) => {
    onUpdateRules(rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)));
  };

  const handleDeleteRule = (id: string) => {
    onUpdateRules(rules.filter((r) => r.id !== id));
  };

  const handleAddRule = () => {
    if (!newRuleName.trim() || !newValue.trim()) {
      setFormError('Please fill in both the rule name and the matching condition value.');
      return;
    }
    setFormError(null);

    const newRule: SieveRule = {
      id: `sieve_${Date.now()}`,
      name: newRuleName.trim(),
      enabled: true,
      field: newField,
      operator: newOperator,
      value: newValue.trim(),
      action: {
        type: newActionType,
        target: newActionTarget,
      },
    };

    onUpdateRules([...rules, newRule]);
    setNewRuleName('');
    setNewValue('');
  };

  const mapAiActionType = (raw: string): SieveActionType => {
    if (raw === 'move_to_folder') return 'moveToFolder';
    if (raw === 'mark_read') return 'markRead';
    if (raw === 'add_star') return 'addStar';
    if (raw === 'set_category') return 'setCategory';
    return 'setCategory';
  };

  const mapAiField = (raw: string): SieveField => {
    if (raw === 'from' || raw === 'subject' || raw === 'body') return raw;
    return 'subject';
  };

  const mapAiOperator = (raw: string): SieveOperator => {
    if (raw === 'contains' || raw === 'equals' || raw === 'regex') return raw;
    return 'contains';
  };

  const handleCompileAiRule = async () => {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setAiError(null);
    setAiCompiled(null);

    try {
      const res = await runAiTask<AiCompiledRule>(
        'plain_english_rule',
        { instruction: aiPrompt.trim() },
        privacyMode
      );
      if (res.data) {
        setAiCompiled(res.data);
      } else {
        setAiError('Model did not return structured rule JSON.');
      }
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Failed to compile rule.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleInstallCompiledRule = () => {
    if (!aiCompiled) return;
    const rule: SieveRule = {
      id: `sieve_ai_${Date.now()}`,
      name: aiCompiled.name,
      enabled: true,
      field: mapAiField(aiCompiled.conditionField),
      operator: mapAiOperator(aiCompiled.conditionOperator),
      value: aiCompiled.conditionValue,
      action: {
        type: mapAiActionType(aiCompiled.actionType),
        target: aiCompiled.actionValue,
      },
    };
    onUpdateRules([...rules, rule]);
    setAiCompiled(null);
    setAiPrompt('');
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm select-none">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-indigo-400" />
            <span className="font-semibold text-sm text-slate-100">
              Sieve RFC 5228 & AI Auto-Rules
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                const script = exportSieveRulesScript(rules);
                triggerTextDownload('omnimail_rules.sieve', script, 'application/sieve;charset=utf-8');
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium text-xs transition-colors"
              title="Export active rules as RFC 5228 .sieve script for Dovecot/Cyrus/Proton"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export .sieve</span>
            </button>
            <button
              onClick={handleDryRunPreview}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-medium text-xs transition-colors"
              title="Preview matched messages before modifying mailbox"
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Dry-Run</span>
            </button>
            <button
              onClick={onRunBatchSieve}
              className="flex items-center gap-1.5 px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs shadow transition-all active:scale-95"
              title="Apply Sieve rules across all messages in mailbox"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Run Rules on Mailbox</span>
            </button>
            <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-slate-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-4 text-xs select-text">
          {dryRunMatches !== null && (
            <div className="p-3.5 rounded-xl bg-sky-950/30 border border-sky-700/50 space-y-2">
              <div className="flex items-center justify-between text-sky-200 font-semibold">
                <span>Dry-Run Preview: {dryRunMatches.length} of {emails.length} messages matched</span>
                <button onClick={() => setDryRunMatches(null)} className="text-[11px] text-slate-400 hover:text-slate-200">
                  Dismiss
                </button>
              </div>
              {dryRunMatches.length === 0 ? (
                <div className="text-[11px] text-slate-400">No emails currently match the enabled rules.</div>
              ) : (
                <div className="space-y-1 max-h-32 overflow-y-auto font-mono text-[11px]">
                  {dryRunMatches.map((m, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2 bg-slate-950 px-2.5 py-1 rounded border border-slate-800">
                      <span className="truncate text-slate-200">{m.subject} ({m.from})</span>
                      <span className="text-sky-300 shrink-0">{m.rules.join(', ')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {/* AI Plain-English Rule Compiler */}
          <div className="p-4 rounded-xl bg-indigo-950/30 border border-indigo-500/30 space-y-2.5">
            <div className="flex items-center gap-2 font-semibold text-indigo-200">
              <Sparkles className="w-4 h-4 text-indigo-400" />
              <span>AI Plain-English Rule Builder (Inbox Zero Style)</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Describe a rule in Russian or English (e.g. &ldquo;Move all GitHub notifications to Alerts and mark them read&rdquo;). Gemini compiles it into an executable Sieve filter.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCompileAiRule()}
                placeholder="Describe automation rule in plain language..."
                className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-500"
              />
              <button
                onClick={handleCompileAiRule}
                disabled={aiLoading || !aiPrompt.trim()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold shrink-0"
              >
                {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>Compile Rule</span>
              </button>
            </div>

            {aiError && (
              <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 flex items-start gap-2 text-[11px]">
                <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            {aiCompiled && (
              <div className="p-3 rounded-lg bg-slate-950 border border-indigo-500/40 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-100">{aiCompiled.name}</div>
                    <div className="text-[11px] text-slate-400">{aiCompiled.description}</div>
                  </div>
                  <button
                    onClick={handleInstallCompiledRule}
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] shrink-0"
                  >
                    Install Rule
                  </button>
                </div>
                <div className="font-mono text-[10px] text-indigo-300 bg-slate-900 rounded p-2 border border-slate-800 whitespace-pre-wrap">
                  <div className="flex items-center gap-1 text-slate-500 mb-1">
                    <Code className="w-3 h-3" /> RFC 5228 Sieve Output
                  </div>
                  {aiCompiled.sieveScript}
                </div>
              </div>
            )}
          </div>

          {/* Active Rules List */}
          <div className="space-y-2">
            <h3 className="font-semibold text-slate-200">Active Rules ({rules.length})</h3>
            {rules.map((rule) => (
              <div
                key={rule.id}
                className={`p-3 rounded-lg border transition-colors flex items-center justify-between gap-3 ${
                  rule.enabled
                    ? 'bg-slate-950 border-slate-800'
                    : 'bg-slate-950/40 border-slate-800/40 opacity-60'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-slate-200 truncate">{rule.name}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-700">
                      IF {rule.field} {rule.operator} &ldquo;{rule.value}&rdquo;
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-indigo-400">
                    THEN {rule.action.type.toUpperCase()}
                    {rule.action.target ? ` -> ${rule.action.target}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleToggleRule(rule.id)}
                    className="p-1 text-slate-400 hover:text-slate-200"
                    title={rule.enabled ? 'Disable rule' : 'Enable rule'}
                  >
                    {rule.enabled ? (
                      <ToggleRight className="w-5 h-5 text-indigo-400" />
                    ) : (
                      <ToggleLeft className="w-5 h-5 text-slate-600" />
                    )}
                  </button>
                  <button
                    onClick={() => handleDeleteRule(rule.id)}
                    className="p-1 text-slate-500 hover:text-red-400"
                    title="Delete rule"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Add Rule Form */}
          <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3 pt-4">
            <h4 className="font-semibold text-slate-200">Create Manual Sieve Rule</h4>
            {formError && (
              <div className="p-2 rounded bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px]">
                {formError}
              </div>
            )}

            <input
              type="text"
              placeholder="Rule Description (e.g. Move Telegram OTPs to Alerts)"
              value={newRuleName}
              onChange={(e) => setNewRuleName(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 outline-none"
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <span className="text-slate-400 block mb-1">Condition Field:</span>
                <select
                  value={newField}
                  onChange={(e) => setNewField(e.target.value as SieveField)}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 outline-none"
                >
                  <option value="from">From Address / Sender</option>
                  <option value="subject">Subject Line</option>
                  <option value="body">Body Plaintext</option>
                  <option value="category">Category</option>
                </select>
              </div>

              <div>
                <span className="text-slate-400 block mb-1">Operator:</span>
                <select
                  value={newOperator}
                  onChange={(e) => setNewOperator(e.target.value as SieveOperator)}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 outline-none"
                >
                  <option value="contains">Contains Substring</option>
                  <option value="equals">Exact Equals</option>
                  <option value="regex">Regular Expression</option>
                </select>
              </div>

              <div>
                <span className="text-slate-400 block mb-1">Matching Value:</span>
                <input
                  type="text"
                  placeholder="e.g. invoice or paypal"
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-xs text-slate-200 outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <div>
                <span className="text-slate-400 block mb-1">Action:</span>
                <select
                  value={newActionType}
                  onChange={(e) => setNewActionType(e.target.value as SieveActionType)}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 outline-none"
                >
                  <option value="setCategory">Set Category</option>
                  <option value="moveToFolder">Move to Folder</option>
                  <option value="addStar">Add Star</option>
                  <option value="markRead">Mark Read</option>
                  <option value="mute">Mute Thread</option>
                </select>
              </div>

              <div>
                <span className="text-slate-400 block mb-1">Target Destination:</span>
                <input
                  type="text"
                  placeholder="e.g. alerts, transactions, archive"
                  value={newActionTarget}
                  onChange={(e) => setNewActionTarget(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-xs text-slate-200 outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                onClick={handleAddRule}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow transition-all active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>Add Sieve Rule</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
