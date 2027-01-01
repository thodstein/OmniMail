/**
 * Encrypted persistent mail outbox queue.
 *
 * Used by the Express server for server-side scheduled sending and Undo Send
 * holds. Message payloads (SMTP connection credentials, bodies, attachments,
 * optional sent-folder credentials) are encrypted at rest with AES-256-GCM.
 * Only public metadata (subject, recipients, status, timestamps, attempts,
 * last error, messageId) is stored in plaintext.
 *
 * The encryption key is either derived from the OMNIMAIL_OUTBOX_KEY
 * environment variable via scrypt, or generated once as 32 random bytes and
 * kept in a mode 0600 sidecar file named `<filePath>.key`.
 */

import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export interface OutboxAttachment {
  filename?: string;
  contentType?: string;
  contentBase64?: string;
  cid?: string;
}

export interface OutboxConnection {
  host: string;
  port: number;
  secure?: boolean;
  username: string;
  password: string;
  proxy?: string;
}

export interface OutboxMessage {
  from?: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text?: string;
  html?: string;
  attachments?: OutboxAttachment[];
}

export interface OutboxPayload {
  connection: OutboxConnection;
  message: OutboxMessage;
  saveToSent?: {
    host: string;
    port: number;
    tls?: boolean;
    username: string;
    password: string;
    proxy?: string;
    folder?: string;
  };
}

export type OutboxStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'cancelled';

export interface OutboxItem {
  id: string;
  accountId?: string;
  createdAt: number;
  sendAt: number;
  status: OutboxStatus;
  attempts: number;
  lastError?: string;
  subject: string;
  to: string[];
  messageId?: string;
  undoable: boolean;
}

export interface OutboxQueueOptions {
  filePath: string;
  now?: () => number;
  send: (payload: OutboxPayload, item: OutboxItem) => Promise<{ messageId?: string; warning?: string }>;
  tickMs?: number;
  maxItems?: number;
}

export interface OutboxEnqueueInput {
  accountId?: string;
  payload: OutboxPayload;
  sendAt?: number;
  holdMs?: number;
}

interface SealedPayload {
  iv: string;
  tag: string;
  data: string;
}

interface OutboxRecord {
  item: OutboxItem;
  payload?: SealedPayload;
}

interface PersistedFile {
  version: number;
  items: Array<OutboxItem & { payload?: SealedPayload }>;
}

interface MutationOutcome<T> {
  next: OutboxRecord[];
  result: T;
}

