import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const MODEL = 'gemini-helium';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

type AiTaskType =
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

const JSON_SCHEMAS: Partial<Record<AiTaskType, Record<string, unknown>>> = {
  summarize: {
    type: 'object',
    properties: {
      tldr: { type: 'string', description: 'One concise sentence summary.' },
      keyPoints: { type: 'array', items: { type: 'string' }, description: '3-5 bullet takeaways.' },
      decisions: { type: 'array', items: { type: 'string' }, description: 'Decisions made or needed.' },
      sentiment: { type: 'string', enum: ['positive', 'neutral', 'urgent', 'negative'] },
    },
    required: ['tldr', 'keyPoints', 'decisions', 'sentiment'],
  },
  smart_replies: {
    type: 'object',
    properties: {
      replies: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'Short label like Accept, Ask Detail, Decline.' },
            tone: { type: 'string', enum: ['positive', 'neutral', 'decline'] },
            text: { type: 'string', description: 'Ready-to-send reply body.' },
          },
          required: ['label', 'tone', 'text'],
        },
      },
    },
    required: ['replies'],
  },
  extract_actions: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            task: { type: 'string' },
            owner: { type: 'string' },
            deadline: { type: 'string' },
            priority: { type: 'string', enum: ['high', 'medium', 'low'] },
          },
          required: ['task', 'owner', 'deadline', 'priority'],
        },
      },
    },
    required: ['items'],
  },
  plain_english_rule: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      description: { type: 'string' },
      conditionField: { type: 'string', enum: ['from', 'subject', 'body', 'has_attachment'] },
      conditionOperator: { type: 'string', enum: ['contains', 'equals', 'regex'] },
      conditionValue: { type: 'string' },
      actionType: { type: 'string', enum: ['move_to_folder', 'mark_read', 'add_star', 'set_category', 'add_label'] },
      actionValue: { type: 'string' },
      sieveScript: { type: 'string', description: 'Valid RFC 5228 Sieve script representation.' },
    },
    required: ['name', 'description', 'conditionField', 'conditionOperator', 'conditionValue', 'actionType', 'actionValue', 'sieveScript'],
  },
  phishing_audit: {
    type: 'object',
    properties: {
      riskScore: { type: 'integer', description: '0 to 100 risk score.' },
      verdict: { type: 'string', enum: ['safe', 'suspicious', 'malicious'] },
      summary: { type: 'string' },
      redFlags: { type: 'array', items: { type: 'string' } },
      recommendation: { type: 'string' },
    },
    required: ['riskScore', 'verdict', 'summary', 'redFlags', 'recommendation'],
  },
  priority_triage: {
    type: 'object',
    properties: {
      urgencyScore: { type: 'integer', description: '0 to 100 urgency.' },
      suggestedCategory: { type: 'string', enum: ['primary', 'transactions', 'social', 'newsletters', 'personal', 'alerts'] },
      recommendedAction: { type: 'string', enum: ['Reply Now', 'Read Later', 'Delegate', 'Archive', 'Unsubscribe', 'Report Phish'] },
      reason: { type: 'string' },
    },
    required: ['urgencyScore', 'suggestedCategory', 'recommendedAction', 'reason'],
  },
  cold_email_detect: {
    type: 'object',
    properties: {
      isColdOutreach: { type: 'boolean' },
      coldScore: { type: 'integer', description: '0 to 100 likelihood of unsolicited cold sales/spam.' },
      intent: { type: 'string', description: 'Detected sender intent.' },
      recommendation: { type: 'string', enum: ['allow', 'screen_carefully', 'block'] },
      reason: { type: 'string' },
    },
    required: ['isColdOutreach', 'coldScore', 'intent', 'recommendation', 'reason'],
  },
  rag_qa: {
    type: 'object',
    properties: {
      answer: { type: 'string', description: 'Clear grounded answer referencing exact facts from emails.' },
      citedEmailIds: { type: 'array', items: { type: 'string' }, description: 'IDs of cited emails from the context.' },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    },
    required: ['answer', 'citedEmailIds', 'confidence'],
  },
  daily_briefing: {
    type: 'object',
    properties: {
      headline: { type: 'string', description: 'Crisp executive headline summarizing inbox state.' },
      urgentItems: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            emailId: { type: 'string' },
            title: { type: 'string' },
            whyNow: { type: 'string' },
          },
          required: ['emailId', 'title', 'whyNow'],
        },
      },
      decisionsNeeded: { type: 'array', items: { type: 'string' } },
      riskAlerts: { type: 'array', items: { type: 'string' } },
      quickWins: { type: 'array', items: { type: 'string' } },
    },
    required: ['headline', 'urgentItems', 'decisionsNeeded', 'riskAlerts', 'quickWins'],
  },
  batch_triage: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            emailId: { type: 'string' },
            urgencyScore: { type: 'integer', description: '0 to 100 urgency score.' },
            suggestedCategory: {
              type: 'string',
              enum: ['primary', 'transactions', 'social', 'newsletters', 'personal', 'alerts'],
            },
            actionTag: { type: 'string', description: 'Short 1-2 word action tag like Reply, Approve, Read, Archive.' },
          },
          required: ['emailId', 'urgencyScore', 'suggestedCategory', 'actionTag'],
        },
      },
    },
    required: ['items'],
  },
  contact_insights: {
    type: 'object',
    properties: {
      relationshipSummary: { type: 'string' },
      communicationTone: { type: 'string', enum: ['formal', 'collaborative', 'urgent', 'casual'] },
      openLoops: { type: 'array', items: { type: 'string' } },
      suggestedNextStep: { type: 'string' },
    },
    required: ['relationshipSummary', 'communicationTone', 'openLoops', 'suggestedNextStep'],
  },
  extract_meeting: {
    type: 'object',
    properties: {
      hasMeeting: { type: 'boolean' },
      title: { type: 'string' },
      startIso: { type: 'string', description: 'ISO 8601 date-time string if determinable, else empty string.' },
      durationMinutes: { type: 'integer' },
      location: { type: 'string' },
      attendees: { type: 'array', items: { type: 'string' } },
      notes: { type: 'string' },
    },
    required: ['hasMeeting', 'title', 'startIso', 'durationMinutes', 'location', 'attendees', 'notes'],
  },
  suggest_labels: {
    type: 'object',
    properties: {
      suggestedLabels: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            labelName: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['labelName', 'reason'],
        },
      },
      sieveSuggestion: { type: 'string', description: 'Short plain-English rule idea to auto-file similar emails.' },
    },
    required: ['suggestedLabels', 'sieveSuggestion'],
  },
  polish_subject: {
    type: 'object',
    properties: {
      suggestions: { type: 'array', items: { type: 'string' }, description: 'Exactly 3 crisp, high-clarity subject lines.' },
      clarityScore: { type: 'integer', description: '0 to 100 clarity score for current subject.' },
      tip: { type: 'string' },
    },
    required: ['suggestions', 'clarityScore', 'tip'],
  },
  tone_coach: {
    type: 'object',
    properties: {
      clarityScore: { type: 'integer', description: '0 to 100 score.' },
      detectedTone: { type: 'string' },
      strengths: { type: 'array', items: { type: 'string' } },
      improvements: { type: 'array', items: { type: 'string' } },
      improvedDraft: { type: 'string' },
    },
    required: ['clarityScore', 'detectedTone', 'strengths', 'improvements', 'improvedDraft'],
  },
  summarize_thread: {
    type: 'object',
    properties: {
      overview: { type: 'string', description: 'Crisp catch-up summary of the whole conversation thread.' },
      timeline: { type: 'array', items: { type: 'string' }, description: 'Chronological bullet milestones.' },
      agreements: { type: 'array', items: { type: 'string' }, description: 'Decisions or agreements reached.' },
      openQuestions: { type: 'array', items: { type: 'string' }, description: 'Unresolved questions or blockers.' },
      suggestedNextReply: { type: 'string', description: 'Ready-to-send next reply advancing the thread.' },
    },
    required: ['overview', 'timeline', 'agreements', 'openQuestions', 'suggestedNextReply'],
  },
  draft_contract_risk: {
    type: 'object',
    properties: {
      riskLevel: { type: 'string', enum: ['low', 'medium', 'high'] },
      summary: { type: 'string' },
      financialObligations: { type: 'array', items: { type: 'string' } },
      keyDates: { type: 'array', items: { type: 'string' } },
      hiddenClauses: { type: 'array', items: { type: 'string' } },
    },
    required: ['riskLevel', 'summary', 'financialObligations', 'keyDates', 'hiddenClauses'],
  },
  weekly_insights: {
    type: 'object',
    properties: {
      healthScore: { type: 'integer', description: '0 to 100 inbox health score.' },
      headline: { type: 'string' },
      focusStrategy: { type: 'string' },
      muteCandidates: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            senderEmail: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['senderEmail', 'reason'],
        },
      },
      weeklyGoals: { type: 'array', items: { type: 'string' } },
    },
    required: ['healthScore', 'headline', 'focusStrategy', 'muteCandidates', 'weeklyGoals'],
  },
  digest_newsletter: {
    type: 'object',
    properties: {
      headline: { type: 'string', description: 'Crisp one-sentence magazine TL;DR.' },
      topTakeaways: { type: 'array', items: { type: 'string' }, description: '3-4 key stories or insights.' },
      worthReadingScore: { type: 'integer', description: '0 to 100 signal-to-noise score.' },
      verdict: { type: 'string', enum: ['must_read', 'skim', 'skip_and_archive'] },
    },
    required: ['headline', 'topTakeaways', 'worthReadingScore', 'verdict'],
  },
  explain_headers: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'Plain-language forensic explanation of delivery headers.' },
      routingAssessment: { type: 'string', description: 'Assessment of SMTP hops and relays.' },
      anomalies: { type: 'array', items: { type: 'string' } },
      trustVerdict: { type: 'string', enum: ['authentic', 'review', 'spoof_risk'] },
    },
    required: ['summary', 'routingAssessment', 'anomalies', 'trustVerdict'],
  },
  suggest_storage_cleanup: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      reclaimableEstimate: { type: 'string', description: 'Human estimate like ~18.5 MB.' },
      recommendations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            emailId: { type: 'string' },
            action: { type: 'string', enum: ['delete', 'archive', 'keep'] },
            reason: { type: 'string' },
          },
          required: ['emailId', 'action', 'reason'],
        },
      },
    },
    required: ['summary', 'reclaimableEstimate', 'recommendations'],
  },
  generate_snippet: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      shortcut: { type: 'string', description: 'Short slash command like /followup or /pricing.' },
      category: { type: 'string', enum: ['business', 'personal', 'support', 'security'] },
      body: { type: 'string', description: 'Reusable reply template supporting {{sender_name}}, {{my_name}}, {{date}}.' },
    },
    required: ['name', 'shortcut', 'category', 'body'],
  },
  prioritize_tasks: {
    type: 'object',
    properties: {
      focusHeadline: { type: 'string' },
      orderedIds: { type: 'array', items: { type: 'string' }, description: 'Open task IDs sorted in recommended execution order.' },
      quickWins: { type: 'array', items: { type: 'string' } },
      riskNote: { type: 'string' },
    },
    required: ['focusHeadline', 'orderedIds', 'quickWins', 'riskNote'],
  },
  screener_batch_audit: {
    type: 'object',
    properties: {
      results: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            senderId: { type: 'string' },
            isColdOutreach: { type: 'boolean' },
            coldScore: { type: 'integer' },
            intent: { type: 'string' },
            recommendation: { type: 'string', enum: ['allow', 'screen_carefully', 'block'] },
            reason: { type: 'string' },
          },
          required: ['senderId', 'isColdOutreach', 'coldScore', 'intent', 'recommendation', 'reason'],
        },
      },
    },
    required: ['results'],
  },
  summarize_release: {
    type: 'object',
    properties: {
      headline: { type: 'string', description: 'Short plain-language summary of the release.' },
      highlights: { type: 'array', items: { type: 'string' }, description: '3-5 key features or fixes.' },
      securityFixes: { type: 'array', items: { type: 'string' } },
      breakingChanges: { type: 'array', items: { type: 'string' } },
      upgradeUrgency: { type: 'string', enum: ['recommended', 'optional', 'critical'] },
    },
    required: ['headline', 'highlights', 'securityFixes', 'breakingChanges', 'upgradeUrgency'],
  },
  categorize_contact: {
    type: 'object',
    properties: {
      suggestedGroup: { type: 'string', enum: ['VIP / Executive', 'Engineering', 'Finance / Legal', 'Vendor / Support', 'Newsletter', 'Personal', 'External Prospect'] },
      recommendVip: { type: 'boolean' },
      confidence: { type: 'integer', description: '0 to 100 confidence.' },
      dossierNote: { type: 'string', description: 'One concise private CRM note for this contact.' },
      reason: { type: 'string' },
    },
    required: ['suggestedGroup', 'recommendVip', 'confidence', 'dossierNote', 'reason'],
  },
  detect_deadline_conflicts: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['clear', 'warning', 'conflict'] },
      summary: { type: 'string' },
      conflicts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            items: { type: 'string' },
            risk: { type: 'string' },
            suggestion: { type: 'string' },
          },
          required: ['items', 'risk', 'suggestion'],
        },
      },
      recommendedAction: { type: 'string' },
    },
    required: ['status', 'summary', 'conflicts', 'recommendedAction'],
  },
  summarize_search_results: {
    type: 'object',
    properties: {
      headline: { type: 'string' },
      keyFindings: { type: 'array', items: { type: 'string' } },
      urgentItems: { type: 'array', items: { type: 'string' } },
      citedEmailIds: { type: 'array', items: { type: 'string' } },
    },
    required: ['headline', 'keyFindings', 'urgentItems', 'citedEmailIds'],
  },
  optimize_send_time: {
    type: 'object',
    properties: {
      recommendedIso: { type: 'string', description: 'ISO 8601 UTC timestamp for optimal send window.' },
      recommendedLabel: { type: 'string', description: 'Short human-friendly window label (e.g. Tomorrow 09:30 local).' },
      confidence: { type: 'integer', description: '0 to 100 confidence.' },
      reason: { type: 'string' },
    },
    required: ['recommendedIso', 'recommendedLabel', 'confidence', 'reason'],
  },
  audit_attachment_safety: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['safe', 'caution', 'quarantine'] },
      riskScore: { type: 'integer', description: '0 (safe) to 100 (critical risk).' },
      findings: { type: 'array', items: { type: 'string' } },
      recommendedAction: { type: 'string' },
    },
    required: ['verdict', 'riskScore', 'findings', 'recommendedAction'],
  },
  audit_alias_exposure: {
    type: 'object',
    properties: {
      privacyScore: { type: 'integer', description: '0 to 100 overall alias hygiene score.' },
      summary: { type: 'string' },
      atRiskLabels: { type: 'array', items: { type: 'string' } },
      recommendations: { type: 'array', items: { type: 'string' } },
    },
    required: ['privacyScore', 'summary', 'atRiskLabels', 'recommendations'],
  },
  explain_diagnostics_log: {
    type: 'object',
    properties: {
      healthStatus: { type: 'string', enum: ['healthy', 'warning', 'critical'] },
      summary: { type: 'string' },
      keyEvents: { type: 'array', items: { type: 'string' } },
      hardeningTips: { type: 'array', items: { type: 'string' } },
    },
    required: ['healthStatus', 'summary', 'keyEvents', 'hardeningTips'],
  },
};

