import {
  type DriveSyncInfo,
  type GoogleUserProfile,
  type SyncMeta,
  type SyncStatus,
  STORAGE_KEY_PROFILE,
  STORAGE_KEY_SETTINGS,
  STORAGE_KEY_META,
} from './types';
import { getGoogleProfile, getCloudSyncSettings, getSyncMeta, updateSyncMeta } from './storage';

type StatusCallback = (info: DriveSyncInfo) => void;
const statusListeners = new Set<StatusCallback>();

/**
 * Exceeds SYNC_OPERATION_TIMEOUT_MS (90s) so if a Service Worker was ever terminated
 * mid-sync by Chromium, the UI automatically recovers instead of staying stuck on 'syncing'.
 */
const SYNCING_STALE_MS = 2 * 60 * 1000;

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
 * Returns complete live status info for UI rendering across all extension contexts.
 */
export async function getDriveSyncInfo(): Promise<DriveSyncInfo> {
  const [profile, settings, meta] = await Promise.all([
    getGoogleProfile(),
    getCloudSyncSettings(),
    getSyncMeta(),
  ]);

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
  statusListeners.add(cb);
  getDriveSyncInfo().then(cb);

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
      getDriveSyncInfo().then(cb);
    }
  };

  const handleConnectivityChange = () => {
    getDriveSyncInfo().then(cb);
  };

  chrome.storage?.onChanged?.addListener(handleStorageChange);
  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleConnectivityChange);
    window.addEventListener('offline', handleConnectivityChange);
  }

  return () => {
    statusListeners.delete(cb);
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
