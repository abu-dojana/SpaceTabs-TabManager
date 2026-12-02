import { db } from '@/db';
import { type DriveDataExport, UNSAVED_SPACE_ID } from '@/db/schema';
import {
  ensureWindowUnsavedSpace,
  getAllWindowSpaces,
} from '@/services/tabManager/windowSpaces';
import { withSyncLock, stripRuntimeTabFields } from './lock';
import {
  getCloudSyncSettings,
  getGoogleProfile,
  getSyncMeta,
  updateSyncMeta,
  setTombstones,
} from './storage';
import { setSyncStatus } from './status';
import { runWithAuthRetry } from './auth';
import {
  ensureDriveFolder,
  findDataFile,
  getFileMeta,
  downloadRemoteData,
  uploadDataToDrive,
} from './driveApi';
import { buildLocalExport, mergeRemoteAndLocal } from './merge';
import { computeExportHash } from './hash';
import { clearSoonSyncAlarm } from './alarm';
import {
  AuthExpiredError,
  SYNC_OPERATION_TIMEOUT_MS,
  computeBackoffDelayMs,
  isRateLimitOrServerError,
  withTimeout,
} from './http';
import { type SyncTrigger } from './types';

export interface SyncNowOptions {
  interactive?: boolean;
  trigger?: SyncTrigger;
}

