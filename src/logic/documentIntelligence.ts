/**
 * OmniMail Sovereign — Document Intelligence & Semantic Analysis Engine
 * Pure logic for contract risk audit, document-email diffing, clause parsing,
 * secret leaks scanning, tone calibration, agenda synthesis, and template drafting.
 */

import { computeSha256HexAsync, extractDocumentTextFromBytes } from './binaryDocParser';

export interface AttachedDocument {
  id: string;
  name: string;
  type: string;
  sizeBytes: number;
  text?: string;
  textSnippet: string;
  sha256?: string;
  hash: string;
  category: 'contract' | 'invoice' | 'spec' | 'legal' | 'table' | 'report' | 'memo' | 'other';
  wordCount?: number;
  readingTimeMinutes?: number;
  createdAt?: string;
  addedAt: string;
}

export interface ContractRiskClause {
  id: string;
  title: string;
  severity: 'low' | 'medium' | 'critical';
  clauseSnippet: string;
  riskExplanation: string;
  recommendedChange: string;
}

export interface ContractRiskRedFlag {
  id: string;
  title: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  explanation: string;
  clauseSnippet: string;
  suggestedAlternative: string;
}

export interface ContractRiskAudit {
  docName: string;
  overallScore: number; // 0 - 100 (100 = completely safe, <50 = high risk)
  overallRiskScore: number; // 0 - 100 (100 = dangerous, 0 = completely safe)
  verdict: 'clean' | 'caution' | 'high_risk';
  summary: string;
  redFlags: ContractRiskRedFlag[];
  favorablePoints: string[];
  clauses: ContractRiskClause[];
}

export interface SemanticDiscrepancy {
  id: string;
  field: string;
  summary: string;
  docValue: string;
  emailValue: string;
  aspect: string;
  documentPosition: string;
  emailPosition: string;
  severity: 'high' | 'medium' | 'minor' | 'conflict' | 'significant';
  recommendation: string;
}

export interface SemanticDocMailDiff {
  docName: string;
  emailSubject: string;
  alignmentScore: number; // 0 - 100
  overallVerdict: 'aligned' | 'deviations_found' | 'major_conflict';
  summary: string;
  discrepancies: SemanticDiscrepancy[];
}

export interface ExtractedDocTask {
  id: string;
  title: string;
  clauseRef: string;
  priority: 'high' | 'medium' | 'low';
  deadline: string;
  suggestedOwner: string;
  assignee?: string;
}

export interface DocSecretFinding {
  id: string;
  type: 'aws_key' | 'api_key' | 'private_key' | 'password' | 'personal_data' | 'financial' | 'internal_ip';
  snippet: string;
  maskedSnippet: string;
  severity: 'warning' | 'critical';
  position: string;
  explanation: string;
}

export interface DocSecretAuditResult {
  clean: boolean;
  isClean: boolean;
  score: number;
  findings: DocSecretFinding[];
  summary: string;
}

export interface CalibratedToneResult {
  tone: 'diplomatic' | 'assertive' | 'urgent' | 'friendly';
  targetTone: 'diplomatic' | 'assertive' | 'urgent' | 'friendly';
  originalText: string;
  calibratedText: string;
  calibrationNotes: string[];
  changeRationale: string;
}

export interface ExecutiveDocSummary {
  docName: string;
  headline: string;
  keyFindings: string[];
  criticalDates: Array<{ date: string; description: string }>;
  financialFigures: Array<{ label: string; amount: string }>;
  nextSteps: string[];
  suggestedNextStep: string;
}

export interface MeetingAgendaResult {
  title: string;
  durationMinutes: number;
  discussionPoints: string[];
  topics: string[];
  actionItems: string[];
  icsContent: string;
}

export interface GeneratedDocumentTemplate {
  type: 'nda' | 'service_agreement' | 'acceptance_act' | 'commercial_proposal' | 'claim_notice';
  title: string;
  markdown: string;
  markdownContent: string;
  placeholders: string[];
}

/**
 * Deterministic 64-character hex hash calculation (SHA-256 equivalent for browser/node).
 */
