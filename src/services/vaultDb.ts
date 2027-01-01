/**
 * Local-First Encrypted IndexedDB Vault Storage
 * Persists OmniMail state locally in encrypted AES-256-GCM records inside IndexedDB,
 * keeping decrypted keys exclusively in RAM so Panic Lock zeroizes access immediately.
 *
 * Key hierarchy:
 *  - Android: the per-device secret lives in Android Keystore (AES-256-GCM via
 *    the `OmniMailAndroid.getOrCreateDeviceSecret()` bridge); if the bridge
 *    exists but fails, the vault fails closed instead of silently creating a
 *    plaintext localStorage key.
 *  - Electron: the per-device secret is wrapped by safeStorage (DPAPI on
 *    Windows). Web fallback uses a random device key in localStorage.
 *  - The legacy hardcoded passphrase is removed: existing legacy vaults are
 *    transparently re-encrypted on first unlock.
 *  - Optional user passphrases derive the vault key directly with PBKDF2.
 */

import {
  base64ToBytes,
  bytesToBase64,
  decryptWithKey,
  deriveAesKeyFromPassphrase,
  encryptWithKey,
  randomBytes,
} from '../logic/vaultCrypto';
import {
  CURRENT_VAULT_SCHEMA_VERSION,
  runVaultMigrations,
  type VaultMigrationContext,
} from '../logic/vaultMigrations';
import { createVaultBackup, parseVaultBackup } from '../logic/vaultBackup';

const DB_NAME = 'omnimail_sovereign_vault_v2';
const DB_VERSION = 1;
const STORE_META = 'vault_meta';
const STORE_RECORDS = 'vault_records';

type VaultKeySource = 'legacy' | 'os-keystore' | 'device-key' | 'passphrase';

interface VaultMetaRecord {
  id: 'primary';
  saltB64: string;
  iterations: number;
  verifierIvB64: string;
  verifierCipherB64: string;
  hasCustomPassphrase: boolean;
  keySource?: VaultKeySource;
  schemaVersion?: number;
  updatedAt: string;
}

interface EncryptedRecordRow {
  id: string;
  ivB64: string;
  cipherB64: string;
  updatedAt: string;
}

const LEGACY_DEFAULT_PASSPHRASE = 'omnicore-default-vault';
const DEVICE_KEY_STORAGE = 'omnimail_device_key_v1';
const VERIFIER_MAGIC = 'OMNIMAIL_VAULT_OK_V2';
const SNAPSHOT_PREFIX = 'snapshot:';

let activeRamKey: CryptoKey | null = null;
let lastMigrationError: string | null = null;

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_RECORDS)) {
        db.createObjectStore(STORE_RECORDS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB vault'));
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbReplaceRecordsAndMeta(records: EncryptedRecordRow[], meta: VaultMetaRecord): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    // Single readwrite transaction over both stores: either every re-encrypted
    // record and the new key metadata commit together, or nothing changes.
    const tx = db.transaction([STORE_RECORDS, STORE_META], 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Vault re-encryption transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('Vault re-encryption transaction aborted.'));
    const recordsStore = tx.objectStore(STORE_RECORDS);
    for (const record of records) {
      recordsStore.put(record);
    }
    tx.objectStore(STORE_META).put(meta);
  });
}

async function getDeviceSecret(): Promise<{ secret: string; source: 'os-keystore' | 'device-key' }> {
  if (typeof window !== 'undefined') {
    const androidBridge = (
      window as unknown as {
        OmniMailAndroid?: { getOrCreateDeviceSecret?: () => string };
      }
    ).OmniMailAndroid;
    if (androidBridge && typeof androidBridge.getOrCreateDeviceSecret === 'function') {
      let secret: unknown = '';
      try {
        secret = androidBridge.getOrCreateDeviceSecret();
      } catch {
        throw new Error('Android Keystore is unavailable; refusing to fall back to plaintext key storage.');
      }
      if (typeof secret === 'string' && secret.length >= 32) {
        return { secret, source: 'os-keystore' };
      }
      throw new Error('Android Keystore returned an empty device secret.');
    }
  }
  const bridge = typeof window !== 'undefined' ? window.omnimailUpdater?.keystore : undefined;
  if (bridge?.getOrCreateSecret) {
    try {
      const result = await bridge.getOrCreateSecret();
      if (result?.available && typeof result.secret === 'string' && result.secret.length >= 32) {
        return { secret: result.secret, source: 'os-keystore' };
      }
    } catch {
      // Electron keystore unavailable (e.g. headless CI) — fall through.
    }
  }
  if (typeof localStorage !== 'undefined') {
    const existing = localStorage.getItem(DEVICE_KEY_STORAGE);
    if (existing && existing.length >= 32) {
      return { secret: existing, source: 'device-key' };
    }
    const generated = bytesToBase64(randomBytes(32));
    localStorage.setItem(DEVICE_KEY_STORAGE, generated);
    return { secret: generated, source: 'device-key' };
  }
  throw new Error('No secure local storage is available for the vault device key.');
}

