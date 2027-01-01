import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_VAULT_SCHEMA_VERSION,
  VAULT_SLICE_IDS,
  runVaultMigrations,
  type VaultMigrationContext,
} from './vaultMigrations.ts';

interface SetSliceFailure {
  sliceId: string;
  afterWrite?: boolean;
  once?: boolean;
  message?: string;
}

interface SchemaVersionFailure {
  version: number;
  message?: string;
}

class FakeVaultContext implements VaultMigrationContext {
  version: number;
  readonly slices = new Map<string, unknown>();
  readonly snapshots: Array<{ snapshotId: string; sliceId: string; value: unknown }> = [];
  readonly setSliceCalls: Array<{ sliceId: string; value: unknown }> = [];
  readonly deleteSliceCalls: string[] = [];
  readonly schemaVersionCalls: number[] = [];
  readonly events: string[] = [];
  failSetSlice: SetSliceFailure | undefined;
  failSchemaVersion: SchemaVersionFailure | undefined;

  constructor(version: number, slices: Record<string, unknown> = {}) {
    this.version = version;
    for (const [sliceId, value] of Object.entries(slices)) {
      this.slices.set(sliceId, value);
    }
  }

  async getSchemaVersion(): Promise<number> {
    return this.version;
  }

  async setSchemaVersion(version: number): Promise<void> {
    this.events.push(`setSchemaVersion:${version}`);
    const failure = this.failSchemaVersion;
    if (failure && failure.version === version) {
      this.failSchemaVersion = undefined;
      throw new Error(failure.message ?? `Injected schema version write failure for v${version}`);
    }
    this.schemaVersionCalls.push(version);
    this.version = version;
  }

  async getSlice<T = unknown>(sliceId: string): Promise<T | null> {
    if (!this.slices.has(sliceId)) {
      return null;
    }
    const value = this.slices.get(sliceId);
    return (value === undefined ? null : value) as T | null;
  }

  async setSlice(sliceId: string, value: unknown): Promise<void> {
    this.events.push(`setSlice:${sliceId}`);
    this.setSliceCalls.push({ sliceId, value });
    const failure = this.failSetSlice;
    if (failure && failure.sliceId === sliceId) {
      if (failure.afterWrite) {
        this.slices.set(sliceId, value);
      }
      if (failure.once) {
        this.failSetSlice = undefined;
      }
      throw new Error(failure.message ?? `Injected setSlice failure for ${sliceId}`);
    }
    this.slices.set(sliceId, value);
  }

  async deleteSlice(sliceId: string): Promise<void> {
    this.events.push(`deleteSlice:${sliceId}`);
    this.deleteSliceCalls.push(sliceId);
    this.slices.delete(sliceId);
  }

  async saveSnapshot(snapshotId: string, sliceId: string, value: unknown): Promise<void> {
    this.events.push(`saveSnapshot:${snapshotId}`);
    this.snapshots.push({ snapshotId, sliceId, value });
  }
}

test('exports the expected vault slice ids and schema version', () => {
  assert.equal(CURRENT_VAULT_SCHEMA_VERSION, 2);
  assert.deepEqual([...VAULT_SLICE_IDS], [
    'emails',
    'contacts',
    'pgpKeys',
    'sieveRules',
    'tasks',
    'labels',
    'snippets',
    'aliases',
    'accounts',
    'mailSecrets',
    'drafts',
    'settings',
  ]);
});

test('migrates a version 1 vault to v2 with snapshots and normalized slices', async () => {
  const originalAccounts = [
    { id: 'acc_1', email: 'one@example.com', isLiveConnected: true, extra: { label: 'work' } },
    { email: 'two@example.com' },
    'broken-entry',
    null,
  ];
  const originalMailSecrets = { imapPassword: 'imap-secret', smtpPassword: 'smtp-secret' };
  const originalDrafts = [{ id: 'draft_1', body: 'Привет' }];
  const originalSettings = { theme: 'dark', notifications: true };
  const ctx = new FakeVaultContext(1, {
    accounts: originalAccounts,
    mailSecrets: originalMailSecrets,
    drafts: originalDrafts,
    settings: originalSettings,
  });

  const result = await runVaultMigrations(ctx);

  assert.equal(result.fromVersion, 1);
  assert.equal(result.toVersion, 2);
  assert.deepEqual(result.applied, [2]);
  assert.deepEqual(result.snapshotIds, [
    'snapshot:v1:accounts',
    'snapshot:v1:mailSecrets',
    'snapshot:v1:drafts',
    'snapshot:v1:settings',
  ]);
  assert.equal(ctx.version, 2);
  assert.deepEqual(ctx.schemaVersionCalls, [2]);

  const accounts = ctx.slices.get('accounts') as Array<Record<string, unknown>>;
  assert.equal(accounts.length, 2);
  assert.deepEqual(accounts[0], {
    id: 'acc_1',
    email: 'one@example.com',
    isLiveConnected: true,
    extra: { label: 'work' },
  });
  assert.deepEqual(accounts[1], {
    id: 'acc_migrated_1',
    email: 'two@example.com',
    isLiveConnected: false,
  });

  assert.deepEqual(ctx.slices.get('mailSecrets'), originalMailSecrets);
  assert.deepEqual(ctx.slices.get('drafts'), originalDrafts);
  assert.deepEqual(ctx.slices.get('settings'), originalSettings);

  assert.deepEqual(
    ctx.setSliceCalls.map((call) => call.sliceId),
    ['accounts'],
    'only slices that actually changed are written'
  );

  assert.deepEqual(
    ctx.snapshots.map((snapshot) => snapshot.snapshotId),
    ['snapshot:v1:accounts', 'snapshot:v1:mailSecrets', 'snapshot:v1:drafts', 'snapshot:v1:settings']
  );
  const accountsSnapshot = ctx.snapshots.find((snapshot) => snapshot.sliceId === 'accounts');
  assert.deepEqual(accountsSnapshot?.value, originalAccounts);
  const mailSecretsSnapshot = ctx.snapshots.find((snapshot) => snapshot.sliceId === 'mailSecrets');
  assert.deepEqual(mailSecretsSnapshot?.value, originalMailSecrets);
});