export interface ForceSyncOptions {
  interactive?: boolean;
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function rebindOrphanedWindowsAfterSync(): Promise<void> {
  try {
    const [liveKeys, winSpaces] = await Promise.all([
      db.spaces.toCollection().primaryKeys(),
      getAllWindowSpaces(),
    ]);
    const liveSpaceIds = new Set(liveKeys.map(String));
    for (const [winId, boundSpaceId] of winSpaces.entries()) {
      if (boundSpaceId && boundSpaceId !== UNSAVED_SPACE_ID && !liveSpaceIds.has(boundSpaceId)) {
        await ensureWindowUnsavedSpace(winId, true);
      }
    }
  } catch (err) {
    console.warn('[SpaceTabs] Failed to rebind orphaned window spaces after sync:', err);
  }
}

async function recordSyncSuccess(fields: {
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

async function recordSyncFailure(err: unknown, interactive: boolean): Promise<string> {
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

  await setSyncStatus('error', errorMsg, { authExpired: false });
  return errorMsg;
}

/**
 * Quota-aware Bi-directional Sync:
 * - Fast-paths idle ticks via a single 5-unit metadata check (0 downloads, 0 uploads, 0 revisions).
 * - Fast-paths local-only edits via direct PATCH upload (55 units total, 0 downloads, 0 DB merges).
 * - Pulls & merges only when `remote.md5Checksum` changed, skipping upload when merged state matches remote.
 */
export async function syncNow(options: SyncNowOptions = {}): Promise<{
  success: boolean;
  message: string;
  action?: 'unchanged' | 'uploaded' | 'pulled';
  stats?: { spaces: number; tabs: number; notes: number; tasks: number; resources: number };
}> {
  const interactive = Boolean(options.interactive);

  return withSyncLock(async () => {
    const profile = await getGoogleProfile();
    if (!profile) return { success: false, message: 'Google account is not connected.' };

    if (!interactive && isBrowserOffline()) {
      await updateSyncMeta({ syncState: 'offline', syncStartedAt: undefined });
      return { success: false, message: 'Browser is offline — sync paused until reconnected.' };
    }

    const meta = await getSyncMeta();
    if (!interactive && meta.nextAttemptAt && Date.now() < meta.nextAttemptAt) {
      return { success: false, message: 'Sync deferred due to Google Drive rate-limit backoff.' };
    }

    await setSyncStatus('syncing');

    try {
      const outcome = await withTimeout(
        (async () => {
          const localData = await buildLocalExport();
          const localHash = await computeExportHash(localData);

          return runWithAuthRetry(async (token) => {
            let folderId = meta.folderId;
            let folderUrl = meta.folderUrl;
            let remoteFile = meta.fileId ? await getFileMeta(token, meta.fileId) : null;

            if (!remoteFile) {
              const folder = await ensureDriveFolder(token, meta.folderId, meta.folderUrl);
              folderId = folder.folderId;
              folderUrl = folder.folderUrl;
              remoteFile = await findDataFile(token, folderId);
            }

            const now = Date.now();

            // Case D: No remote data.json yet (or previous file was deleted/trashed)
            if (!remoteFile) {
              if (!folderId) {
                const folder = await ensureDriveFolder(token);
                folderId = folder.folderId;
                folderUrl = folder.folderUrl;
              }
              const uploadRes = await uploadDataToDrive(token, folderId, null, localData);
              await recordSyncSuccess({
                lastSyncTime: now,
                lastCheckedAt: now,
                folderId,
                folderUrl,
                fileId: uploadRes.fileId,
                remoteMd5: uploadRes.md5Checksum,
                lastUploadedHash: localHash,
              });
              return { payload: localData, action: 'uploaded' as const };
            }

            const hasBaseline = Boolean(meta.remoteMd5 && meta.lastUploadedHash);
            const remoteUnchanged = Boolean(
              hasBaseline && remoteFile.md5Checksum && remoteFile.md5Checksum === meta.remoteMd5
            );
            const localUnchanged = Boolean(hasBaseline && localHash === meta.lastUploadedHash);

            // Case A: Neither remote nor local syncable content changed (5 units, 0 revisions)
            if (remoteUnchanged && localUnchanged) {
              await recordSyncSuccess({
                lastSyncTime: meta.lastSyncTime ?? now,
                lastCheckedAt: now,
                folderId,
                folderUrl,
                fileId: remoteFile.fileId,
                remoteMd5: remoteFile.md5Checksum,
                lastUploadedHash: localHash,
              });
              return { payload: localData, action: 'unchanged' as const };
            }

            // Case B: Remote unchanged on Drive, only local content changed (55 units, 0 downloads)
            if (remoteUnchanged && !localUnchanged) {
              const uploadRes = await uploadDataToDrive(
                token,
                folderId || '',
                remoteFile.fileId,
                localData
              );
              await recordSyncSuccess({
                lastSyncTime: now,
                lastCheckedAt: now,
                folderId,
                folderUrl,
                fileId: uploadRes.fileId,
                remoteMd5: uploadRes.md5Checksum ?? remoteFile.md5Checksum,
                lastUploadedHash: localHash,
              });
              return { payload: localData, action: 'uploaded' as const };
            }

            // Case C: Remote md5Checksum changed on another device (or initial baseline establishment)
            const remoteData = await downloadRemoteData(token, remoteFile.fileId);
            const remoteHash = await computeExportHash(remoteData);
            const mergedPayload = await mergeRemoteAndLocal(remoteData, localData);
            await rebindOrphanedWindowsAfterSync();
            const mergedHash = await computeExportHash(mergedPayload);

            // Subcase C1: Pure remote pull (0 uploads, 0 revisions)
            if (mergedHash === remoteHash) {
              await recordSyncSuccess({
                lastSyncTime: now,
                lastCheckedAt: now,
                folderId,
                folderUrl,
                fileId: remoteFile.fileId,
                remoteMd5: remoteFile.md5Checksum,
                lastUploadedHash: mergedHash,
              });
              return { payload: mergedPayload, action: 'pulled' as const };
            }

            // Subcase C2: Merged local + remote changes -> upload merged result
            const uploadRes = await uploadDataToDrive(
              token,
              folderId || '',
              remoteFile.fileId,
              mergedPayload
            );
            await recordSyncSuccess({
              lastSyncTime: now,
              lastCheckedAt: now,
              folderId,
              folderUrl,
              fileId: uploadRes.fileId,
              remoteMd5: uploadRes.md5Checksum ?? remoteFile.md5Checksum,
              lastUploadedHash: mergedHash,
            });
            return { payload: mergedPayload, action: 'uploaded' as const };
          }, interactive);
        })(),
        SYNC_OPERATION_TIMEOUT_MS,
        'Google Drive sync'
      );

      await clearSoonSyncAlarm();

      return {
        success: true,
        action: outcome.action,
        message: 'Synced successfully with Google Drive!',
        stats: {
          spaces: outcome.payload.spaces.length,
          tabs: outcome.payload.tabs.length,
          notes: outcome.payload.notes.length,
          tasks: outcome.payload.tasks.length,
          resources: outcome.payload.resourceItems.length,
        },
      };
    } catch (err: unknown) {
      const errorMsg = await recordSyncFailure(err, interactive);
      return { success: false, message: errorMsg };
    }
  });
}

/**
 * Force Push: Overwrites Google Drive data with current local workspace state.
 */
export async function forcePushToDrive(
  options: ForceSyncOptions = {}
): Promise<{ success: boolean; message: string }> {
  const interactive = Boolean(options.interactive);

  return withSyncLock(async () => {
    const profile = await getGoogleProfile();
    if (!profile) return { success: false, message: 'Google account is not connected.' };

    await setSyncStatus('syncing');

    try {
      await withTimeout(
        (async () => {
          const meta = await getSyncMeta();
          const localData = await buildLocalExport();
          const localHash = await computeExportHash(localData);

          await runWithAuthRetry(async (token) => {
            let folderId = meta.folderId;
            let folderUrl = meta.folderUrl;
            let existingFile = meta.fileId ? await getFileMeta(token, meta.fileId) : null;

            if (!existingFile || !folderId) {
              const folder = await ensureDriveFolder(token, meta.folderId, meta.folderUrl);
              folderId = folder.folderId;
              folderUrl = folder.folderUrl;
              if (!existingFile) existingFile = await findDataFile(token, folderId);
            }

            const uploadRes = await uploadDataToDrive(
              token,
              folderId,
              existingFile?.fileId || null,
              localData
            );

            const now = Date.now();
            await recordSyncSuccess({
              lastSyncTime: now,
              lastCheckedAt: now,
              folderId,
              folderUrl,
              fileId: uploadRes.fileId,
              remoteMd5: uploadRes.md5Checksum ?? existingFile?.md5Checksum,
              lastUploadedHash: localHash,
            });
          }, interactive);
        })(),
        SYNC_OPERATION_TIMEOUT_MS,
        'Google Drive push'
      );

      await clearSoonSyncAlarm();
      return { success: true, message: 'Workspace data uploaded to Google Drive!' };
    } catch (err: unknown) {
      const msg = await recordSyncFailure(err, interactive);
      return { success: false, message: msg };
    }
  });
}

/**
 * Force Pull: Overwrites local saved workspaces with Google Drive backup while preserving
 * all local-only Unsaved sessions and their tabs, notes, tasks, and resources.
 */
export async function forcePullFromDrive(
  options: ForceSyncOptions = {}
): Promise<{ success: boolean; message: string }> {
  const interactive = Boolean(options.interactive);

  return withSyncLock(async () => {
    const profile = await getGoogleProfile();
    if (!profile) return { success: false, message: 'Google account is not connected.' };

    await setSyncStatus('syncing');

    try {
      const restoredCount = await withTimeout(
        runWithAuthRetry(async (token) => {
          const meta = await getSyncMeta();
          let folderId = meta.folderId;
          let folderUrl = meta.folderUrl;
          let targetFile = meta.fileId ? await getFileMeta(token, meta.fileId) : null;

          if (!targetFile) {
            const folder = await ensureDriveFolder(token, meta.folderId, meta.folderUrl);
            folderId = folder.folderId;
            folderUrl = folder.folderUrl;
            targetFile = await findDataFile(token, folderId);
          }
          if (!targetFile) throw new Error('No backup file found in your Google Drive folder.');

          const remoteData: DriveDataExport = await downloadRemoteData(token, targetFile.fileId);
          if (!remoteData || !Array.isArray(remoteData.spaces)) {
            throw new Error('Remote backup file is empty or invalid.');
          }

          const remoteSavedSpaces = remoteData.spaces.filter((s) => !s.isUnsaved);
          const remoteSavedSpaceIds = new Set(remoteSavedSpaces.map((s) => s.id));

          await db.transaction(
            'rw',
            [
              db.spaces,
              db.tabs,
              db.tabGroups,
              db.resourceSections,
              db.resourceItems,
              db.notes,
              db.tasks,
            ],
            async () => {
              const currentSpaces = await db.spaces.toArray();
              const localOnlySpaceIds = new Set<string>([
                UNSAVED_SPACE_ID,
                ...currentSpaces.filter((s) => !!s.isUnsaved).map((s) => s.id),
              ]);
              const isLocalOnlySpace = (spaceId: string) => localOnlySpaceIds.has(spaceId);

              const currentTabs = await db.tabs.toArray();
              const localTabBindings = new Map<
                string,
                { chromeTabId?: number; windowId?: number }
              >();
              for (const ct of currentTabs) {
                if (ct.chromeTabId !== undefined || ct.windowId !== undefined) {
                  localTabBindings.set(ct.id, {
                    chromeTabId: ct.chromeTabId,
                    windowId: ct.windowId,
                  });
                }
              }

              const savedSpaceIdsToDelete = currentSpaces
                .filter((s) => !s.isUnsaved)
                .map((s) => s.id);
              if (savedSpaceIdsToDelete.length > 0) await db.spaces.bulkDelete(savedSpaceIdsToDelete);

              const savedTabIdsToDelete = currentTabs
                .filter((t) => !isLocalOnlySpace(t.spaceId))
                .map((t) => t.id);
              if (savedTabIdsToDelete.length > 0) await db.tabs.bulkDelete(savedTabIdsToDelete);

              const currentGroups = await db.tabGroups.toArray();
              const savedGroupIdsToDelete = currentGroups
                .filter((g) => !isLocalOnlySpace(g.spaceId))
                .map((g) => g.id);
              if (savedGroupIdsToDelete.length > 0) {
                await db.tabGroups.bulkDelete(savedGroupIdsToDelete);
              }

              const incomingRemoteTabIds = new Set((remoteData?.tabs || []).map((t) => t.id));
              const survivingUnsavedTabs = currentTabs.filter(
                (t) => isLocalOnlySpace(t.spaceId) && incomingRemoteTabIds.has(t.id)
              );
              for (const ut of survivingUnsavedTabs) {
                await db.tabs.delete(ut.id);
                await db.tabs.add({ ...ut, id: crypto.randomUUID() });
              }

              const currentSections = await db.resourceSections.toArray();
              const localOnlySectionIds = new Set(
                currentSections.filter((s) => isLocalOnlySpace(s.spaceId)).map((s) => s.id)
              );
              const savedSectionIdsToDelete = currentSections
                .filter((s) => !isLocalOnlySpace(s.spaceId))
                .map((s) => s.id);
              if (savedSectionIdsToDelete.length > 0) {
                await db.resourceSections.bulkDelete(savedSectionIdsToDelete);
              }

              const currentItems = await db.resourceItems.toArray();
              const savedItemIdsToDelete = currentItems
                .filter((i) => !localOnlySectionIds.has(i.sectionId))
                .map((i) => i.id);
              if (savedItemIdsToDelete.length > 0) {
                await db.resourceItems.bulkDelete(savedItemIdsToDelete);
              }

              const currentNotes = await db.notes.toArray();
              const savedNoteIdsToDelete = currentNotes
                .filter((n) => !isLocalOnlySpace(n.spaceId))
                .map((n) => n.id);
              if (savedNoteIdsToDelete.length > 0) await db.notes.bulkDelete(savedNoteIdsToDelete);

              const currentTasks = await db.tasks.toArray();
              const savedTaskIdsToDelete = currentTasks
                .filter((t) => !isLocalOnlySpace(t.spaceId))
                .map((t) => t.id);
              if (savedTaskIdsToDelete.length > 0) await db.tasks.bulkDelete(savedTaskIdsToDelete);

              if (remoteSavedSpaces.length > 0) await db.spaces.bulkPut(remoteSavedSpaces);

              const validRemoteGroups = (remoteData?.tabGroups || []).filter(
                (g) => !localOnlySpaceIds.has(g.spaceId) && remoteSavedSpaceIds.has(g.spaceId)
              );
              const validRemoteGroupIds = new Set(validRemoteGroups.map((g) => g.id));
              if (validRemoteGroups.length > 0) await db.tabGroups.bulkPut(validRemoteGroups);

              if (remoteData?.tabs?.length) {
                const savedTabs = remoteData.tabs
                  .filter(
                    (t) =>
                      t.spaceId !== UNSAVED_SPACE_ID &&
                      !localOnlySpaceIds.has(t.spaceId) &&
                      remoteSavedSpaceIds.has(t.spaceId)
                  )
                  .map((t) => {
                    const clean = stripRuntimeTabFields(t);
                    const sanitized =
                      clean.groupId && !validRemoteGroupIds.has(clean.groupId)
                        ? { ...clean, groupId: undefined }
                        : clean;
                    const binding = localTabBindings.get(sanitized.id);
                    return binding ? { ...sanitized, ...binding } : sanitized;
                  });
                if (savedTabs.length > 0) await db.tabs.bulkPut(savedTabs);
              }

              const validRemoteSections = (remoteData?.resourceSections || []).filter(
                (s) => !localOnlySpaceIds.has(s.spaceId) && remoteSavedSpaceIds.has(s.spaceId)
              );
              const validRemoteSectionIds = new Set(validRemoteSections.map((s) => s.id));
              if (validRemoteSections.length > 0) {
                await db.resourceSections.bulkPut(validRemoteSections);
              }

              if (remoteData?.resourceItems?.length) {
                const validRemoteItems = remoteData.resourceItems.filter((i) =>
                  validRemoteSectionIds.has(i.sectionId)
                );
                if (validRemoteItems.length > 0) {
                  await db.resourceItems.bulkPut(validRemoteItems);
                }
              }

              if (remoteData?.notes?.length) {
                const validRemoteNotes = remoteData.notes.filter(
                  (n) => !localOnlySpaceIds.has(n.spaceId) && remoteSavedSpaceIds.has(n.spaceId)
                );
                if (validRemoteNotes.length > 0) await db.notes.bulkPut(validRemoteNotes);
              }

              if (remoteData?.tasks?.length) {
                const validRemoteTasks = remoteData.tasks.filter(
                  (t) => !localOnlySpaceIds.has(t.spaceId) && remoteSavedSpaceIds.has(t.spaceId)
                );
                if (validRemoteTasks.length > 0) await db.tasks.bulkPut(validRemoteTasks);
              }
            }
          );

          const remoteTombstones = Array.isArray(remoteData.deletedIds)
            ? remoteData.deletedIds
            : [];
          await setTombstones(remoteTombstones);
          await rebindOrphanedWindowsAfterSync();

          const postPullHash = await computeExportHash(await buildLocalExport());
          const now = Date.now();
          await recordSyncSuccess({
            lastSyncTime: now,
            lastCheckedAt: now,
            folderId,
            folderUrl,
            fileId: targetFile.fileId,
            remoteMd5: targetFile.md5Checksum,
            lastUploadedHash: postPullHash,
          });
          return remoteSavedSpaces.length;
        }, interactive),
        SYNC_OPERATION_TIMEOUT_MS,
        'Google Drive pull'
      );

      await clearSoonSyncAlarm();
      return {
        success: true,
        message: `Restored ${restoredCount} spaces from Google Drive!`,
      };
    } catch (err: unknown) {
      const msg = await recordSyncFailure(err, interactive);
      return { success: false, message: msg };
    }
  });
}

/**
 * Best-effort dirty-only flush when the last normal browser window closes.
 * Performs 0 Drive API calls if local Saved Spaces already match `lastUploadedHash`.
 */
export async function flushUnsyncedOnClose(): Promise<void> {
  if (isBrowserOffline()) return;
  try {
    const [settings, profile, meta] = await Promise.all([
      getCloudSyncSettings(),
      getGoogleProfile(),
      getSyncMeta(),
    ]);
    if (!(settings.enabled && settings.autoSync && profile)) return;
    if (meta.nextAttemptAt && Date.now() < meta.nextAttemptAt) return;

    const localHash = await computeExportHash(await buildLocalExport());
    if (meta.lastUploadedHash && localHash === meta.lastUploadedHash) {
      return;
    }
    await syncNow({ interactive: false, trigger: 'close' });
  } catch (err) {
    console.warn('[SpaceTabs] Close-time sync flush skipped or interrupted:', err);
  }
}
