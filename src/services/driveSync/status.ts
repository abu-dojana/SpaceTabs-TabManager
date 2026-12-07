import {
  type DriveSyncInfo,
  type GoogleUserProfile,
  type SyncMeta,
  type SyncStatus,
  type SyncTrigger,
  STORAGE_KEY_PROFILE,
  STORAGE_KEY_SETTINGS,
  STORAGE_KEY_META,
} from './types';
import { getGoogleProfile, getCloudSyncSettings, getSyncMeta, updateSyncMeta } from './storage';
import { AuthExpiredError, computeBackoffDelayMs, isRateLimitOrServerError } from './http';
import { hasActiveSyncLock } from './lock';

type StatusCallback = (info: DriveSyncInfo) => void;
const statusListeners = new Set<StatusCallback>();

/**
 * Exceeds SYNC_OPERATION_TIMEOUT_MS (90s) so if a Service Worker was ever terminated
 * mid-sync by Chromium, the UI automatically recovers instead of staying stuck on 'syncing'.
 */
export const SYNCING_STALE_MS = 2 * 60 * 1000;
export const ORPHAN_LOCK_GRACE_MS = 1_500;
export const SYNCING_WATCHDOG_MS = 2_000;

export function deriveSyncStatus(
  profile: GoogleUserProfile | null,
  meta: SyncMeta,
  isOnline: boolean = typeof navigator === 'undefined' ? true : navigator.onLine !== false
): SyncStatus {
  if (!profile) return 'idle';
  if (
    meta.syncState === 'syncing' &&
    typeof meta.syncStartedAt === 'number' &&
    Date.now() - meta.syncStartedAt < SYNCING_STALE_MS
  ) {
    return 'syncing';
  }
  if (meta.lastError) return 'error';
  if (!isOnline || meta.syncState === 'offline') return 'offline';
  if (meta.lastSyncTime || meta.lastCheckedAt) return 'synced';
  return 'idle';
}

/**
 * Detects and heals orphaned `syncState: 'syncing'` metadata left behind in `chrome.storage.local`
 * when a Service Worker is terminated mid-sync (e.g. extension reload, update, or browser crash).
 */
export async function reconcileOrphanedSyncState(options?: {
  immediate?: boolean;
}): Promise<{ healed: boolean }> {
  const meta = await getSyncMeta();
  if (meta.syncState !== 'syncing') return { healed: false };

  const ageMs =
    typeof meta.syncStartedAt === 'number' ? Date.now() - meta.syncStartedAt : Infinity;
  const timedOut = ageMs >= SYNCING_STALE_MS;
  const lockActive = await hasActiveSyncLock();
  const lockOrphaned =
    lockActive === false && (Boolean(options?.immediate) || ageMs >= ORPHAN_LOCK_GRACE_MS);

  if (!timedOut && !lockOrphaned) return { healed: false };

  const restoredState: SyncStatus = meta.lastError
    ? 'error'
    : meta.lastSyncTime || meta.lastCheckedAt
    ? 'synced'
    : 'idle';

  await updateSyncMeta({
    syncState: restoredState,
    syncStartedAt: undefined,
  });
  return { healed: true };
}

/**
 * Returns complete live status info for UI rendering across all extension contexts.
 */
export async function getDriveSyncInfo(): Promise<DriveSyncInfo> {
  let [profile, settings, meta] = await Promise.all([
    getGoogleProfile(),
    getCloudSyncSettings(),
    getSyncMeta(),
  ]);

  if (meta.syncState === 'syncing') {
    const { healed } = await reconcileOrphanedSyncState();
    if (healed) {
      meta = await getSyncMeta();
    }
  }

  return {
    status: deriveSyncStatus(profile, meta),
    lastSyncTime: meta.lastSyncTime,
    lastCheckedAt: meta.lastCheckedAt ?? null,
    lastSyncError: meta.lastError || null,
    authExpired: Boolean(meta.authExpired),
    folderId: meta.folderId,
    fileId: meta.fileId,
    folderUrl:
      meta.folderUrl ||
      (meta.folderId ? `https://drive.google.com/drive/folders/${meta.folderId}` : undefined),
    profile,
    settings,
  };
}