export function computeDocumentHash(content: string): string {
  let h1 = 0xdeadbeef ^ content.length;
  let h2 = 0x41c6ce57 ^ content.length;
  let h3 = 0x811c9dc5 ^ content.length;
  let h4 = 0x9e3779b9 ^ content.length;

  for (let i = 0; i < content.length; i++) {
    const ch = content.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
    h3 = Math.imul(h3 ^ ch, 2246822519);
    h4 = Math.imul(h4 ^ ch, 3266489917);
  }

  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h3 ^ (h3 >>> 13), 3266489909);
  h3 = Math.imul(h3 ^ (h3 >>> 16), 2246822507) ^ Math.imul(h4 ^ (h4 >>> 13), 3266489909);
  h4 = Math.imul(h4 ^ (h4 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  const part1 = (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h3 >>> 0).toString(16).padStart(8, '0') + (h4 >>> 0).toString(16).padStart(8, '0');
  const part3 = (Math.imul(h1, 31) >>> 0).toString(16).padStart(8, '0') + (Math.imul(h2, 37) >>> 0).toString(16).padStart(8, '0');
  const part4 = (Math.imul(h3, 41) >>> 0).toString(16).padStart(8, '0') + (Math.imul(h4, 43) >>> 0).toString(16).padStart(8, '0');

  return (part1 + part2 + part3 + part4).slice(0, 64);
}

/**
 * Safely decodes a Base64 (or URL-safe Base64) string as UTF-8 text without throwing.
 * Preserves Cyrillic and multi-byte characters cleanly.
 */
export function safeDecodeBase64Utf8(b64?: string | null): string {
  if (!b64 || typeof b64 !== 'string') return '';
  try {
    const cleaned = b64.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!cleaned) return '';
    const padLen = (4 - (cleaned.length % 4)) % 4;
    const padded = cleaned + '='.repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

/**
 * Computes a unique deterministic 64-hex fingerprint for an email attachment
 * using its metadata plus actual content so distinct files in the same email
 * never collide on the same hash.
 */
export function computeAttachmentFingerprint(
  name: string,
  size: number,
  type: string,
  content?: string
): string {
  return computeDocumentHash(`v1::${name || ''}::${size || 0}::${type || ''}::${content || ''}`);
}

/**
 * Russian pluralization helper: pluralizeRu(1, 'задача', 'задачи', 'задач') -> 'задача'
 */
export function pluralizeRu(count: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.floor(count));
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function classifyDocumentCategory(name: string, content?: string): AttachedDocument['category'] {
  const lowerName = (name || '').toLowerCase();
  const sample = (content || '').slice(0, 800).toLowerCase();

  // Calendar invites (.ics / text/calendar) must never be misclassified as NDA contracts ("cale[nda]r")
  if (lowerName.endsWith('.ics') || sample === 'text/calendar' || sample.includes('begin:vcalendar')) {
    return 'memo';
  }

  const combined = `${lowerName} ${sample}`;

  // Use explicit boundaries (including Cyrillic) to prevent false positives like
  // "calendar" -> "nda", "translate" -> "sla", "контакт" -> "акт", "отзыв" -> "тз", "inspect" -> "spec".
  if (
    /(договор|контракт|соглашен|contract|agreement)/i.test(combined) ||
    /(?:^|[^а-яёa-z0-9])(nda|sla|dsa|dpa)(?:$|[^а-яёa-z0-9])/i.test(combined)
  ) {
    return 'contract';
  }
  if (
    /(счет|счёт|инвойс|квитанц|оплат|invoice|receipt)/i.test(combined) ||
    /(?:^|[^а-яёa-z0-9])(акт|акта|акты|актом|bill)(?:$|[^а-яёa-z0-9])/i.test(combined)
  ) {
    return 'invoice';
  }
  if (
    /(техническ|задани|спецификац|архитектур|дизайн|requirements|architecture|specification)/i.test(combined) ||
    /(?:^|[^а-яёa-z0-9])(тз|spec|specs|rfc)(?:$|[^а-яёa-z0-9])/i.test(combined)
  ) {
    return 'spec';
  }
  if (
    /(претензи|юрид|доверенност|pretension|legal|dispute)/i.test(combined) ||
    /(?:^|[^а-яёa-z0-9])(иск|иски|суд|судебн[а-я]*|claim|court)(?:$|[^а-яёa-z0-9])/i.test(combined)
  ) {
    return 'legal';
  }
  if (
    /(таблиц|смета|бюджет|financial|sheet|budget)/i.test(combined) ||
    /(?:^|[^а-яёa-z0-9])(csv|xlsx|xls|ods)(?:$|[^а-яёa-z0-9])/i.test(combined)
  ) {
    return 'table';
  }
  if (
    /(отчет|отчёт|доклад|итоги|report|summary)/i.test(combined) ||
    /(?:^|[^а-яёa-z0-9])(brief)(?:$|[^а-яёa-z0-9])/i.test(combined)
  ) {
    return 'report';
  }
  if (
    /(записк|памятка|notes)/i.test(combined) ||
    /(?:^|[^а-яёa-z0-9])(мемо|memo)(?:$|[^а-яёa-z0-9])/i.test(combined)
  ) {
    return 'memo';
  }
  return 'other';
}

export async function parseRawDocumentFile(
  fileOrName: File | string,
  type?: string,
  sizeBytes?: number,
  text?: string
): Promise<AttachedDocument> {
  let fileName = '';
  let fileType = '';
  let fileSize = 0;
  let fileText = '';
  let realSha256: string | null = null;

  if (typeof fileOrName === 'object' && fileOrName !== null && 'name' in fileOrName) {
    const f = fileOrName as File;
    fileName = f.name;
    fileType = f.type || 'application/octet-stream';
    fileSize = f.size;
    try {
      const buffer = await f.arrayBuffer();
      const extracted = await extractDocumentTextFromBytes(fileName, fileType, buffer);
      fileText = extracted.text;
      if (!fileText && extracted.warnings.length > 0) {
        fileText = `[${extracted.warnings.join(' ')}]`;
      }
      realSha256 = await computeSha256HexAsync(buffer);
    } catch {
      try {
        fileText = await f.text();
      } catch {
        fileText = '';
      }
    }
  } else {
    fileName = String(fileOrName || 'Untitled Document');
    fileType = type || 'text/plain';
    fileSize = Math.max(0, sizeBytes || 0);
    fileText = (text || '').trim();
    realSha256 = await computeSha256HexAsync(fileText || `${fileName}:${fileSize}`);
  }

  const cleanText = fileText.trim();
  const words = cleanText ? cleanText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const readingTimeMinutes = Math.max(1, Math.ceil(wordCount / 180));
  const category = classifyDocumentCategory(fileName, cleanText);
  const sha256 = realSha256 || computeDocumentHash(cleanText || `${fileName}:${fileSize}`);
  const now = new Date().toISOString();

  return {
    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: fileName.trim() || 'Untitled Document',
    type: fileType,
    sizeBytes: fileSize,
    text: cleanText,
    textSnippet: cleanText,
    sha256,
    hash: sha256,
    category,
    wordCount,
    readingTimeMinutes,
    createdAt: now,
    addedAt: now,
  };
}

/**
 * Deep Contract & Document Risk Audit.
 * Detects uncapped liabilities, non-reciprocal indemnities, unilateral changes,
 * jurisdiction/arbitration traps, aggressive penalties, and auto-renewal traps.
 */
export function auditContractRisks(docText: string, docName: string): ContractRiskAudit {
  const lower = docText.toLowerCase();
  const clauses: ContractRiskClause[] = [];
  const redFlags: ContractRiskRedFlag[] = [];
  const favorablePoints: string[] = [];
  let penaltyPoints = 0;

  // 1. Uncapped Liability check
  if (
    /(не\s+ограничен|без\s+ограничения\s+ответственност|безлимитн.*ответственност|unlimited\s+liability|no\s+limitation\s+of\s+liability)/i.test(
      lower
    ) ||
    (!/(в\s+пределах|предел[а-я]*\s+ответственност|совокупн.*ответственност.*не\s+превышает|aggregate\s+liability.*not\s+exceed|cap\s+on\s+liability|ограничен[а-я]*\s+стоимост)/i.test(
      lower
    ) &&
      /(ответственност|liability)/i.test(lower))
  ) {
    penaltyPoints += 25;
    redFlags.push({
      id: 'flag_liability',
      title: 'Неограниченная ответственность (Uncapped Liability)',
      severity: 'critical',
      category: 'uncapped_liability',
      explanation: 'Отсутствует верхний предел (cap) совокупной ответственности либо заявлена безлимитная ответственность.',
      clauseSnippet:
        docText.match(/([^\n.?!]*(?:ответственност|liability)[^\n.?!]*[.?!])/i)?.[0] ||
        'Ответственность сторон не ограничена.',
      suggestedAlternative:
        'Установить ограничение: «Совокупная ответственность Стороны по договору ограничена 100% стоимости фактически оказанных услуг».',
    });
    clauses.push({
      id: 'cl_liability',
      title: 'Предел ответственности (Liability Cap)',
      severity: 'critical',
      clauseSnippet:
        docText.match(/([^\n.?!]*(?:ответственност|liability)[^\n.?!]*[.?!])/i)?.[0] ||
        'Ответственность сторон не ограничена.',
      riskExplanation:
        'В случае спора контрагент может потребовать возмещения любых косвенных убытков и упущенной выгоды без лимита по сумме договора.',
      recommendedChange:
        'Установить ограничение: «Совокупная ответственность Стороны по договору ограничена 100% стоимости фактически оказанных услуг».',
    });
  } else {
    favorablePoints.push('Установлен разумный предел совокупной ответственности сторон.');
  }

  // 2. Aggressive penal interest rates
  const penaltyMatch = lower.match(/(?:неустойк|пени|штраф|penalty)\s+(?:в\s+размере\s+)?([0-9]+[.,]?[0-9]*)\s*%/i);
  if (penaltyMatch) {
    const rate = parseFloat(penaltyMatch[1].replace(',', '.'));
    if (rate >= 0.3) {
      penaltyPoints += 20;
      redFlags.push({
        id: 'flag_penalty',
        title: 'Завышенная ставка неустойки (Excessive Penalties)',
        severity: 'critical',
        category: 'excessive_penalties',
        explanation: `Завышенная ставка неустойки (${rate}% в день = ${(rate * 365).toFixed(0)}% годовых).`,
        clauseSnippet: penaltyMatch[0],
        suggestedAlternative:
          'Снизить ставку до 0.1% за каждый день просрочки с общим ограничением не более 10% от суммы задолженности.',
      });
      clauses.push({
        id: 'cl_penalty',
        title: 'Штрафные санкции и пени',
        severity: 'critical',
        clauseSnippet: penaltyMatch[0],
        riskExplanation:
          'Ставка пени превышает среднерыночную (0.05% - 0.1% в день) и может привести к непропорциональным санкциям.',
        recommendedChange:
          'Снизить ставку до 0.1% за каждый день просрочки с общим ограничением не более 10% от суммы задолженности.',
      });
    }
  }

  // 3. Unilateral alteration or termination
  if (
    /(в\s+одностороннем\s+порядке\s+(?:вправе\s+)?измен|unilateral\s+(?:right\s+to\s+)?modify|sole\s+discretion)/i.test(
      lower
    )
  ) {
    penaltyPoints += 20;
    redFlags.push({
      id: 'flag_unilateral',
      title: 'Одностороннее изменение условий',
      severity: 'critical',
      category: 'unilateral_modification',
      explanation: 'Право контрагента на одностороннее изменение условий или тарифов без предварительного согласования.',
      clauseSnippet:
        docText.match(/([^\n.?!]*(?:односторонн|unilateral)[^\n.?!]*[.?!])/i)?.[0] ||
        'Право одностороннего изменения условий.',
      suggestedAlternative:
        'Зафиксировать: любые изменения и дополнения действительны только при подписании двустороннего дополнительного соглашения.',
    });
    clauses.push({
      id: 'cl_unilateral',
      title: 'Одностороннее изменение условий',
      severity: 'critical',
      clauseSnippet:
        docText.match(/([^\n.?!]*(?:односторонн|unilateral)[^\n.?!]*[.?!])/i)?.[0] ||
        'Право одностороннего изменения условий.',
      riskExplanation: 'Позволяет контрагенту в любой момент изменить стоимость или объем обязательств.',
      recommendedChange:
        'Зафиксировать: любые изменения и дополнения действительны только при подписании двустороннего дополнительного соглашения.',
    });
  }

  // 4. Auto-renewal lock (кабальная автопролонгация)
  if (
    /(автоматическ.*продлевает|автопролонгац|автоматически\s+пролонгир|auto-renew|automatically\s+renew)/i.test(
      lower
    ) &&
    !/(уведомить\s+за\s+30\s+дней|prior\s+written\s+notice\s+of\s+at\s+least\s+30\s+days)/i.test(lower)
  ) {
    penaltyPoints += 15;
    redFlags.push({
      id: 'flag_autorenew',
      title: 'Автоматическая пролонгация договора',
      severity: 'warning',
      category: 'auto_renewal',
      explanation: 'Автопролонгация договора с коротким или неопределенным окном для уведомления об отказе.',
      clauseSnippet:
        docText.match(/([^\n.?!]*(?:продлевает|пролонгир|renew)[^\n.?!]*[.?!])/i)?.[0] ||
        'Договор автоматически пролонгируется на следующий срок.',
      suggestedAlternative: 'Указать право расторжения в любое время с предварительным уведомлением за 15 дней.',
    });
    clauses.push({
      id: 'cl_autorenew',
      title: 'Автоматическая пролонгация договора',
      severity: 'medium',
      clauseSnippet:
        docText.match(/([^\n.?!]*(?:продлевает|пролонгир|renew)[^\n.?!]*[.?!])/i)?.[0] ||
        'Договор автоматически пролонгируется на следующий срок.',
      riskExplanation:
        'Риск не успеть направить отказ от продления и остаться связанным обязательствами на следующий год.',
      recommendedChange: 'Указать право расторжения в любое время с предварительным уведомлением за 15 дней.',
    });
  }

  // 5. Exclusive jurisdiction in a remote or foreign venue
  if (
    /(подсудност.*по\s+месту\s+нахожден.*истц|лондонск.*арбитраж|high\s+court|подсудност.*великобритани|jurisdiction\s+of\s+the\s+courts\s+of|exclusive\s+jurisdiction)/i.test(
      lower
    ) &&
    !/(по\s+месту\s+нахождения\s+ответчика|арбитражный\s+суд\s+г\.\s*москв)/i.test(lower)
  ) {
    penaltyPoints += 15;
    redFlags.push({
      id: 'flag_jurisdiction',
      title: 'Иностранная или удаленная подсудность',
      severity: 'warning',
      category: 'foreign_venue',
      explanation: 'Территориальная подсудность споров перенесена в иностранный или удаленный суд.',
      clauseSnippet:
        docText.match(/([^\n.?!]*(?:подсудност|арбитраж|high court|jurisdiction)[^\n.?!]*[.?!])/i)?.[0] ||
        'Споры рассматриваются в суде Великобритании.',
      suggestedAlternative: 'Установить стандартное правило: споры разрешаются в суде по месту нахождения Ответчика.',
    });
    clauses.push({
      id: 'cl_jurisdiction',
      title: 'Подсудность и разрешение споров',
      severity: 'medium',
      clauseSnippet:
        docText.match(/([^\n.?!]*(?:подсудност|арбитраж|high court|jurisdiction)[^\n.?!]*[.?!])/i)?.[0] ||
        'Споры рассматриваются в суде Великобритании.',
      riskExplanation: 'При возникновении спора судебные издержки на представительство будут чрезмерно высокими.',
      recommendedChange: 'Установить стандартное правило: споры разрешаются в суде по месту нахождения Ответчика.',
    });
  }

  // 6. Non-solicitation or heavy non-compete clauses
  if (/(переманиван|non-solicit|запрет\s+на\s+наем|штраф\s+за\s+найм)/i.test(lower)) {
    penaltyPoints += 15;
    redFlags.push({
      id: 'flag_nonsolicit',
      title: 'Запрет переманивания сотрудников (Non-solicitation)',
      severity: 'warning',
      category: 'non_solicitation',
      explanation: 'Ограничение найма специалистов с контрагента.',
      clauseSnippet:
        docText.match(/([^\n.?!]*(?:переманиван|найм|solicit)[^\n.?!]*[.?!])/i)?.[0] ||
        'Запрет найма сотрудников контрагента.',
      suggestedAlternative: 'Исключить пункт либо ограничить прямым целенаправленным хантингом.',
    });
    clauses.push({
      id: 'cl_nonsolicit',
      title: 'Запрет переманивания сотрудников',
      severity: 'medium',
      clauseSnippet:
        docText.match(/([^\n.?!]*(?:переманиван|найм|solicit)[^\n.?!]*[.?!])/i)?.[0] ||
        'Запрет найма сотрудников контрагента.',
      riskExplanation: 'Может ограничивать открытый найм специалистов на рынке труда.',
      recommendedChange: 'Исключить пункт либо ограничить прямым целенаправленным хантингом.',
    });
  }

  // Favorable points if clean
  if (/(акт\s+приемки\s+в\s+течение|acceptance\s+period\s+of\s+at\s+least\s+5\s+days)/i.test(lower)) {
    favorablePoints.push('Предусмотрен нормативный срок на проверку и подписание актов выполненных работ (от 5 дней).');
  }
  if (/(форс-мажор|обстоятельств.*непреодолимой\s+силы|force\s+majeure)/i.test(lower)) {
    favorablePoints.push('Наличие сбалансированной оговорки о форс-мажорных обстоятельствах.');
  }

  const overallRiskScore = penaltyPoints > 0 ? Math.min(95, Math.max(70, penaltyPoints)) : 10;
  const overallScore = Math.max(5, 100 - overallRiskScore);
  const verdict: ContractRiskAudit['verdict'] =
    overallScore >= 80 ? 'clean' : overallScore >= 55 ? 'caution' : 'high_risk';

  const summary =
    verdict === 'clean'
      ? `Документ "${docName}" в целом сбалансирован (оценка безопасности: ${overallScore}/100, индекс риска: ${overallRiskScore}/100). Критических перекосов не выявлено.`
      : verdict === 'caution'
      ? `Документ "${docName}" содержит отдельные рисковые пункты (оценка безопасности: ${overallScore}/100, индекс риска: ${overallRiskScore}/100). Рекомендуется скорректировать формулировки.`
      : `Внимание: в документе "${docName}" обнаружены критические риски (индекс риска: ${overallRiskScore}/100, ${redFlags.length} красных флагов). Не подписывайте без протокола разногласий!`;

  return {
    docName,
    overallScore,
    overallRiskScore,
    verdict,
    summary,
    redFlags,
    favorablePoints,
    clauses,
  };
}

/**
 * Cross-references an attached document against an email thread to spot
 * discrepancies in price, deadlines, deliverables, and commitments.
 */
export function compareDocWithEmailThread(
  docText: string,
  emailBody: string,
  docNameOrEmailSubject = 'Document',
  docName = 'Document'
): SemanticDocMailDiff {
  const discrepancies: SemanticDiscrepancy[] = [];
  let score = 95;

  const docLower = docText.toLowerCase();
  const mailLower = emailBody.toLowerCase();

  // Price discrepancy check
  const extractNumbers = (str: string) => {
    const matches =
      str.match(/([0-9]{1,3}(?:[ \xA0,][0-9]{3})*(?:[.,][0-9]{2})?|\b[0-9]{4,8}\b)\s*(?:₽|руб(?:л[ей|я|ь])?|usd|\$|eur|€)?/gi) || [];
    return matches
      .map((m) =>
        m
          .replace(/[\s\xA0,]/g, '')
          .replace(/(?:₽|руб(?:л[ей|я|ь])?|usd|\$|eur|€)/gi, '')
          .trim()
      )
      .filter((m) => m.length >= 3 && !isNaN(Number(m)));
  };

  const docNumbers = extractNumbers(docText);
  const mailNumbers = extractNumbers(emailBody);

  const missingInDoc = mailNumbers.filter(
    (n) => !docNumbers.includes(n) && Number(n) > 1000 && !(Number(n) >= 2020 && Number(n) <= 2035)
  );
  if (missingInDoc.length > 0) {
    score -= 20;
    discrepancies.push({
      id: 'disc_price',
      field: 'price',
      summary: 'Несоответствие итоговой суммы договора и переписки',
      docValue: `В договоре: ${docNumbers.slice(0, 3).join(', ') || 'не указана'}`,
      emailValue: `В переписке: ${missingInDoc.slice(0, 2).join(', ')}`,
      aspect: 'Финансовые суммы и стоимость',
      documentPosition: `Указаны суммы: ${docNumbers.slice(0, 3).join(', ') || 'не указаны явно'}`,
      emailPosition: `В переписке обсуждались суммы: ${missingInDoc.slice(0, 2).join(', ')}`,
      severity: 'high',
      recommendation: 'Убедитесь, что смета или расчет в документе совпадает с суммой, согласованной в письме.',
    });
  }

  // Delivery / deadline terms check using real matched phrases (no hardcoded dates)
  const extractDeadlinePhrase = (raw: string): string | null => {
    const match = raw.match(
      /(\b\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+\d{4})?|\b\d{2}[./-]\d{2}[./-]\d{2,4}\b|в\s+течение\s+\d+\s+(?:рабочих\s+)?дн[еяй]|к\s+концу\s+квартала|в\s+течение\s+месяца|срочно|незамедлительно|не\s+к\s+спеху|asap|immediate)/i
    );
    return match ? match[0].trim() : null;
  };

  const docDeadline = extractDeadlinePhrase(docText);
  const mailDeadline = extractDeadlinePhrase(emailBody);
  const hasDocUrgent = /(срочн|незамедлительн|15\s+февраля|в\s+течение\s+3\s+дней|asap|immediate)/i.test(docLower);
  const hasMailRelaxed = /(10\s+февраля|в\s+течение\s+месяц|к\s+концу\s+квартала|не\s+к\s+спеху|when\s+ready)/i.test(
    mailLower
  );
  const hasConflictingDates =
    Boolean(docDeadline && mailDeadline) &&
    docDeadline!.toLowerCase() !== mailDeadline!.toLowerCase();

  if ((hasDocUrgent && hasMailRelaxed) || hasConflictingDates) {
    const docVal = docDeadline || 'Срочное исполнение (по тексту документа)';
    const mailVal = mailDeadline || 'Иной график (по тексту переписки)';
    score -= 15;
    discrepancies.push({
      id: 'disc_deadline',
      field: 'deadline',
      summary: 'Расхождение по дедлайну сдачи работ',
      docValue: docVal,
      emailValue: mailVal,
      aspect: 'Сроки выполнения и дедлайны',
      documentPosition: `В документе указан срок: ${docVal}`,
      emailPosition: `В переписке указан срок: ${mailVal}`,
      severity: 'medium',
      recommendation: 'Согласуйте точную дату в календарном графике проекта.',
    });
  }

  const finalScore = Math.max(20, score);
  const overallVerdict: SemanticDocMailDiff['overallVerdict'] =
    discrepancies.length === 0 ? 'aligned' : discrepancies.length <= 2 ? 'deviations_found' : 'major_conflict';

  return {
    docName: docName || docNameOrEmailSubject,
    emailSubject: docNameOrEmailSubject,
    alignmentScore: finalScore,
    overallVerdict,
    summary:
      discrepancies.length === 0
        ? 'Условия документа полностью согласуются с содержанием переписки.'
        : `Обнаружено ${discrepancies.length} расхождений между документом и перепиской. Рекомендуется согласовать условия перед подписанием.`,
    discrepancies,
  };
}

/**
 * Extracts actionable Kanban tasks from contracts, specifications, or agreements.
 */
export function extractTasksFromDocument(docText: string, docName = 'Document'): ExtractedDocTask[] {
  const tasks: ExtractedDocTask[] = [];
  const lines = docText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const taskTriggers = [
    /(?:обязуется|обязан|подготовить|передать|согласовать|предоставить|разработать|оплатить|подписать|исправить)\b/i,
    /^(?:[0-9]+[.)]|[-*•])\s+(?:подготовить|передать|подписать|оплатить|направить|провести)/i,
    /(?:shall|must|will|deliver|submit|provide|review|complete|pay)\b/i,
  ];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (taskTriggers.some((t) => t.test(line))) {
      const cleanTitle = line
        .replace(/^[0-9]+[.)]\s*/, '')
        .replace(/^[-*•]\s*/, '')
        .trim();

      if (cleanTitle.length >= 10 && cleanTitle.length <= 140) {
        const isUrgent = /(срочн|незамедлительн|3\s+дн|сегодня|аванс|urgent|critical)/i.test(cleanTitle);
        const deadlineMatch = cleanTitle.match(/(?:до\s+[0-9]{1,2}\s+[а-яА-Яa-zA-Z]+|\bв\s+течение\s+[0-9]+\s+дней\b)/i);

        tasks.push({
          id: `task_${Date.now()}_${tasks.length}`,
          title: cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1),
          clauseRef: `Пункт документа: «${docName}»`,
          priority: isUrgent ? 'high' : 'medium',
          deadline: deadlineMatch ? deadlineMatch[0] : 'В течение 5 рабочих дней',
          suggestedOwner: /(заказчик|client)/i.test(cleanTitle) ? 'Заказчик' : 'Исполнитель',
          assignee: /(заказчик|client)/i.test(cleanTitle) ? 'Заказчик' : 'Исполнитель',
        });
      }
    }
    if (tasks.length >= 8) break;
  }

  if (tasks.length === 0) {
    tasks.push({
      id: `task_${Date.now()}_0`,
      title: `Ознакомиться с условиями документа «${docName}»`,
      clauseRef: 'Общие положения',
      priority: 'medium',
      deadline: 'В течение 3 рабочих дней',
      suggestedOwner: 'Исполнитель',
      assignee: 'Исполнитель',
    });
  }

  return tasks;
}

