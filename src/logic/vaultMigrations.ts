/**
 * Local vault schema migration runner.
 *
 * Vaults are persisted as a set of slices plus a schema version number.
 * Legacy vaults created before schema versioning report version 0 and are
 * treated as version 1. Every migration captures snapshots of the slices it
 * targets before mutating anything, and any failure rolls the vault back to
 * the state it had before the migration run started.
 */

export const CURRENT_VAULT_SCHEMA_VERSION = 2;

export const VAULT_SLICE_IDS = [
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
] as const;

export type VaultSliceId = (typeof VAULT_SLICE_IDS)[number];

export interface VaultMigrationContext {
  getSchemaVersion(): Promise<number>;
  setSchemaVersion(version: number): Promise<void>;
  getSlice<T = unknown>(sliceId: string): Promise<T | null>;
  setSlice(sliceId: string, value: unknown): Promise<void>;
  deleteSlice(sliceId: string): Promise<void>;
  saveSnapshot(snapshotId: string, sliceId: string, value: unknown): Promise<void>;
}

export interface VaultMigrationResult {
  fromVersion: number;
  toVersion: number;
  applied: number[];
  snapshotIds: string[];
}

interface VaultMigration {
  version: number;
  name: string;
  sliceIds: readonly VaultSliceId[];
  migrate(ctx: VaultMigrationContext): Promise<void>;
}

interface SliceOrigin {
  sliceId: string;
  existed: boolean;
  value: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function migrateAccountsV2(ctx: VaultMigrationContext): Promise<void> {
  const current = await ctx.getSlice<unknown>('accounts');
  if (!Array.isArray(current)) {
    return;
  }

  let changed = false;
  const normalized: Record<string, unknown>[] = [];
  for (let index = 0; index < current.length; index += 1) {
    const raw: unknown = current[index];
    if (!isPlainObject(raw)) {
      changed = true;
      continue;
    }

    const existingId =
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id
        : `acc_migrated_${index}`;
    const isLiveConnected = Boolean(raw.isLiveConnected);
    if (raw.id !== existingId || raw.isLiveConnected !== isLiveConnected) {
      changed = true;
    }
    normalized.push({ ...raw, id: existingId, isLiveConnected });
  }

  if (changed) {
    await ctx.setSlice('accounts', normalized);
  }
}

async function migrateMailSecretsV2(ctx: VaultMigrationContext): Promise<void> {
  const current = await ctx.getSlice<unknown>('mailSecrets');
  if (current === null || current === undefined) {
    return;
  }
  if (!isPlainObject(current)) {
    await ctx.setSlice('mailSecrets', {});
  }
}

async function migrateDraftsV2(ctx: VaultMigrationContext): Promise<void> {
  const current = await ctx.getSlice<unknown>('drafts');
  if (current === null || current === undefined) {
    await ctx.setSlice('drafts', []);
  }
}

async function migrateSettingsV2(ctx: VaultMigrationContext): Promise<void> {
  const current = await ctx.getSlice<unknown>('settings');
  if (current === null || current === undefined) {
    await ctx.setSlice('settings', {});
  }
}

const VAULT_MIGRATIONS: readonly VaultMigration[] = [
  {
    version: 2,
    name: 'normalize-v2',
    sliceIds: ['accounts', 'mailSecrets', 'drafts', 'settings'],
    async migrate(ctx: VaultMigrationContext): Promise<void> {
      await migrateAccountsV2(ctx);
      await migrateMailSecretsV2(ctx);
      await migrateDraftsV2(ctx);
      await migrateSettingsV2(ctx);
    },
  },
];

export async function runVaultMigrations(
  ctx: VaultMigrationContext,
  targetVersion: number = CURRENT_VAULT_SCHEMA_VERSION
): Promise<VaultMigrationResult> {
  if (!Number.isInteger(targetVersion) || targetVersion < 1) {
    throw new Error(`Invalid target vault schema version: ${String(targetVersion)}.`);
  }
  if (targetVersion > CURRENT_VAULT_SCHEMA_VERSION) {
    throw new Error(
      `Target vault schema version v${targetVersion} is not supported by this app ` +
        `(max supported v${CURRENT_VAULT_SCHEMA_VERSION}).`
    );
  }

  const rawCurrentVersion = await ctx.getSchemaVersion();
  if (!Number.isInteger(rawCurrentVersion) || rawCurrentVersion < 0) {
    throw new Error(`Invalid stored vault schema version: ${String(rawCurrentVersion)}.`);
  }
  // Schema version 0 is a pre-versioning legacy vault and is treated as v1.
  const fromVersion = rawCurrentVersion === 0 ? 1 : rawCurrentVersion;

  if (fromVersion > targetVersion) {
    throw new Error(
      `Vault schema is newer than this app version (vault schema v${fromVersion}, ` +
        `requested target v${targetVersion}, app supports up to v${CURRENT_VAULT_SCHEMA_VERSION}).`
    );
  }

  if (fromVersion === targetVersion) {
    return { fromVersion, toVersion: targetVersion, applied: [], snapshotIds: [] };
  }

  const pending = VAULT_MIGRATIONS.filter(
    (migration) => migration.version > fromVersion && migration.version <= targetVersion
  ).sort((a, b) => a.version - b.version);

  let expectedVersion = fromVersion;
  for (const migration of pending) {
    if (migration.version !== expectedVersion + 1) {
      throw new Error(
        `Vault migration chain is incomplete: expected migration to v${expectedVersion + 1}, ` +
          `found v${migration.version}.`
      );
    }
    expectedVersion = migration.version;
  }
  if (expectedVersion !== targetVersion) {
    throw new Error(`No vault migration path from v${fromVersion} to v${targetVersion}.`);
  }

  const applied: number[] = [];
  const snapshotIds: string[] = [];
  const origins = new Map<string, SliceOrigin>();

  for (const migration of pending) {
    const startVersion = migration.version - 1;
    try {
      for (const sliceId of migration.sliceIds) {
        const value = await ctx.getSlice<unknown>(sliceId);
        const existed = value !== null && value !== undefined;
        if (existed) {
          const snapshotId = `snapshot:v${startVersion}:${sliceId}`;
          await ctx.saveSnapshot(snapshotId, sliceId, value);
          snapshotIds.push(snapshotId);
        }
        if (!origins.has(sliceId)) {
          origins.set(sliceId, { sliceId, existed, value });
        }
      }

      await migration.migrate(ctx);
      await ctx.setSchemaVersion(migration.version);
    } catch (error) {
      const rollbackErrors: string[] = [];
      for (const origin of origins.values()) {
        try {
          if (origin.existed) {
            await ctx.setSlice(origin.sliceId, origin.value);
          } else {
            await ctx.deleteSlice(origin.sliceId);
          }
        } catch (rollbackError) {
          rollbackErrors.push(`${origin.sliceId}: ${errorMessage(rollbackError)}`);
        }
      }
      try {
        await ctx.setSchemaVersion(fromVersion);
      } catch (rollbackError) {
        rollbackErrors.push(`schema version: ${errorMessage(rollbackError)}`);
      }

      let message = `Vault migration to v${migration.version} failed: ${errorMessage(error)}`;
      if (rollbackErrors.length > 0) {
        message += ` (rollback incomplete: ${rollbackErrors.join('; ')})`;
      }
      throw new Error(message, { cause: error });
    }

    applied.push(migration.version);
  }

  return {
    fromVersion,
    toVersion: targetVersion,
    applied,
    snapshotIds,
  };
}
