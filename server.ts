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
  | 'tone_coach';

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

  app.get('/api/ai/status', (_req, res) => {
    res.json({
      configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      model: MODEL,
      featuresCount: 18,
    });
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
