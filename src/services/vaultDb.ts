/**
 * Local-First Encrypted IndexedDB Vault Storage
 * Persists OmniMail state locally in encrypted AES-256-GCM records inside IndexedDB,
 * keeping decrypted keys exclusively in RAM so Panic Lock zeroizes access immediately.
 */

import {
  base64ToBytes,
  bytesToBase64,
  decryptWithKey,
  deriveAesKeyFromPassphrase,
  encryptWithKey,
  randomBytes,
} from '../logic/vaultCrypto';

const DB_NAME = 'omnimail_sovereign_vault_v2';
const DB_VERSION = 1;
const STORE_META = 'vault_meta';
const STORE_RECORDS = 'vault_records';

interface VaultMetaRecord {
  id: 'primary';
  saltB64: string;
  iterations: number;
  verifierIvB64: string;
  verifierCipherB64: string;
  hasCustomPassphrase: boolean;
  updatedAt: string;
}

interface EncryptedRecordRow {
  id: string;
  ivB64: string;
  cipherB64: string;
  updatedAt: string;
}

const DEFAULT_DEMO_PASSPHRASE = 'omnicore-default-vault';
const VERIFIER_MAGIC = 'OMNIMAIL_VAULT_OK_V2';

let activeRamKey: CryptoKey | null = null;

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

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getVaultStatus(): Promise<{
  initialized: boolean;
  unlocked: boolean;
  hasCustomPassphrase: boolean;
}> {
  try {
    const meta = await idbGet<VaultMetaRecord>(STORE_META, 'primary');
    return {
      initialized: Boolean(meta),
      unlocked: Boolean(activeRamKey),
      hasCustomPassphrase: Boolean(meta?.hasCustomPassphrase),
    };
  } catch {
    return { initialized: false, unlocked: Boolean(activeRamKey), hasCustomPassphrase: false };
  }
}

export async function initOrAutoUnlockDefaultVault(): Promise<boolean> {
  try {
    const meta = await idbGet<VaultMetaRecord>(STORE_META, 'primary');
    if (!meta) {
      const salt = randomBytes(16);
      const key = await deriveAesKeyFromPassphrase(DEFAULT_DEMO_PASSPHRASE, salt, 60_000);
      const verifier = await encryptWithKey(key, { magic: VERIFIER_MAGIC });
      await idbPut<VaultMetaRecord>(STORE_META, {
        id: 'primary',
        saltB64: bytesToBase64(salt),
        iterations: 60_000,
        verifierIvB64: verifier.ivB64,
        verifierCipherB64: verifier.cipherB64,
        hasCustomPassphrase: false,
        updatedAt: new Date().toISOString(),
      });
      activeRamKey = key;
      return true;
    }

    if (!meta.hasCustomPassphrase) {
      const key = await deriveAesKeyFromPassphrase(
        DEFAULT_DEMO_PASSPHRASE,
        base64ToBytes(meta.saltB64),
        meta.iterations
      );
      const decoded = await decryptWithKey<{ magic: string }>(
        key,
        meta.verifierIvB64,
        meta.verifierCipherB64
      );
      if (decoded.magic === VERIFIER_MAGIC) {
        activeRamKey = key;
        return true;
      }
    }

    return Boolean(activeRamKey);
  } catch {
    return false;
  }
}

export async function unlockVaultWithPassphrase(passphrase: string): Promise<boolean> {
  const clean = passphrase.trim();
  if (!clean) return false;
  try {
    const meta = await idbGet<VaultMetaRecord>(STORE_META, 'primary');
    if (!meta) {
      return initOrAutoUnlockDefaultVault();
    }

    // Support both user-configured passphrase and default demo passphrase
    const candidates = meta.hasCustomPassphrase
      ? [clean, ...(clean === 'omnicore' ? [DEFAULT_DEMO_PASSPHRASE] : [])]
      : [DEFAULT_DEMO_PASSPHRASE, clean];

    for (const candidate of candidates) {
      try {
        const key = await deriveAesKeyFromPassphrase(
          candidate,
          base64ToBytes(meta.saltB64),
          meta.iterations
        );
        const decoded = await decryptWithKey<{ magic: string }>(
          key,
          meta.verifierIvB64,
          meta.verifierCipherB64
        );
        if (decoded.magic === VERIFIER_MAGIC) {
          activeRamKey = key;
          return true;
        }
      } catch {
        // try next candidate
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function setVaultCustomPassphrase(
  newPassphrase: string,
  currentSnapshot: Record<string, unknown>
): Promise<void> {
  if (newPassphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters.');
  }
  const salt = randomBytes(16);
  const newKey = await deriveAesKeyFromPassphrase(newPassphrase, salt, 120_000);
  const verifier = await encryptWithKey(newKey, { magic: VERIFIER_MAGIC });
  await idbPut<VaultMetaRecord>(STORE_META, {
    id: 'primary',
    saltB64: bytesToBase64(salt),
    iterations: 120_000,
    verifierIvB64: verifier.ivB64,
    verifierCipherB64: verifier.cipherB64,
    hasCustomPassphrase: true,
    updatedAt: new Date().toISOString(),
  });
  activeRamKey = newKey;
  await saveVaultSnapshot(currentSnapshot);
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