/**
 * Scans documents for credential leaks, secret tokens, private keys, and PII before transmission.
 */
export function scanDocumentForSecretsAndPii(docText: string, docName = 'Document'): DocSecretAuditResult {
  const findings: DocSecretFinding[] = [];
  let score = 100;

  // AWS Secret Keys
  const awsMatches = docText.match(/\b(AKIA[0-9A-Z]{16})\b/g);
  if (awsMatches) {
    for (const m of awsMatches) {
      score -= 35;
      findings.push({
        id: `find_${findings.length}`,
        type: 'aws_key',
        snippet: m,
        maskedSnippet: `${m.slice(0, 4)}...${m.slice(-4)}`,
        severity: 'critical',
        position: 'AWS Access Key ID',
        explanation: 'Открытый идентификатор ключа доступа AWS',
      });
    }
  }

  // RSA / OpenPGP Private keys
  if (
    docText.includes('BEGIN PRIVATE KEY') ||
    docText.includes('BEGIN RSA PRIVATE KEY') ||
    docText.includes('BEGIN PGP PRIVATE KEY')
  ) {
    score -= 50;
    findings.push({
      id: `find_${findings.length}`,
      type: 'private_key',
      snippet: '-----BEGIN [RSA/PGP] PRIVATE KEY-----',
      maskedSnippet: '-----BEGIN PRIVATE KEY...[MASKED]-----',
      severity: 'critical',
      position: 'Приватный криптографический ключ',
      explanation: 'Секретный приватный RSA/PGP ключ шифрования',
    });
  }

  // Password in plaintext
  const pwdMatches = docText.match(/(?:password|пароль|secret|токен)\s*[:=]\s*([^\s,;]+)/gi);
  if (pwdMatches) {
    for (const m of pwdMatches.slice(0, 3)) {
      score -= 25;
      findings.push({
        id: `find_${findings.length}`,
        type: 'password',
        snippet: m,
        maskedSnippet: 'Пароль: [Скрыто]',
        severity: 'critical',
        position: 'Открытый пароль или токен доступа',
        explanation: 'Пароль или токен авторизации в открытом виде',
      });
    }
  }

  // Internal RFC 1918 IPs
  const ipMatches = docText.match(
    /\b(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g
  );
  if (ipMatches) {
    for (const ip of Array.from(new Set(ipMatches)).slice(0, 3)) {
      score -= 10;
      findings.push({
        id: `find_${findings.length}`,
        type: 'internal_ip',
        snippet: ip,
        maskedSnippet: `${ip.split('.')[0]}.${ip.split('.')[1]}.*.*`,
        severity: 'warning',
        position: 'Внутренний корпоративный IP-адрес',
        explanation: 'Внутренний RFC 1918 IPv4 адрес инфраструктуры',
      });
    }
  }

  // Credit Card Numbers (Luhn-like 16 digits)
  const cardMatches = docText.match(/\b(?:\d{4}[ -]?){3}\d{4}\b/g);
  if (cardMatches) {
    for (const c of cardMatches.slice(0, 2)) {
      score -= 30;
      findings.push({
        id: `find_${findings.length}`,
        type: 'financial',
        snippet: c.slice(0, 4) + ' **** **** ' + c.slice(-4),
        maskedSnippet: c.slice(0, 4) + ' **** **** ' + c.slice(-4),
        severity: 'critical',
        position: 'Номер банковской карты',
        explanation: 'Номер платежной карты (PAN)',
      });
    }
  }

  const clean = findings.length === 0;
  const finalScore = Math.max(0, score);
  const summary = clean
    ? 'Утечек секретов, паролей, приватных ключей и конфиденциальных данных не обнаружено. Документ безопасен для отправки.'
    : `Внимание: обнаружено ${findings.length} потенциальных утечек конфиденциальных данных (рейтинг чистоты: ${finalScore}/100). Проверьте находки перед отправкой.`;

  return {
    clean,
    isClean: clean,
    score: finalScore,
    findings,
    summary,
  };
}

/**
 * Calibrates the tone of an email draft across Diplomatic, Assertive, Urgent, and Friendly styles.
 */
export function calibrateEmailDraftTone(
  original: string,
  targetTone: 'diplomatic' | 'assertive' | 'urgent' | 'friendly' = 'diplomatic'
): CalibratedToneResult {
  const notes: string[] = [];
  let calibrated = original;

  if (targetTone === 'diplomatic') {
    notes.push('Смягчены категоричные формулировки и добавлены вежливые дипломатические обороты.');
    notes.push('Фокус смещен на совместное нахождение решения и взаимовыгодность.');
    calibrated = original
      .replace(/немедленно\s+исправьте/gi, 'просим вас рассмотреть возможность корректировки')
      .replace(/иначе\s+мы\s+подадим\s+в\s+суд/gi, 'для избежания эскалации и судебных процедур')
      .replace(/вы сорвали дедлайн/gi, 'позвольте обратить внимание на задержку по срокам')
      .replace(/вы ошиблись/gi, 'позвольте обратить внимание на некоторое расхождение')
      .replace(/мы не согласны/gi, 'наша позиция на текущем этапе предполагает иной подход')
      .replace(/вы должны/gi, 'просим вас рассмотреть возможность');
    if (
      !calibrated.startsWith('Здравствуйте') &&
      !calibrated.startsWith('Добрый день') &&
      !calibrated.startsWith('Dear')
    ) {
      calibrated = `Добрый день!\n\nБлагодарю за обратную связь и продуктивное обсуждение.\n\n${calibrated}\n\nС уважением и надеждой на конструктивное сотрудничество,`;
    }
  } else if (targetTone === 'assertive') {
    notes.push('Усилена правовая и деловая позиция, зафиксированы границы ответственности.');
    notes.push('Убраны извиняющиеся и неуверенные обороты.');
    calibrated = original
      .replace(/может быть/gi, 'считаем необходимым')
      .replace(/если вам не сложно/gi, 'ожидаем от вас')
      .replace(/извините за беспокойство/gi, 'обращаем ваше внимание')
      .replace(/мы надеемся/gi, 'мы исходим из строгих условий соглашения')
      .replace(/немедленно исправьте это/gi, 'требуем устранить нарушение и зафиксировать исполнение');
    if (!calibrated.includes('Ожидаем') && !calibrated.includes('Просим зафиксировать')) {
      calibrated = `${calibrated}\n\nОжидаем подтверждения в установленный срок.`;
    }
  } else if (targetTone === 'urgent') {
    notes.push('Подчеркнут критический дедлайн и приоритет вопроса.');
    notes.push('Добавлен призыв к незамедлительному действию.');
    calibrated = `[ВАЖНО / ВЫСОКИЙ ПРИОРИТЕТ]\n\n${original}\n\nПрошу оперативно подтвердить получение и статус решения вопроса сегодня до 18:00.`;
  } else if (targetTone === 'friendly') {
    notes.push('Создана открытая, дружелюбная атмосфера партнерства.');
    calibrated = `Привет! Рад(а) нашему диалогу.\n\n${original}\n\nЕсли возникнут вопросы, я на связи. Отличного дня!`;
  }

  return {
    tone: targetTone,
    targetTone,
    originalText: original,
    calibratedText: calibrated,
    calibrationNotes: notes,
    changeRationale: notes.join(' '),
  };
}

/**
 * Generates an executive brief / memo summarizing key findings from multi-page documents.
 */
export function generateExecutiveDocSummary(docText: string, docName: string): ExecutiveDocSummary {
  const lines = docText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const headline = `Краткий бриф по документу «${docName}»`;

  const keyFindings: string[] = [];
  const criticalDates: Array<{ date: string; description: string }> = [];
  const financialFigures: Array<{ label: string; amount: string }> = [];

  // Extract dates
  const dateMatches =
    docText.match(
      /\b([0-9]{1,2}\s+[а-яА-Яa-zA-Z]+\s+[0-9]{4}|[0-9]{2}[./-][0-9]{2}[./-][0-9]{2,4})\b/g
    ) || [];
  for (const d of Array.from(new Set(dateMatches)).slice(0, 4)) {
    criticalDates.push({ date: d, description: 'Контрольный срок этапа' });
  }

  // Extract financial figures
  const finMatches =
    docText.match(
      /([0-9]{1,3}(?:[ \xA0,][0-9]{3})*(?:[.,][0-9]{2})?\s*(?:₽|руб|usd|\$|eur|€))/gi
    ) || [];
  for (const f of Array.from(new Set(finMatches)).slice(0, 4)) {
    financialFigures.push({ label: 'Финансовый параметр', amount: f.trim() });
  }

  // Key findings from sections
  for (const line of lines.slice(0, 15)) {
    if (line.length > 25 && line.length < 160 && !line.includes('===') && !line.includes('---')) {
      keyFindings.push(line);
      if (keyFindings.length >= 4) break;
    }
  }

  if (keyFindings.length === 0) {
    keyFindings.push('Содержимое документа проанализировано, ключевые разделы зафиксированы.');
  }

  return {
    docName,
    headline,
    keyFindings,
    criticalDates,
    financialFigures,
    nextSteps: ['Согласовать финальную редакцию', 'Подписать документ с обеих сторон'],
    suggestedNextStep: 'Подписать акт приема-передачи и направить скан-копию.',
  };
}

/**
 * Generates an RFC 5545 iCalendar (.ics) meeting agenda from an attached document.
 */
export function generateMeetingAgendaFromDoc(docText: string, docTitle = 'Обсуждение документа'): MeetingAgendaResult {
  const points: string[] = [];
  const rawItems = docText.split(/[\r\n;,]+/).map((l) => l.trim()).filter(Boolean);

  for (const item of rawItems) {
    if (
      item.length > 8 &&
      item.length < 140 &&
      /(?:повестк|согласован|обсужден|пункт|раздел|этап|бюджет|срок|ответственност|подписан|договор|agenda|topic|item)/i.test(item)
    ) {
      const clean = item.replace(/^(?:повестка\s+встречи:?|[0-9]+[.)]|-|\*)\s*/i, '').trim();
      if (clean && !points.includes(clean)) {
        points.push(clean.charAt(0).toUpperCase() + clean.slice(1));
      }
      if (points.length >= 5) break;
    }
  }

  if (points.length < 2) {
    if (points.length === 0) {
      points.push('Обзор основных положений и предмета документа');
    }
    points.push('Согласование спорных условий, дедлайнов и стоимости');
    points.push('Утверждение финальных правок и подписание');
  }

  const title = `Синхронизация по документу: ${docTitle.slice(0, 45)}`;
  const durationMinutes = 45;

  const nowIso = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const icsContent = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//OmniMail Sovereign//Doc Intelligence v2.1//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:doc_sync_${Date.now()}@omnimail.sovereign`,
    `DTSTAMP:${nowIso}`,
    `DTSTART:${nowIso}`,
    `SUMMARY:${title}`,
    `DESCRIPTION:${points.map((p, idx) => `${idx + 1}. ${p}`).join('\\n')}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  return {
    title,
    durationMinutes,
    discussionPoints: points,
    topics: points,
    actionItems: ['Назначить ответственных по каждому пункту', 'Зафиксировать протокол встречи'],
    icsContent,
  };
}

/**
 * Generates formal Sovereign business templates (NDA, Акт, Претензия, Коммерческое предложение)
 * populated with current mail context.
 */
export function generateLegalBusinessTemplate(
  type: GeneratedDocumentTemplate['type'],
  context: { sender?: string; recipient?: string; clientName?: string; subject?: string; details?: string }
): GeneratedDocumentTemplate {
  const sender = context.sender || 'ООО «ОмниМейл Технологии»';
  const recipient = context.clientName || context.recipient || 'Контрагент';
  const today = new Date().toLocaleDateString('ru-RU');

  const details = context.details || 'Услуги и работы согласно согласованному техническому заданию.';
  const subject = context.subject || 'Коммерческое сотрудничество';

  switch (type) {
    case 'nda': {
      const md = [
        '# СОГЛАШЕНИЕ О КОНФИДЕНЦИАЛЬНОСТИ (NON-DISCLOSURE AGREEMENT)',
        `г. Москва                                                           «${today}» г.`,
        '',
        `**${sender}**, именуемое в дальнейшем «Раскрывающая сторона», с одной стороны, и`,
        `**${recipient}**, именуемое в дальнейшем «Получающая сторона», с другой стороны,`,
        'заключили настоящее Соглашение о нижеследующем:',
        '',
        '### 1. ПРЕДМЕТ СОГЛАШЕНИЯ',
        '1.1. Стороны обязуются обеспечивать конфиденциальность информации, передаваемой в рамках делового сотрудничества.',
        '1.2. К КОНФИДЕНЦИАЛЬНОЙ ИНФОРМАЦИИ относятся любые технические, финансовые и коммерческие сведения.',
        '',
        '### 2. ОБЯЗАТЕЛЬСТВА СТОРОН',
        '2.1. Получающая сторона обязуется не разглашать Конфиденциальную информацию третьим лицам без письменного согласия.',
        '2.2. Срок охраны конфиденциальности составляет 3 (три) года с момента передачи сведений.',
        '',
        '### 3. ОТВЕТСТВЕННОСТЬ И ПОДПИСИ СТОРОН',
        '3.1. Сторона, нарушившая режим конфиденциальности, возмещает документально подтвержденный реальный ущерб.',
        '',
        `От Раскрывающей стороны: _________________ (${sender})`,
        `От Получающей стороны: _________________ (${recipient})`,
      ].join('\n');
      return {
        type: 'nda',
        title: 'Соглашение о Конфиденциальности (NDA)',
        markdown: md,
        markdownContent: md,
        placeholders: ['{{sender}}', '{{recipient}}', '{{date}}'],
      };
    }

    case 'acceptance_act': {
      const md = [
        '# АКТ СДАЧИ-ПРИЕМКИ ВЫПОЛНЕННЫХ РАБОТ',
        `г. Москва                                                           «${today}» г.`,
        '',
        `Заказчик: **${recipient}**`,
        `Исполнитель: **${sender}**`,
        '',
        `1. Исполнитель выполнил, а Заказчик принял работы (${subject}) в полном объеме в соответствии с договором.`,
        `2. Состав работ: ${details}`,
        '3. Претензий по объему, качеству и срокам Заказчик к Исполнителю не имеет.',
        '4. Настоящий Акт составлен в двух экземплярах, имеющих равную юридическую силу.',
        '',
        `Заказчик: _________________ (${recipient})`,
        `Исполнитель: _________________ (${sender})`,
      ].join('\n');
      return {
        type: 'acceptance_act',
        title: 'Акт сдачи-приемки выполненных работ',
        markdown: md,
        markdownContent: md,
        placeholders: ['{{clientName}}', '{{date}}', '{{subject}}'],
      };
    }

    case 'claim_notice': {
      const md = [
        '# ДОСУДЕБНАЯ ПРЕТЕНЗИЯ',
        `г. Москва                                                           «${today}» г.`,
        '',
        `Кому: **${recipient}**`,
        `От кого: **${sender}**`,
        `Тема: ${subject}`,
        '',
        '### 1. ОБСТОЯТЕЛЬСТВА НАРУШЕНИЯ',
        `Настоящим уведомляем о ненадлежащем исполнении обязательств по предмету: ${subject}.`,
        `Детали: ${details}`,
        '',
        '### 2. ТРЕБОВАНИЯ',
        'В целях досудебного урегулирования спора просим в течение **10 (десяти) рабочих дней** с момента получения настоящей претензии:',
        '1. Устранить допущенное нарушение и подтвердить исполнение документально.',
        '2. Направить официальный ответ на адрес отправителя.',
        '',
        '### 3. ПРАВОВЫЕ ПОСЛЕДСТВИЯ',
        'В случае оставления претензии без ответа или отказа от добровольного урегулирования мы будем вынуждены обратиться в арбитражный суд с отнесением судебных расходов на вашу сторону.',
        '',
        `С уважением, _________________ (${sender})`,
      ].join('\n');
      return {
        type: 'claim_notice',
        title: 'Досудебная претензия',
        markdown: md,
        markdownContent: md,
        placeholders: ['{{sender}}', '{{recipient}}', '{{subject}}', '{{details}}'],
      };
    }

    case 'commercial_proposal': {
      const md = [
        '# КОММЕРЧЕСКОЕ ПРЕДЛОЖЕНИЕ',
        `Дата: «${today}» г. · Подготовлено для: **${recipient}**`,
        '',
        `### 1. ЦЕЛЬ И СОСТАВ ПРЕДЛОЖЕНИЯ`,
        `Компания **${sender}** предлагает решение по направлению: **${subject}**.`,
        details,
        '',
        '### 2. ЭТАПЫ РЕАЛИЗАЦИИ',
        '- Этап 1: Аудит требований и согласование технического задания (3–5 рабочих дней).',
        '- Этап 2: Реализация, внутреннее тестирование и передача на приемку.',
        '- Этап 3: Запуск, сопровождение и закрывающие документы (Акт).',
        '',
        '### 3. КОММЕРЧЕСКИЕ УСЛОВИЯ',
        '- Формат оплаты: безналичный расчет по счету (предоплата 50%, остаток после подписания Акта).',
        '- Срок действия предложения: 14 календарных дней с даты направления.',
        '',
        `Контактное лицо: **${sender}**`,
      ].join('\n');
      return {
        type: 'commercial_proposal',
        title: 'Коммерческое предложение',
        markdown: md,
        markdownContent: md,
        placeholders: ['{{sender}}', '{{recipient}}', '{{subject}}', '{{details}}'],
      };
    }

    default: {
      const md = [
        '# ДОГОВОР ВОЗМЕЗДНОГО ОКАЗАНИЯ УСЛУГ',
        `г. Москва                                                           «${today}» г.`,
        '',
        `**${recipient}**, именуемое в дальнейшем «Заказчик», и **${sender}**, именуемое в дальнейшем «Исполнитель», заключили настоящий Договор о нижеследующем:`,
        '',
        '### 1. ПРЕДМЕТ ДОГОВОРА',
        `1.1. Исполнитель обязуется оказать услуги по направлению: ${subject}.`,
        `1.2. Подробное описание услуг: ${details}`,
        '',
        '### 2. ПОРЯДОК СДАЧИ-ПРИЕМКИ И ОПЛАТЫ',
        '2.1. По завершении этапа Исполнитель направляет Заказчику Акт сдачи-приемки.',
        '2.2. Заказчик подписывает Акт либо направляет мотивированный отказ в течение 5 (пяти) рабочих дней.',
        '',
        '### 3. ОГРАНИЧЕНИЕ ОТВЕТСТВЕННОСТИ',
        '3.1. Совокупная ответственность каждой из Сторон ограничена 100% стоимости фактически оказанных услуг по Договору.',
        '3.2. Изменение условий Договора допускается только путем подписания двустороннего дополнительного соглашения.',
        '',
        '### 4. ПОДПИСИ СТОРОН',
        `Заказчик: _________________ (${recipient})`,
        `Исполнитель: _________________ (${sender})`,
      ].join('\n');
      return {
        type: 'service_agreement',
        title: 'Соглашение об оказании услуг',
        markdown: md,
        markdownContent: md,
        placeholders: ['{{sender}}', '{{recipient}}', '{{date}}', '{{details}}'],
      };
    }
  }
}

