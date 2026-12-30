/**
 * Client-side Hybrid AI Gateway for OmniMail (Server Gemini + OpenAI-Compatible/Ollama Fallback).
 * Enforces Privacy Gate (AirgappedLocalOnly / StrictLocal / PiiRedactedCloud / OpenCloudAllowed),
 * Prompt Injection Guard, and Godwit-style local PII redaction BEFORE sending any text to /api/ai/task.
 */

import { sanitizeForAiPrompt } from '../logic/promptInjectionGuard';
import { redactPii, restorePii, RedactionEntry } from '../logic/piiRedactor';
import {
  DEFAULT_HYBRID_AI_SETTINGS,
  HybridAiSettings,
  resolveEffectiveAiRoute,
} from '../logic/aiRouterConfig';
import { isLoopbackHostname } from '../logic/networkSafety';
import type { EmailMessage } from '../types/mail';
import {
  buildCompactMailboxIndex,
  CommanderChatTurn,
  MailCommandAction,
  normalizePlannedActions,
  parseOfflineCommanderInstruction,
} from '../logic/aiCommander';
import type { AttachedDocument } from '../logic/documentIntelligence';

export type PrivacyGateMode =
  | 'AirgappedLocalOnly'
  | 'StrictLocal'
  | 'PiiRedactedCloud'
  | 'OpenCloudAllowed';

export type AiTaskType =
  | 'summarize'
  | 'smart_replies'
  | 'rewrite_tone'
  | 'extract_actions'
  | 'translate'
  | 'plain_english_rule'
  | 'phishing_audit'
  | 'priority_triage'
  | 'cold_email_detect'
  | 'rag_qa'
  | 'compose_draft'
  | 'daily_briefing'
  | 'batch_triage'
  | 'contact_insights'
  | 'extract_meeting'
  | 'suggest_labels'
  | 'polish_subject'
  | 'tone_coach'
  | 'summarize_thread'
  | 'draft_contract_risk'
  | 'voice_to_email'
  | 'weekly_insights'
  | 'digest_newsletter'
  | 'explain_headers'
  | 'suggest_storage_cleanup'
  | 'draft_follow_up'
  | 'generate_snippet'
  | 'prioritize_tasks'
  | 'screener_batch_audit'
  | 'signature_polish'
  | 'summarize_release'
  | 'draft_out_of_office'
  | 'categorize_contact'
  | 'compose_quick_reply'
  | 'detect_deadline_conflicts'
  | 'draft_unsubscribe_request'
  | 'summarize_search_results'
  | 'generate_calendar_reply'
  | 'optimize_send_time'
  | 'audit_attachment_safety'
  | 'audit_alias_exposure'
  | 'explain_diagnostics_log';

export interface AiTaskResponse<T = unknown> {
  data?: T;
  text?: string;
  model: string;
  provider?: 'gemini' | 'custom_fallback';
  fallbackUsed?: boolean;
  threatsNeutralized: number;
  piiRedactedCount: number;
  redactionEntries: RedactionEntry[];
  privacyMode: PrivacyGateMode;
}

