export interface GoogleUserProfile {
  id: string;
  email: string;
  name: string;
  picture?: string;
  connectedAt: number;
}

export interface CloudSyncSettings {
  enabled: boolean;
  autoSync: boolean;
  syncIntervalMinutes: number; // e.g. 5, 15, 30, 60
  syncOnStartup: boolean;
  customClientId?: string;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'offline';

export type SyncTrigger = 'alarm' | 'startup' | 'manual' | 'action' | 'signin' | 'close';

export interface SyncMeta {
  lastSyncTime: number | null;
  lastCheckedAt?: number | null;
  folderId?: string;
  fileId?: string;
  folderUrl?: string;
  lastError?: string | null;
  syncState?: SyncStatus;
  syncStartedAt?: number;
  authExpired?: boolean;
  remoteMd5?: string;
  lastUploadedHash?: string;
  nextAttemptAt?: number;
  failureCount?: number;
}

export interface DriveSyncInfo {
  status: SyncStatus;
  lastSyncTime: number | null;
  lastCheckedAt?: number | null;
  lastSyncError: string | null;
  authExpired?: boolean;
  folderId?: string;
  fileId?: string;
  folderUrl?: string;
  profile: GoogleUserProfile | null;
  settings: CloudSyncSettings;
}

export const DEFAULT_SYNC_SETTINGS: CloudSyncSettings = {
  enabled: false,
  autoSync: true,
  syncIntervalMinutes: 15,
  syncOnStartup: true,
  customClientId: '',
};

export const STORAGE_KEY_PROFILE = 'spacetabs_google_profile';
export const STORAGE_KEY_TOKEN = 'spacetabs_google_token';
export const STORAGE_KEY_SETTINGS = 'spacetabs_sync_settings';
export const STORAGE_KEY_META = 'spacetabs_sync_meta';
export const STORAGE_KEY_TOMBSTONES = 'spacetabs_tombstones';
