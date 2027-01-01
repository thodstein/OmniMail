import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKUP_FORMAT,
  BACKUP_KDF_ITERATIONS,
  BACKUP_VERSION,
  MIN_BACKUP_PASSPHRASE_LENGTH,
  createVaultBackup,
  isValidBackupPassphrase,
  parseVaultBackup,
} from './vaultBackup.ts';
import {
  bytesToBase64,
  deriveAesKeyFromPassphrase,
  encryptWithKey,
  randomBytes,
} from './vaultCrypto.ts';

const PASSPHRASE = 'correct horse battery staple';
const INVALID_BACKUP_ERROR = 'Invalid backup passphrase or corrupted backup file.';
const FIXED_NOW_MS = Date.UTC(2027, 0, 2, 3, 4, 5);

test('roundtrips slices with Cyrillic text, attachments and nested records', async () => {
  const createdAt = new Date(FIXED_NOW_MS).toISOString();
  const slices: Record<string, unknown> = {
    emails: [
      {
        id: 'email_1',
        subject: 'Отчёт за январь — Привет мир',
        body: 'Тело письма с вложениями',
        attachments: [
          {
            filename: 'отчёт-2027.pdf',
            mimeType: 'application/pdf',
            size: 2048,
            contentB64: 'SGVsbG8gV29ybGQ=',
          },
          {
            filename: 'photo.png',
            mimeType: 'image/png',
            size: 42,
            contentB64: 'iVBORw0KGgo=',
          },
        ],
      },
    ],
    contacts: [
      {
        id: 'c1',
        name: 'Иван Петров',
        email: 'ivan@example.com',
        note: 'secret-marker-OMNI-42',
      },
    ],
    accounts: [{ id: 'acc_1', email: 'me@example.com', isLiveConnected: true }],
    drafts: [{ id: 'draft_1', body: 'Черновик', updatedAt: '2027-01-02T03:04:05.000Z' }],
    settings: {
      theme: 'dark',
      security: { lockTimeoutMinutes: 15, flags: [true, false, null] },
    },
  };

  const json = await createVaultBackup(slices, PASSPHRASE, FIXED_NOW_MS);

  assert.equal(typeof json, 'string');
  assert.equal(json.includes(PASSPHRASE), false, 'passphrase must never be serialized');
  assert.equal(json.includes('secret-marker-OMNI-42'), false, 'slice content must be encrypted');
  assert.equal(json.includes('Отчёт'), false, 'Cyrillic slice content must be encrypted');

  const envelope = JSON.parse(json) as Record<string, unknown>;
  assert.deepEqual(Object.keys(envelope).sort(), [
    'cipherB64',
    'createdAt',
    'format',
    'ivB64',
    'kdf',
    'version',
  ]);
  assert.equal(envelope.format, BACKUP_FORMAT);
  assert.equal(envelope.version, BACKUP_VERSION);
  assert.equal(envelope.createdAt, createdAt);

  const kdf = envelope.kdf as Record<string, unknown>;
  assert.deepEqual(Object.keys(kdf).sort(), ['iterations', 'saltB64']);
  assert.equal(kdf.iterations, BACKUP_KDF_ITERATIONS);
  assert.equal(kdf.iterations, 120_000);
  assert.equal(typeof kdf.saltB64, 'string');
  assert.ok((kdf.saltB64 as string).length > 0);
  assert.equal(typeof envelope.ivB64, 'string');
  assert.equal(typeof envelope.cipherB64, 'string');

  const parsed = await parseVaultBackup(json, PASSPHRASE);
  assert.deepEqual(parsed, { createdAt, slices, schemaVersion: 1 });

  const v2Json = await createVaultBackup(slices, PASSPHRASE, FIXED_NOW_MS, 2);
  const parsedV2 = await parseVaultBackup(v2Json, PASSPHRASE);
  assert.equal(parsedV2.schemaVersion, 2);
});

test('rejects an incorrect passphrase with the standard error message', async () => {
  const json = await createVaultBackup({ settings: { theme: 'dark' } }, PASSPHRASE);

  await assert.rejects(
    () => parseVaultBackup(json, 'wrong passphrase value'),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, INVALID_BACKUP_ERROR);
      return true;
    }
  );
});

test('rejects a tampered ciphertext with the standard error message', async () => {
  const json = await createVaultBackup(
    { emails: [{ id: 'e1', body: 'hello world' }] },
    PASSPHRASE
  );
  const envelope = JSON.parse(json) as { cipherB64: string };
  const chars = envelope.cipherB64.split('');
  const index = Math.floor(chars.length / 2);
  chars[index] = chars[index] === 'A' ? 'B' : 'A';
  envelope.cipherB64 = chars.join('');

  await assert.rejects(
    () => parseVaultBackup(JSON.stringify(envelope), PASSPHRASE),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, INVALID_BACKUP_ERROR);
      return true;
    }
  );
});