const FILE_VERSION = 1;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const SCRYPT_SALT = 'omnimail-outbox-key-v1';
const DEFAULT_TICK_MS = 5000;
const DEFAULT_MAX_ITEMS = 500;
const MAX_ERROR_LENGTH = 300;
const INTERRUPTED_ERROR = 'Interrupted during send; verify the Sent folder before retrying.';
const OUTBOX_STATUSES: readonly OutboxStatus[] = ['pending', 'sending', 'sent', 'failed', 'cancelled'];
const TERMINAL_STATUSES: readonly OutboxStatus[] = ['sent', 'cancelled', 'failed'];

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOutboxStatus(value: unknown): value is OutboxStatus {
  return typeof value === 'string' && (OUTBOX_STATUSES as readonly string[]).includes(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isTerminalStatus(status: OutboxStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

function getErrorCode(error: unknown): string | undefined {
  if (error instanceof Error && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const text = error.message || error.name;
    return text.trim().length > 0 ? text : 'Unknown error';
  }
  if (typeof error === 'string') {
    return error.trim().length > 0 ? error : 'Unknown error';
  }
  if (error === null || error === undefined) {
    return 'Unknown error';
  }
  try {
    const serialized = JSON.stringify(error);
    if (typeof serialized === 'string' && serialized.length > 0) return serialized;
  } catch {
    // Fall through to String() for non-serializable values.
  }
  return String(error);
}

function truncateError(message: string): string {
  const normalized = message.replace(/\s+/g, ' ').trim();
  const text = normalized.length > 0 ? normalized : 'Unknown error';
  return text.length > MAX_ERROR_LENGTH ? text.slice(0, MAX_ERROR_LENGTH) : text;
}

function requireNonEmptyString(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Outbox payload ${field} is required`);
  }
}

function validateOptionalStringArray(value: unknown, field: string): void {
  if (value === undefined) return;
  if (!isStringArray(value)) {
    throw new Error(`Outbox payload ${field} must be an array of strings`);
  }
}

function validatePort(value: unknown, field: string): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`Outbox payload ${field} must be an integer between 1 and 65535`);
  }
}

function validateOutboxPayload(payload: unknown): asserts payload is OutboxPayload {
  if (!isRecordObject(payload)) {
    throw new Error('Outbox payload must be an object');
  }
  const connection = payload.connection;
  if (!isRecordObject(connection)) {
    throw new Error('Outbox payload connection is required');
  }
  requireNonEmptyString(connection.host, 'connection.host');
  validatePort(connection.port, 'connection.port');
  requireNonEmptyString(connection.username, 'connection.username');
  requireNonEmptyString(connection.password, 'connection.password');
  if (connection.secure !== undefined && typeof connection.secure !== 'boolean') {
    throw new Error('Outbox payload connection.secure must be a boolean');
  }
  if (connection.proxy !== undefined && typeof connection.proxy !== 'string') {
    throw new Error('Outbox payload connection.proxy must be a string');
  }

  const message = payload.message;
  if (!isRecordObject(message)) {
    throw new Error('Outbox payload message is required');
  }
  const recipients = message.to;
  if (!isStringArray(recipients) || recipients.length === 0 || recipients.some((recipient) => recipient.trim().length === 0)) {
    throw new Error('Outbox payload message.to must be a non-empty array of recipient addresses');
  }
  validateOptionalStringArray(message.cc, 'message.cc');
  validateOptionalStringArray(message.bcc, 'message.bcc');
  if (message.from !== undefined && typeof message.from !== 'string') {
    throw new Error('Outbox payload message.from must be a string');
  }
  if (typeof message.subject !== 'string') {
    throw new Error('Outbox payload message.subject must be a string');
  }
  if (message.text !== undefined && typeof message.text !== 'string') {
    throw new Error('Outbox payload message.text must be a string');
  }
  if (message.html !== undefined && typeof message.html !== 'string') {
    throw new Error('Outbox payload message.html must be a string');
  }
  if (message.attachments !== undefined) {
    if (!Array.isArray(message.attachments)) {
      throw new Error('Outbox payload message.attachments must be an array');
    }
    for (const attachment of message.attachments) {
      if (!isRecordObject(attachment)) {
        throw new Error('Outbox payload attachment must be an object');
      }
      for (const field of ['filename', 'contentType', 'contentBase64', 'cid'] as const) {
        const value = attachment[field];
        if (value !== undefined && typeof value !== 'string') {
          throw new Error(`Outbox payload attachment.${field} must be a string`);
        }
      }
    }
  }

  if (payload.saveToSent !== undefined) {
    const saveToSent = payload.saveToSent;
    if (!isRecordObject(saveToSent)) {
      throw new Error('Outbox payload saveToSent must be an object');
    }
    requireNonEmptyString(saveToSent.host, 'saveToSent.host');
    validatePort(saveToSent.port, 'saveToSent.port');
    requireNonEmptyString(saveToSent.username, 'saveToSent.username');
    requireNonEmptyString(saveToSent.password, 'saveToSent.password');
    if (saveToSent.tls !== undefined && typeof saveToSent.tls !== 'boolean') {
      throw new Error('Outbox payload saveToSent.tls must be a boolean');
    }
    if (saveToSent.proxy !== undefined && typeof saveToSent.proxy !== 'string') {
      throw new Error('Outbox payload saveToSent.proxy must be a string');
    }
    if (saveToSent.folder !== undefined && typeof saveToSent.folder !== 'string') {
      throw new Error('Outbox payload saveToSent.folder must be a string');
    }
  }
}

function isOutboxPayload(value: unknown): value is OutboxPayload {
  return isRecordObject(value) && isRecordObject(value.connection) && isRecordObject(value.message);
}

function parseSealedPayload(value: unknown, context: string): SealedPayload {
  if (!isRecordObject(value)) {
    throw new Error(`${context} has an invalid encrypted payload`);
  }
  const { iv, tag, data } = value;
  if (typeof iv !== 'string' || iv.length === 0) {
    throw new Error(`${context} has an invalid payload IV`);
  }
  if (typeof tag !== 'string' || tag.length === 0) {
    throw new Error(`${context} has an invalid payload authentication tag`);
  }
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error(`${context} has invalid encrypted payload data`);
  }
  return { iv, tag, data };
}

function parsePersistedRecord(value: unknown, index: number, filePath: string): OutboxRecord {
  const context = `Outbox file ${filePath} is corrupt: item ${index}`;
  const fail = (reason: string): never => {
    throw new Error(`${context} ${reason}`);
  };
  if (!isRecordObject(value)) return fail('is not an object');
  const { id, accountId, createdAt, sendAt, status, attempts, lastError, subject, to, messageId, undoable } = value;
  if (typeof id !== 'string' || id.length === 0) return fail('has no valid id');
  if (accountId !== undefined && typeof accountId !== 'string') return fail('has an invalid accountId');
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) return fail('has an invalid createdAt');
  if (typeof sendAt !== 'number' || !Number.isFinite(sendAt)) return fail('has an invalid sendAt');
  if (!isOutboxStatus(status)) return fail('has an invalid status');
  if (typeof attempts !== 'number' || !Number.isInteger(attempts) || attempts < 0) {
    return fail('has an invalid attempts counter');
  }
  if (lastError !== undefined && typeof lastError !== 'string') return fail('has an invalid lastError');
  if (typeof subject !== 'string') return fail('has an invalid subject');
  if (!isStringArray(to)) {
    return fail('has an invalid recipients list');
  }
  if (messageId !== undefined && typeof messageId !== 'string') return fail('has an invalid messageId');
  if (typeof undoable !== 'boolean') return fail('has an invalid undoable flag');

  const item: OutboxItem = {
    id,
    ...(accountId !== undefined ? { accountId } : {}),
    createdAt,
    sendAt,
    status,
    attempts,
    ...(lastError !== undefined ? { lastError } : {}),
    subject,
    to: [...to],
    ...(messageId !== undefined ? { messageId } : {}),
    undoable,
  };
  const record: OutboxRecord = { item };
  if (value.payload !== undefined) {
    record.payload = parseSealedPayload(value.payload, context);
  }
  return record;
}

function parsePersistedFile(raw: string, filePath: string): OutboxRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Outbox file ${filePath} is corrupt: invalid JSON (${reason})`);
  }
  if (!isRecordObject(parsed)) {
    throw new Error(`Outbox file ${filePath} is corrupt: expected a JSON object`);
  }
  if (parsed.version !== FILE_VERSION) {
    throw new Error(`Outbox file ${filePath} is corrupt: unsupported or missing version`);
  }
  if (!Array.isArray(parsed.items)) {
    throw new Error(`Outbox file ${filePath} is corrupt: expected an items array`);
  }
  return parsed.items.map((entry, index) => parsePersistedRecord(entry, index, filePath));
}

function parseKeyFile(raw: Buffer, keyPath: string): Buffer {
  const text = raw.toString('utf8').trim();
  const key = Buffer.from(text, 'base64');
  if (text.length === 0 || key.length !== KEY_BYTES || key.toString('base64') !== text) {
    throw new Error(`Outbox key file ${keyPath} is corrupt: expected a base64-encoded ${KEY_BYTES}-byte key`);
  }
  return key;
}

function toPublicItem(item: OutboxItem): OutboxItem {
  return {
    id: item.id,
    ...(item.accountId !== undefined ? { accountId: item.accountId } : {}),
    createdAt: item.createdAt,
    sendAt: item.sendAt,
    status: item.status,
    attempts: item.attempts,
    ...(item.lastError !== undefined ? { lastError: item.lastError } : {}),
    subject: item.subject,
    to: [...item.to],
    ...(item.messageId !== undefined ? { messageId: item.messageId } : {}),
    undoable: item.undoable,
  };
}

function pruneTerminalRecords(records: OutboxRecord[], maxItems: number): OutboxRecord[] {
  if (records.length <= maxItems) return records;
  const terminal = records
    .map((record, index) => ({ record, index }))
    .filter(({ record }) => isTerminalStatus(record.item.status))
    .sort((a, b) => a.record.item.createdAt - b.record.item.createdAt || a.index - b.index);
  const removeCount = Math.min(records.length - maxItems, terminal.length);
  if (removeCount <= 0) return records;
  const removeIndexes = new Set(terminal.slice(0, removeCount).map(({ index }) => index));
  return records.filter((_, index) => !removeIndexes.has(index));
}

async function applyOwnerOnlyMode(filePath: string): Promise<void> {
  try {
    await chmod(filePath, 0o600);
  } catch {
    // POSIX-only guarantee; Windows does not enforce chmod modes.
  }
}

async function renameWithRetry(from: string, to: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      lastError = error;
      const code = getErrorCode(error);
      if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') {
        throw error;
      }
      await delay(20 * (attempt + 1));
    }
  }
  throw lastError;
}

