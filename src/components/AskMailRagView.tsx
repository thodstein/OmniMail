import React, { useState } from 'react';
import {
  Sparkles,
  Search,
  MessageSquare,
  ArrowRight,
  ShieldCheck,
  FileText,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { EmailMessage } from '../types/mail';
import { PrivacyGateMode, runAiTask } from '../services/aiClient';
import { HybridAiSettings, DEFAULT_HYBRID_AI_SETTINGS } from '../logic/aiRouterConfig';
import { RankedRagHit, queryLocalRagIndex } from '../logic/localRagIndex';
import { searchOramaMail } from '../logic/oramaSearch';
import { isWebLlmReady, semanticSearchEmails } from '../services/localBrowserAi';

interface AskMailRagViewProps {
  emails: EmailMessage[];
  privacyMode: PrivacyGateMode;
  hybridAiSettings?: HybridAiSettings;
  onOpenEmail: (email: EmailMessage) => void;
}

interface RagAnswer {
  query: string;
  answer: string;
  citedEmailIds: string[];
  confidence: string;
  threatsNeutralized: number;
  piiRedactedCount: number;
  model: string;
  localMatches?: RankedRagHit[];
}

export const AskMailRagView: React.FC<AskMailRagViewProps> = ({
  emails,
  privacyMode,
  hybridAiSettings = DEFAULT_HYBRID_AI_SETTINGS,
  onOpenEmail,
}) => {
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<RagAnswer[]>([]);
  const [localInstantMatches, setLocalInstantMatches] = useState<RankedRagHit[]>([]);

  const presetQueries = [
    'Какие авиабилеты и поездки запланированы?',
    'Покажи активные 2FA коды и оповещения безопасности',
    'Что обсуждалось по архитектуре OmniMail и EWS?',
    'Статус доставки посылок и номер накладной СДЭК',
  ];

  const handleRunQuery = async (qToRun?: string) => {
    const activeQuery = (qToRun ?? query).trim();
    if (!activeQuery) return;

    setIsLoading(true);
    setError(null);

    // 1. Run real Orama typo-tolerant search + Local Semantic Vector Search + BM25 fusion across the entire mailbox
    const [oramaHits, bm25Hits, semanticHits] = await Promise.all([
      searchOramaMail(emails, activeQuery, { limit: 8, tolerance: 1 }).catch(() => []),
      Promise.resolve(queryLocalRagIndex(emails, activeQuery, 8)),
      Promise.resolve(semanticSearchEmails(emails, activeQuery, 8)),
    ]);

    const fusedMap = new Map<string, RankedRagHit>();
    const addScore = (email: EmailMessage, boost: number, tokenTag: string) => {
      const existing = fusedMap.get(email.id);
      if (existing) {
        existing.score += boost;
        if (!existing.matchedTerms.includes(tokenTag)) existing.matchedTerms.push(tokenTag);
      } else {
        fusedMap.set(email.id, {
          email,
          score: boost,
          matchedTerms: [tokenTag],
          excerpt: (email.bodyPlain || email.previewSnippet || email.subject).slice(0, 180),
        });
      }
    };

    oramaHits.forEach((h, idx) => addScore(h.email, Math.max(2, 6 - idx * 0.5), 'orama'));
    bm25Hits.forEach((h) => addScore(h.email, Math.min(5, h.score), 'bm25'));
    semanticHits.forEach((h) => addScore(h.email, h.similarity * 5, 'semantic'));

    const fusedHits = Array.from(fusedMap.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
    setLocalInstantMatches(fusedHits);

    if (privacyMode === 'AirgappedLocalOnly' && !isWebLlmReady()) {
      setResults((prev) => [
        {
          query: activeQuery,
          answer:
            fusedHits.length > 0
              ? `Offline Orama + Semantic Vector Search found ${fusedHits.length} relevant email(s) across ${emails.length} messages (Cloud AI bypassed under AirgappedLocalOnly). Top match: "${fusedHits[0].email.subject}".`
              : `No offline Orama or semantic matches found across ${emails.length} indexed messages.`,
          citedEmailIds: fusedHits.map((h) => h.email.id),
          confidence: fusedHits.length > 0 ? 'high' : 'low',
          threatsNeutralized: 0,
          piiRedactedCount: 0,
          model: 'orama+semantic-local-offline',
          localMatches: fusedHits,
        },
        ...prev,
      ]);
      setQuery('');
      setIsLoading(false);
      return;
    }

    try {
      const topEmails = fusedHits.length > 0 ? fusedHits.map((h) => h.email) : emails.slice(0, 12);
      const contextChunks = topEmails
        .map(
          (m) =>
            `[ID: ${m.id}]\nFrom: ${m.from.name} <${m.from.email}>\nDate: ${m.date}\nSubject: ${m.subject}\nBody: ${m.bodyPlain.slice(0, 700)}`
        )
        .join('\n\n---\n\n');

      const res = await runAiTask<{
        answer: string;
        citedEmailIds: string[];
        confidence: string;
      }>(
        'rag_qa',
        { instruction: activeQuery, text: contextChunks },
        privacyMode,
        hybridAiSettings
      );

      if (!res.data) {
        throw new Error('Model returned an unparseable response.');
      }

      setResults((prev) => [
        {
          query: activeQuery,
          answer: res.data!.answer,
          citedEmailIds: Array.isArray(res.data!.citedEmailIds) ? res.data!.citedEmailIds : [],
          confidence: res.data!.confidence || 'medium',
          threatsNeutralized: res.threatsNeutralized,
          piiRedactedCount: res.piiRedactedCount,
          model: res.model,
          localMatches: fusedHits,
        },
        ...prev,
      ]);
      setQuery('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'RAG query failed.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-950 p-6 overflow-y-auto select-none">
      <div className="max-w-3xl mx-auto w-full space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-950 border border-indigo-700/50 flex items-center justify-center text-indigo-400">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-100 tracking-tight flex items-center gap-2">
              Ask Your Mail
              <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/50">
                GEMINI RAG
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Grounded semantic Q&amp;A across your mailbox with Prompt Injection Guard and local PII redaction.
            </p>
          </div>
        </div>

        {/* Input Box */}
        <div className="p-2 rounded-xl bg-slate-900 border border-slate-800 shadow-xl space-y-2">
          <div className="flex items-center gap-2 px-2">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleRunQuery()}
              placeholder="Ask anything about your inbox (e.g. 'flight details', 'GitHub 2FA code', 'CDEK tracking')..."
              className="w-full bg-transparent border-none text-sm text-slate-200 placeholder-slate-500 outline-none py-1.5"
            />
            <button
              onClick={() => handleRunQuery()}
              disabled={isLoading || !query.trim()}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-medium text-xs transition-all active:scale-95 shrink-0"
            >
              {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>{isLoading ? 'Querying...' : 'Ask Mail'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
            <span className="text-[10px] font-mono text-slate-500 px-1">Presets:</span>
            {presetQueries.map((pq, i) => (
              <button
                key={i}
                onClick={() => handleRunQuery(pq)}
                disabled={isLoading}
                className="text-[11px] px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 transition-colors truncate max-w-xs disabled:opacity-50"
              >
                {pq}
              </button>
            ))}
          </div>
        </div>

        {/* Security Status Bar */}
        <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono text-slate-500 px-1">
          <span className="flex items-center gap-1.5 text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Prompt Injection Guard + PII Redaction ({privacyMode})</span>
          </span>
          <span>Indexed: {emails.length} messages (Orama Fuzzy + Local Vector + Hybrid AI)</span>
        </div>

        {/* Offline Orama + Semantic Vector Instant Hits Card */}
        {localInstantMatches.length > 0 && (
          <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2 text-xs">
            <div className="text-[11px] font-mono text-sky-300 uppercase tracking-wider">
              Orama Fuzzy + Semantic Vector Matches ({localInstantMatches.length})
            </div>
            <div className="flex flex-wrap gap-2">
              {localInstantMatches.slice(0, 5).map((hit) => (
                <button
                  key={hit.email.id}
                  onClick={() => onOpenEmail(hit.email)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px]"
                >
                  <FileText className="w-3 h-3 text-sky-400" />
                  <span className="truncate max-w-[200px]">{hit.email.subject}</span>
                  <span className="font-mono text-[10px] text-slate-500">({hit.score.toFixed(1)})</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Honest Error Banner */}
        {error && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 flex items-start gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold">Ask Your Mail Error</div>
              <p className="text-red-200/90 leading-relaxed">{error}</p>
            </div>
          </div>
        )}

        {/* Empty prompt hint */}
        {results.length === 0 && !error && !isLoading && (
          <div className="p-8 text-center rounded-xl border border-dashed border-slate-800 text-xs text-slate-500">
            Pick a preset question above or type your own query to search across your emails with Gemini RAG citations.
          </div>
        )}

        {/* Q&A History */}
        <div className="space-y-4">
          {results.map((res, idx) => (
            <div key={idx} className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3 select-text">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Q: {res.query}</span>
                </div>
                <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                  Confidence: {res.confidence}
                </span>
              </div>

              <div className="text-xs text-slate-200 whitespace-pre-line leading-relaxed pl-5 border-l-2 border-indigo-500/40">
                {res.answer}
              </div>

              {res.citedEmailIds.length > 0 && (
                <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider block">
                    Source Citations (Click to inspect original email):
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {res.citedEmailIds.map((id) => {
                      const emailObj = emails.find((e) => e.id === id);
                      if (!emailObj) return null;
                      return (
                        <button
                          key={id}
                          onClick={() => onOpenEmail(emailObj)}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700/60 text-xs text-indigo-300 transition-colors"
                        >
                          <FileText className="w-3 h-3 text-indigo-400" />
                          <span className="truncate max-w-[240px]">{emailObj.subject}</span>
                          <ArrowRight className="w-3 h-3 text-slate-400" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="text-[10px] font-mono text-slate-500 flex items-center gap-3 pt-1">
                <span>Model: {res.model}</span>
                <span>PII redacted: {res.piiRedactedCount}</span>
                <span>Injections blocked: {res.threatsNeutralized}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