test('treats legacy schema version 0 as version 1 and creates missing slices', async () => {
  const originalAccounts = [{ email: 'legacy@example.com', isLiveConnected: 'yes' }];
  const originalMailSecrets = ['legacy-invalid-shape'];
  const ctx = new FakeVaultContext(0, {
    accounts: originalAccounts,
    mailSecrets: originalMailSecrets,
  });

  const result = await runVaultMigrations(ctx);

  assert.equal(result.fromVersion, 1);
  assert.equal(result.toVersion, 2);
  assert.deepEqual(result.applied, [2]);
  assert.deepEqual(result.snapshotIds, ['snapshot:v1:accounts', 'snapshot:v1:mailSecrets']);
  assert.equal(ctx.version, 2);

  assert.deepEqual(ctx.slices.get('accounts'), [
    { id: 'acc_migrated_0', email: 'legacy@example.com', isLiveConnected: true },
  ]);
  assert.deepEqual(ctx.slices.get('mailSecrets'), {});
  assert.deepEqual(ctx.slices.get('drafts'), []);
  assert.deepEqual(ctx.slices.get('settings'), {});
  assert.deepEqual(ctx.deleteSliceCalls, []);
});

test('leaves non-array accounts untouched and only writes slices that change', async () => {
  const ctx = new FakeVaultContext(1, {
    accounts: 'not-an-array',
    mailSecrets: { token: 'keep-me' },
  });

  const result = await runVaultMigrations(ctx);

  assert.deepEqual(result.snapshotIds, ['snapshot:v1:accounts', 'snapshot:v1:mailSecrets']);
  assert.equal(ctx.slices.get('accounts'), 'not-an-array');
  assert.deepEqual(ctx.slices.get('mailSecrets'), { token: 'keep-me' });
  assert.deepEqual(ctx.slices.get('drafts'), []);
  assert.deepEqual(ctx.slices.get('settings'), {});
  assert.deepEqual(
    ctx.setSliceCalls.map((call) => call.sliceId),
    ['drafts', 'settings']
  );
  assert.equal(ctx.version, 2);
});

test('skips null accounts and missing slices without snapshots', async () => {
  const ctx = new FakeVaultContext(1, {});

  const result = await runVaultMigrations(ctx);

  assert.equal(result.fromVersion, 1);
  assert.equal(result.toVersion, 2);
  assert.deepEqual(result.applied, [2]);
  assert.deepEqual(result.snapshotIds, []);
  assert.deepEqual(ctx.snapshots, []);
  assert.equal(ctx.slices.has('accounts'), false);
  assert.equal(await ctx.getSlice('accounts'), null);
  assert.equal(ctx.slices.has('mailSecrets'), false);
  assert.deepEqual(ctx.slices.get('drafts'), []);
  assert.deepEqual(ctx.slices.get('settings'), {});
  assert.equal(ctx.version, 2);
});

test('does nothing when the vault is already at the target version', async () => {
  const ctx = new FakeVaultContext(2, { accounts: [{ id: 'acc_1', isLiveConnected: false }] });

  const result = await runVaultMigrations(ctx);

  assert.deepEqual(result, { fromVersion: 2, toVersion: 2, applied: [], snapshotIds: [] });
  assert.deepEqual(ctx.setSliceCalls, []);
  assert.deepEqual(ctx.snapshots, []);
  assert.deepEqual(ctx.schemaVersionCalls, []);
  assert.equal(ctx.version, 2);
});

test('treats version 0 as version 1 when target is version 1', async () => {
  const ctx = new FakeVaultContext(0, {});

  const result = await runVaultMigrations(ctx, 1);

  assert.deepEqual(result, { fromVersion: 1, toVersion: 1, applied: [], snapshotIds: [] });
  assert.deepEqual(ctx.schemaVersionCalls, []);
  assert.equal(ctx.version, 0);
});