export class OutboxQueue {
  private readonly filePath: string;
  private readonly now: () => number;
  private readonly send: (payload: OutboxPayload, item: OutboxItem) => Promise<{ messageId?: string; warning?: string }>;
  private readonly tickMs: number;
  private readonly maxItems: number;

  private key: Buffer | null = null;
  private records: OutboxRecord[] = [];
  private initPromise: Promise<void> | null = null;
  private mutationTail: Promise<void> = Promise.resolve();
  private writeTail: Promise<void> = Promise.resolve();
  private tickTail: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: OutboxQueueOptions) {
    if (!options || typeof options.filePath !== 'string' || options.filePath.trim().length === 0) {
      throw new Error('OutboxQueue requires a non-empty filePath');
    }
    if (typeof options.send !== 'function') {
      throw new Error('OutboxQueue requires a send callback');
    }
    this.filePath = options.filePath;
    this.now = options.now ?? Date.now;
    this.send = options.send;
    this.tickMs = Math.max(1, Math.floor(options.tickMs ?? DEFAULT_TICK_MS));
    this.maxItems = Math.max(1, Math.floor(options.maxItems ?? DEFAULT_MAX_ITEMS));
  }

  init(): Promise<void> {
    if (!this.initPromise) {
      const attempt = this.runExclusive(() => this.loadState()).catch((error: unknown) => {
        this.initPromise = null;
        throw error;
      });
      this.initPromise = attempt;
    }
    return this.initPromise;
  }

  async enqueue(input: OutboxEnqueueInput): Promise<OutboxItem> {
    if (!input || typeof input !== 'object') {
      throw new Error('Outbox enqueue input is required');
    }
    if (input.accountId !== undefined && typeof input.accountId !== 'string') {
      throw new Error('Outbox accountId must be a string');
    }
    validateOutboxPayload(input.payload);
    if (input.holdMs !== undefined && (typeof input.holdMs !== 'number' || !Number.isFinite(input.holdMs) || input.holdMs < 0)) {
      throw new Error('Outbox holdMs must be a non-negative finite number');
    }
    if (input.sendAt !== undefined && (typeof input.sendAt !== 'number' || !Number.isFinite(input.sendAt))) {
      throw new Error('Outbox sendAt must be a finite timestamp');
    }

    const payload = input.payload;
    await this.ensureReady();
    return this.runExclusive(async () => {
      const now = this.now();
      const holdMs = input.holdMs ?? 0;
      const undoable = holdMs > 0;
      const sendAt = undoable ? now + holdMs : input.sendAt ?? now;
      const item: OutboxItem = {
        id: randomUUID(),
        ...(input.accountId !== undefined ? { accountId: input.accountId } : {}),
        createdAt: now,
        sendAt,
        status: 'pending',
        attempts: 0,
        subject: payload.message.subject,
        to: [...payload.message.to],
        undoable,
      };
      const record: OutboxRecord = { item, payload: this.encryptPayload(payload) };
      const next = pruneTerminalRecords([...this.records, record], this.maxItems);
      if (next.length > this.maxItems) {
        throw new Error(`Outbox queue is full (${this.maxItems} pending or active items)`);
      }
      await this.persistRecords(next);
      this.records = next;
      return toPublicItem(item);
    });
  }

  async list(): Promise<OutboxItem[]> {
    await this.ensureReady();
    return this.runExclusive(() => {
      const ordered = this.records
        .map((record, index) => ({ record, index }))
        .sort((a, b) => b.record.item.createdAt - a.record.item.createdAt || b.index - a.index);
      return ordered.map(({ record }) => toPublicItem(record.item));
    });
  }

  async cancel(id: string): Promise<boolean> {
    return this.mutate((records) => {
      const index = records.findIndex((record) => record.item.id === id);
      if (index < 0) return { next: records, result: false };
      const current = records[index];
      if (current.item.status !== 'pending' && current.item.status !== 'failed') {
        return { next: records, result: false };
      }
      const cancelledItem = toPublicItem(current.item);
      cancelledItem.status = 'cancelled';
      const next = records.slice();
      next[index] = { item: cancelledItem };
      return { next, result: true };
    });
  }

  /** Release a pending item immediately, bypassing its scheduled time / undo hold. */
  async sendNow(id: string): Promise<boolean> {
    const updated = await this.mutate((records) => {
      const index = records.findIndex((record) => record.item.id === id);
      if (index < 0) return { next: records, result: false };
      const current = records[index];
      if (current.item.status !== 'pending') return { next: records, result: false };
      const releasedItem = toPublicItem(current.item);
      releasedItem.sendAt = this.now();
      releasedItem.undoable = false;
      const next = records.slice();
      next[index] = current.payload ? { item: releasedItem, payload: current.payload } : { item: releasedItem };
      return { next, result: true };
    });
    if (updated) {
      await this.tick();
    }
    return updated;
  }

  async retry(id: string): Promise<boolean> {
    return this.mutate((records) => {
      const index = records.findIndex((record) => record.item.id === id);
      if (index < 0) return { next: records, result: false };
      const current = records[index];
      if (current.item.status !== 'failed') return { next: records, result: false };
      const retriedItem = toPublicItem(current.item);
      retriedItem.status = 'pending';
      retriedItem.sendAt = this.now();
      retriedItem.undoable = false;
      delete retriedItem.lastError;
      const retried: OutboxRecord = current.payload
        ? { item: retriedItem, payload: current.payload }
        : { item: retriedItem };
      const next = records.slice();
      next[index] = retried;
      return { next, result: true };
    });
  }

  tick(): Promise<{ processed: number; sent: number; failed: number }> {
    const run = this.tickTail.then(() => this.runTick());
    this.tickTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  start(): void {
    if (this.timer !== null) return;
    const handle = setInterval(() => {
      void this.tick().catch(() => {
        // Errors are surfaced on individual items and via direct tick() calls.
      });
    }, this.tickMs);
    const unrefable = handle as unknown as { unref?: () => void };
    if (typeof unrefable.unref === 'function') unrefable.unref();
    this.timer = handle;
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  private runExclusive<T>(task: () => Promise<T> | T): Promise<T> {
    const run = this.mutationTail.then(task, task);
    this.mutationTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async ensureReady(): Promise<void> {
    await this.init();
  }

  private async mutate<T>(mutator: (records: OutboxRecord[]) => MutationOutcome<T>): Promise<T> {
    await this.ensureReady();
    return this.runExclusive(async () => {
      const outcome = mutator(this.records);
      if (outcome.next !== this.records) {
        await this.persistRecords(outcome.next);
        this.records = outcome.next;
      }
      return outcome.result;
    });
  }

  private async loadState(): Promise<void> {
    let raw: string | null = null;
    try {
      raw = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if (getErrorCode(error) !== 'ENOENT') throw error;
    }

    let records: OutboxRecord[] = [];
    let dirty = false;
    if (raw !== null && raw.trim().length > 0) {
      records = parsePersistedFile(raw, this.filePath);
      for (let index = 0; index < records.length; index += 1) {
        const record = records[index];
        const status = record.item.status;
        if (status === 'sending') {
          records[index] = {
            item: { ...record.item, status: 'failed', lastError: INTERRUPTED_ERROR },
            ...(record.payload ? { payload: record.payload } : {}),
          };
          dirty = true;
        } else if ((status === 'sent' || status === 'cancelled') && record.payload) {
          records[index] = { item: record.item };
          dirty = true;
        }
      }
    }

    this.key = await this.loadKey();
    if (dirty) {
      await this.persistRecords(records);
    }
    this.records = records;
  }

  private async loadKey(): Promise<Buffer> {
    const envSecret = process.env.OMNIMAIL_OUTBOX_KEY;
    if (typeof envSecret === 'string' && envSecret.length > 0) {
      return scryptSync(envSecret, SCRYPT_SALT, KEY_BYTES);
    }

    const keyPath = `${this.filePath}.key`;
    await mkdir(path.dirname(keyPath), { recursive: true });
    try {
      const existing = await readFile(keyPath);
      const key = parseKeyFile(existing, keyPath);
      await applyOwnerOnlyMode(keyPath);
      return key;
    } catch (error) {
      if (getErrorCode(error) !== 'ENOENT') throw error;
    }

    const generated = randomBytes(KEY_BYTES);
    try {
      await writeFile(keyPath, generated.toString('base64'), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      await applyOwnerOnlyMode(keyPath);
      return generated;
    } catch (error) {
      if (getErrorCode(error) === 'EEXIST') {
        const existing = await readFile(keyPath);
        const key = parseKeyFile(existing, keyPath);
        await applyOwnerOnlyMode(keyPath);
        return key;
      }
      throw error;
    }
  }

  private requireKey(): Buffer {
    if (!this.key) throw new Error('Outbox queue is not initialized');
    return this.key;
  }

  private encryptPayload(payload: OutboxPayload): SealedPayload {
    const key = this.requireKey();
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: encrypted.toString('base64'),
    };
  }

  private decryptPayload(sealed: SealedPayload): OutboxPayload {
    const key = this.requireKey();
    const iv = Buffer.from(sealed.iv, 'base64');
    const tag = Buffer.from(sealed.tag, 'base64');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      throw new Error('Encrypted outbox payload has invalid parameters');
    }
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(Buffer.from(sealed.data, 'base64')), decipher.final()]);
    const parsed: unknown = JSON.parse(decrypted.toString('utf8'));
    if (!isOutboxPayload(parsed)) {
      throw new Error('Encrypted outbox payload is malformed');
    }
    return parsed;
  }

  private persistRecords(records: OutboxRecord[]): Promise<void> {
    const persisted: PersistedFile = {
      version: FILE_VERSION,
      items: records.map((record) => ({
        ...toPublicItem(record.item),
        ...(record.payload ? { payload: { ...record.payload } } : {}),
      })),
    };
    const json = `${JSON.stringify(persisted, null, 2)}\n`;
    const run = this.writeTail.then(() => this.writeFileAtomic(json));
    this.writeTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async writeFileAtomic(json: string): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      await writeFile(tempPath, json, { encoding: 'utf8', mode: 0o600 });
      await renameWithRetry(tempPath, this.filePath);
      await applyOwnerOnlyMode(this.filePath);
    } catch (error) {
      try {
        await rm(tempPath, { force: true });
      } catch {
        // Best-effort cleanup of the temporary file.
      }
      throw error;
    }
  }

  private async runTick(): Promise<{ processed: number; sent: number; failed: number }> {
    await this.ensureReady();
    const dueIds = await this.runExclusive(() => {
      const now = this.now();
      return this.records
        .filter((record) => record.item.status === 'pending' && record.item.sendAt <= now)
        .sort(
          (a, b) =>
            a.item.sendAt - b.item.sendAt || a.item.createdAt - b.item.createdAt || a.item.id.localeCompare(b.item.id),
        )
        .map((record) => record.item.id);
    });

    let sent = 0;
    let failed = 0;
    let persistError: unknown = null;

    for (const id of dueIds) {
      let sending: OutboxRecord | null;
      try {
        sending = await this.runExclusive(async () => {
          const index = this.records.findIndex((record) => record.item.id === id);
          if (index < 0) return null;
          const current = this.records[index];
          if (current.item.status !== 'pending' || current.item.sendAt > this.now()) return null;
          const updated: OutboxRecord = {
            ...current,
            item: {
              ...current.item,
              status: 'sending',
              attempts: current.item.attempts + 1,
            },
          };
          const next = this.records.slice();
          next[index] = updated;
          await this.persistRecords(next);
          this.records = next;
          return updated;
        });
      } catch (error) {
        persistError = persistError ?? error;
        failed += 1;
        continue;
      }
      if (!sending) continue;

      const publicItem = toPublicItem(sending.item);
      let messageId: string | undefined;
      let warning: string | undefined;
      let dispatchFailed = false;
      let sendError: unknown;
      try {
        if (!sending.payload) {
          throw new Error('Encrypted outbox payload is missing');
        }
        const payload = this.decryptPayload(sending.payload);
        const result = await this.send(payload, publicItem);
        if (result && typeof result.messageId === 'string' && result.messageId.length > 0) {
          messageId = result.messageId;
        }
        if (result && typeof result.warning === 'string' && result.warning.trim().length > 0) {
          warning = result.warning;
        }
      } catch (error) {
        dispatchFailed = true;
        sendError = error;
      }

      try {
        await this.runExclusive(async () => {
          const index = this.records.findIndex((record) => record.item.id === id);
          if (index < 0) return;
          const current = this.records[index];
          if (current.item.status !== 'sending') return;
          const updatedItem = toPublicItem(current.item);
          if (dispatchFailed) {
            updatedItem.status = 'failed';
            updatedItem.lastError = truncateError(describeError(sendError));
          } else {
            updatedItem.status = 'sent';
            delete updatedItem.lastError;
            if (warning !== undefined) updatedItem.lastError = truncateError(warning);
            if (messageId !== undefined) updatedItem.messageId = messageId;
          }
          const updated: OutboxRecord = dispatchFailed
            ? {
                item: updatedItem,
                ...(current.payload ? { payload: current.payload } : {}),
              }
            : { item: updatedItem };
          const next = this.records.slice();
          next[index] = updated;
          this.records = next;
          await this.persistRecords(next);
        });
      } catch (error) {
        persistError = persistError ?? error;
      }

      if (dispatchFailed) failed += 1;
      else sent += 1;
    }

    if (persistError) throw persistError;
    return { processed: sent + failed, sent, failed };
  }
}
