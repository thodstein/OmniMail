/**
 * Real Browser WebAuthn / Passkey Biometric Lock (Windows Hello / Touch ID / Android Biometrics).
 * Stores ONLY the public credential ID metadata in localStorage (zero secrets persisted).
 */

const WEBAUTHN_CRED_STORAGE_KEY = 'omnimail_webauthn_cred_v1';

export interface StoredPasskeyMeta {
  credentialId: string; // base64url
  registeredAt: string;
  label: string;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function isWebAuthnAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials?.create === 'function' &&
    typeof navigator.credentials?.get === 'function'
  );
}

export function getRegisteredPasskey(): StoredPasskeyMeta | null {
  try {
    const raw = localStorage.getItem(WEBAUTHN_CRED_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPasskeyMeta>;
    if (!parsed.credentialId || typeof parsed.credentialId !== 'string') return null;
    return {
      credentialId: parsed.credentialId,
      registeredAt: parsed.registeredAt || new Date().toISOString(),
      label: parsed.label || 'Platform Biometric Passkey',
    };
  } catch {
    return null;
  }
}

export function clearRegisteredPasskey(): void {
  try {
    localStorage.removeItem(WEBAUTHN_CRED_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function registerBiometricPasskey(label = 'OmniMail Sovereign Device Key'): Promise<{
  ok: boolean;
  meta?: StoredPasskeyMeta;
  error?: string;
}> {
  if (!isWebAuthnAvailable()) {
    return { ok: false, error: 'WebAuthn / Passkeys are not available in this browser context.' };
  }
  try {
    const challenge = new Uint8Array(new ArrayBuffer(32));
    crypto.getRandomValues(challenge);
    const userId = new Uint8Array(new ArrayBuffer(16));
    crypto.getRandomValues(userId);

    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: 'OmniMail Sovereign Vault',
          id: window.location.hostname || 'localhost',
        },
        user: {
          id: userId,
          name: 'omnimail-vault-owner',
          displayName: label,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256
          { type: 'public-key', alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!cred || !cred.rawId) {
      return { ok: false, error: 'Passkey registration cancelled.' };
    }

    const meta: StoredPasskeyMeta = {
      credentialId: bytesToBase64Url(new Uint8Array(cred.rawId)),
      registeredAt: new Date().toISOString(),
      label,
    };
    localStorage.setItem(WEBAUTHN_CRED_STORAGE_KEY, JSON.stringify(meta));
    return { ok: true, meta };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Platform authenticator rejected passkey creation.',
    };
  }
}

export async function verifyBiometricPasskey(): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (!isWebAuthnAvailable()) {
    return { ok: false, error: 'WebAuthn is not supported in this browser.' };
  }
  const meta = getRegisteredPasskey();
  if (!meta) {
    return { ok: false, error: 'No biometric passkey enrolled yet. Register one in Security Settings.' };
  }
  try {
    const challenge = new Uint8Array(new ArrayBuffer(32));
    crypto.getRandomValues(challenge);
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: window.location.hostname || 'localhost',
        allowCredentials: [
          {
            type: 'public-key',
            id: base64UrlToBytes(meta.credentialId),
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    });
    if (!assertion) {
      return { ok: false, error: 'Biometric verification cancelled.' };
    }
    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Biometric authentication failed.',
    };
  }
}
