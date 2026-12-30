/**
 * OmniMail AI Mail Commander — Deterministic Plan Normalizer, Target Resolver,
 * Mailbox Search Tool Helper, and Offline Bilingual Intent Engine (RU / EN).
 */

import { EmailCategory, EmailFolder, EmailMessage } from '../types/mail';
import {
  AttachedDocument,
  ContractRiskAudit,
  SemanticDocMailDiff,
  ExtractedDocTask,
  CalibratedToneResult,
  ExecutiveDocSummary,
  MeetingAgendaResult,
  GeneratedDocumentTemplate,
  DocSecretAuditResult,
  computeDocumentHash,
  classifyDocumentCategory,
  auditContractRisks,
  compareDocWithEmailThread,
  extractTasksFromDocument,
  scanDocumentForSecretsAndPii,
  calibrateEmailDraftTone,
  generateExecutiveDocSummary,
  generateMeetingAgendaFromDoc,
  generateLegalBusinessTemplate,
  translateBilingualLegalText,
} from './documentIntelligence';

export type MailCommandActionType =
  | 'filter_search'
  | 'open_email'
  | 'mark_read'
  | 'mark_unread'
  | 'star_emails'
  | 'unstar_emails'
  | 'archive_emails'
  | 'trash_emails'
  | 'snooze_emails'
  | 'apply_label'
  | 'create_task'
  | 'add_follow_up'
  | 'create_sieve_rule'
  | 'compose_draft'
  | 'export_mbox'
  | 'analyze_document'
  | 'compare_document_with_mail'
  | 'extract_document_tasks'
  | 'insert_doc_summary_to_draft'
  | 'audit_doc_secrets'
  | 'translate_document_or_mail'
  | 'calibrate_tone'
  | 'generate_agenda_from_doc'
  | 'generate_document_template'
  | 'export_doc_audit_report';

export type MailCommandRisk = 'safe_read' | 'safe_mutate' | 'requires_approval';

export interface MailCommandTargetSelector {
  emailIds?: string[];
  fromQuery?: string;
  subjectQuery?: string;
  folder?: EmailFolder;
  category?: EmailCategory;
  unreadOnly?: boolean;
  starredOnly?: boolean;
  spoofOnly?: boolean;
  hasAttachmentOnly?: boolean;
  keywordQuery?: string;
  useSelectedEmail?: boolean;
}

export interface MailCommandAction {
  id: string;
  type: MailCommandActionType;
  title: string;
  risk: MailCommandRisk;
  target?: MailCommandTargetSelector;
  searchQuery?: string;
  folder?: EmailFolder;
  category?: EmailCategory;
  labelName?: string;
  labelColor?: string;
  snoozeLabel?: string;
  taskTitle?: string;
  taskPriority?: 'high' | 'medium' | 'low';
  taskDeadline?: string;
  ruleName?: string;
  ruleConditionField?: 'from' | 'subject' | 'body' | 'header';
  ruleConditionOperator?: 'contains' | 'equals' | 'endsWith' | 'regex';
  ruleConditionValue?: string;
  ruleActionType?: 'move_to_folder' | 'set_category' | 'mark_read' | 'star' | 'assign_label' | 'auto_trash';
  ruleActionValue?: string;
  draftTo?: string[];
  draftSubject?: string;
  draftBody?: string;
  docId?: string;
  docName?: string;
  docAuditResult?: ContractRiskAudit;
  docCompareResult?: SemanticDocMailDiff;
  extractedTasks?: ExtractedDocTask[];
  calibratedToneResult?: CalibratedToneResult;
  executiveSummaryResult?: ExecutiveDocSummary;
  meetingAgendaResult?: MeetingAgendaResult;
  generatedTemplateResult?: GeneratedDocumentTemplate;
  secretAuditResult?: DocSecretAuditResult;
  translatedResult?: { sourceLang: string; targetLang: string; translatedText: string };
}

export interface CompactMailboxItem {
  id: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  date: string;
  folder: EmailFolder;
  category: EmailCategory;
  isRead: boolean;
  isStarred: boolean;
  hasAttachments: boolean;
  hasSpoof: boolean;
  isEncrypted: boolean;
  otpCode?: string;
  snippet: string;
}

export interface CommanderChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface CommanderPlanResponse {
  reply: string;
  actions: MailCommandAction[];
  toolsUsed?: string[];
}

const VALID_FOLDERS = new Set<EmailFolder>([
  'inbox',
  'starred',
  'snoozed',
  'sent',
  'outbox',
  'drafts',
  'archive',
  'spam',
  'trash',
  'screener',
]);

const VALID_CATEGORIES = new Set<EmailCategory>([
  'all',
  'primary',
  'transactions',
  'social',
  'newsletters',
  'personal',
  'alerts',
]);

const VALID_ACTION_TYPES = new Set<MailCommandActionType>([
  'filter_search',
  'open_email',
  'mark_read',
  'mark_unread',
  'star_emails',
  'unstar_emails',
  'archive_emails',
  'trash_emails',
  'snooze_emails',
  'apply_label',
  'create_task',
  'add_follow_up',
  'create_sieve_rule',
  'compose_draft',
  'export_mbox',
  'analyze_document',
  'compare_document_with_mail',
  'extract_document_tasks',
  'insert_doc_summary_to_draft',
  'audit_doc_secrets',
  'translate_document_or_mail',
  'calibrate_tone',
  'generate_agenda_from_doc',
  'generate_document_template',
  'export_doc_audit_report',
]);