test('rejects malformed JSON and invalid envelopes', async () => {
  await assert.rejects(() => parseVaultBackup('{not-json', PASSPHRASE), /malformed JSON/);
  await assert.rejects(() => parseVaultBackup('[]', PASSPHRASE), /expected a JSON object/);
  await assert.rejects(() => parseVaultBackup('{}', PASSPHRASE), /unsupported format/);

  const valid = await createVaultBackup({ settings: {} }, PASSPHRASE, FIXED_NOW_MS);
  const base = JSON.parse(valid) as Record<string, unknown>;

  await assert.rejects(
    () => parseVaultBackup(JSON.stringify({ ...base, version: BACKUP_VERSION + 1 }), PASSPHRASE),
    /Unsupported backup version v2/
  );
  await assert.rejects(
    () => parseVaultBackup(JSON.stringify({ ...base, format: 'other-format' }), PASSPHRASE),
    /unsupported format/
  );
  await assert.rejects(
    () => parseVaultBackup(JSON.stringify({ ...base, createdAt: 'not-a-date' }), PASSPHRASE),
    /createdAt/
  );

  const missingCipher: Record<string, unknown> = { ...base };
  delete missingCipher.cipherB64;
  await assert.rejects(
    () => parseVaultBackup(JSON.stringify(missingCipher), PASSPHRASE),
    /missing encrypted payload/
  );

  const missingKdf: Record<string, unknown> = { ...base };
  delete missingKdf.kdf;
  await assert.rejects(
    () => parseVaultBackup(JSON.stringify(missingKdf), PASSPHRASE),
    /missing key derivation parameters/
  );
});

test('rejects tampered envelope metadata and payload format markers', async () => {
  const createdAt = new Date(FIXED_NOW_MS).toISOString();
  const validJson = await createVaultBackup({ settings: { theme: 'dark' } }, PASSPHRASE, FIXED_NOW_MS);
  const validEnvelope = JSON.parse(validJson) as Record<string, unknown>;

  await assert.rejects(
    () =>
      parseVaultBackup(
        JSON.stringify({
          ...validEnvelope,
          createdAt: new Date(FIXED_NOW_MS + 60_000).toISOString(),
        }),
        PASSPHRASE
      ),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, INVALID_BACKUP_ERROR);
      return true;
    }
  );

  const salt = randomBytes(16);
  const key = await deriveAesKeyFromPassphrase(PASSPHRASE, salt, BACKUP_KDF_ITERATIONS);

  const wrongMagic = await encryptWithKey(key, {
    magic: 'WRONG_MAGIC',
    createdAt,
    slices: { settings: {} },
  });
  await assert.rejects(
    () =>
      parseVaultBackup(
        JSON.stringify({
          format: BACKUP_FORMAT,
          version: BACKUP_VERSION,
          createdAt,
          kdf: { saltB64: bytesToBase64(salt), iterations: BACKUP_KDF_ITERATIONS },
          ivB64: wrongMagic.ivB64,
          cipherB64: wrongMagic.cipherB64,
        }),
        PASSPHRASE
      ),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, INVALID_BACKUP_ERROR);
      return true;
    }
  );

  const wrongSlices = await encryptWithKey(key, {
    magic: 'OMNIMAIL_BACKUP_V1',
    createdAt,
    slices: ['not', 'an', 'object'],
  });
  await assert.rejects(
    () =>
      parseVaultBackup(
        JSON.stringify({
          format: BACKUP_FORMAT,
          version: BACKUP_VERSION,
          createdAt,
          kdf: { saltB64: bytesToBase64(salt), iterations: BACKUP_KDF_ITERATIONS },
          ivB64: wrongSlices.ivB64,
          cipherB64: wrongSlices.cipherB64,
        }),
        PASSPHRASE
      ),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, INVALID_BACKUP_ERROR);
      return true;
    }
  );
});

test('rejects short or empty passphrases for both creation and parsing', async () => {
  await assert.rejects(() => createVaultBackup({}, 'short77'), /at least 8 characters/);
  await assert.rejects(() => createVaultBackup({}, ''), /at least 8 characters/);

  const valid = await createVaultBackup({ settings: {} }, PASSPHRASE);
  await assert.rejects(
    () => parseVaultBackup(valid, 'short77'),
    /at least 8 characters/
  );
  await assert.rejects(() => parseVaultBackup(valid, ''), /at least 8 characters/);
});

test('isValidBackupPassphrase enforces the minimum length boundary', () => {
  assert.equal(MIN_BACKUP_PASSPHRASE_LENGTH, 8);
  assert.equal(isValidBackupPassphrase(''), false);
  assert.equal(isValidBackupPassphrase('a'.repeat(7)), false);
  assert.equal(isValidBackupPassphrase('a'.repeat(8)), true);
  assert.equal(isValidBackupPassphrase('пароль12'), true);
  assert.equal(isValidBackupPassphrase('a'.repeat(64)), true);
  assert.equal(isValidBackupPassphrase(undefined as unknown as string), false);
});

test('rejects non-plain-object slices and invalid timestamps when creating a backup', async () => {
  await assert.rejects(
    () => createVaultBackup(null as unknown as Record<string, unknown>, PASSPHRASE),
    /slices must be a plain object/
  );
  await assert.rejects(
    () => createVaultBackup([] as unknown as Record<string, unknown>, PASSPHRASE),
    /slices must be a plain object/
  );
  await assert.rejects(
    () => createVaultBackup({}, PASSPHRASE, Number.NaN),
    /Invalid backup timestamp/
  );
});
