/**
 * Local-First Zero-Knowledge Vault Crypto Engine
 * Uses WebCrypto PBKDF2-SHA256 + AES-256-GCM (runs natively in browser & Node 22).
 * Also powers portable encrypted sync bundles (.omnivault) & state integrity digests.
 */

export interface EncryptedVaultEnvelope {
  algo: 'AES-GCM-256';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  cipherB64: string;
  createdAt: string;
}

const DEFAULT_ITERATIONS = 120_000;

function getSubtleCrypto(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this environment.');
  }
  return c.subtle;
}

export function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function deriveAesKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array,
  iterations = DEFAULT_ITERATIONS
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const enc = new TextEncoder().encode(passphrase);
  const baseKey = await subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveKey']);
  const saltBuffer = new Uint8Array(salt).buffer;
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptWithKey(key: CryptoKey, data: unknown): Promise<{ ivB64: string; cipherB64: string }> {
  const subtle = getSubtleCrypto();
  const iv = randomBytes(12);
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv).buffer },
    key,
    encoded
  );
  return {
    ivB64: bytesToBase64(iv),
    cipherB64: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
}

export async function decryptWithKey<T = unknown>(
  key: CryptoKey,
  ivB64: string,
  cipherB64: string
): Promise<T> {
  const subtle = getSubtleCrypto();
  const iv = base64ToBytes(ivB64);
  const cipher = base64ToBytes(cipherB64);
  const plainBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv).buffer },
    key,
    new Uint8Array(cipher).buffer
  );
  const jsonStr = new TextDecoder().decode(plainBuf);
  return JSON.parse(jsonStr) as T;
}

export async function exportEncryptedSyncBundle(
  snapshot: unknown,
  passphrase: string
): Promise<EncryptedVaultEnvelope> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters to encrypt a vault sync bundle.');
  }
  const salt = randomBytes(16);
  const key = await deriveAesKeyFromPassphrase(passphrase, salt, DEFAULT_ITERATIONS);
  const { ivB64, cipherB64 } = await encryptWithKey(key, snapshot);
  return {
    algo: 'AES-GCM-256',
    kdf: 'PBKDF2-SHA256',
    iterations: DEFAULT_ITERATIONS,
    saltB64: bytesToBase64(salt),
    ivB64,
    cipherB64,
    createdAt: new Date().toISOString(),
  };
}

export async function importEncryptedSyncBundle<T = unknown>(
  bundle: EncryptedVaultEnvelope | string,
  passphrase: string
): Promise<T> {
  const parsed: EncryptedVaultEnvelope = typeof bundle === 'string' ? JSON.parse(bundle) : bundle;
  if (
    !parsed ||
    parsed.algo !== 'AES-GCM-256' ||
    !parsed.saltB64 ||
    !parsed.ivB64 ||
    !parsed.cipherB64
  ) {
    throw new Error('Invalid encrypted vault bundle format.');
  }
  const salt = base64ToBytes(parsed.saltB64);
  const key = await deriveAesKeyFromPassphrase(passphrase, salt, parsed.iterations || DEFAULT_ITERATIONS);
  try {
    return await decryptWithKey<T>(key, parsed.ivB64, parsed.cipherB64);
  } catch {
    throw new Error('Decryption failed: incorrect passphrase or corrupted bundle.');
  }
}

export async function computeVaultStateDigest(payload: unknown): Promise<string> {
  const subtle = getSubtleCrypto();
  const data = new TextEncoder().encode(JSON.stringify(payload));
  const hash = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