export function classifyActionRisk(type: MailCommandActionType): MailCommandRisk {
  if (
    type === 'filter_search' ||
    type === 'open_email' ||
    type === 'export_mbox' ||
    type === 'analyze_document' ||
    type === 'compare_document_with_mail' ||
    type === 'audit_doc_secrets' ||
    type === 'export_doc_audit_report'
  ) {
    return 'safe_read';
  }
  if (
    type === 'trash_emails' ||
    type === 'create_sieve_rule' ||
    type === 'compose_draft' ||
    type === 'insert_doc_summary_to_draft' ||
    type === 'generate_document_template'
  ) {
    return 'requires_approval';
  }
  return 'safe_mutate';
}

export function buildCompactMailboxIndex(
  emails: EmailMessage[],
  selectedEmailId?: string | null,
  limit = 35
): CompactMailboxItem[] {
  const ordered = [...emails].sort((a, b) => {
    if (selectedEmailId) {
      if (a.id === selectedEmailId && b.id !== selectedEmailId) return -1;
      if (b.id === selectedEmailId && a.id !== selectedEmailId) return 1;
    }
    if (a.folder === 'inbox' && b.folder !== 'inbox') return -1;
    if (b.folder === 'inbox' && a.folder !== 'inbox') return 1;
    return new Date(b.date).getTime() - new Date(a.date).getTime();
  });

  return ordered.slice(0, Math.max(1, limit)).map((m) => ({
    id: m.id,
    fromName: m.from.name,
    fromEmail: m.from.email,
    subject: m.subject,
    date: m.date,
    folder: m.folder,
    category: m.category,
    isRead: m.isRead,
    isStarred: m.isStarred,
    hasAttachments: m.attachments.length > 0,
    hasSpoof: Boolean(m.securityRadar?.hasHomoglyphSpoof || m.securityRadar?.fromReplyToMismatch),
    isEncrypted: Boolean(m.securityRadar?.isEncrypted),
    otpCode: m.extractedEntities?.otpCode?.code,
    snippet: (m.previewSnippet || m.bodyPlain || '').replace(/\s+/g, ' ').slice(0, 220),
  }));
}

