/**
 * Encrypted vault profile backup format.
 *
 * A backup is a JSON envelope that contains only format metadata and the
 * AES-GCM ciphertext produced by vaultCrypto. All slice data (and any
 * passphrase material) lives exclusively inside the encrypted payload.
 */

import {
  base64ToBytes,
  bytesToBase64,
  decryptWithKey,
  deriveAesKeyFromPassphrase,
  encryptWithKey,
  randomBytes,
} from './vaultCrypto';

export const BACKUP_FORMAT = 'omnimail-backup';
export const BACKUP_VERSION = 1;
export const MIN_BACKUP_PASSPHRASE_LENGTH = 8;
export const BACKUP_KDF_ITERATIONS = 120_000;

const BACKUP_MAGIC = 'OMNIMAIL_BACKUP_V1';
const INVALID_BACKUP_ERROR = 'Invalid backup passphrase or corrupted backup file.';
const MAX_BACKUP_JSON_CHARS = 100 * 1024 * 1024;
const MAX_BACKUP_KDF_ITERATIONS = 10_000_000;
const SALT_LENGTH_BYTES = 16;

export interface VaultBackupData {
  createdAt: string;
  slices: Record<string, unknown>;
  schemaVersion: number;
}

export interface VaultBackupEnvelope {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  kdf: {
    saltB64: string;
    iterations: number;
  };
  ivB64: string;
  cipherB64: string;
}

interface ParsedEnvelope {
  createdAt: string;
  saltB64: string;
  iterations: number;
  ivB64: string;
  cipherB64: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function isValidBackupPassphrase(passphrase: string): boolean {
  return typeof passphrase === 'string' && passphrase.length >= MIN_BACKUP_PASSPHRASE_LENGTH;
}

function assertValidBackupPassphrase(passphrase: string): void {
  if (!isValidBackupPassphrase(passphrase)) {
    throw new Error(
      `Backup passphrase must be at least ${MIN_BACKUP_PASSPHRASE_LENGTH} characters long.`
    );
  }
}

function parseBackupEnvelope(jsonText: string): ParsedEnvelope {
  if (jsonText.length > MAX_BACKUP_JSON_CHARS) {
    throw new Error('Backup file is too large to import (maximum 100 MB).');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText) as unknown;
  } catch {
    throw new Error('Invalid backup file: malformed JSON.');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Invalid backup file: expected a JSON object.');
  }

  if (parsed.format !== BACKUP_FORMAT) {
    throw new Error(
      `Invalid backup file: unsupported format (expected "${BACKUP_FORMAT}").`
    );
  }

  if (parsed.version !== BACKUP_VERSION) {
    const shownVersion =
      typeof parsed.version === 'number' || typeof parsed.version === 'string'
        ? String(parsed.version)
        : 'unknown';
    throw new Error(
      `Unsupported backup version v${shownVersion}; ` +
        `this app supports backup version v${BACKUP_VERSION}.`
    );
  }

  if (
    typeof parsed.createdAt !== 'string' ||
    parsed.createdAt.length === 0 ||
    Number.isNaN(Date.parse(parsed.createdAt))
  ) {
    throw new Error('Invalid backup file: missing or invalid createdAt timestamp.');
  }

  const kdf = parsed.kdf;
  if (!isPlainObject(kdf)) {
    throw new Error('Invalid backup file: missing key derivation parameters.');
  }
  if (typeof kdf.saltB64 !== 'string' || kdf.saltB64.length === 0) {
    throw new Error('Invalid backup file: missing KDF salt.');
  }
  if (
    typeof kdf.iterations !== 'number' ||
    !Number.isInteger(kdf.iterations) ||
    kdf.iterations < 1 ||
    kdf.iterations > MAX_BACKUP_KDF_ITERATIONS
  ) {
    throw new Error('Invalid backup file: invalid KDF iteration count.');
  }
  if (typeof parsed.ivB64 !== 'string' || parsed.ivB64.length === 0) {
    throw new Error('Invalid backup file: missing IV.');
  }
  if (typeof parsed.cipherB64 !== 'string' || parsed.cipherB64.length === 0) {
    throw new Error('Invalid backup file: missing encrypted payload.');
  }

  return {
    createdAt: parsed.createdAt,
    saltB64: kdf.saltB64,
    iterations: kdf.iterations,
    ivB64: parsed.ivB64,
    cipherB64: parsed.cipherB64,
  };
}

export async function createVaultBackup(
  slices: Record<string, unknown>,
  passphrase: string,
  nowMs: number = Date.now(),
  schemaVersion: number = 1
): Promise<string> {
  assertValidBackupPassphrase(passphrase);
  if (!isPlainObject(slices)) {
    throw new Error('Vault backup slices must be a plain object.');
  }
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
    throw new Error('Invalid vault schema version.');
  }
  const createdDate = new Date(nowMs);
  if (!Number.isFinite(nowMs) || Number.isNaN(createdDate.getTime())) {
    throw new Error('Invalid backup timestamp.');
  }
  const createdAt = createdDate.toISOString();

  const salt = randomBytes(SALT_LENGTH_BYTES);
  const key = await deriveAesKeyFromPassphrase(passphrase, salt, BACKUP_KDF_ITERATIONS);
  const { ivB64, cipherB64 } = await encryptWithKey(key, {
    magic: BACKUP_MAGIC,
    createdAt,
    schemaVersion,
    slices,
  });

  const envelope: VaultBackupEnvelope = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt,
    kdf: {
      saltB64: bytesToBase64(salt),
      iterations: BACKUP_KDF_ITERATIONS,
    },
    ivB64,
    cipherB64,
  };

  return JSON.stringify(envelope);
}

export async function parseVaultBackup(
  jsonText: string,
  passphrase: string
): Promise<VaultBackupData> {
  assertValidBackupPassphrase(passphrase);
  const envelope = parseBackupEnvelope(jsonText);

  const salt = base64ToBytes(envelope.saltB64);
  if (salt.length === 0) {
    throw new Error('Invalid backup file: invalid KDF salt.');
  }

  const key = await deriveAesKeyFromPassphrase(
    passphrase,
    salt,
    envelope.iterations
  );

  let payload: unknown;
  try {
    payload = await decryptWithKey<unknown>(key, envelope.ivB64, envelope.cipherB64);
  } catch {
    throw new Error(INVALID_BACKUP_ERROR);
  }

  if (!isPlainObject(payload) || payload.magic !== BACKUP_MAGIC) {
    throw new Error(INVALID_BACKUP_ERROR);
  }

  const createdAt = payload.createdAt;
  if (
    typeof createdAt !== 'string' ||
    Number.isNaN(Date.parse(createdAt)) ||
    createdAt !== envelope.createdAt
  ) {
    throw new Error(INVALID_BACKUP_ERROR);
  }

  const slices = payload.slices;
  if (!isPlainObject(slices)) {
    throw new Error(INVALID_BACKUP_ERROR);
  }
  const rawSchemaVersion = payload.schemaVersion;
  const schemaVersion =
    rawSchemaVersion === undefined
      ? 1
      : typeof rawSchemaVersion === 'number' &&
          Number.isInteger(rawSchemaVersion) &&
          rawSchemaVersion >= 1
        ? rawSchemaVersion
        : Number.NaN;
  if (!Number.isInteger(schemaVersion)) {
    throw new Error(INVALID_BACKUP_ERROR);
  }

  return { createdAt, slices, schemaVersion };
}
