import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeMock } from './setupChromeMock';
import { db } from '@/db';
import { flushUnsyncedOnClose, syncNow } from '@/services/driveSync/sync';
import {
  getSyncMeta,
  setGoogleProfile,
  setTombstones,
  updateCloudSyncSettings,
  updateSyncMeta,
} from '@/services/driveSync/storage';
import { STORAGE_KEY_TOKEN } from '@/services/driveSync/types';
import { fetchWithTimeout } from '@/services/driveSync/http';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('syncNow quota-aware md5Checksum flow & close flush', () => {
  let env: ReturnType<typeof installChromeMock>;

  beforeEach(async () => {
    env = installChromeMock();
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        onLine: true,
        userAgent: 'Mozilla/5.0 Chrome/130.0.0.0',
        brave: { isBrave: async () => true },
      },
      configurable: true,
    });

    await Promise.all([
      db.spaces.clear(),
      db.tabs.clear(),
      db.tabGroups.clear(),
      db.resourceSections.clear(),
      db.resourceItems.clear(),
      db.notes.clear(),
      db.tasks.clear(),
    ]);
    await setTombstones([]);

    await setGoogleProfile({
      id: 'u1',
      email: 'user@example.com',
      name: 'User',
      connectedAt: 1000,
    });
    await updateCloudSyncSettings({ enabled: true, autoSync: true, syncIntervalMinutes: 5 });
    await env.chromeMock.storage.local.set({
      [STORAGE_KEY_TOKEN]: { token: 'valid-token', expiresAt: Date.now() + 3600_000 },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ignores Google Drive async version bumps via md5Checksum: Case D -> Case A (0 downloads) -> Case B (direct PATCH) -> flushUnsyncedOnClose', async () => {
    await db.spaces.add({
      id: 'sp-1',
      name: 'Courses',
      icon: '📚',
      order: 0,
      createdAt: 100,
      updatedAt: 100,
      isArchived: false,
    });
    await db.tabs.add({
      id: 'tab-1',
      spaceId: 'sp-1',
      url: 'https://stanford.edu',
      title: 'Stanford',
      order: 0,
      createdAt: 100,
      updatedAt: 100,
    });

    let currentDriveMd5 = 'md5-v1';
    let driveInternalVersion = 1227;
    const calls: { method: string; url: string }[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      calls.push({ method, url });

      if (url.includes("mimeType%20%3D%20'application%2Fvnd.google-apps.folder'")) {
        return jsonResponse({ files: [{ id: 'folder-1', webViewLink: 'https://drive/folder-1' }] });
      }
      if (url.includes("name%20%3D%20'data.json'")) {
        return jsonResponse({ files: [] });
      }
      if (url.includes('uploadType=multipart')) {
        return jsonResponse({
          id: 'file-1',
          version: String(driveInternalVersion),
          md5Checksum: currentDriveMd5,
          modifiedTime: '2026-12-02T00:00:00Z',
        });
      }
      if (url.includes('/drive/v3/files/file-1?fields=id,name,md5Checksum,modifiedTime,trashed')) {
        // Simulate Google Drive background indexer incrementing `version` (+1) while md5Checksum stays identical!
        driveInternalVersion += 1;
        return jsonResponse({
          id: 'file-1',
          version: String(driveInternalVersion),
          md5Checksum: currentDriveMd5,
          modifiedTime: '2026-12-02T00:00:00Z',
          trashed: false,
        });
      }
      if (url.includes('uploadType=media') && method === 'PATCH') {
        currentDriveMd5 = `md5-v${driveInternalVersion + 1}`;
        return jsonResponse({
          id: 'file-1',
          version: String(driveInternalVersion),
          md5Checksum: currentDriveMd5,
          modifiedTime: '2026-12-02T00:05:00Z',
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    // Step 1: Initial upload (Case D)
    const first = await syncNow({ interactive: false, trigger: 'signin' });
    expect(first.success).toBe(true);
    expect(first.action).toBe('uploaded');
    expect((await getSyncMeta()).remoteMd5).toBe('md5-v1');

    // Step 2: Drive bumped `version` 1227 -> 1228 AND Quick Recall bumped tab.updatedAt -> STILL Case A (1 call, 0 downloads!)
    calls.length = 0;
    await db.tabs.update('tab-1', {
      chromeTabId: 77,
      windowId: 2,
      updatedAt: Date.now() + 50_000,
    });

    const idleTick = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(idleTick.success).toBe(true);
    expect(idleTick.action).toBe('unchanged');
    expect(calls).toHaveLength(1);
    expect(calls.some((c) => c.url.includes('alt=media'))).toBe(false);

    // Step 3: flushUnsyncedOnClose when clean -> ZERO HTTP requests!
    calls.length = 0;
    await flushUnsyncedOnClose();
    expect(calls).toHaveLength(0);

    // Step 4: Small local edit + flushUnsyncedOnClose -> 2 HTTP requests (getFileMeta + PATCH, 0 downloads!)
    await db.tabs.add({
      id: 'tab-2',
      spaceId: 'sp-1',
      url: 'https://mit.edu',
      title: 'MIT',
      order: 1,
      createdAt: 200,
      updatedAt: 200,
    });
    await flushUnsyncedOnClose();
    expect(calls).toHaveLength(2);
    expect(calls[0].method).toBe('GET');
    expect(calls[1].method).toBe('PATCH');
    expect(calls.some((c) => c.url.includes('alt=media'))).toBe(false);

    // Step 5: Next tick right after PATCH upload (with Drive bumping version again!) -> 1 HTTP request, 0 downloads!
    calls.length = 0;
    const postUploadTick = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(postUploadTick.action).toBe('unchanged');
    expect(calls).toHaveLength(1);
  });

  it('executes Case C1 (remote-only pull with 0 uploads) and recovers when remote file is trashed', async () => {
    await updateSyncMeta({
      folderId: 'folder-1',
      fileId: 'file-1',
      remoteMd5: 'old-md5',
      lastUploadedHash: 'stale-hash',
      lastSyncTime: 1000,
    });

    const remotePayload = {
      exportedAt: 5000,
      spaces: [
        {
          id: 'sp-remote',
          name: 'Remote Space',
          order: 0,
          createdAt: 500,
          updatedAt: 500,
          isArchived: false,
        },
      ],
      tabs: [],
      tabGroups: [],
      resourceSections: [],
      resourceItems: [],
      notes: [],
      tasks: [],
      deletedIds: [],
    };

    const calls: { method: string; url: string }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      calls.push({ method, url });

      if (url.includes('/files/file-1?fields=id,name,md5Checksum,modifiedTime,trashed')) {
        return jsonResponse({ id: 'file-1', md5Checksum: 'new-remote-md5', trashed: false });
      }
      if (url.includes('/files/file-1?alt=media')) {
        return jsonResponse(remotePayload);
      }
      throw new Error(`Unexpected upload during pure pull: ${method} ${url}`);
    });

    const pullRes = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(pullRes.success).toBe(true);
    expect(pullRes.action).toBe('pulled');
    expect(calls).toHaveLength(2);
    expect((await db.spaces.get('sp-remote'))?.name).toBe('Remote Space');

    // Simulate user moving file-1 to Google Drive Trash -> getFileMeta sees trashed: true and recreates
    calls.length = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      calls.push({ method, url });

      if (url.includes('/files/file-1?fields=id,name,md5Checksum,modifiedTime,trashed')) {
        return jsonResponse({ id: 'file-1', md5Checksum: 'new-remote-md5', trashed: true });
      }
      if (url.includes('/files/folder-1?fields=id,name,webViewLink,trashed')) {
        return jsonResponse({ id: 'folder-1', trashed: false });
      }
      if (url.includes("name%20%3D%20'data.json'")) {
        return jsonResponse({ files: [] });
      }
      if (url.includes('uploadType=multipart')) {
        return jsonResponse({ id: 'file-new', md5Checksum: 'fresh-md5' });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    const recreated = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(recreated.success).toBe(true);
    expect((await getSyncMeta()).fileId).toBe('file-new');
  });

  it('applies exponential backoff on 403 rateLimitExceeded, skips next auto tick with 0 calls, and allows manual bypass', async () => {
    await updateSyncMeta({ folderId: 'folder-1', fileId: 'file-1' });

    let callCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      callCount++;
      return jsonResponse(
        {
          error: {
            code: 403,
            message: 'Rate Limit Exceeded',
            errors: [{ domain: 'usageLimits', reason: 'userRateLimitExceeded' }],
          },
        },
        403
      );
    });

    const failed = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(failed.success).toBe(false);
    expect(callCount).toBe(1);

    const metaAfterFail = await getSyncMeta();
    expect(metaAfterFail.failureCount).toBe(1);
    expect(metaAfterFail.nextAttemptAt).toBeGreaterThan(Date.now() + 60_000);

    // Next automatic alarm tick makes ZERO Drive HTTP calls while in backoff
    callCount = 0;
    const deferred = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(deferred.success).toBe(false);
    expect(callCount).toBe(0);

    // Manual interactive Sync Now bypasses backoff immediately
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
      callCount++;
      const url = String(input);
      if (url.includes('fields=id,name,md5Checksum,modifiedTime,trashed')) {
        return jsonResponse({ id: 'file-1', md5Checksum: 'md5-1', trashed: false });
      }
      if (url.includes('alt=media')) {
        return jsonResponse({
          exportedAt: 1,
          spaces: [],
          tabs: [],
          tabGroups: [],
          resourceSections: [],
          resourceItems: [],
          notes: [],
          tasks: [],
          deletedIds: [],
        });
      }
      return jsonResponse({ id: 'file-1', md5Checksum: 'md5-2' });
    });

    const manual = await syncNow({ interactive: true, trigger: 'manual' });
    expect(manual.success).toBe(true);
    expect((await getSyncMeta()).nextAttemptAt).toBeUndefined();
    expect((await getSyncMeta()).failureCount).toBeUndefined();
  });

  it('skips automatic sync cleanly when offline with 0 API calls and aborts hung fetches via timeout', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const offlineRes = await syncNow({ interactive: false, trigger: 'alarm' });
    expect(offlineRes.success).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await getSyncMeta()).lastError).toBeNull();

    vi.spyOn(globalThis, 'fetch').mockImplementation((_url: any, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('The operation was aborted.');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });
    });

    await expect(
      fetchWithTimeout('https://www.googleapis.com/drive/v3/files', {}, 40)
    ).rejects.toThrow(/timed out/i);
  });

  it('quietly restores synced state without persisting a false lastError when close-time flush is aborted by browser shutdown', async () => {
    await db.spaces.add({
      id: 'sp-close',
      name: 'Dirty On Close',
      order: 0,
      createdAt: 100,
      updatedAt: 100,
      isArchived: false,
    });
    await updateSyncMeta({
      folderId: 'folder-1',
      fileId: 'file-1',
      remoteMd5: 'md5-prev',
      lastUploadedHash: 'outdated-hash',
      lastSyncTime: 5000,
      syncState: 'synced',
    });

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    await flushUnsyncedOnClose();

    const meta = await getSyncMeta();
    expect(meta.syncState).toBe('synced');
    expect(meta.syncStartedAt).toBeUndefined();
    expect(meta.lastError).toBeNull();
  });
});