test('rolls back accounts and restores the original version when setSlice fails', async () => {
  const originalAccounts = [
    { id: 'acc_1', email: 'one@example.com' },
    { id: 'acc_2', email: 'two@example.com', isLiveConnected: true },
  ];
  const originalMailSecrets = { imapPassword: 'secret' };
  const originalSettings = { theme: 'light' };
  const ctx = new FakeVaultContext(1, {
    accounts: originalAccounts,
    mailSecrets: originalMailSecrets,
    settings: originalSettings,
  });
  ctx.failSetSlice = { sliceId: 'drafts', message: 'disk full' };

  await assert.rejects(
    () => runVaultMigrations(ctx),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /Vault migration to v2 failed: disk full/);
      return true;
    }
  );

  assert.equal(ctx.version, 1);
  assert.deepEqual(ctx.schemaVersionCalls, [1]);
  assert.deepEqual(ctx.slices.get('accounts'), originalAccounts);
  assert.deepEqual(ctx.slices.get('mailSecrets'), originalMailSecrets);
  assert.deepEqual(ctx.slices.get('settings'), originalSettings);
  assert.equal(ctx.slices.has('drafts'), false);
  assert.ok(ctx.deleteSliceCalls.includes('drafts'));
  assert.ok(ctx.snapshots.some((snapshot) => snapshot.snapshotId === 'snapshot:v1:accounts'));
  assert.deepEqual(
    ctx.snapshots.find((snapshot) => snapshot.snapshotId === 'snapshot:v1:accounts')?.value,
    originalAccounts
  );
});

test('deletes slices created by the migration when a later step fails', async () => {
  const originalAccounts = [{ id: 'acc_1', email: 'one@example.com' }];
  const ctx = new FakeVaultContext(1, { accounts: originalAccounts });
  ctx.failSchemaVersion = { version: 2, message: 'schema write failed' };

  await assert.rejects(
    () => runVaultMigrations(ctx),
    /Vault migration to v2 failed: schema write failed/
  );

  assert.equal(ctx.version, 1);
  assert.deepEqual(ctx.schemaVersionCalls, [1]);
  assert.deepEqual(ctx.slices.get('accounts'), originalAccounts);
  assert.equal(ctx.slices.has('drafts'), false);
  assert.equal(ctx.slices.has('settings'), false);
  assert.ok(ctx.deleteSliceCalls.includes('drafts'));
  assert.ok(ctx.deleteSliceCalls.includes('settings'));
  // Snapshots must be preserved after rollback.
  assert.deepEqual(
    ctx.snapshots.map((snapshot) => snapshot.snapshotId),
    ['snapshot:v1:accounts']
  );
});

test('deletes a newly created slice even if setSlice throws after persisting', async () => {
  const ctx = new FakeVaultContext(1, {});
  ctx.failSetSlice = {
    sliceId: 'drafts',
    afterWrite: true,
    once: true,
    message: 'write acknowledged then failed',
  };

  await assert.rejects(
    () => runVaultMigrations(ctx),
    /Vault migration to v2 failed: write acknowledged then failed/
  );

  assert.equal(ctx.version, 1);
  assert.deepEqual(ctx.schemaVersionCalls, [1]);
  assert.equal(ctx.slices.has('drafts'), false);
  assert.equal(ctx.slices.has('settings'), false);
  assert.ok(ctx.deleteSliceCalls.includes('drafts'));
});

test('rejects when the vault schema is newer than this app version', async () => {
  const ctx = new FakeVaultContext(3, {});

  await assert.rejects(
    () => runVaultMigrations(ctx),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /^Vault schema is newer than this app version/);
      return true;
    }
  );

  assert.equal(ctx.version, 3);
  assert.deepEqual(ctx.setSliceCalls, []);
  assert.deepEqual(ctx.snapshots, []);
});

test('rejects when the target version is lower than the current vault schema', async () => {
  const ctx = new FakeVaultContext(2, {});

  await assert.rejects(
    () => runVaultMigrations(ctx, 1),
    /Vault schema is newer than this app version/
  );

  assert.equal(ctx.version, 2);
  assert.deepEqual(ctx.setSliceCalls, []);
});

test('validates the target schema version bounds', async () => {
  const ctx = new FakeVaultContext(1, {});

  await assert.rejects(
    () => runVaultMigrations(ctx, CURRENT_VAULT_SCHEMA_VERSION + 1),
    /not supported by this app/
  );
  await assert.rejects(() => runVaultMigrations(ctx, 0), /Invalid target vault schema version/);
  await assert.rejects(() => runVaultMigrations(ctx, 1.5), /Invalid target vault schema version/);
  assert.equal(ctx.version, 1);
  assert.deepEqual(ctx.schemaVersionCalls, []);
});

test('rejects invalid stored schema versions', async () => {
  const ctx = new FakeVaultContext(-1, {});

  await assert.rejects(() => runVaultMigrations(ctx), /Invalid stored vault schema version/);
  assert.equal(ctx.version, -1);
  assert.deepEqual(ctx.setSliceCalls, []);
});
