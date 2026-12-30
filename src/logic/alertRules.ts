/**
 * Real-Time Alert Rule Evaluator (Telegram Bot & Desktop/Web Push)
 * Evaluates incoming/flagged emails against user alert policies without leaking full bodies.
 */

import { Contact, EmailMessage } from '../types/mail';

export type AlertTriggerType = 'vip_sender' | 'otp_detected' | 'phishing_threat' | 'urgent_keyword';

export interface AlertRuleConfig {
  enabled: boolean;
  triggers: Record<AlertTriggerType, boolean>;
  urgentKeywords: string[];
  telegramEnabled: boolean;
  desktopPushEnabled: boolean;
  redactSensitivePreview: boolean;
}

export const DEFAULT_ALERT_CONFIG: AlertRuleConfig = {
  enabled: true,
  triggers: {
    vip_sender: true,
    otp_detected: true,
    phishing_threat: true,
    urgent_keyword: true,
  },
  urgentKeywords: ['urgent', 'incident', 'срочно', 'outage', 'invoice overdue'],
  telegramEnabled: true,
  desktopPushEnabled: true,
  redactSensitivePreview: true,
};

export interface EvaluatedAlert {
  triggered: boolean;
  reasons: AlertTriggerType[];
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'critical';
}

export function evaluateEmailAlert(
  email: EmailMessage,
  config: AlertRuleConfig,
  contacts: Contact[]
): EvaluatedAlert {
  if (!config.enabled) {
    return { triggered: false, reasons: [], title: '', body: '', severity: 'info' };
  }

  const reasons: AlertTriggerType[] = [];
  const isVip = contacts.some(
    (c) => c.vip && c.email.toLowerCase() === email.from.email.toLowerCase()
  );

  if (config.triggers.vip_sender && isVip) {
    reasons.push('vip_sender');
  }
  if (config.triggers.otp_detected && Boolean(email.extractedEntities?.otpCode)) {
    reasons.push('otp_detected');
  }
  if (
    config.triggers.phishing_threat &&
    (email.securityRadar.hasHomoglyphSpoof || email.securityRadar.fromReplyToMismatch)
  ) {
    reasons.push('phishing_threat');
  }
  if (config.triggers.urgent_keyword && config.urgentKeywords.length > 0) {
    const haystack = `${email.subject} ${email.bodyPlain}`.toLowerCase();
    if (config.urgentKeywords.some((kw) => kw.trim() && haystack.includes(kw.trim().toLowerCase()))) {
      reasons.push('urgent_keyword');
    }
  }

  if (reasons.length === 0) {
    return { triggered: false, reasons: [], title: '', body: '', severity: 'info' };
  }

  const severity: EvaluatedAlert['severity'] = reasons.includes('phishing_threat')
    ? 'critical'
    : reasons.includes('otp_detected')
    ? 'warning'
    : 'info';

  const labelMap: Record<AlertTriggerType, string> = {
    vip_sender: 'VIP',
    otp_detected: '2FA OTP',
    phishing_threat: 'SECURITY ALERT',
    urgent_keyword: 'URGENT',
  };

  const title = `[${reasons.map((r) => labelMap[r]).join(' · ')}] ${email.from.name}`;
  const preview = config.redactSensitivePreview
    ? `${email.subject} (Preview hidden by Privacy Alert policy)`
    : `${email.subject} — ${email.previewSnippet.slice(0, 100)}`;

  return {
    triggered: true,
    reasons,
    title,
    body: preview,
    severity,
  };
}
