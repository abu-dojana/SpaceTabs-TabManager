import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeMock } from './setupChromeMock';
import {
  DRIVE_SYNC_ALARM,
  DRIVE_SYNC_SOON_ALARM,
  SOON_SYNC_MIN_GAP_MS,
  computeJitteredDelayMinutes,
  ensureDriveSyncAlarm,
  requestSoonSync,
  setupDriveSyncAlarm,
} from '@/services/driveSync/alarm';
import {
  getSyncMeta,
  setGoogleProfile,
  updateCloudSyncSettings,
  updateSyncMeta,
} from '@/services/driveSync/storage';
import {
  getDriveSyncInfo,
  reconcileOrphanedSyncState,
  setSyncStatus,
  subscribeSyncStatus,
} from '@/services/driveSync/status';
import { SYNC_LOCK_NAME } from '@/services/driveSync/lock';

describe('alarm scheduling & cross-context status', () => {
  let env: ReturnType<typeof installChromeMock>;

  beforeEach(async () => {
    env = installChromeMock();
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true,
    });
    await setGoogleProfile({
      id: 'u1',
      email: 'user@example.com',
      name: 'User',
      connectedAt: 1000,
    });
    await updateCloudSyncSettings({
      enabled: true,
      autoSync: true,
      syncIntervalMinutes: 5,
    });
  });

  it('preserves user 5m preference when setupDriveSyncAlarm() is called without args (onInstalled)', async () => {
    await setupDriveSyncAlarm();
    const alarm = env.alarms.get(DRIVE_SYNC_ALARM);
    expect(alarm).toBeDefined();
    expect(alarm?.periodInMinutes).toBe(5);
  });

  it('does not reset an already-healthy alarm with matching period on Service Worker wakeup', async () => {
    await ensureDriveSyncAlarm({ randomFn: () => 0.5 });
    const originalScheduledTime = env.alarms.get(DRIVE_SYNC_ALARM)!.scheduledTime;

    // Simulate time passing and worker waking up
    env.alarms.get(DRIVE_SYNC_ALARM)!.scheduledTime = originalScheduledTime - 120_000;
    await ensureDriveSyncAlarm();

    expect(env.alarms.get(DRIVE_SYNC_ALARM)!.scheduledTime).toBe(
      originalScheduledTime - 120_000
    );
  });

  it('applies ±15% jitter to initial alarm delay', () => {
    expect(computeJitteredDelayMinutes(15, () => 0)).toBeCloseTo(12.75, 2);
    expect(computeJitteredDelayMinutes(15, () => 0.5)).toBeCloseTo(15, 2);
    expect(computeJitteredDelayMinutes(15, () => 1)).toBeCloseTo(17.25, 2);
  });

  it('enforces the 3-minute floor on requestSoonSync and skips during rate-limit backoff', async () => {
    const now = Date.now();
    await updateSyncMeta({ lastCheckedAt: now - 30_000 });

    await requestSoonSync();
    const alarm = env.alarms.get(DRIVE_SYNC_SOON_ALARM);
    expect(alarm).toBeDefined();
    expect(alarm!.scheduledTime).toBeGreaterThanOrEqual(now - 30_000 + SOON_SYNC_MIN_GAP_MS - 50);

    // When in backoff, requestSoonSync does not schedule an alarm
    await env.chromeMock.alarms.clear(DRIVE_SYNC_SOON_ALARM);
    await updateSyncMeta({ nextAttemptAt: Date.now() + 300_000 });
    await requestSoonSync();
    expect(env.alarms.has(DRIVE_SYNC_SOON_ALARM)).toBe(false);
  });

  it('derives truthful cross-context status from persisted SyncMeta and recovers stale syncing state', async () => {
    await setSyncStatus('syncing');
    expect((await getDriveSyncInfo()).status).toBe('syncing');

    // Stale syncing (> 2 min ago, e.g. killed worker) recovers automatically
    await updateSyncMeta({
      syncState: 'syncing',
      syncStartedAt: Date.now() - 150_000,
      lastSyncTime: Date.now() - 300_000,
    });
    expect((await getDriveSyncInfo()).status).toBe('synced');

    // Background error in Service Worker is visible to Dashboard immediately
    await setSyncStatus('error', 'Session expired', { authExpired: true });
    const errInfo = await getDriveSyncInfo();
    expect(errInfo.status).toBe('error');
    expect(errInfo.authExpired).toBe(true);
    expect(errInfo.lastSyncError).toBe('Session expired');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('heals orphaned syncing state immediately on extension reload when Web Locks shows 0 held locks while preserving active locks', async () => {
    let heldLocks: { name: string }[] = [{ name: SYNC_LOCK_NAME }];
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        onLine: true,
        locks: {
          query: async () => ({ held: heldLocks, pending: [] }),
        },
      },
      configurable: true,
    });

    await updateSyncMeta({
      syncState: 'syncing',
      syncStartedAt: Date.now() - 500,
      lastSyncTime: Date.now() - 60_000,
    });

    // While 'spacetabs-sync' lock IS actively held, immediate boot check must NOT clear 'syncing'
    const whileActive = await reconcileOrphanedSyncState({ immediate: true });
    expect(whileActive.healed).toBe(false);
    expect((await getDriveSyncInfo()).status).toBe('syncing');

    // Simulate Service Worker killed on extension reload -> Chromium releases all locks immediately
    heldLocks = [];
    const afterReload = await reconcileOrphanedSyncState({ immediate: true });
    expect(afterReload.healed).toBe(true);
    expect((await getSyncMeta()).syncState).toBe('synced');
    expect((await getSyncMeta()).syncStartedAt).toBeUndefined();
    expect((await getDriveSyncInfo()).status).toBe('synced');
  });

  it('auto-recovers stuck UI via subscribeSyncStatus watchdog timer even when zero storage events fire', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const startTs = new Date('2026-12-06T21:00:00Z').getTime();
    vi.setSystemTime(startTs);

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        onLine: true,
        locks: {
          query: async () => ({ held: [], pending: [] }),
        },
      },
      configurable: true,
    });

    // Sync started 200ms ago (inside 1.5s grace window on initial mount), then worker died silently
    await updateSyncMeta({
      syncState: 'syncing',
      syncStartedAt: startTs - 200,
      lastSyncTime: startTs - 30_000,
    });

    const observedStatuses: string[] = [];
    const unsub = subscribeSyncStatus((info) => {
      observedStatuses.push(info.status);
    });

    try {
      await vi.advanceTimersByTimeAsync(50);
      expect(observedStatuses[0]).toBe('syncing');

      // Advance past the 2s watchdog with ZERO external storage writes -> must self-heal to 'synced'!
      await vi.advanceTimersByTimeAsync(2200);
      expect(observedStatuses[observedStatuses.length - 1]).toBe('synced');
      expect((await getSyncMeta()).syncState).toBe('synced');
    } finally {
      unsub();
    }
  });
});
