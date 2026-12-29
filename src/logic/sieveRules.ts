/**
 * Sieve RFC 5228 Declarative Rule Engine
 * Inspired by open-source donors: Claws Mail, FairEmail, and Sieve RFC specifications.
 */

import { EmailMessage, EmailFolder, EmailCategory } from '../types/mail';

export type SieveField = 'from' | 'subject' | 'body' | 'hasAttachment' | 'category';
export type SieveOperator = 'contains' | 'equals' | 'regex' | 'isTrue';
export type SieveActionType = 'moveToFolder' | 'markRead' | 'addStar' | 'setCategory' | 'mute';

export interface SieveRule {
  id: string;
  name: string;
  enabled: boolean;
  field: SieveField;
  operator: SieveOperator;
  value: string;
  action: {
    type: SieveActionType;
    target?: string;
  };
}

export const DEFAULT_SIEVE_RULES: SieveRule[] = [
  {
    id: 'sieve_github',
    name: 'Auto-route GitHub Security alerts',
    enabled: true,
    field: 'from',
    operator: 'contains',
    value: 'github.com',
    action: {
      type: 'setCategory',
      target: 'alerts'
    }
  },
  {
    id: 'sieve_receipts',
    name: 'Tag Invoices & Receipts into Finance',
    enabled: true,
    field: 'subject',
    operator: 'contains',
    value: 'билет',
    action: {
      type: 'setCategory',
      target: 'transactions'
    }
  },
  {
    id: 'sieve_cdek',
    name: 'Auto-star logistics delivery updates',
    enabled: true,
    field: 'from',
    operator: 'contains',
    value: 'cdek.ru',
    action: {
      type: 'addStar'
    }
  },
  {
    id: 'sieve_newsletters',
    name: 'Classify Weekly Digests as Newsletters',
    enabled: true,
    field: 'subject',
    operator: 'contains',
    value: 'Digest',
    action: {
      type: 'setCategory',
      target: 'newsletters'
    }
  }
];

/**
 * Evaluates whether an email matches a given Sieve rule condition.
 */
export function evaluateSieveRule(email: EmailMessage, rule: SieveRule): boolean {
  if (!rule.enabled) return false;

  let testValue = '';
  if (rule.field === 'from') {
    testValue = `${email.from.name} ${email.from.email}`.toLowerCase();
  } else if (rule.field === 'subject') {
    testValue = email.subject.toLowerCase();
  } else if (rule.field === 'body') {
    testValue = email.bodyPlain.toLowerCase();
  } else if (rule.field === 'category') {
    testValue = email.category.toLowerCase();
  } else if (rule.field === 'hasAttachment') {
    return email.attachments.length > 0;
  }

  const queryVal = rule.value.toLowerCase().trim();

  if (rule.operator === 'contains') {
    return testValue.includes(queryVal);
  } else if (rule.operator === 'equals') {
    return testValue === queryVal;
  } else if (rule.operator === 'regex') {
    try {
      const reg = new RegExp(rule.value, 'i');
      return reg.test(testValue);
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Applies a list of enabled Sieve rules to an email message and returns the mutated email.
 */
export function applySieveRules(email: EmailMessage, rules: SieveRule[]): {
  modifiedEmail: EmailMessage;
  rulesApplied: string[];
} {
  let updated = { ...email };
  const rulesApplied: string[] = [];

  for (const rule of rules) {
    if (evaluateSieveRule(updated, rule)) {
      rulesApplied.push(rule.name);
      if (rule.action.type === 'moveToFolder' && rule.action.target) {
        updated.folder = rule.action.target as EmailFolder;
      } else if (rule.action.type === 'setCategory' && rule.action.target) {
        updated.category = rule.action.target as EmailCategory;
      } else if (rule.action.type === 'markRead') {
        updated.isRead = true;
      } else if (rule.action.type === 'addStar') {
        updated.isStarred = true;
      } else if (rule.action.type === 'mute') {
        updated.isMuted = true;
      }
    }
  }

  return {
    modifiedEmail: updated,
    rulesApplied
  };
}
