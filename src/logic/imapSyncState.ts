/**
 * Per-folder IMAP delta-sync bookkeeping persisted in localStorage.
 * Stores UIDVALIDITY + last seen UID so the next sync only fetches new mail
 * and automatically falls back to a full window when the server resets UIDs.
 */

export interface FolderSyncState {
  folder: string;
  uidValidity: number;
  lastUid: number;
  syncedAt: string;
}

export type FolderSyncStates = Record<string, FolderSyncState>;

export function parseFolderSyncStates(raw: string | null | undefined): FolderSyncStates {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: FolderSyncStates = {};
    for (const [folder, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const v = value as Partial<FolderSyncState>;
      if (
        typeof folder === 'string' &&
        folder.length > 0 &&
        typeof v.uidValidity === 'number' &&
        Number.isFinite(v.uidValidity) &&
        typeof v.lastUid === 'number' &&
        Number.isFinite(v.lastUid) &&
        v.lastUid >= 0
      ) {
        result[folder] = {
          folder,
          uidValidity: v.uidValidity,
          lastUid: v.lastUid,
          syncedAt: typeof v.syncedAt === 'string' ? v.syncedAt : '',
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function buildImapDeltaRequest(
  states: FolderSyncStates,
  folder: string
): { sinceUid?: number; knownUidValidity?: number } {
  const state = states[folder];
  if (!state || state.uidValidity <= 0 || state.lastUid < 0) return {};
  return { sinceUid: state.lastUid, knownUidValidity: state.uidValidity };
}

export function updateFolderSyncState(
  states: FolderSyncStates,
  params: {
    folder: string;
    uidValidity: number;
    fetchedUids: number[];
    /** UIDs deliberately skipped by the size cap; the cursor advances past them. */
    skippedUids?: number[];
    nowIso?: string;
  }
): FolderSyncStates {
  const { folder, uidValidity, fetchedUids, skippedUids = [] } = params;
  const previous = states[folder];
  // Only keep the previous cursor when UIDVALIDITY still matches the server.
  // After a UIDVALIDITY reset old UIDs are meaningless and must not monkey-patch
  // the new sequence (otherwise new low-UID mail would be skipped forever).
  const sameValidity = Boolean(previous && uidValidity > 0 && previous.uidValidity === uidValidity);
  const baseLastUid = sameValidity && previous ? previous.lastUid : 0;
  const maxSeen = [...fetchedUids, ...skippedUids].reduce(
    (max, uid) => (Number.isFinite(uid) && uid > max ? uid : max),
    0
  );
  const lastUid = Math.max(baseLastUid, maxSeen);
  return {
    ...states,
    [folder]: {
      folder,
      uidValidity: uidValidity > 0 ? uidValidity : previous?.uidValidity ?? 0,
      lastUid,
      syncedAt: params.nowIso || new Date().toISOString(),
    },
  };
}