export async function runAiTask<T = unknown>(
  task: AiTaskType,
  payload: Record<string, unknown>,
  privacyMode: PrivacyGateMode,
  hybridSettings: HybridAiSettings = DEFAULT_HYBRID_AI_SETTINGS
): Promise<AiTaskResponse<T>> {
  const route = resolveEffectiveAiRoute({ privacyMode, settings: hybridSettings });

  if (privacyMode === 'AirgappedLocalOnly') {
    throw new Error(
      'Blocked by Privacy Gate (AirgappedLocalOnly). All network AI inference is disabled.'
    );
  }

  if (privacyMode === 'StrictLocal') {
    let isLocalTarget = false;
    try {
      if (hybridSettings.customEndpointUrl.trim()) {
        const parsed = new URL(hybridSettings.customEndpointUrl.trim());
        isLocalTarget = isLoopbackHostname(parsed.hostname);
      }
    } catch {
      isLocalTarget = false;
    }

    if (!isLocalTarget || !route.hasCustomFallback) {
      throw new Error(
        'Blocked by Privacy Gate (StrictLocal). Configure a local Ollama/LM Studio loopback endpoint in Connections & AI Hub, or switch to PiiRedactedCloud.'
      );
    }
  }

  let threatsNeutralized = 0;
  let redactionEntries: RedactionEntry[] = [];
  const safePayload: Record<string, unknown> = { ...payload };

  // 1. Always apply Prompt Injection Guard to untrusted email text
  if (typeof payload.text === 'string' && payload.text.trim()) {
    const cleaned = sanitizeForAiPrompt(payload.text);
    threatsNeutralized += cleaned.threatsDetected;
    let processedText = cleaned.cleanedText;

    // 2. Apply Godwit-style PII Redaction when in PiiRedactedCloud mode
    if (privacyMode === 'PiiRedactedCloud') {
      const redacted = redactPii(processedText);
      processedText = redacted.redactedText;
      redactionEntries = [...redactionEntries, ...redacted.entries];
    }

    safePayload.text = processedText;
  }

  // Also redact sender email if in PiiRedactedCloud mode
  if (privacyMode === 'PiiRedactedCloud' && typeof payload.sender === 'string' && task !== 'phishing_audit') {
    const senderRedacted = redactPii(payload.sender);
    safePayload.sender = senderRedacted.redactedText;
    redactionEntries = [...redactionEntries, ...senderRedacted.entries];
  }

  const response = await fetch('/api/ai/task', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      task,
      payload: safePayload,
      privacyMode,
      routing: hybridSettings,
    }),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body?.error || `AI request failed with status ${response.status}`);
  }

  // Restore PII tokens client-side so user sees original values locally
  const restoreDeep = (val: unknown): unknown => {
    if (redactionEntries.length === 0) return val;
    if (typeof val === 'string') return restorePii(val, redactionEntries);
    if (Array.isArray(val)) return val.map(restoreDeep);
    if (val && typeof val === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        out[k] = restoreDeep(v);
      }
      return out;
    }
    return val;
  };

  return {
    data: body.data !== undefined ? (restoreDeep(body.data) as T) : undefined,
    text: typeof body.text === 'string' ? (restoreDeep(body.text) as string) : undefined,
    model: body.model || 'gemini-helium',
    provider: body.provider === 'custom_fallback' ? 'custom_fallback' : 'gemini',
    fallbackUsed: Boolean(body.fallbackUsed),
    threatsNeutralized,
    piiRedactedCount: redactionEntries.length,
    redactionEntries,
    privacyMode,
  };
}

export interface AiCommanderResponse {
  reply: string;
  actions: MailCommandAction[];
  toolsUsed: string[];
  model: string;
  provider: 'gemini' | 'custom_fallback' | 'local_offline';
  fallbackUsed: boolean;
  threatsNeutralized: number;
  piiRedactedCount: number;
}

