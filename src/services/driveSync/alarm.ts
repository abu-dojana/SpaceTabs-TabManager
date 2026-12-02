import { getCloudSyncSettings, getGoogleProfile, getSyncMeta } from './storage';

export const DRIVE_SYNC_ALARM = 'spacetabs-drive-sync-alarm';
export const DRIVE_SYNC_SOON_ALARM = 'spacetabs-drive-sync-soon';

export const SOON_SYNC_DEBOUNCE_MS = 30_000;
export const SOON_SYNC_MIN_GAP_MS = 3 * 60_000;

/**
 * Applies ±15% random jitter to initial alarm delay so thousands of extension instances
 * launching simultaneously do not spike the shared Google Cloud project per-minute quota.
 */
export function computeJitteredDelayMinutes(
  periodMinutes: number,
  randomFn: () => number = Math.random
): number {
  const jitterFactor = 0.85 + randomFn() * 0.3;
  return Math.max(1, Number((periodMinutes * jitterFactor).toFixed(2)));
}

export interface EnsureAlarmOptions {
  force?: boolean;
  intervalMinutes?: number;
  randomFn?: () => number;
}

/**
 * Idempotently ensures `DRIVE_SYNC_ALARM` matches the user's saved `syncIntervalMinutes`.
 * When `force` is false and a healthy alarm already exists with the matching period, leaves
 * it untouched so Service Worker wakeups never push out the next scheduled run.
 */
export async function ensureDriveSyncAlarm(options: EnsureAlarmOptions = {}): Promise<void> {
  if (!chrome?.alarms) return;
  try {
    const [settings, profile] = await Promise.all([
      getCloudSyncSettings(),
      getGoogleProfile(),
    ]);

    if (!(settings.enabled && settings.autoSync && profile)) {
      await chrome.alarms.clear(DRIVE_SYNC_ALARM);
      await chrome.alarms.clear(DRIVE_SYNC_SOON_ALARM);
      return;
    }

    const period = Math.max(
      5,
      options.intervalMinutes ?? settings.syncIntervalMinutes ?? 15
    );

    if (!options.force) {
      const existing = await chrome.alarms.get(DRIVE_SYNC_ALARM);
      if (existing && existing.periodInMinutes === period) {
        return;
      }
    }

    await chrome.alarms.clear(DRIVE_SYNC_ALARM);
    await chrome.alarms.create(DRIVE_SYNC_ALARM, {
      periodInMinutes: period,
      delayInMinutes: computeJitteredDelayMinutes(period, options.randomFn),
    });
  } catch (err) {
    console.warn('Failed to configure drive sync alarm:', err);
  }
}

/**
 * Configures or updates the periodic Drive Sync alarm.
 * Reads `settings.syncIntervalMinutes` when `intervalMinutes` is omitted.
 */
export async function setupDriveSyncAlarm(intervalMinutes?: number): Promise<void> {
  return ensureDriveSyncAlarm({
    force: intervalMinutes !== undefined,
    intervalMinutes,
  });
}

/**
 * Schedules a coalesced one-shot background sync shortly after major workspace actions
 * (creating, quick-saving, duplicating, importing, or deleting a Space), enforcing a
 * 30s debounce and a 3-minute minimum gap after the last sync/check to protect Drive quotas.
 */
export async function requestSoonSync(): Promise<void> {
  if (!chrome?.alarms) return;
  try {
    const [settings, profile, meta] = await Promise.all([
      getCloudSyncSettings(),
      getGoogleProfile(),
      getSyncMeta(),
    ]);

    if (!(settings.enabled && settings.autoSync && profile)) return;
    if (meta.nextAttemptAt && Date.now() < meta.nextAttemptAt) return;

    const lastActivity = Math.max(meta.lastSyncTime ?? 0, meta.lastCheckedAt ?? 0);
    const when = Math.max(
      Date.now() + SOON_SYNC_DEBOUNCE_MS,
      lastActivity + SOON_SYNC_MIN_GAP_MS
    );

    await chrome.alarms.create(DRIVE_SYNC_SOON_ALARM, { when });
  } catch (err) {
    console.warn('Failed to schedule soon sync alarm:', err);
  }
}

export async function clearSoonSyncAlarm(): Promise<void> {
  if (!chrome?.alarms) return;
  try {
    await chrome.alarms.clear(DRIVE_SYNC_SOON_ALARM);
  } catch {}
}