async function verifyKey(key: CryptoKey, meta: VaultMetaRecord): Promise<boolean> {
  try {
    const decoded = await decryptWithKey<{ magic?: string }>(key, meta.verifierIvB64, meta.verifierCipherB64);
    return decoded.magic === VERIFIER_MAGIC;
  } catch {
    return false;
  }
}

async function createMetaForSecret(
  secret: string,
  source: VaultKeySource,
  hasCustomPassphrase: boolean,
  iterations = 60_000
): Promise<{ meta: VaultMetaRecord; key: CryptoKey }> {
  const salt = randomBytes(16);
  const key = await deriveAesKeyFromPassphrase(secret, salt, iterations);
  const verifier = await encryptWithKey(key, { magic: VERIFIER_MAGIC });
  const meta: VaultMetaRecord = {
    id: 'primary',
    saltB64: bytesToBase64(salt),
    iterations,
    verifierIvB64: verifier.ivB64,
    verifierCipherB64: verifier.cipherB64,
    hasCustomPassphrase,
    keySource: source,
    schemaVersion: CURRENT_VAULT_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
  };
  return { meta, key };
}

async function prepareReencryptedRows(
  oldKey: CryptoKey,
  newKey: CryptoKey,
  extraSlices?: Record<string, unknown>
): Promise<EncryptedRecordRow[]> {
  const rows = await idbGetAll<EncryptedRecordRow>(STORE_RECORDS);
  const byId = new Map<string, EncryptedRecordRow>();
  const updatedAt = new Date().toISOString();
  for (const row of rows) {
    const value = await decryptWithKey<unknown>(oldKey, row.ivB64, row.cipherB64);
    const encrypted = await encryptWithKey(newKey, value);
    byId.set(row.id, {
      id: row.id,
      ivB64: encrypted.ivB64,
      cipherB64: encrypted.cipherB64,
      updatedAt,
    });
  }
  if (extraSlices && typeof extraSlices === 'object') {
    for (const [sliceId, value] of Object.entries(extraSlices)) {
      const encrypted = await encryptWithKey(newKey, value);
      byId.set(sliceId, {
        id: sliceId,
        ivB64: encrypted.ivB64,
        cipherB64: encrypted.cipherB64,
        updatedAt,
      });
    }
  }
  return Array.from(byId.values());
}

async function migrateLegacyVault(meta: VaultMetaRecord): Promise<boolean> {
  if (meta.hasCustomPassphrase) {
    await idbPut<VaultMetaRecord>(STORE_META, {
      ...meta,
      keySource: 'passphrase',
      updatedAt: new Date().toISOString(),
    });
    return false;
  }
  const salt = base64ToBytes(meta.saltB64);
  const legacyKey = await deriveAesKeyFromPassphrase(LEGACY_DEFAULT_PASSPHRASE, salt, meta.iterations || 60_000);
  if (!(await verifyKey(legacyKey, meta))) {
    return false;
  }
  const { secret, source } = await getDeviceSecret();
  const { meta: newMeta, key: newKey } = await createMetaForSecret(secret, source, false, 60_000);
  newMeta.schemaVersion = meta.schemaVersion;
  const reencrypted = await prepareReencryptedRows(legacyKey, newKey);
  await idbReplaceRecordsAndMeta(reencrypted, newMeta);
  activeRamKey = newKey;
  return true;
}