export async function runAiCommander(params: {
  instruction: string;
  history: CommanderChatTurn[];
  emails: EmailMessage[];
  selectedEmail?: EmailMessage | null;
  attachedDocs?: AttachedDocument[];
  availableLabels: string[];
  workspaceMode: 'vault' | 'live';
  privacyMode: PrivacyGateMode;
  hybridSettings?: HybridAiSettings;
}): Promise<AiCommanderResponse> {
  const {
    instruction,
    history,
    emails,
    selectedEmail,
    attachedDocs,
    availableLabels,
    workspaceMode,
    privacyMode,
    hybridSettings = DEFAULT_HYBRID_AI_SETTINGS,
  } = params;

  if (privacyMode === 'AirgappedLocalOnly') {
    const offline = parseOfflineCommanderInstruction(instruction, emails, selectedEmail, attachedDocs);
    return {
      reply: offline.reply,
      actions: offline.actions,
      toolsUsed: offline.toolsUsed || ['local_intent_engine'],
      model: 'omnimail-offline-commander',
      provider: 'local_offline',
      fallbackUsed: false,
      threatsNeutralized: 0,
      piiRedactedCount: 0,
    };
  }

  const route = resolveEffectiveAiRoute({ privacyMode, settings: hybridSettings });
  if (privacyMode === 'StrictLocal') {
    let isLocalTarget = false;
    try {
      if (hybridSettings.customEndpointUrl.trim()) {
        isLocalTarget = isLoopbackHostname(new URL(hybridSettings.customEndpointUrl.trim()).hostname);
      }
    } catch {
      isLocalTarget = false;
    }
    if (!isLocalTarget || !route.hasCustomFallback) {
      const offline = parseOfflineCommanderInstruction(instruction, emails, selectedEmail, attachedDocs);
      return {
        reply: `${offline.reply} (Режим StrictLocal без запущенного Ollama — использован локальный обработчик команд.)`,
        actions: offline.actions,
        toolsUsed: ['local_intent_engine'],
        model: 'omnimail-offline-commander',
        provider: 'local_offline',
        fallbackUsed: true,
        threatsNeutralized: 0,
        piiRedactedCount: 0,
      };
    }
  }

  let threatsNeutralized = 0;
  let redactionEntries: RedactionEntry[] = [];

  const scrubText = (raw: string): string => {
    const cleaned = sanitizeForAiPrompt(raw);
    threatsNeutralized += cleaned.threatsDetected;
    if (privacyMode === 'PiiRedactedCloud') {
      const redacted = redactPii(cleaned.cleanedText);
      redactionEntries = [...redactionEntries, ...redacted.entries];
      return redacted.redactedText;
    }
    return cleaned.cleanedText;
  };

  const compactIndex = buildCompactMailboxIndex(emails, selectedEmail?.id, 35).map((item) => ({
    ...item,
    fromName: privacyMode === 'PiiRedactedCloud' ? scrubText(item.fromName) : item.fromName,
    fromEmail: privacyMode === 'PiiRedactedCloud' ? scrubText(item.fromEmail) : item.fromEmail,
    subject: scrubText(item.subject),
    snippet: scrubText(item.snippet),
  }));

  const safeDocs = Array.isArray(attachedDocs)
    ? attachedDocs.map((doc) => ({
        id: doc.id,
        name: doc.name,
        type: doc.type,
        sizeBytes: doc.sizeBytes,
        textSnippet: scrubText(doc.textSnippet),
        category: doc.category,
      }))
    : undefined;

  const safeInstruction = scrubText(instruction);
  const safeHistory = history.slice(-6).map((h) => ({
    role: h.role,
    text: scrubText(h.text),
  }));

  try {
    const response = await fetch('/api/ai/commander', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instruction: safeInstruction,
        history: safeHistory,
        mailboxIndex: compactIndex,
        selectedEmailId: selectedEmail?.id || null,
        attachedDocuments: safeDocs,
        availableLabels,
        workspaceMode,
        privacyMode,
        routing: hybridSettings,
      }),
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(body?.error || `AI Commander HTTP ${response.status}`);
    }
    if (body?.useOfflineFallback) {
      const offline = parseOfflineCommanderInstruction(instruction, emails, selectedEmail, attachedDocs);
      return {
        reply: offline.reply,
        actions: offline.actions,
        toolsUsed: ['local_intent_engine_fallback'],
        model: 'omnimail-offline-commander',
        provider: 'local_offline',
        fallbackUsed: true,
        threatsNeutralized,
        piiRedactedCount: redactionEntries.length,
      };
    }

    const restoreDeep = (val: unknown): unknown => {
      if (redactionEntries.length === 0) return val;
      if (typeof val === 'string') return restorePii(val, redactionEntries);
      if (Array.isArray(val)) return val.map(restoreDeep);
      if (val && typeof val === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          out[k] = restoreDeep(v);
        }
        return out;
      }
      return val;
    };

    const restoredReply =
      typeof body.reply === 'string' ? (restoreDeep(body.reply) as string) : 'План готов.';
    const restoredActions = normalizePlannedActions(
      Array.isArray(body.actions) ? (restoreDeep(body.actions) as unknown[]) : []
    );

    return {
      reply: restoredReply,
      actions: restoredActions,
      toolsUsed: Array.isArray(body.toolsUsed) ? body.toolsUsed.map(String) : [],
      model: String(body.model || 'gemini-helium'),
      provider: body.provider === 'custom_fallback' ? 'custom_fallback' : 'gemini',
      fallbackUsed: Boolean(body.fallbackUsed),
      threatsNeutralized,
      piiRedactedCount: redactionEntries.length,
    };
  } catch {
    // Graceful deterministic local fallback if Gemini quota/key is unavailable
    const offline = parseOfflineCommanderInstruction(instruction, emails, selectedEmail, attachedDocs);
    return {
      reply: offline.reply,
      actions: offline.actions,
      toolsUsed: ['local_intent_engine_fallback'],
      model: 'omnimail-offline-commander',
      provider: 'local_offline',
      fallbackUsed: true,
      threatsNeutralized,
      piiRedactedCount: redactionEntries.length,
    };
  }
}