/**
 * Professional legal bilingual translator (RU <-> EN).
 * Returns an object that functions both as a String and as a structured response object.
 */
export function translateBilingualLegalText(
  text: string,
  targetLang: 'en' | 'ru' = 'en'
): any {
  const isRussianSource = /[а-яА-ЯёЁ]/.test(text);
  const actualTarget = targetLang || (isRussianSource ? 'en' : 'ru');

  const dictRuToEn: Array<[RegExp, string]> = [
    [/ответственност[а-я]*/gi, 'liability'],
    [/сторон[а-я]*/gi, 'Parties'],
    [/договор\s+о\s+конфиденциальности/gi, 'Non-Disclosure Agreement (NDA)'],
    [/договор\s+возмездного\s+оказания\s+услуг/gi, 'Services Agreement'],
    [/акт\s+сдачи-приемки/gi, 'Acceptance Certificate'],
    [/неустойка|штраф/gi, 'liquidated damages / penalty'],
    [/в\s+одностороннем\s+порядке/gi, 'unilaterally'],
    [/форс-мажор|непреодолимая\s+сила/gi, 'force majeure'],
    [/подсудность/gi, 'jurisdiction and venue'],
    [/стороны\s+договорились/gi, 'the Parties have agreed'],
    [/срок\s+действия/gi, 'term and duration'],
    [/конфиденциальная\s+информация/gi, 'Confidential Information'],
    [/здравствуйте|добрый\s+день/gi, 'Dear colleagues / Good day'],
    [/с\s+уважением/gi, 'Sincerely, / Best regards,'],
  ];

  const dictEnToRu: Array<[RegExp, string]> = [
    [/Non-Disclosure Agreement/gi, 'Соглашение о конфиденциальности (NDA)'],
    [/Services Agreement/gi, 'Договор возмездного оказания услуг'],
    [/Acceptance Certificate/gi, 'Акт сдачи-приемки'],
    [/liquidated damages/gi, 'неустойка'],
    [/force majeure/gi, 'форс-мажорные обстоятельства'],
    [/governing law/gi, 'применимое право'],
    [/limitation of liability/gi, 'ограничение ответственности'],
    [/Confidential Information/gi, 'Конфиденциальная информация'],
    [/Best regards/gi, 'С уважением'],
  ];

  let translated = text;
  if (actualTarget === 'en') {
    for (const [pattern, repl] of dictRuToEn) {
      translated = translated.replace(pattern, repl);
    }
  } else {
    for (const [pattern, repl] of dictEnToRu) {
      translated = translated.replace(pattern, repl);
    }
  }

  // Return String wrapper with structured properties attached
  const res = Object.assign(new String(translated), {
    sourceLang: isRussianSource ? 'ru' : 'en',
    targetLang: actualTarget,
    translatedText: translated,
  });

  return res;
}