function buildPrompt(task: AiTaskType, payload: Record<string, unknown>): { system: string; input: string } {
  const emailText = String(payload.text || '');
  const subject = String(payload.subject || '');
  const sender = String(payload.sender || '');
  const targetLang = String(payload.targetLang || 'English');
  const tone = String(payload.tone || 'professional');
  const userInstruction = String(payload.instruction || '');

  switch (task) {
    case 'summarize':
      return {
        system: 'You are OmniMail AI Executive Summarizer. Answer in the same language as the email (Russian or English). Preserve placeholders like [REDACTED_EMAIL_1] exactly as written.',
        input: `Summarize this email concisely.\nSubject: ${subject}\nFrom: ${sender}\nBody:\n${emailText}`,
      };
    case 'smart_replies':
      return {
        system: 'You are OmniMail Smart Reply assistant. Generate exactly 3 distinct, natural, ready-to-send replies (one positive, one neutral/clarifying, one polite decline) matching the email language. Preserve any [REDACTED_*] tokens verbatim.',
        input: `Generate 3 smart replies for:\nSubject: ${subject}\nFrom: ${sender}\nBody:\n${emailText}`,
      };
    case 'rewrite_tone':
      return {
        system: `You are OmniMail Tone Rewriter. Rewrite the draft email to be "${tone}" while preserving exact facts, intent, language, and any [REDACTED_*] tokens. Return only the rewritten email text with no extra commentary.`,
        input: `Draft to rewrite:\n${emailText}\n\nExtra instruction: ${userInstruction || 'Polish clarity and grammar.'}`,
      };
    case 'extract_actions':
      return {
        system: 'You are OmniMail Task & Deadline Extractor. Extract concrete action items, owners, deadlines, and priority from the email. Respond in the same language as the email. If no owner or deadline is stated, write "Unspecified".',
        input: `Extract action items from:\nSubject: ${subject}\nFrom: ${sender}\nBody:\n${emailText}`,
      };
    case 'translate':
      return {
        system: `You are OmniMail Neural Translator. Translate accurately to ${targetLang}, preserving formatting, paragraph breaks, technical acronyms, and [REDACTED_*] placeholders. Return only the translated text.`,
        input: `Subject: ${subject}\n\n${emailText}`,
      };
    case 'plain_english_rule':
      return {
        system: 'You are an expert in RFC 5228 Sieve email filters (Inbox Zero style). Convert the user\'s plain-language rule (Russian or English) into a structured filter rule JSON object plus a valid Sieve script string. For actionValue with move_to_folder use one of: inbox, archive, spam, trash, snoozed. For set_category use: primary, transactions, social, newsletters, personal, alerts.',
        input: `Convert this plain-language rule into structured filter JSON:\n"${userInstruction}"`,
      };
    case 'phishing_audit':
      return {
        system: 'You are OmniMail Cybersecurity Phishing & BEC Auditor. Analyze sender metadata, Reply-To mismatch, homoglyphs, social engineering pressure, suspicious links, and body copy. Respond in Russian if the email is predominantly Russian, otherwise English.',
        input: `Audit this email for phishing, homoglyph spoofing, BEC, or credential theft:\nSubject: ${subject}\nFrom: ${sender}\nReply-To: ${String(payload.replyTo || 'same')}\nAuth Headers: ${String(payload.authSummary || 'unknown')}\nBody:\n${emailText}`,
      };
    case 'priority_triage':
      return {
        system: 'You are OmniMail Smart Triage Classifier. Score urgency (0-100), pick the best category, recommend the next action, and give one crisp reason in the email language.',
        input: `Triage this email:\nSubject: ${subject}\nFrom: ${sender}\nBody:\n${emailText}`,
      };
    case 'cold_email_detect':
      return {
        system: 'You are OmniMail Cold Outreach & Spam Intent Detector (like Inbox Zero Screener). Evaluate whether a first-time sender is sending unsolicited cold sales/promo outreach vs a genuine personal/business inquiry. Respond in the sender language.',
        input: `Evaluate first-time sender:\nName/Email: ${sender}\nSubject Snippet: ${subject}\nBody/Snippet:\n${emailText}`,
      };
    case 'rag_qa':
      return {
        system: 'You are OmniMail Hybrid RAG Assistant. Answer the user query STRICTLY using only the provided email context chunks. Cite exact email IDs from [ID: ...] markers. Never invent facts not present in the context. Preserve [REDACTED_*] tokens verbatim. Match the user query language.',
        input: `User Question: ${userInstruction}\n\nIndexed Email Context:\n${emailText}`,
      };
    case 'compose_draft':
      return {
        system: `You are OmniMail AI Email Writer. Draft a complete, polished email in a "${tone}" tone matching the language of the prompt. Return only the email body text (no subject line prefix, no markdown fences).`,
        input: `Write an email based on this instruction:\n${userInstruction}\n\nRecipient context: ${sender || 'Colleague'}\nReply context: ${emailText || 'New thread'}`,
      };
    case 'daily_briefing':
      return {
        system: 'You are OmniMail Morning Executive Briefing AI. Synthesize the user\'s inbox into a crisp, actionable briefing strictly grounded in the provided emails. Use exact email IDs from [ID: ...] markers. Respond in Russian if most emails are Russian, otherwise English. Preserve [REDACTED_*] tokens verbatim.',
        input: `Generate an executive inbox briefing for these emails:\n${emailText}`,
      };
    case 'batch_triage':
      return {
        system: 'You are OmniMail Batch Inbox Triage AI. Assign an urgencyScore (0-100), suggestedCategory, and concise actionTag for EVERY email ID listed in the input.',
        input: `Score and classify these emails:\n${emailText}`,
      };
    case 'contact_insights':
      return {
        system: 'You are OmniMail Relationship Intelligence AI. Summarize communication history, tone, unresolved open loops, and recommended next step for this contact based strictly on the provided message history. Match the predominant language of the messages. Preserve [REDACTED_*] tokens.',
        input: `Contact: ${sender}\n\nEmail History:\n${emailText}`,
      };
    case 'extract_meeting':
      return {
        system: 'You are OmniMail Calendar & Meeting Extractor AI. Detect any proposed meeting, flight, call, delivery window, or deadline event in the email. Return hasMeeting=false if none exists. When a date/time is present, format startIso in valid ISO 8601 (assume upcoming year 2026/2027 context if omitted). Respond in the email language.',
        input: `Subject: ${subject}\nFrom: ${sender}\nDate: ${String(payload.date || '')}\nBody:\n${emailText}`,
      };
    case 'suggest_labels':
      return {
        system: 'You are OmniMail Auto-Labeling AI. Pick only labels from the provided Available Labels list that genuinely match this email, give a crisp one-line reason, and propose one short plain-English auto-filing rule. Respond in the email language.',
        input: `Available Labels: ${String(payload.availableLabels || '')}\n\nSubject: ${subject}\nFrom: ${sender}\nBody:\n${emailText}`,
      };
    case 'polish_subject':
      return {
        system: 'You are OmniMail Subject Line Optimizer AI. Given an email draft subject and body, score clarity (0-100), suggest exactly 3 crisp, specific, spam-filter-safe subject lines matching the draft language, and give one actionable tip.',
        input: `Current Subject: ${subject || '(empty)'}\n\nDraft Body:\n${emailText}`,
      };
    case 'tone_coach':
      return {
        system: 'You are OmniMail Executive Writing & Empathy Coach AI. Critique the draft for tone balance, ambiguity, missing CTA, and conciseness. Provide a clarityScore (0-100), detectedTone, 2-3 strengths, 2-3 improvements, and a polished improvedDraft preserving facts and [REDACTED_*] tokens. Match the draft language.',
        input: `Subject: ${subject}\nDraft Body:\n${emailText}`,
      };
    case 'summarize_thread':
      return {
        system: 'You are OmniMail Conversation Thread Catch-Up AI. Synthesize the entire multi-message thread chronologically into an overview, timeline milestones, agreements reached, open questions, and a ready-to-send suggestedNextReply. Match the predominant language of the thread. Preserve [REDACTED_*] tokens verbatim.',
        input: `Thread Subject: ${subject}\n\nMessages:\n${emailText}`,
      };
    case 'draft_contract_risk':
      return {
        system: 'You are OmniMail Legal, Invoice & Clause Risk Auditor AI. Examine the email text for payment obligations, renewal traps, strict deadlines, penalties, liability terms, or anomalies. Be grounded strictly in the provided text. Respond in the email language. Preserve [REDACTED_*] tokens.',
        input: `Audit legal/financial risk in:\nSubject: ${subject}\nFrom: ${sender}\nBody:\n${emailText}`,
      };
    case 'voice_to_email':
      return {
        system: `You are OmniMail Voice-to-Email Transcriber & Polisher AI. Convert rough spoken dictation or shorthand notes into a clear, natural, ready-to-send email body in a "${tone}" tone matching the language of the notes. Return only the polished email body text (no subject line prefix, no markdown fences).`,
        input: `Raw spoken notes / dictation:\n${userInstruction || emailText}\n\nRecipient context: ${sender || 'Colleague'}`,
      };
    case 'weekly_insights':
      return {
        system: 'You are OmniMail Inbox Productivity & Burnout Coach AI. Analyze the user\'s live mailbox KPIs and sender breakdown to produce an inbox healthScore (0-100), headline, actionable focusStrategy, concrete muteCandidates (referencing exact sender emails from the stats), and 3 weeklyGoals. Respond concisely in Russian if most senders/context appear Russian, otherwise English.',
        input: `Inbox Statistics & Sender Breakdown:\n${emailText}`,
      };
    case 'digest_newsletter':
      return {
        system: 'You are OmniMail Newsletter Magazine Editor AI. Distill a newsletter or digest issue into a crisp TL;DR headline, 3-4 top takeaways, a signal-to-noise worthReadingScore (0-100), and a verdict (must_read | skim | skip_and_archive). Match the newsletter language.',
        input: `Newsletter Subject: ${subject}\nSender: ${sender}\n\nBody:\n${emailText}`,
      };
    case 'explain_headers':
      return {
        system: 'You are OmniMail RFC 822 Header Forensics Analyst AI. Translate raw email headers into plain language explaining delivery path, DKIM/SPF/DMARC/ARC alignment, mailer agent, and any spoofing anomalies. Match Russian if the user subject is Russian, otherwise English.',
        input: `Subject: ${subject}\nFrom: ${sender}\n\nRaw RFC 822 Headers:\n${emailText}`,
      };
    case 'suggest_storage_cleanup':
      return {
        system: 'You are OmniMail Storage Reclamation Advisor AI. Analyze the listed heavy messages and newsletters, estimate reclaimable space, and return concrete per-emailId recommendations (delete | archive | keep) with brief rationale. Never recommend deleting encrypted or critical operational alerts unless redundant.',
        input: `Mailbox Storage Inventory:\n${emailText}`,
      };
    case 'draft_follow_up':
      return {
        system: 'You are OmniMail Follow-Up Nudge Writer AI. Write a brief, polite, high-response-rate follow-up reminder message (2-4 short sentences) matching the subject language. Return only the ready-to-send email body text with no commentary or markdown fences.',
        input: `Original Subject: ${subject}\nWaiting On: ${sender}\nContext / Due Note: ${userInstruction || emailText}`,
      };
    case 'generate_snippet':
      return {
        system: 'You are OmniMail Reusable Template Designer AI. Create a concise, natural email snippet template matching the user prompt language, incorporating {{sender_name}}, {{my_name}}, and {{date}} tokens where appropriate, plus a short slash shortcut.',
        input: `Create a reusable email snippet for:\n"${userInstruction}"`,
      };
    case 'prioritize_tasks':
      return {
        system: 'You are OmniMail Executive Task Prioritizer AI. Order the provided open Kanban task IDs from highest impact/urgency to lowest, identify 1-3 quick wins, and highlight the biggest deadline/blocker risk. Respond concisely in the predominant language of the tasks.',
        input: `Open Kanban Tasks:\n${emailText}`,
      };
    case 'screener_batch_audit':
      return {
        system: 'You are OmniMail Bulk Screener Gatekeeper AI. Evaluate EVERY unknown sender listed below for unsolicited cold sales/spam vs legitimate contact. Return one entry per senderId with coldScore (0-100), intent, recommendation (allow | screen_carefully | block), and crisp reason.',
        input: `Pending Screener Senders:\n${emailText}`,
      };
    case 'signature_polish':
      return {
        system: 'You are OmniMail Executive Signature Designer AI. Return a clean, understated, plain-text email signature (3-4 lines max, no markdown fences, no commentary) suitable for the given account name, email, and role context.',
        input: `Account Identity: ${sender}\nExisting Draft / Style Note: ${userInstruction || emailText || 'Clean sovereign professional signature'}`,
      };
    case 'summarize_release':
      return {
        system: 'You are OmniMail Release Notes Analyst AI. Translate raw GitHub release notes into concise, user-friendly highlights, security fixes, breaking changes, and upgrade urgency. Respond in Russian unless the user explicitly asks for English.',
        input: `Release Tag: ${subject}\nRelease Notes:\n${emailText || userInstruction}`,
      };
    case 'draft_out_of_office':
      return {
        system: `You are OmniMail Out-of-Office Auto-Responder AI. Write a polite, crisp, ready-to-use vacation/OOO auto-reply (3-5 sentences, plain text, no markdown fences) in a "${tone}" tone matching the prompt language.`,
        input: `OOO Instructions (dates, backup contact, expectations):\n${userInstruction || emailText}\n\nAccount Identity: ${sender}`,
      };
    case 'categorize_contact':
      return {
        system: 'You are OmniMail CRM Contact Classifier AI. Classify the contact into the best group, decide whether to recommend VIP status (bypass Quiet Hours), and write a one-line private dossier note based strictly on the provided metadata and message snippets. Respond in the predominant message language.',
        input: `Contact: ${sender}\nOrganization: ${String(payload.organization || 'unknown')}\nRecent History:\n${emailText}`,
      };
    case 'compose_quick_reply':
      return {
        system: `You are OmniMail Inline Quick Reply AI. Write a single concise, natural, ready-to-send reply (1-3 short sentences, plain text, no subject line, no markdown fences) matching the email language. Preserve any [REDACTED_*] tokens verbatim.`,
        input: `Replying to:\nFrom: ${sender}\nSubject: ${subject}\nBody:\n${emailText}\n\nUser Hint: ${userInstruction || 'Acknowledge clearly and propose the logical next step.'}`,
      };
    case 'detect_deadline_conflicts':
      return {
        system: 'You are OmniMail Schedule & Deadline Conflict Auditor AI. Compare the open Kanban tasks and upcoming calendar events to detect overlapping commitments, tight travel/deadline collisions, or overloaded days. Respond concisely in the predominant language of the items.',
        input: `Tasks & Calendar Events:\n${emailText}`,
      };
    case 'draft_unsubscribe_request':
      return {
        system: 'You are OmniMail Privacy & GDPR Rights Writer AI. Draft a polite, firm, ready-to-send unsubscribe and data deletion request email body (3-4 short sentences, plain text, no subject prefix, no markdown fences) referencing standard unsubscribe/GDPR Article 17 rights. Match the sender language.',
        input: `Sender: ${sender}\nRecent Subject: ${subject}\nRequest Note: ${userInstruction || 'Unsubscribe me permanently and remove my address from marketing lists.'}`,
      };
    case 'summarize_search_results':
      return {
        system: 'You are OmniMail Filtered Mailbox Digest AI. Synthesize ONLY the provided list of currently filtered emails into a crisp headline, 3-4 key findings, urgent items needing action, and exact citedEmailIds from [ID: ...] markers. Match the user query or predominant email language. Preserve [REDACTED_*] tokens verbatim.',
        input: `Active Filter / Query: ${userInstruction || 'All visible messages'}\n\nMessages:\n${emailText}`,
      };
    case 'generate_calendar_reply':
      return {
        system: `You are OmniMail Calendar RSVP Reply Writer AI. Draft a concise, polite RSVP reply (2-3 sentences, plain text, no subject prefix, no markdown fences) in a "${tone}" tone matching the event title language.`,
        input: `Event: ${subject}\nDetails:\n${emailText}\n\nRSVP Intent: ${userInstruction || 'Accept and confirm attendance'}`,
      };
    case 'optimize_send_time':
      return {
        system: 'You are OmniMail Send-Time Optimizer AI. Recommend the best upcoming business-hours send window (future ISO 8601 UTC timestamp relative to the provided current time) for higher open/reply rates. Provide a concise label and clear reasoning.',
        input: `Subject: ${subject}\nRecipients: ${sender}\nContext:\n${emailText}\nCurrent Time: ${userInstruction || new Date().toISOString()}`,
      };
    case 'audit_attachment_safety':
      return {
        system: 'You are OmniMail Attachment Malware & Spoofing Auditor AI. Evaluate filename extensions (including double extensions), MIME type alignment, TNEF origin, and sender authentication (DKIM/SPF/DMARC/spoof) to return verdict (safe/caution/quarantine), riskScore 0-100, concise findings, and a concrete safe action.',
        input: `Attachment & Sender Context:\n${emailText}`,
      };
    case 'audit_alias_exposure':
      return {
        system: 'You are OmniMail Alias Shield Privacy Auditor AI. Inspect the user masked email aliases (service label, provider, active state, emails received) to score privacy hygiene (0-100), spot high-volume or exposed services, and propose concrete rotation/pausing recommendations.',
        input: `Alias Registry:\n${emailText}`,
      };
    case 'explain_diagnostics_log':
      return {
        system: 'You are OmniMail Sovereign Watchdog & Security Diagnostics AI. Read the sanitized local diagnostics log and provide a clear healthStatus (healthy/warning/critical), plain-language summary, key events, and practical hardening tips.',
        input: `Sanitized Diagnostics Log:\n${emailText}`,
      };
    default:
      return {
        system: 'You are OmniMail AI Assistant.',
        input: emailText || userInstruction,
      };
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const APP_VERSION = '1.7.0';
  const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

  const isSafeGithubRepo = (slug: string): boolean => {
    const trimmed = slug.trim();
    if (!GITHUB_REPO_RE.test(trimmed)) return false;
    const [owner, repo] = trimmed.split('/');
    return Boolean(owner && repo && owner !== '.' && owner !== '..' && repo !== '.' && repo !== '..');
  };

  const compareSemverServer = (a: string, b: string): number => {
    const parse = (raw: string) => {
      const m = raw.trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
      return m ? { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ? m[4].split('.') : [] } : null;
    };
    const pa = parse(a);
    const pb = parse(b);
    if (!pa || !pb) return 0;
    if (pa.major !== pb.major) return pa.major - pb.major;
    if (pa.minor !== pb.minor) return pa.minor - pb.minor;
    if (pa.patch !== pb.patch) return pa.patch - pb.patch;
    if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
    if (pa.pre.length === 0) return 1;
    if (pb.pre.length === 0) return -1;
    const len = Math.max(pa.pre.length, pb.pre.length);
    for (let i = 0; i < len; i++) {
      const ia = pa.pre[i];
      const ib = pb.pre[i];
      if (ia === undefined) return -1;
      if (ib === undefined) return 1;
      const na = /^\d+$/.test(ia) ? Number(ia) : NaN;
      const nb = /^\d+$/.test(ib) ? Number(ib) : NaN;
      if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
      if (ia !== ib) return ia.localeCompare(ib);
    }
    return 0;
  };

  const isHttpsUrl = (raw: unknown): raw is string => {
    if (typeof raw !== 'string') return false;
    try {
      return new URL(raw).protocol === 'https:';
    } catch {
      return false;
    }
  };

  app.get('/api/ai/status', (_req, res) => {
    res.json({
      configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      model: MODEL,
      featuresCount: 42,
      appVersion: APP_VERSION,
    });
  });

  app.get('/api/releases/config', (_req, res) => {
    const rawRepo = (process.env.OMNIMAIL_GITHUB_REPO || '').trim();
    res.json({
      currentVersion: APP_VERSION,
      defaultRepo: isSafeGithubRepo(rawRepo) ? rawRepo : '',
      hasServerToken: Boolean(process.env.GITHUB_TOKEN),
    });
  });

  app.get('/api/releases/check', async (req, res) => {
    const rawRepo = String(req.query.repo || process.env.OMNIMAIL_GITHUB_REPO || '').trim();
    const channel = String(req.query.channel || 'stable').trim().toLowerCase();

    if (channel !== 'stable' && channel !== 'beta') {
      res.status(400).json({ ok: false, error: 'Invalid channel. Use "stable" or "beta".' });
      return;
    }

    if (!rawRepo) {
      res.json({
        ok: true,
        status: 'unconfigured',
        currentVersion: APP_VERSION,
        channel,
        latest: null,
        releases: [],
      });
      return;
    }

    if (!isSafeGithubRepo(rawRepo)) {
      res.status(400).json({ ok: false, error: 'Invalid repository slug. Expected "owner/repo".' });
      return;
    }

    const [owner, repo] = rawRepo.split('/');
    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=10`;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': `OmniMail-Updater/${APP_VERSION}`,
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const ghRes = await fetch(apiUrl, { headers, signal: controller.signal });
      if (ghRes.status === 404) {
        res.json({
          ok: true,
          status: 'repo_not_found',
          currentVersion: APP_VERSION,
          repo: `${owner}/${repo}`,
          channel,
          latest: null,
          releases: [],
        });
        return;
      }
      if (!ghRes.ok) {
        res.status(ghRes.status >= 400 && ghRes.status < 600 ? ghRes.status : 502).json({
          ok: false,
          error: `GitHub Releases API returned HTTP ${ghRes.status}.`,
        });
        return;
      }

      const rawList = await ghRes.json();
      if (!Array.isArray(rawList)) {
        res.status(502).json({ ok: false, error: 'Unexpected GitHub API response format.' });
        return;
      }

      const normalized = rawList
        .filter((r: any) => r && !r.draft && (channel === 'beta' || !r.prerelease))
        .map((r: any) => ({
          tag: String(r.tag_name || ''),
          version: String(r.tag_name || '').replace(/^v/i, ''),
          name: String(r.name || r.tag_name || 'Release'),
          body: String(r.body || ''),
          prerelease: Boolean(r.prerelease),
          publishedAt: String(r.published_at || r.created_at || ''),
          htmlUrl: isHttpsUrl(r.html_url) ? r.html_url : '',
          assets: Array.isArray(r.assets)
            ? r.assets
                .filter((a: any) => a && typeof a.name === 'string' && isHttpsUrl(a.browser_download_url))
                .map((a: any) => ({
                  name: String(a.name),
                  sizeBytes: Number(a.size || 0),
                  downloadUrl: String(a.browser_download_url),
                  contentType: typeof a.content_type === 'string' ? a.content_type : undefined,
                }))
            : [],
        }))
        .slice(0, 5);

      if (normalized.length === 0) {
        res.json({
          ok: true,
          status: 'no_releases',
          currentVersion: APP_VERSION,
          repo: `${owner}/${repo}`,
          channel,
          latest: null,
          releases: [],
        });
        return;
      }

      const latest = normalized[0];
      const hasUpdate = compareSemverServer(latest.version, APP_VERSION) > 0;
      res.json({
        ok: true,
        status: hasUpdate ? 'update_available' : 'up_to_date',
        currentVersion: APP_VERSION,
        repo: `${owner}/${repo}`,
        channel,
        latest,
        releases: normalized,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error && err.name === 'AbortError'
        ? 'Timed out while contacting GitHub Releases API.'
        : err instanceof Error
        ? err.message
        : 'Unable to reach GitHub Releases API.';
      res.status(502).json({ ok: false, error: msg });
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/ai/task', async (req, res) => {
    try {
      const { task, payload } = req.body as { task?: AiTaskType; payload?: Record<string, unknown> };
      if (!task || !payload) {
        res.status(400).json({ error: 'Missing task or payload.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured in server secrets. Configure it in Settings > Secrets to run AI tasks.',
        });
        return;
      }

      const { system, input } = buildPrompt(task, payload);
      const schema = JSON_SCHEMAS[task];

      const interaction = await ai.interactions.create({
        model: MODEL,
        input,
        system_instruction: system,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        ...(schema
          ? {
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema,
              },
            }
          : {}),
      });

      const outputText = interaction.output_text?.trim() || '';
      if (!outputText) {
        res.status(502).json({ error: 'Model returned an empty response.' });
        return;
      }

      if (schema) {
        try {
          const parsed = JSON.parse(outputText);
          res.json({ ok: true, task, model: MODEL, data: parsed });
          return;
        } catch {
          res.json({ ok: true, task, model: MODEL, text: outputText });
          return;
        }
      }

      res.json({ ok: true, task, model: MODEL, text: outputText });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unexpected server error during AI request.';
      const status = (err as { status?: number })?.status || 500;
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OmniMail server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
