/**
 * Real OpenPGP.js Cryptography Engine (openpgp v6)
 * Performs real RFC 4880/9580 keypair generation, ASCII-armored encryption + signing,
 * decryption + signature verification, and cleartext signing locally on-device.
 */

import * as openpgp from 'openpgp';

export interface GeneratedPgpKeypair {
  fingerprint: string;
  keyId: string;
  publicKeyArmored: string;
  privateKeyArmored: string;
  algorithm: 'Ed25519' | 'RSA-4096';
  created: string;
}

export interface DecryptVerifyResult {
  decryptedText: string;
  verified: boolean;
  signerKeyId?: string;
  verificationNote: string;
  error?: string;
}

export function formatFingerprintBlocks(hexFingerprint: string): string {
  const clean = hexFingerprint.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  const blocks: string[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    blocks.push(clean.slice(i, i + 4));
  }
  return blocks.join(' ');
}

export async function generateSovereignKeypair(params: {
  name: string;
  email: string;
  algorithm: 'Ed25519' | 'RSA-4096';
  passphrase?: string;
}): Promise<GeneratedPgpKeypair> {
  const name = params.name.trim();
  const email = params.email.trim();
  if (!name || !email) {
    throw new Error('Name and email are required to generate an OpenPGP keypair.');
  }

  const keyResult =
    params.algorithm === 'RSA-4096'
      ? await openpgp.generateKey({
          type: 'rsa',
          rsaBits: 4096,
          userIDs: [{ name, email }],
          passphrase: params.passphrase || undefined,
          format: 'armored',
        })
      : await openpgp.generateKey({
          type: 'ecc',
          curve: 'curve25519Legacy',
          userIDs: [{ name, email }],
          passphrase: params.passphrase || undefined,
          format: 'armored',
        });

  const parsedPub = await openpgp.readKey({ armoredKey: keyResult.publicKey });
  const rawFp = parsedPub.getFingerprint();
  const keyId = parsedPub.getKeyID().toHex().toUpperCase();

  return {
    fingerprint: formatFingerprintBlocks(rawFp),
    keyId,
    publicKeyArmored: keyResult.publicKey,
    privateKeyArmored: keyResult.privateKey,
    algorithm: params.algorithm,
    created: new Date().toISOString().split('T')[0],
  };
}

export async function inspectArmoredPublicKey(armoredKey: string): Promise<{
  fingerprint: string;
  keyId: string;
  userIds: string[];
}> {
  const key = await openpgp.readKey({ armoredKey });
  return {
    fingerprint: formatFingerprintBlocks(key.getFingerprint()),
    keyId: key.getKeyID().toHex().toUpperCase(),
    userIds: key.getUserIDs(),
  };
}

export async function encryptAndSignText(params: {
  plaintext: string;
  recipientPublicKeysArmored: string[];
  senderPrivateKeyArmored?: string;
  senderPassphrase?: string;
}): Promise<string> {
  if (!params.plaintext) {
    throw new Error('Plaintext cannot be empty.');
  }
  if (params.recipientPublicKeysArmored.length === 0) {
    throw new Error('At least one recipient OpenPGP public key is required for encryption.');
  }

  const encryptionKeys = await Promise.all(
    params.recipientPublicKeysArmored.map((armoredKey) => openpgp.readKey({ armoredKey }))
  );

  let signingKeys: openpgp.PrivateKey | undefined;
  if (params.senderPrivateKeyArmored) {
    const priv = await openpgp.readPrivateKey({ armoredKey: params.senderPrivateKeyArmored });
    signingKeys = priv.isDecrypted()
      ? priv
      : await openpgp.decryptKey({
          privateKey: priv,
          passphrase: params.senderPassphrase || '',
        });
  }

  const message = await openpgp.createMessage({ text: params.plaintext });
  const encrypted = await openpgp.encrypt({
    message,
    encryptionKeys,
    signingKeys,
    format: 'armored',
  });

  return String(encrypted);
}

export async function decryptAndVerifyText(params: {
  armoredMessage: string;
  recipientPrivateKeyArmored: string;
  recipientPassphrase?: string;
  senderPublicKeysArmored?: string[];
}): Promise<DecryptVerifyResult> {
  try {
    const message = await openpgp.readMessage({ armoredMessage: params.armoredMessage });
    const rawPriv = await openpgp.readPrivateKey({ armoredKey: params.recipientPrivateKeyArmored });
    const decryptionKeys = rawPriv.isDecrypted()
      ? rawPriv
      : await openpgp.decryptKey({
          privateKey: rawPriv,
          passphrase: params.recipientPassphrase || '',
        });

    const verificationKeys =
      params.senderPublicKeysArmored && params.senderPublicKeysArmored.length > 0
        ? await Promise.all(params.senderPublicKeysArmored.map((armoredKey) => openpgp.readKey({ armoredKey })))
        : undefined;

    const result = await openpgp.decrypt({
      message,
      decryptionKeys,
      verificationKeys,
    });

    let verified = false;
    let signerKeyId: string | undefined;
    let verificationNote = 'Decrypted (no verification key provided)';

    if (result.signatures && result.signatures.length > 0) {
      const firstSig = result.signatures[0];
      signerKeyId = firstSig.keyID?.toHex().toUpperCase();
      try {
        await firstSig.verified;
        verified = true;
        verificationNote = signerKeyId ? `Signature verified (Key ${signerKeyId})` : 'Signature verified';
      } catch {
        verified = false;
        verificationNote = verificationKeys
          ? 'Signature could not be verified against keyring'
          : `Signed by Key ${signerKeyId || 'unknown'} (public key not in keyring)`;
      }
    }

    return {
      decryptedText: String(result.data),
      verified,
      signerKeyId,
      verificationNote,
    };
  } catch (err: unknown) {
    return {
      decryptedText: '',
      verified: false,
      verificationNote: 'Decryption failed',
      error: err instanceof Error ? err.message : 'Unable to decrypt OpenPGP payload.',
    };
  }
}

export async function clearsignText(params: {
  plaintext: string;
  senderPrivateKeyArmored: string;
  senderPassphrase?: string;
}): Promise<string> {
  const priv = await openpgp.readPrivateKey({ armoredKey: params.senderPrivateKeyArmored });
  const signingKeys = priv.isDecrypted()
    ? priv
    : await openpgp.decryptKey({
        privateKey: priv,
        passphrase: params.senderPassphrase || '',
      });
  const unsignedMessage = await openpgp.createCleartextMessage({ text: params.plaintext });
  const signed = await openpgp.sign({
    message: unsignedMessage,
    signingKeys,
  });
  return String(signed);
}

export async function verifyClearsignText(params: {
  armoredSignedText: string;
  senderPublicKeysArmored: string[];
}): Promise<{ text: string; verified: boolean; signerKeyId?: string }> {
  const signedMessage = await openpgp.readCleartextMessage({ cleartextMessage: params.armoredSignedText });
  const verificationKeys = await Promise.all(
    params.senderPublicKeysArmored.map((armoredKey) => openpgp.readKey({ armoredKey }))
  );
  const res = await openpgp.verify({
    message: signedMessage,
    verificationKeys,
  });
  let verified = false;
  let signerKeyId: string | undefined;
  if (res.signatures && res.signatures.length > 0) {
    signerKeyId = res.signatures[0].keyID?.toHex().toUpperCase();
    try {
      await res.signatures[0].verified;
      verified = true;
    } catch {
      verified = false;
    }
  }
  return {
    text: signedMessage.getText(),
    verified,
    signerKeyId,
  };
}
