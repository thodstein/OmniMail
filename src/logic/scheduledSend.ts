/**
 * Local ("Send Later") scheduled delivery state machine.
 *
 * Standalone Android builds and offline desktops queue scheduled messages in
 * the encrypted vault. Delivery attempts are persisted with status, attempt
 * count, last error and retry timestamp so an interrupted send is never
 * replayed blindly and transient failures back off instead of cancelling the
 * user's message.
 */
import type { ScheduledEmailItem } from '../types/mail';

export const SCHEDULED_MAX_ATTEMPTS = 5;
export const SCHEDULED_RETRY_BACKOFF_MS = [30_000, 60_000, 300_000, 900_000, 1_800_000] as const;

const VALID_STATUSES = new Set([
  'scheduled',
  'sending',
  'sent',
  'cancelled',
  'failed',
]);

/** Defensive parse of persisted scheduled items (vault slice or legacy localStorage). */
export function normalizeScheduledItems(raw: unknown): ScheduledEmailItem[] {
  if (!Array.isArray(raw)) return [];
  const result: ScheduledEmailItem[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const value = entry as Record<string, unknown>;
    if (typeof value.id !== 'string' || value.id.length === 0 || seen.has(value.id)) continue;
    if (typeof value.accountId !== 'string' || value.accountId.length === 0) continue;
    if (!Array.isArray(value.to) || !value.to.every((recipient) => typeof recipient === 'string')) continue;
    if (typeof value.subject !== 'string' || typeof value.bodyHtml !== 'string') continue;
    if (typeof value.sendAt !== 'string' || Number.isNaN(Date.parse(value.sendAt))) continue;
    const status =
      typeof value.status === 'string' && VALID_STATUSES.has(value.status)
        ? (value.status as ScheduledEmailItem['status'])
        : 'scheduled';
    const attempts =
      typeof value.attempts === 'number' && Number.isFinite(value.attempts) && value.attempts >= 0
        ? Math.floor(value.attempts)
        : undefined;
    const lastError =
      typeof value.lastError === 'string' && value.lastError.trim().length > 0
        ? value.lastError.slice(0, 500)
        : undefined;
    const nextAttemptAt =
      typeof value.nextAttemptAt === 'string' && !Number.isNaN(Date.parse(value.nextAttemptAt))
        ? value.nextAttemptAt
        : undefined;
    const item: ScheduledEmailItem = {
      id: value.id,
      accountId: value.accountId,
      to: value.to.slice(),
      subject: value.subject,
      bodyHtml: value.bodyHtml,
      sendAt: value.sendAt,
      status,
      ...(value.serverManaged === true ? { serverManaged: true } : {}),
      ...(attempts !== undefined ? { attempts } : {}),
      ...(lastError ? { lastError } : {}),
      ...(nextAttemptAt ? { nextAttemptAt } : {}),
    };
    if (item.status === 'sending') {
      // The previous process died between persisting "sending" and recording the
      // SMTP result. Never auto-resend (duplicate risk): surface it for a manual retry.
      item.status = 'failed';
      item.lastError = item.lastError || 'Interrupted while sending — check Sent before retrying.';
      delete item.nextAttemptAt;
    }
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

/** Merge legacy localStorage items into the vault-owned list without duplicating ids. */
export function mergeScheduledItems(
  primary: ScheduledEmailItem[],
  legacy: ScheduledEmailItem[]
): ScheduledEmailItem[] {
  const known = new Set(primary.map((item) => item.id));
  const merged = [...primary];
  for (const item of legacy) {
    if (known.has(item.id)) continue;
    known.add(item.id);
    merged.push(item);
  }
  return merged;
}

/** Statuses that belong to the active Scheduled Outbox list. */
export function isScheduledActive(item: ScheduledEmailItem): boolean {
  return item.status === 'scheduled' || item.status === 'sending' || item.status === 'failed';
}

/** True when a local scheduled item is due for an automatic delivery attempt. */
export function isScheduledDue(item: ScheduledEmailItem, nowMs: number): boolean {
  if (item.status !== 'scheduled' || item.serverManaged) return false;
  const sendAt = Date.parse(item.sendAt);
  if (Number.isNaN(sendAt) || sendAt > nowMs) return false;
  if (item.nextAttemptAt) {
    const nextAttempt = Date.parse(item.nextAttemptAt);
    if (!Number.isNaN(nextAttempt) && nextAttempt > nowMs) return false;
  }
  return true;
}

/**
 * Applies a failed delivery attempt. Retryable failures stay in the queue with
 * exponential backoff until SCHEDULED_MAX_ATTEMPTS, then surface as failed for
 * manual review; non-retryable failures (missing account/token) fail at once.
 */
export function applyScheduledFailure(
  item: ScheduledEmailItem,
  error: string,
  nowMs: number,
  retryable = true
): ScheduledEmailItem {
  const attempts = Math.max(1, Math.floor(item.attempts ?? 1));
  const cleanError = (error || 'Scheduled send failed.').slice(0, 500);
  if (!retryable || attempts >= SCHEDULED_MAX_ATTEMPTS) {
    return {
      ...item,
      status: 'failed',
      lastError: cleanError,
      nextAttemptAt: undefined,
    };
  }
  const delay =
    SCHEDULED_RETRY_BACKOFF_MS[Math.min(attempts - 1, SCHEDULED_RETRY_BACKOFF_MS.length - 1)];
  return {
    ...item,
    status: 'scheduled',
    lastError: cleanError,
    nextAttemptAt: new Date(nowMs + delay).toISOString(),
  };
}