async function getMeta(): Promise<VaultMetaRecord | null> {
  return idbGet<VaultMetaRecord>(STORE_META, 'primary');
}

function buildMigrationContext(): VaultMigrationContext {
  return {
    async getSchemaVersion(): Promise<number> {
      const meta = await getMeta();
      return meta?.schemaVersion ?? 0;
    },
    async setSchemaVersion(version: number): Promise<void> {
      const meta = await getMeta();
      if (!meta) throw new Error('Vault metadata missing.');
      await idbPut<VaultMetaRecord>(STORE_META, {
        ...meta,
        schemaVersion: version,
        updatedAt: new Date().toISOString(),
      });
    },
    async getSlice<T = unknown>(sliceId: string): Promise<T | null> {
      return loadVaultSlice<T>(sliceId);
    },
    async setSlice(sliceId: string, value: unknown): Promise<void> {
      const ok = await saveVaultSlice(sliceId, value);
      if (!ok) throw new Error(`Unable to persist vault slice ${sliceId}.`);
    },
    async deleteSlice(sliceId: string): Promise<void> {
      await idbDelete(STORE_RECORDS, sliceId);
    },
    async saveSnapshot(snapshotId: string, _sliceId: string, value: unknown): Promise<void> {
      const ok = await saveVaultSlice(snapshotId, value);
      if (!ok) throw new Error(`Unable to persist vault snapshot ${snapshotId}.`);
    },
  };
}

async function runMigrationsAfterUnlock(): Promise<void> {
  if (!activeRamKey) return;
  try {
    await runVaultMigrations(buildMigrationContext());
    lastMigrationError = null;
  } catch (err: unknown) {
    // The migration runner restores the pre-migration slices on failure, so the
    // vault stays usable on the previous schema and the error is surfaced in status.
    lastMigrationError = err instanceof Error ? err.message : 'Vault migration failed.';
  }
}

export async function getVaultStatus(): Promise<{
  initialized: boolean;
  unlocked: boolean;
  hasCustomPassphrase: boolean;
  schemaVersion: number;
  keySource: VaultKeySource | null;
  migrationError: string | null;
}> {
  try {
    const meta = await getMeta();
    return {
      initialized: Boolean(meta),
      unlocked: Boolean(activeRamKey),
      hasCustomPassphrase: Boolean(meta?.hasCustomPassphrase),
      schemaVersion: meta?.schemaVersion ?? 0,
      keySource: meta?.keySource ?? (meta ? 'legacy' : null),
      migrationError: lastMigrationError,
    };
  } catch {
    return {
      initialized: false,
      unlocked: Boolean(activeRamKey),
      hasCustomPassphrase: false,
      schemaVersion: 0,
      keySource: null,
      migrationError: lastMigrationError,
    };
  }
}

