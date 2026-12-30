/**
 * Client-side gateway for OmniMail's 42 server-side Gemini AI features.
 * Enforces the active Privacy Gate (AirgappedLocalOnly / StrictLocal / PiiRedactedCloud / OpenCloudAllowed),
 * Prompt Injection Guard, and Godwit-style local PII redaction BEFORE sending any text to /api/ai/task.
 */

import { sanitizeForAiPrompt } from '../logic/promptInjectionGuard';
import { redactPii, restorePii, RedactionEntry } from '../logic/piiRedactor';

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
  threatsNeutralized: number;
  piiRedactedCount: number;
  redactionEntries: RedactionEntry[];
  privacyMode: PrivacyGateMode;
}

export async function runAiTask<T = unknown>(
  task: AiTaskType,
  payload: Record<string, unknown>,
  privacyMode: PrivacyGateMode
): Promise<AiTaskResponse<T>> {
  // Enforce Privacy Gate policy
  if (privacyMode === 'AirgappedLocalOnly' || privacyMode === 'StrictLocal') {
    throw new Error(
      `Blocked by Privacy Gate (${privacyMode}). Switch to "PiiRedactedCloud" or "OpenCloudAllowed" in the top bar to enable cloud AI inference.`
    );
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
    body: JSON.stringify({ task, payload: safePayload }),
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
    threatsNeutralized,
    piiRedactedCount: redactionEntries.length,
    redactionEntries,
    privacyMode,
  };
}