export function subscribeSyncStatus(cb: StatusCallback): () => void {
  let active = true;
  let watchdogTimer: ReturnType<typeof setTimeout> | null = null;

  const clearWatchdog = () => {
    if (watchdogTimer !== null) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  };

  const deliver: StatusCallback = (info) => {
    if (!active) return;
    clearWatchdog();
    cb(info);
    if (info.status === 'syncing') {
      watchdogTimer = setTimeout(() => {
        watchdogTimer = null;
        if (active) {
          getDriveSyncInfo().then(deliver);
        }
      }, SYNCING_WATCHDOG_MS);
    }
  };

  statusListeners.add(deliver);
  getDriveSyncInfo().then(deliver);

  const handleStorageChange = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string
  ) => {
    if (
      areaName === 'local' &&
      (changes[STORAGE_KEY_PROFILE] ||
        changes[STORAGE_KEY_SETTINGS] ||
        changes[STORAGE_KEY_META])
    ) {
      getDriveSyncInfo().then(deliver);
    }
  };

  const handleConnectivityChange = () => {
    getDriveSyncInfo().then(deliver);
  };

  chrome.storage?.onChanged?.addListener(handleStorageChange);
  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleConnectivityChange);
    window.addEventListener('offline', handleConnectivityChange);
  }

  return () => {
    active = false;
    clearWatchdog();
    statusListeners.delete(deliver);
    chrome.storage?.onChanged?.removeListener(handleStorageChange);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleConnectivityChange);
      window.removeEventListener('offline', handleConnectivityChange);
    }
  };
}

export async function setSyncStatus(
  status: SyncStatus,
  error: string | null = null,
  extra?: Partial<SyncMeta>
): Promise<void> {
  const patch: Partial<SyncMeta> = {
    syncState: status,
    syncStartedAt: status === 'syncing' ? Date.now() : undefined,
    ...extra,
  };
  if (status === 'error') {
    patch.lastError = error || 'Sync failed';
  } else if (status === 'synced' || status === 'idle') {
    patch.lastError = null;
    patch.authExpired = false;
  }
  await updateSyncMeta(patch);
}

export async function resetSyncStatus(): Promise<void> {
  await updateSyncMeta({
    syncState: 'idle',
    syncStartedAt: undefined,
    lastError: null,
    authExpired: false,
  });
}

export async function recordSyncSuccess(fields: {
  lastSyncTime: number;
  lastCheckedAt: number;
  folderId?: string;
  folderUrl?: string;
  fileId: string;
  remoteMd5?: string;
  lastUploadedHash?: string;
}): Promise<void> {
  await updateSyncMeta({
    ...fields,
    lastError: null,
    authExpired: false,
    syncState: 'synced',
    syncStartedAt: undefined,
    failureCount: undefined,
    nextAttemptAt: undefined,
  });
}

/**
 * Records a sync error in persisted metadata. When `trigger === 'close'`, transient network/abort
 * interruptions caused by Chromium shutting down restore the prior synced/idle state quietly so
 * reopening the browser does not display a false error badge.
 */
export async function recordSyncFailure(
  err: unknown,
  interactive: boolean,
  trigger?: SyncTrigger
): Promise<string> {
  const errorMsg = (err as Error)?.message || 'Sync failed';

  if (err instanceof AuthExpiredError) {
    await setSyncStatus('error', errorMsg, { authExpired: true });
    return errorMsg;
  }

  if (!interactive && isRateLimitOrServerError(err)) {
    const meta = await getSyncMeta();
    const failureCount = (meta.failureCount ?? 0) + 1;
    const backoffMs = computeBackoffDelayMs(failureCount);
    await setSyncStatus('error', errorMsg, {
      authExpired: false,
      failureCount,
      nextAttemptAt: Date.now() + backoffMs,
    });
    return errorMsg;
  }

  if (trigger === 'close') {
    const meta = await getSyncMeta();
    await updateSyncMeta({
      syncState: meta.lastSyncTime || meta.lastCheckedAt ? 'synced' : 'idle',
      syncStartedAt: undefined,
    });
    return errorMsg;
  }

  await setSyncStatus('error', errorMsg, { authExpired: false });
  return errorMsg;
}

export async function notifyStatusChange(): Promise<void> {
  if (statusListeners.size === 0) return;
  const info = await getDriveSyncInfo();
  for (const listener of statusListeners) {
    try {
      listener(info);
    } catch (e) {
      console.warn('Sync status listener error:', e);
    }
  }
}