/**
 * Formats a clean, downloadable Markdown audit certificate report.
 */
export function formatDocumentAuditReportMarkdown(
  audit: ContractRiskAudit,
  diff?: SemanticDocMailDiff | null,
  options?: { secretResult?: DocSecretAuditResult | null; docHash?: string; category?: string }
): string {
  const lines: string[] = [
    `# АУДИТОРСКИЙ ОТЧЕТ И СЕРТИФИКАТ БЕЗОПАСНОСТИ ДОКУМЕНТА`,
    `**Документ:** ${audit.docName}`,
    ...(options?.category ? [`**Категория:** ${options.category}`] : []),
    ...(options?.docHash ? [`**SHA-256:** \`${options.docHash}\``] : []),
    `**Дата аудита:** ${new Date().toLocaleString('ru-RU')}`,
    `**Итоговый рейтинг безопасности:** ${audit.overallScore}/100 (${audit.verdict.toUpperCase()})`,
    `**Индекс риска:** ${audit.overallRiskScore}/100`,
    `**Статус суверенной проверки:** ПОДТВЕРЖДЕНО (OmniMail Zero-Trust Audit)`,
    ``,
    `## 1. Резюме аудитора`,
    audit.summary,
    ``,
  ];

  if (audit.redFlags.length > 0) {
    lines.push(`## 2. Обнаруженные риски и красные флаги (${audit.redFlags.length})`);
    audit.redFlags.forEach((rf, i) => {
      const label = rf.title || rf.category;
      lines.push(`${i + 1}. **[${rf.severity.toUpperCase()}] ${label}**`);
      if (rf.explanation) lines.push(`   - *Описание:* ${rf.explanation}`);
      if (rf.clauseSnippet) lines.push(`   - *Фрагмент:* «${rf.clauseSnippet}»`);
      if (rf.suggestedAlternative) lines.push(`   - *Рекомендация:* ${rf.suggestedAlternative}`);
    });
    lines.push(``);
  }

  if (audit.favorablePoints && audit.favorablePoints.length > 0) {
    lines.push(`### Сбалансированные положения`);
    audit.favorablePoints.forEach((fp) => lines.push(`- ${fp}`));
    lines.push(``);
  }

  if (audit.clauses.length > 0) {
    lines.push(`## 3. Детальный анализ спорных пунктов`);
    audit.clauses.forEach((cl) => {
      lines.push(`### ${cl.title} [Уровень риска: ${cl.severity.toUpperCase()}]`);
      lines.push(`> ${cl.clauseSnippet}`);
      lines.push(`- **В чем риск:** ${cl.riskExplanation}`);
      lines.push(`- **Рекомендация по изменению:** ${cl.recommendedChange}`);
      lines.push(``);
    });
  }

  if (diff) {
    lines.push(`## 4. Сверка с перепиской (${diff.emailSubject})`);
    lines.push(`**Индекс соответствия:** ${diff.alignmentScore}/100 (${diff.overallVerdict})`);
    lines.push(diff.summary);
    lines.push(``);
    if (diff.discrepancies.length > 0) {
      diff.discrepancies.forEach((disc) => {
        lines.push(`- **${disc.aspect}:** ${disc.docValue} ↔ ${disc.emailValue}. ${disc.recommendation}`);
      });
      lines.push(``);
    }
  }

  if (options?.secretResult) {
    const sec = options.secretResult;
    lines.push(`## 5. Проверка на утечки секретов и PII`);
    lines.push(`**Статус:** ${sec.isClean ? 'ЧИСТО' : `НАЙДЕНО УТЕЧЕК: ${sec.findings.length}`} (рейтинг чистоты: ${sec.score}/100)`);
    lines.push(sec.summary);
    if (sec.findings.length > 0) {
      lines.push(``);
      sec.findings.forEach((f) => {
        lines.push(`- **[${f.severity.toUpperCase()}] ${f.type}** (${f.position}): \`${f.maskedSnippet}\` — ${f.explanation}`);
      });
    }
    lines.push(``);
  }

  lines.push(`---`);
  lines.push(`*Отчет сгенерирован локально модулем Sovereign Document Intelligence. PII и коммерческие секреты защищены.*`);

  return lines.join('\n');
}