export async function initOrAutoUnlockDefaultVault(): Promise<boolean> {
  try {
    const meta = await getMeta();
    if (!meta) {
      const { secret, source } = await getDeviceSecret();
      const { meta: newMeta, key } = await createMetaForSecret(secret, source, false, 60_000);
      await idbPut<VaultMetaRecord>(STORE_META, newMeta);
      activeRamKey = key;
      await runMigrationsAfterUnlock();
      return true;
    }

    const source = meta.keySource ?? 'legacy';
    if (source === 'legacy') {
      if (await migrateLegacyVault(meta)) {
        await runMigrationsAfterUnlock();
        return true;
      }
      return Boolean(activeRamKey);
    }

    if (source === 'os-keystore' || source === 'device-key') {
      if (activeRamKey) {
        await runMigrationsAfterUnlock();
        return true;
      }
      const newInfo = await getDeviceSecret();
      let legacyLocalSecret: string | null = null;
      try {
        if (typeof localStorage !== 'undefined') {
          legacyLocalSecret = localStorage.getItem(DEVICE_KEY_STORAGE);
        }
      } catch {
        legacyLocalSecret = null;
      }
      const candidates: Array<{ secret: string; source: 'os-keystore' | 'device-key' }> = [];
      if (source === 'device-key' && legacyLocalSecret && legacyLocalSecret.length >= 32) {
        candidates.push({ secret: legacyLocalSecret, source: 'device-key' });
      }
      candidates.push(newInfo);

      for (const candidate of candidates) {
        const key = await deriveAesKeyFromPassphrase(
          candidate.secret,
          base64ToBytes(meta.saltB64),
          meta.iterations
        );
        if (!(await verifyKey(key, meta))) continue;

        if (
          candidate.source === 'device-key' &&
          newInfo.source === 'os-keystore' &&
          newInfo.secret !== candidate.secret
        ) {
          // Upgrade a legacy WebView device key to the OS Keystore secret atomically.
          const { meta: newMeta, key: newKey } = await createMetaForSecret(
            newInfo.secret,
            'os-keystore',
            false,
            meta.iterations || 60_000
          );
          newMeta.schemaVersion = meta.schemaVersion;
          const rows = await prepareReencryptedRows(key, newKey);
          await idbReplaceRecordsAndMeta(rows, newMeta);
          activeRamKey = newKey;
          try {
            localStorage.removeItem(DEVICE_KEY_STORAGE);
          } catch {
            // ignore
          }
          await runMigrationsAfterUnlock();
          return true;
        }

        activeRamKey = key;
        if (candidate.source !== source) {
          await idbPut<VaultMetaRecord>(STORE_META, {
            ...meta,
            keySource: candidate.source,
            updatedAt: new Date().toISOString(),
          });
        }
        await runMigrationsAfterUnlock();
        return true;
      }
      return false;
    }

    // Passphrase-protected vault: requires explicit unlock.
    if (activeRamKey) {
      await runMigrationsAfterUnlock();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function createVaultWithPassphrase(passphrase: string): Promise<boolean> {
  const clean = passphrase.trim();
  if (clean.length < 8) return false;
  const { meta, key } = await createMetaForSecret(clean, 'passphrase', true, 120_000);
  await idbPut<VaultMetaRecord>(STORE_META, meta);
  activeRamKey = key;
  await runMigrationsAfterUnlock();
  return true;
}

export async function unlockVaultWithPassphrase(passphrase: string): Promise<boolean> {
  const clean = passphrase.trim();
  if (!clean) return false;
  try {
    const meta = await getMeta();
    if (!meta) {
      return createVaultWithPassphrase(clean);
    }

    const source = meta.keySource ?? 'legacy';
    if (source === 'legacy' && !meta.hasCustomPassphrase) {
      // The legacy hardcoded passphrase must never be accepted as a user passphrase.
      return false;
    }
    const passphraseVault = meta.hasCustomPassphrase || source === 'passphrase' || source === 'legacy';
    if (!passphraseVault) {
      // Device-key vaults are unlocked automatically; an arbitrary passphrase must not unlock them.
      return false;
    }

    const key = await deriveAesKeyFromPassphrase(clean, base64ToBytes(meta.saltB64), meta.iterations);
    if (await verifyKey(key, meta)) {
      activeRamKey = key;
      if (source === 'legacy') {
        await idbPut<VaultMetaRecord>(STORE_META, {
          ...meta,
          keySource: 'passphrase',
          hasCustomPassphrase: true,
          updatedAt: new Date().toISOString(),
        });
      }
      await runMigrationsAfterUnlock();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function setVaultCustomPassphrase(
  newPassphrase: string,
  currentSnapshot?: Record<string, unknown>
): Promise<void> {
  const cleanPassphrase = String(newPassphrase ?? '').trim();
  if (cleanPassphrase.length < 8) {
    throw new Error('Passphrase must be at least 8 characters.');
  }
  if (!activeRamKey) {
    throw new Error('Vault is locked.');
  }
  const { meta: newMeta, key: newKey } = await createMetaForSecret(
    cleanPassphrase,
    'passphrase',
    true,
    120_000
  );
  const oldKey = activeRamKey;
  const reencrypted = await prepareReencryptedRows(oldKey, newKey, currentSnapshot);
  await idbReplaceRecordsAndMeta(reencrypted, newMeta);
  activeRamKey = newKey;
}

export function zeroizeVaultMemory(): void {
  activeRamKey = null;
}

export async function saveVaultSlice(sliceId: string, data: unknown): Promise<boolean> {
  if (!activeRamKey) return false;
  try {
    const encrypted = await encryptWithKey(activeRamKey, data);
    await idbPut<EncryptedRecordRow>(STORE_RECORDS, {
      id: sliceId,
      ivB64: encrypted.ivB64,
      cipherB64: encrypted.cipherB64,
      updatedAt: new Date().toISOString(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function loadVaultSlice<T>(sliceId: string): Promise<T | null> {
  if (!activeRamKey) return null;
  try {
    const row = await idbGet<EncryptedRecordRow>(STORE_RECORDS, sliceId);
    if (!row) return null;
    return await decryptWithKey<T>(activeRamKey, row.ivB64, row.cipherB64);
  } catch {
    return null;
  }
}

export async function saveVaultSnapshot(snapshot: Record<string, unknown>): Promise<void> {
  await Promise.all(Object.entries(snapshot).map(([k, v]) => saveVaultSlice(k, v)));
}

export async function exportVaultBackup(passphrase: string): Promise<string> {
  if (!activeRamKey) {
    throw new Error('Vault is locked. Unlock it before exporting a backup.');
  }
  const rows = await idbGetAll<EncryptedRecordRow>(STORE_RECORDS);
  const slices: Record<string, unknown> = {};
  for (const row of rows) {
    if (row.id.startsWith(SNAPSHOT_PREFIX)) continue;
    if (!/^[a-zA-Z0-9_.-]{1,80}$/.test(row.id)) continue;
    const value = await decryptWithKey<unknown>(activeRamKey, row.ivB64, row.cipherB64);
    slices[row.id] = value;
  }
  return createVaultBackup(slices, passphrase, Date.now(), CURRENT_VAULT_SCHEMA_VERSION);
}

export async function importVaultBackup(
  backupJson: string,
  passphrase: string
): Promise<{ importedSlices: number; snapshotPrefix: string }> {
  if (!activeRamKey) {
    throw new Error('Vault is locked. Unlock it before importing a backup.');
  }
  const backup = await parseVaultBackup(backupJson, passphrase);
  if (backup.schemaVersion > CURRENT_VAULT_SCHEMA_VERSION) {
    throw new Error(
      `Backup schema v${backup.schemaVersion} is newer than this app supports (v${CURRENT_VAULT_SCHEMA_VERSION}).`
    );
  }
  const entries = Object.entries(backup.slices).filter(
    ([key]) => /^[a-zA-Z0-9_.-]{1,80}$/.test(key) && !key.startsWith(SNAPSHOT_PREFIX)
  );
  if (entries.length === 0) {
    throw new Error('Backup contains no valid vault slices.');
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshotPrefix = `snapshot:pre-import:${stamp}:`;
  const previous = new Map<string, unknown | null>();
  for (const [key] of entries) {
    const existing = await loadVaultSlice(key);
    previous.set(key, existing);
    if (existing !== null) {
      const snapshotSaved = await saveVaultSlice(`${snapshotPrefix}${key}`, existing);
      if (!snapshotSaved) {
        throw new Error(`Unable to save pre-import snapshot for slice ${key}; import aborted.`);
      }
    }
  }

  try {
    for (const [key, value] of entries) {
      const ok = await saveVaultSlice(key, value);
      if (!ok) throw new Error(`Unable to write imported slice ${key}.`);
    }
  } catch (err) {
    for (const [key, value] of previous.entries()) {
      try {
        if (value === null) {
          await idbDelete(STORE_RECORDS, key);
        } else {
          await saveVaultSlice(key, value);
        }
      } catch {
        // Best-effort rollback; the original error is rethrown below.
      }
    }
    throw err;
  }

  // Imported slices may come from an older schema: run migrations from the backup version.
  const metaAfterImport = await getMeta();
  if (metaAfterImport) {
    await idbPut<VaultMetaRecord>(STORE_META, {
      ...metaAfterImport,
      schemaVersion: Math.min(backup.schemaVersion, CURRENT_VAULT_SCHEMA_VERSION),
      updatedAt: new Date().toISOString(),
    });
  }
  await runMigrationsAfterUnlock();
  return { importedSlices: entries.length, snapshotPrefix };
}