export function searchCompactMailbox(
  items: CompactMailboxItem[],
  params: {
    query?: string;
    folder?: string;
    category?: string;
    unreadOnly?: boolean;
    spoofOnly?: boolean;
    hasAttachmentsOnly?: boolean;
    limit?: number;
  }
): CompactMailboxItem[] {
  const q = (params.query || '').trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

  const filtered = items.filter((item) => {
    if (params.folder && params.folder !== 'all' && item.folder !== params.folder) return false;
    if (params.category && params.category !== 'all' && item.category !== params.category) return false;
    if (params.unreadOnly && item.isRead) return false;
    if (params.spoofOnly && !item.hasSpoof) return false;
    if (params.hasAttachmentsOnly && !item.hasAttachments) return false;
    if (tokens.length === 0) return true;
    const haystack = `${item.fromName} ${item.fromEmail} ${item.subject} ${item.snippet} ${item.otpCode || ''}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });

  return filtered.slice(0, Math.min(Math.max(1, Number(params.limit || 12)), 25));
}

export function resolveTargetEmails(
  emails: EmailMessage[],
  selector?: MailCommandTargetSelector,
  selectedEmail?: EmailMessage | null
): EmailMessage[] {
  if (!selector) {
    return selectedEmail ? [selectedEmail] : [];
  }

  if (selector.useSelectedEmail && selectedEmail) {
    return [selectedEmail];
  }

  const hasExplicitIds = Array.isArray(selector.emailIds) && selector.emailIds.length > 0;
  const idSet = new Set(hasExplicitIds ? selector.emailIds : []);

  const hasFilterCriteria = Boolean(
    selector.fromQuery ||
      selector.subjectQuery ||
      selector.folder ||
      selector.category ||
      selector.unreadOnly ||
      selector.starredOnly ||
      selector.spoofOnly ||
      selector.hasAttachmentOnly ||
      selector.keywordQuery
  );

  if (hasExplicitIds) {
    const exact = emails.filter((m) => idSet.has(m.id));
    if (exact.length > 0 || !hasFilterCriteria) {
      return exact;
    }
  }

  if (!hasFilterCriteria) {
    return selectedEmail ? [selectedEmail] : [];
  }

  const fromQ = (selector.fromQuery || '').trim().toLowerCase();
  const subjQ = (selector.subjectQuery || '').trim().toLowerCase();
  const kwQ = (selector.keywordQuery || '').trim().toLowerCase();

  return emails.filter((m) => {
    if (selector.folder && m.folder !== selector.folder) return false;
    if (selector.category && selector.category !== 'all' && m.category !== selector.category) return false;
    if (selector.unreadOnly && m.isRead) return false;
    if (selector.starredOnly && !m.isStarred) return false;
    if (
      selector.spoofOnly &&
      !(
        m.securityRadar?.hasHomoglyphSpoof ||
        m.securityRadar?.fromReplyToMismatch ||
        m.securityRadar?.dkim === 'fail'
      )
    ) {
      return false;
    }
    if (selector.hasAttachmentOnly && m.attachments.length === 0) return false;
    if (fromQ) {
      const senderStr = `${m.from.name} ${m.from.email}`.toLowerCase();
      if (!senderStr.includes(fromQ)) return false;
    }
    if (subjQ && !m.subject.toLowerCase().includes(subjQ)) return false;
    if (kwQ) {
      const corpus = `${m.from.name} ${m.from.email} ${m.subject} ${m.bodyPlain} ${m.previewSnippet}`.toLowerCase();
      if (!corpus.includes(kwQ)) return false;
    }
    return true;
  });
}

export function normalizePlannedActions(rawActions: unknown[]): MailCommandAction[] {
  if (!Array.isArray(rawActions)) return [];
  const normalized: MailCommandAction[] = [];

  rawActions.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as Record<string, unknown>;
    const rawType = String(item.type || '') as MailCommandActionType;
    if (!VALID_ACTION_TYPES.has(rawType)) return;

    const rawTarget =
      item.target && typeof item.target === 'object' ? (item.target as Record<string, unknown>) : undefined;

    const target: MailCommandTargetSelector | undefined = rawTarget
      ? {
          emailIds: Array.isArray(rawTarget.emailIds)
            ? rawTarget.emailIds.map((x) => String(x)).filter(Boolean)
            : undefined,
          fromQuery: typeof rawTarget.fromQuery === 'string' ? rawTarget.fromQuery.trim() || undefined : undefined,
          subjectQuery:
            typeof rawTarget.subjectQuery === 'string' ? rawTarget.subjectQuery.trim() || undefined : undefined,
          folder: VALID_FOLDERS.has(rawTarget.folder as EmailFolder)
            ? (rawTarget.folder as EmailFolder)
            : undefined,
          category: VALID_CATEGORIES.has(rawTarget.category as EmailCategory)
            ? (rawTarget.category as EmailCategory)
            : undefined,
          unreadOnly: typeof rawTarget.unreadOnly === 'boolean' ? rawTarget.unreadOnly : undefined,
          starredOnly: typeof rawTarget.starredOnly === 'boolean' ? rawTarget.starredOnly : undefined,
          spoofOnly: typeof rawTarget.spoofOnly === 'boolean' ? rawTarget.spoofOnly : undefined,
          hasAttachmentOnly:
            typeof rawTarget.hasAttachmentOnly === 'boolean' ? rawTarget.hasAttachmentOnly : undefined,
          keywordQuery:
            typeof rawTarget.keywordQuery === 'string' ? rawTarget.keywordQuery.trim() || undefined : undefined,
          useSelectedEmail:
            typeof rawTarget.useSelectedEmail === 'boolean' ? rawTarget.useSelectedEmail : undefined,
        }
      : undefined;

    const folderVal = VALID_FOLDERS.has(item.folder as EmailFolder) ? (item.folder as EmailFolder) : undefined;
    const categoryVal = VALID_CATEGORIES.has(item.category as EmailCategory)
      ? (item.category as EmailCategory)
      : undefined;

    const taskPriority =
      item.taskPriority === 'high' || item.taskPriority === 'medium' || item.taskPriority === 'low'
        ? item.taskPriority
        : 'medium';

    const ruleConditionField =
      item.ruleConditionField === 'from' ||
      item.ruleConditionField === 'subject' ||
      item.ruleConditionField === 'body' ||
      item.ruleConditionField === 'header'
        ? item.ruleConditionField
        : 'subject';

    const ruleConditionOperator =
      item.ruleConditionOperator === 'contains' ||
      item.ruleConditionOperator === 'equals' ||
      item.ruleConditionOperator === 'endsWith' ||
      item.ruleConditionOperator === 'regex'
        ? item.ruleConditionOperator
        : 'contains';

    const ruleActionType =
      item.ruleActionType === 'move_to_folder' ||
      item.ruleActionType === 'set_category' ||
      item.ruleActionType === 'mark_read' ||
      item.ruleActionType === 'star' ||
      item.ruleActionType === 'assign_label' ||
      item.ruleActionType === 'auto_trash'
        ? item.ruleActionType
        : 'move_to_folder';

    normalized.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id : `act_${Date.now()}_${idx}`,
      type: rawType,
      title:
        typeof item.title === 'string' && item.title.trim()
          ? item.title.trim()
          : `Execute ${rawType.replace(/_/g, ' ')}`,
      risk: classifyActionRisk(rawType),
      target,
      searchQuery: typeof item.searchQuery === 'string' ? item.searchQuery.trim() : undefined,
      folder: folderVal,
      category: categoryVal,
      labelName: typeof item.labelName === 'string' ? item.labelName.trim() : undefined,
      labelColor: typeof item.labelColor === 'string' ? item.labelColor.trim() : undefined,
      snoozeLabel: typeof item.snoozeLabel === 'string' ? item.snoozeLabel.trim() : undefined,
      taskTitle: typeof item.taskTitle === 'string' ? item.taskTitle.trim() : undefined,
      taskPriority,
      taskDeadline: typeof item.taskDeadline === 'string' ? item.taskDeadline.trim() : undefined,
      ruleName: typeof item.ruleName === 'string' ? item.ruleName.trim() : undefined,
      ruleConditionField,
      ruleConditionOperator,
      ruleConditionValue:
        typeof item.ruleConditionValue === 'string' ? item.ruleConditionValue.trim() : undefined,
      ruleActionType,
      ruleActionValue: typeof item.ruleActionValue === 'string' ? item.ruleActionValue.trim() : undefined,
      draftTo: Array.isArray(item.draftTo) ? item.draftTo.map((v) => String(v).trim()).filter(Boolean) : undefined,
      draftSubject: typeof item.draftSubject === 'string' ? item.draftSubject.trim() : undefined,
      draftBody: typeof item.draftBody === 'string' ? item.draftBody : undefined,
      docId: typeof item.docId === 'string' ? item.docId : undefined,
      docName: typeof item.docName === 'string' ? item.docName : undefined,
      docAuditResult:
        item.docAuditResult && typeof item.docAuditResult === 'object'
          ? (item.docAuditResult as ContractRiskAudit)
          : undefined,
      docCompareResult:
        item.docCompareResult && typeof item.docCompareResult === 'object'
          ? (item.docCompareResult as SemanticDocMailDiff)
          : undefined,
      extractedTasks: Array.isArray(item.extractedTasks)
        ? (item.extractedTasks as ExtractedDocTask[])
        : undefined,
      calibratedToneResult:
        item.calibratedToneResult && typeof item.calibratedToneResult === 'object'
          ? (item.calibratedToneResult as CalibratedToneResult)
          : undefined,
      executiveSummaryResult:
        item.executiveSummaryResult && typeof item.executiveSummaryResult === 'object'
          ? (item.executiveSummaryResult as ExecutiveDocSummary)
          : undefined,
      meetingAgendaResult:
        item.meetingAgendaResult && typeof item.meetingAgendaResult === 'object'
          ? (item.meetingAgendaResult as MeetingAgendaResult)
          : undefined,
      generatedTemplateResult:
        item.generatedTemplateResult && typeof item.generatedTemplateResult === 'object'
          ? (item.generatedTemplateResult as GeneratedDocumentTemplate)
          : undefined,
      secretAuditResult:
        item.secretAuditResult && typeof item.secretAuditResult === 'object'
          ? (item.secretAuditResult as DocSecretAuditResult)
          : undefined,
      translatedResult:
        item.translatedResult && typeof item.translatedResult === 'object'
          ? (item.translatedResult as { sourceLang: string; targetLang: string; translatedText: string })
          : undefined,
    });
  });

  return normalized;
}

/**
 * Deterministic bilingual (Russian / English) offline parser used in AirgappedLocalOnly mode
 * or when cloud inference is temporarily unreachable.
 */
export function parseOfflineCommanderInstruction(
  instruction: string,
  emails: EmailMessage[],
  selectedEmail?: EmailMessage | null,
  attachedDocs?: AttachedDocument[]
): CommanderPlanResponse {
  const raw = instruction.trim();
  const lower = raw.toLowerCase();
  const actions: MailCommandAction[] = [];

  const mentionsCurrent =
    /(это|текущ|выбран|открыт|this\s+email|selected|current)/i.test(lower) && Boolean(selectedEmail);

  // Determine active document from attachments or selected email
  const activeDoc: AttachedDocument | undefined =
    attachedDocs && attachedDocs.length > 0
      ? attachedDocs[0]
      : selectedEmail?.attachments && selectedEmail.attachments.length > 0
      ? {
          id: selectedEmail.attachments[0].id,
          name: selectedEmail.attachments[0].name || selectedEmail.attachments[0].fileName || 'attachment',
          type: selectedEmail.attachments[0].type || selectedEmail.attachments[0].mimeType || 'text/plain',
          sizeBytes: selectedEmail.attachments[0].size || selectedEmail.attachments[0].sizeBytes || 0,
          textSnippet: selectedEmail.attachments[0].textContent || selectedEmail.bodyPlain || '',
          category: classifyDocumentCategory(
            selectedEmail.attachments[0].name || selectedEmail.attachments[0].fileName || 'attachment',
            selectedEmail.attachments[0].type || selectedEmail.attachments[0].mimeType
          ),
          hash: computeDocumentHash(
            selectedEmail.attachments[0].textContent || selectedEmail.attachments[0].name || selectedEmail.attachments[0].fileName || 'attachment'
          ),
          addedAt: new Date().toISOString(),
        }
      : selectedEmail?.bodyPlain && selectedEmail.bodyPlain.length > 40
      ? {
          id: `email_doc_${selectedEmail.id}`,
          name: `${selectedEmail.subject.slice(0, 32)}.eml`,
          type: 'message/rfc822',
          sizeBytes: selectedEmail.bodyPlain.length,
          textSnippet: selectedEmail.bodyPlain,
          category: 'contract',
          hash: computeDocumentHash(selectedEmail.bodyPlain),
          addedAt: new Date().toISOString(),
        }
      : undefined;

  // 1. AI Contract Risk & Red-Flag Scanner
  const isContractRiskIntent =
    /(договор|контракт|риск|кабальн|штраф|неустойк|пени|ответственност|подводн|красн.*флаг|red\s*flag|audit\s+contract|contract\s+risk)/i.test(
      lower
    );
  if (isContractRiskIntent && activeDoc) {
    const audit = auditContractRisks(activeDoc.textSnippet, activeDoc.name);
    actions.push({
      id: `doc_audit_${Date.now()}`,
      type: 'analyze_document',
      title: `Аудит рисков и кабальных условий: ${activeDoc.name} (Индекс риска: ${audit.overallRiskScore}/100)`,
      risk: 'safe_read',
      docId: activeDoc.id,
      docName: activeDoc.name,
      docAuditResult: audit,
    });
  }

  // 2. AI Semantic Doc-to-Mail Cross-Reference / Diff
  const isCompareDocIntent =
    /(сравни|расхожден|разногласи|дифф|сверк|нестыковк|противореч|compare\s+doc|contract\s+diff|verify\s+terms)/i.test(
      lower
    );
  if (isCompareDocIntent && activeDoc) {
    const emailText = selectedEmail
      ? `${selectedEmail.subject}\n${selectedEmail.bodyPlain}`
      : emails[0]?.bodyPlain || '';
    const diff = compareDocWithEmailThread(activeDoc.textSnippet, emailText, activeDoc.name);
    actions.push({
      id: `doc_diff_${Date.now()}`,
      type: 'compare_document_with_mail',
      title: `Сверка документа «${activeDoc.name}» с перепиской (${diff.discrepancies.length} расхождений)`,
      risk: 'safe_read',
      docId: activeDoc.id,
      docName: activeDoc.name,
      docCompareResult: diff,
    });
  }

  // 3. AI Task & Milestone Extractor from Document
  const isDocTasksIntent =
    /(задач.*(из|по)\s*(документ|договор|файл)|поручени.*(из|по)|extract\s+tasks|doc\s+tasks)/i.test(lower);
  if (isDocTasksIntent && activeDoc) {
    const extracted = extractTasksFromDocument(activeDoc.textSnippet, activeDoc.name);
    actions.push({
      id: `doc_tasks_${Date.now()}`,
      type: 'extract_document_tasks',
      title: `Извлечь ${extracted.length} задач(и) из «${activeDoc.name}» в Канбан`,
      risk: 'safe_mutate',
      docId: activeDoc.id,
      docName: activeDoc.name,
      extractedTasks: extracted,
    });
  }

  // 4. AI Secret & PII Pre-Flight Scanner
  const isSecretAuditIntent =
    /(утечк|секрет|парол|токен|ключ|pii|leak|secret\s+scan|pre-flight)/i.test(lower);
  if (isSecretAuditIntent && activeDoc) {
    const scan = scanDocumentForSecretsAndPii(activeDoc.textSnippet, activeDoc.name);
    actions.push({
      id: `doc_secrets_${Date.now()}`,
      type: 'audit_doc_secrets',
      title: `Pre-flight аудит утечек в «${activeDoc.name}» (${scan.isClean ? 'Чисто: утечек нет' : `Найдено ${scan.findings.length} утечек`})`,
      risk: 'safe_read',
      docId: activeDoc.id,
      docName: activeDoc.name,
      secretAuditResult: scan,
    });
  }

  // 5. AI Multi-Format Document Summarizer & Executive Brief
  const isDocSummaryIntent =
    /(резюме|бриф|executive\s+summary|кратко.*(документ|договор|файл)|суть\s+документа)/i.test(lower);
  if (isDocSummaryIntent && activeDoc) {
    const summary = generateExecutiveDocSummary(activeDoc.textSnippet, activeDoc.name);
    actions.push({
      id: `doc_summary_${Date.now()}`,
      type: 'insert_doc_summary_to_draft',
      title: `Executive Brief: «${activeDoc.name}» (вставить в черновик)`,
      risk: 'requires_approval',
      docId: activeDoc.id,
      docName: activeDoc.name,
      executiveSummaryResult: summary,
      draftSubject: `Executive Brief: ${activeDoc.name}`,
      draftBody: `Executive Brief по документу «${activeDoc.name}»:\n\n${summary.headline}\n\nКлючевые даты:\n${summary.criticalDates
        .map((d) => `• ${d.date}: ${d.description}`)
        .join('\n')}\n\nФинансовые параметры:\n${summary.financialFigures
        .map((f) => `• ${f.label}: ${f.amount}`)
        .join('\n')}\n\nСледующие шаги:\n${summary.nextSteps.map((s) => `• ${s}`).join('\n')}`,
    });
  }

  // 6. AI Tone & Diplomacy Calibrator
  const isToneIntent =
    /(откалибруй|тон|дипломатичн|тверд|ассертивн|вежлив|срочн|дружелюб|calibrate\s+tone|diplomatic|assertive|friendly|urgent)/i.test(
      lower
    ) && !isContractRiskIntent;
  if (isToneIntent) {
    const targetTone = /(тверд|ассертивн|настойчив|жестк|assertive)/i.test(lower)
      ? 'assertive'
      : /(срочн|неотложн|urgent)/i.test(lower)
      ? 'urgent'
      : /(дружелюб|тепл|friendly)/i.test(lower)
      ? 'friendly'
      : 'diplomatic';
    const draftText = selectedEmail?.bodyPlain || activeDoc?.textSnippet || raw;
    const toneResult = calibrateEmailDraftTone(draftText, targetTone);
    actions.push({
      id: `doc_tone_${Date.now()}`,
      type: 'calibrate_tone',
      title: `Калибровка тона на «${targetTone.toUpperCase()}» (${toneResult.changeRationale})`,
      risk: 'safe_mutate',
      calibratedToneResult: toneResult,
      draftBody: toneResult.calibratedText,
    });
  }

  // 7. AI Meeting Agenda & Decision Points (.ics)
  const isAgendaIntent =
    /(повестк|совещан|встреч.*по\s+(документ|договор|файл)|agenda|meeting.*agenda|ics)/i.test(lower);
  if (isAgendaIntent && activeDoc) {
    const agenda = generateMeetingAgendaFromDoc(activeDoc.textSnippet, activeDoc.name);
    actions.push({
      id: `doc_agenda_${Date.now()}`,
      type: 'generate_agenda_from_doc',
      title: `Сформировать повестку встречи по «${activeDoc.name}» (.ics кадендарь)`,
      risk: 'safe_mutate',
      docId: activeDoc.id,
      docName: activeDoc.name,
      meetingAgendaResult: agenda,
    });
  }

  // 8. AI Sovereign Legal Template Composer
  const isTemplateIntent =
    /(создай\s+шаблон|шаблон|сделай\s+акт|составь\s+nda|претензи|коммерческ.*предложен|соглашени|template|nda)/i.test(
      lower
    );
  if (isTemplateIntent) {
    const templateType = /(акт|выполненных\s+работ)/i.test(lower)
      ? 'acceptance_act'
      : /(претензи|неустойк|claim)/i.test(lower)
      ? 'claim_notice'
      : /(коммерческ|кп|proposal)/i.test(lower)
      ? 'commercial_proposal'
      : /(nda|конфиденциальн)/i.test(lower)
      ? 'nda'
      : 'service_agreement';
    const clientName = selectedEmail ? selectedEmail.from.name : 'Партнер';
    const tpl = generateLegalBusinessTemplate(templateType, { clientName });
    actions.push({
      id: `doc_tpl_${Date.now()}`,
      type: 'generate_document_template',
      title: `Сформировать юридический шаблон: «${tpl.title}»`,
      risk: 'requires_approval',
      generatedTemplateResult: tpl,
      draftSubject: tpl.title,
      draftBody: tpl.markdownContent,
    });
  }

  // 9. AI Bilingual Legal & Business Translator
  const isTranslateIntent = /(переведи|перевод|translate)/i.test(lower);
  if (isTranslateIntent && (activeDoc || selectedEmail)) {
    const textToTranslate = activeDoc?.textSnippet || selectedEmail?.bodyPlain || '';
    const targetLang = /(англ|english|en)/i.test(lower) ? 'en' : 'ru';
    const translated = translateBilingualLegalText(textToTranslate, targetLang);
    actions.push({
      id: `doc_trans_${Date.now()}`,
      type: 'translate_document_or_mail',
      title: `Юридический перевод на ${targetLang.toUpperCase()} (${textToTranslate.slice(0, 30)}...)`,
      risk: 'safe_mutate',
      translatedResult: {
        sourceLang: targetLang === 'en' ? 'ru' : 'en',
        targetLang,
        translatedText: translated,
      },
      draftBody: translated,
    });
  }

  // 10. Document Markdown & Audit Report Exporter
  const isExportAuditIntent = /(экспорт.*отчет|скачать.*отчет|export.*audit|audit.*report)/i.test(lower);
  if (isExportAuditIntent && activeDoc) {
    actions.push({
      id: `doc_export_${Date.now()}`,
      type: 'export_doc_audit_report',
      title: `Экспортировать суверенный отчет аудита: ${activeDoc.name} (.md)`,
      risk: 'safe_read',
      docId: activeDoc.id,
      docName: activeDoc.name,
    });
  }

  const isUnreadIntent = /(непрочит|unread)/i.test(lower);
  const isNewsletterIntent = /(рассыл|newsletter|дайджест|feed)/i.test(lower);
  const isSpoofIntent = /(фишинг|спуф|поддел|spoof|phish)/i.test(lower);
  const isStarIntent = /(звезд|избран|важн|star)/i.test(lower);
  const isArchiveIntent = /(архив|убери\s+из\s+входящ|archive)/i.test(lower);
  const isTrashIntent = /(удали|в\s+корзин|корзин|очисти\s+спам|trash|delete)/i.test(lower);
  const isMarkReadIntent =
    /(прочитан|mark\s+read)/i.test(lower) && !/(покажи|найди|фильтр|show|filter)/i.test(lower);
  const isMarkUnreadIntent = /(непрочитанным|mark\s+unread)/i.test(lower);
  const isTaskIntent = /(задач|напомни|todo|task|канбан)/i.test(lower) && !isDocTasksIntent;
  const isReplyOrDraftIntent =
    /(напиши|ответь|ответ|черновик|письмо\s+для|reply|draft|compose)/i.test(lower) &&
    !isDocSummaryIntent &&
    !isTemplateIntent;
  const isRuleIntent = /(правил|автофильтр|sieve|rule)/i.test(lower);
  const isSnoozeIntent = /(отложи|напомни\s+позже|snooze)/i.test(lower);
  const isFilterIntent = /(покажи|найди|отфильтр|фильтр|ищи|show|find|filter|search)/i.test(lower);

  // Extract explicit sender or keyword hint if mentioned
  const senderMatch = emails.find((e) => {
    const firstWord = e.from.name.toLowerCase().split(/\s+/)[0];
    const domain = e.from.email.toLowerCase().split('@')[1]?.split('.')[0] || '';
    return (
      (firstWord.length > 2 && lower.includes(firstWord)) ||
      (domain.length > 2 && lower.includes(domain))
    );
  });

  if (isRuleIntent) {
    const valueMatch =
      raw.match(/«([^»]+)»|"([^"]+)"|'([^']+)'/)?.[1] ||
      raw.match(/«([^»]+)»|"([^"]+)"|'([^']+)'/)?.[2] ||
      raw.match(/«([^»]+)»|"([^"]+)"|'([^']+)'/)?.[3] ||
      (senderMatch ? senderMatch.from.email : 'noreply');
    const actionType = isTrashIntent
      ? 'auto_trash'
      : isArchiveIntent
      ? 'move_to_folder'
      : isMarkReadIntent
      ? 'mark_read'
      : isStarIntent
      ? 'star'
      : 'move_to_folder';
    const actionValue = actionType === 'move_to_folder' ? (isArchiveIntent ? 'archive' : 'spam') : 'true';
    actions.push({
      id: `off_rule_${Date.now()}`,
      type: 'create_sieve_rule',
      title: `Создать авто-правило Sieve для "${valueMatch}"`,
      risk: 'requires_approval',
      ruleName: `AI Rule: ${valueMatch}`,
      ruleConditionField: senderMatch ? 'from' : 'subject',
      ruleConditionOperator: 'contains',
      ruleConditionValue: valueMatch,
      ruleActionType: actionType,
      ruleActionValue: actionValue,
    });
  }

  if (isTaskIntent) {
    const baseEmail = senderMatch || selectedEmail || emails.find((e) => !e.isRead) || emails[0];
    const cleanedTitle = raw
      .replace(
        /^(пожалуйста\s+)?(создай|добавь|поставь)\s+(мне\s+)?(срочную\s+|важную\s+|новую\s+)?задачу\s*(на\s+доску\s*)?(по\s+(текущему|этому|открытому)\s+письму|по\s+письму)?[:\-]?\s*/i,
        ''
      )
      .replace(/^и\s+(отметь|пометь|поставь|архивируй|удали|покажи).*/i, '')
      .trim();
    const taskTitle =
      cleanedTitle.length > 4
        ? cleanedTitle.charAt(0).toUpperCase() + cleanedTitle.slice(1)
        : baseEmail
        ? `Обработать: ${baseEmail.subject.slice(0, 64)}`
        : 'Разобрать входящее письмо';

    actions.push({
      id: `off_task_${Date.now()}`,
      type: 'create_task',
      title: `Добавить задачу: "${taskTitle.slice(0, 48)}"`,
      risk: 'safe_mutate',
      target: baseEmail ? { emailIds: [baseEmail.id] } : undefined,
      taskTitle,
      taskPriority: /(срочн|важн|urgent|asap|сегодня)/i.test(lower) ? 'high' : 'medium',
      taskDeadline: 'Tomorrow 18:00',
    });
  }

  if (isReplyOrDraftIntent) {
    const target = senderMatch || selectedEmail;
    const toList = target ? [target.from.email] : [];
    const subj = target
      ? target.subject.toLowerCase().startsWith('re:')
        ? target.subject
        : `Re: ${target.subject}`
      : 'Новое сообщение';
    const isDecline = /(отказ|вежливый отказ|decline|нет)/i.test(lower);
    const body = isDecline
      ? `Здравствуйте${target ? `, ${target.from.name.split(' ')[0]}` : ''}!\n\nБлагодарю за письмо. К сожалению, на текущем этапе мы не сможем принять это предложение.\n\nС уважением,`
      : `Здравствуйте${target ? `, ${target.from.name.split(' ')[0]}` : ''}!\n\nПисьмо получил(а), спасибо за информацию. Вернусь с подробным ответом в ближайшее время.\n\nС уважением,`;

    actions.push({
      id: `off_draft_${Date.now()}`,
      type: 'compose_draft',
      title: target ? `Открыть черновик ответа для ${target.from.name}` : 'Открыть новый черновик письма',
      risk: 'requires_approval',
      draftTo: toList,
      draftSubject: subj,
      draftBody: body,
    });
  }

  if (isMarkReadIntent) {
    const selector: MailCommandTargetSelector = mentionsCurrent
      ? { useSelectedEmail: true }
      : senderMatch
      ? { fromQuery: senderMatch.from.email, unreadOnly: true }
      : isNewsletterIntent
      ? { category: 'newsletters', unreadOnly: true }
      : { folder: 'inbox', unreadOnly: true };
    actions.push({
      id: `off_read_${Date.now()}`,
      type: 'mark_read',
      title: 'Отметить выбранные письма как прочитанные',
      risk: 'safe_mutate',
      target: selector,
    });
  } else if (isMarkUnreadIntent) {
    actions.push({
      id: `off_unread_${Date.now()}`,
      type: 'mark_unread',
      title: 'Отметить как непрочитанное',
      risk: 'safe_mutate',
      target:
        mentionsCurrent || !senderMatch ? { useSelectedEmail: true } : { fromQuery: senderMatch.from.email },
    });
  }

  if (isArchiveIntent && !isRuleIntent) {
    const selector: MailCommandTargetSelector = mentionsCurrent
      ? { useSelectedEmail: true }
      : isNewsletterIntent
      ? { folder: 'inbox', category: 'newsletters' }
      : senderMatch
      ? { folder: 'inbox', fromQuery: senderMatch.from.email }
      : { folder: 'inbox', unreadOnly: false };
    actions.push({
      id: `off_arch_${Date.now()}`,
      type: 'archive_emails',
      title: isNewsletterIntent ? 'Архивировать рассылки из Входящих' : 'Переместить подходящие письма в Архив',
      risk: 'safe_mutate',
      target: selector,
    });
  }

  if (isTrashIntent && !isRuleIntent) {
    const selector: MailCommandTargetSelector = isSpoofIntent
      ? { spoofOnly: true }
      : mentionsCurrent
      ? { useSelectedEmail: true }
      : senderMatch
      ? { fromQuery: senderMatch.from.email }
      : { folder: 'spam' };
    actions.push({
      id: `off_trash_${Date.now()}`,
      type: 'trash_emails',
      title: isSpoofIntent
        ? 'Переместить подозрительный фишинг/спуфинг в Корзину'
        : 'Удалить выбранные письма в Корзину',
      risk: 'requires_approval',
      target: selector,
    });
  }

  if (isStarIntent && !isFilterIntent && !isRuleIntent) {
    actions.push({
      id: `off_star_${Date.now()}`,
      type: 'star_emails',
      title: 'Пометить звёздочкой',
      risk: 'safe_mutate',
      target: mentionsCurrent
        ? { useSelectedEmail: true }
        : senderMatch
        ? { fromQuery: senderMatch.from.email }
        : { useSelectedEmail: true },
    });
  }

  if (isSnoozeIntent) {
    actions.push({
      id: `off_snooze_${Date.now()}`,
      type: 'snooze_emails',
      title: 'Отложить письмо до завтра 09:00',
      risk: 'safe_mutate',
      target: mentionsCurrent
        ? { useSelectedEmail: true }
        : senderMatch
        ? { fromQuery: senderMatch.from.email }
        : { useSelectedEmail: true },
      snoozeLabel: 'Tomorrow 09:00',
    });
  }

  if (actions.length === 0) {
    const ops: string[] = [];
    if (isUnreadIntent) ops.push('is:unread');
    if (isStarIntent) ops.push('is:starred');
    if (isSpoofIntent) ops.push('is:spoof');
    if (/(вложен|файл|attachment)/i.test(lower)) ops.push('has:attachment');
    if (senderMatch) ops.push(`from:${senderMatch.from.email}`);
    const searchQuery = ops.join(' ').trim();

    if (searchQuery || isFilterIntent || isNewsletterIntent) {
      actions.push({
        id: `off_filter_${Date.now()}`,
        type: 'filter_search',
        title: searchQuery
          ? `Отфильтровать почту: ${searchQuery}`
          : isNewsletterIntent
          ? 'Показать раздел рассылок'
          : 'Показать Входящие',
        risk: 'safe_read',
        searchQuery,
        folder: 'inbox',
        category: isNewsletterIntent ? 'newsletters' : undefined,
      });
    }
  }

  const hasDocActions = actions.some(
    (a) =>
      a.type === 'analyze_document' ||
      a.type === 'compare_document_with_mail' ||
      a.type === 'extract_document_tasks' ||
      a.type === 'audit_doc_secrets' ||
      a.type === 'insert_doc_summary_to_draft' ||
      a.type === 'generate_agenda_from_doc' ||
      a.type === 'generate_document_template' ||
      a.type === 'translate_document_or_mail' ||
      a.type === 'calibrate_tone' ||
      a.type === 'export_doc_audit_report'
  );

  const reply = hasDocActions
    ? `Сформировал суверенный анализ и действия для документа «${activeDoc?.name || 'документа'}» (${actions.length} шаг(ов)). Ознакомьтесь с результатами и карточками действий ниже.`
    : actions.length > 0
    ? `Подготовил план из ${actions.length} шаг(ов) по вашему указанию. Проверьте выбранные письма и нажмите «Выполнить».`
    : 'Готов помочь с почтой и документами. Вы можете прикрепить документ, проверить риски договора, сверить с перепиской, извлечь задачи или откалибровать тон письма.';

  return {
    reply,
    actions,
    toolsUsed: ['local_intent_engine'],
  };
}
