# Google Drive Sync — Forensic Audit & Implementation Plan

## Audit Summary & Root Cause Analysis

SpaceTabs' Google Drive Sync was audited end-to-end across `src/services/driveSync/*`, `src/entrypoints/background.ts`, IndexedDB (`src/db/*`), and all workspace mutation paths (Spaces, Tabs, Tab Groups, Notes, Tasks, Resources, and Settings).

### Direct Diagnosis of the `11:12 PM → 11:29 PM` Sync Stall

**Does SpaceTabs only sync when idle for 5m / 15m?**
**No.** SpaceTabs has **no idle detector** for Drive Sync, **and** it currently has **zero event-driven sync on user edits**. Saving spaces, dragging/moving tabs, and adding/deleting spaces only write to local IndexedDB (`Dexie`) without scheduling a sync. Automatic sync relies solely on a periodic Chrome alarm (`spacetabs-drive-sync-alarm`), which failed to update `Last synced` between `11:12 PM` and `11:29 PM` due to a combination of **4 bugs** confirmed in the codebase (especially impactful on **Brave** and other non-Chrome browsers):

```mermaid
sequenceDiagram
    participant User as "User (Brave Browser)"
    participant UI as "Dashboard Tab (status.ts #1)"
    participant IDB as "Local Dexie DB"
    participant SW as "Background Worker (status.ts #2)"
    participant OAuth as "Google OAuth2 (/o/oauth2/v2/auth)"

    Note over SW,OAuth: 11:12 PM — Cached 1h WebAuthFlow token is still valid -> Sync succeeds
    User->>IDB: 11:13–11:29 PM — Saves spaces, drags tabs, adds/deletes spaces
    Note over IDB,SW: Bug #1: Zero dirty-tracking or debounced sync on DB mutations
    Note over SW: ~11:13 PM — 1h cached OAuth token expires in chrome.storage.local
    SW->>OAuth: 11:17, 11:22, 11:27 PM — Alarm fires syncNow() -> launchWebAuthFlow(interactive: false)
    OAuth-->>SW: Bug #2: Missing prompt=none & login_hint -> HTML page served -> WebAuthFlow aborts!
    SW->>SW: setSyncStatus('error') updates ONLY Service Worker RAM
    UI->>User: Bug #3: Dashboard RAM still has currentStatus='idle' -> Renders green "Drive Synced"!
```

### Complete Audit Findings Matrix

| # | Severity | Component | Finding & Impact |
|---|---|---|---|
| **1** | **Critical** | [background.ts](file:///d:/tab-manager/src/entrypoints/background.ts#L39-L52), [schema.ts](file:///d:/tab-manager/src/db/schema.ts#L105-L112) | **Zero Event-Driven / Dirty Sync on Edits:** `SyncState.needsSync` in `schema.ts` is completely unused. Saving spaces, dragging/moving tabs, deleting/adding spaces, or editing notes/tasks/resources never triggers a debounced sync. If the user closes the browser before the next periodic alarm tick, local changes are stranded unsynced. |
| **2** | **Critical** | [auth.ts](file:///d:/tab-manager/src/services/driveSync/auth.ts#L178-L219), [sync.ts](file:///d:/tab-manager/src/services/driveSync/sync.ts#L62) | **Silent OAuth Token Expiry Breaks Background & Manual Sync on Brave/Edge/Vivaldi/Arc:** Non-Chrome browsers use `launchWebAuthFlow` (`response_type=token`), which expires after ~55–59 minutes with no refresh token. When background `syncNow()` runs (`interactive = false`), `launchCustomOAuthFlow` omits `prompt=none` and `login_hint=<email>`, causing Google to serve an HTML account chooser and `launchWebAuthFlow` to immediately abort on every 5m tick. Furthermore, `syncNow()`, `forcePushToDrive()`, and `forcePullFromDrive()` all hardcode `interactive = false`, so even clicking **Sync Now** manually cannot open an interactive re-auth prompt! Additionally, Official Chrome's `chrome.identity.getAuthToken` has an aggressive `1500ms` timeout ([auth.ts](file:///d:/tab-manager/src/services/driveSync/auth.ts#L136)) that prematurely falls back to an unconsented `WEB_OAUTH_CLIENT_ID` on slow networks. |
| **3** | **Critical** | [status.ts](file:///d:/tab-manager/src/services/driveSync/status.ts#L15-L58), [SidebarBrandHeader.tsx](file:///d:/tab-manager/src/components/sidebar/SidebarBrandHeader.tsx#L30-L58) | **Split-Brain `SyncStatus` Shows False Green "Drive Synced" Badge:** `currentStatus` is a module-level variable isolated per JS context (Service Worker vs. Dashboard tabs). When background sync fails in the Service Worker, `getDriveSyncInfo()` in the Dashboard still evaluates `status: profile ? currentStatus : 'idle'` (`'idle'`), ignoring `meta.lastError`. `SidebarBrandHeader` renders green **`● Drive Synced`** for `'idle'`, masking background sync failures and `autoSync: false` states. `forcePushToDrive` and `forcePullFromDrive` also fail to write errors to `syncMeta`. |
| **4** | **High** | [alarm.ts](file:///d:/tab-manager/src/services/driveSync/alarm.ts#L5-L20), [background.ts](file:///d:/tab-manager/src/entrypoints/background.ts#L245-L250) | **Alarm Lifecycle Bugs (`5m` Silently Reset to `15m`):** `setupDriveSyncAlarm(intervalMinutes = 15)` ignores `settings.syncIntervalMinutes` when called without arguments in `chrome.runtime.onInstalled` ([background.ts](file:///d:/tab-manager/src/entrypoints/background.ts#L248)), resetting a user's `5m` alarm to `15m` while the Settings UI still highlights `5m`. Additionally, `chrome.alarms.create` is not awaited, unconditionally clears healthy alarms, and is never verified on MV3 Service Worker wakeup. |
| **5** | **High** | [sync.ts](file:///d:/tab-manager/src/services/driveSync/sync.ts#L33-L61), [driveApi.ts](file:///d:/tab-manager/src/services/driveSync/driveApi.ts#L64-L132) | **Unconditional Full Download, 7-Table DB Rewrite & `PATCH` Upload Every 5m:** Every alarm tick runs 4 sequential Drive HTTP requests and re-uploads `data.json` even when 0 local or remote changes occurred. At a 5m interval, 8.3 hours of idle browser uptime creates 100 identical Drive file revisions, wiping out Google Drive's 100-version backup history. |
| **6** | **Medium** | [tabSync.ts](file:///d:/tab-manager/src/services/tabManager/tabSync.ts#L308-L316), [tabOperations.ts](file:///d:/tab-manager/src/services/tabManager/tabOperations.ts#L93-L97), [tabBulkActions.ts](file:///d:/tab-manager/src/services/tabManager/tabBulkActions.ts#L215), [suspension.ts](file:///d:/tab-manager/src/services/suspension.ts#L157) | **Runtime Tab Field Churn Corrupts Conflict Resolution (`updatedAt`):** Switching tabs (`chrome.tabs.onActivated`), opening/stashing tabs, or Memory Saver discarding tabs rewrites Saved Space tabs in Dexie with `updatedAt: Date.now()` even when zero syncable fields changed. On multi-device sync, mere tab switching on Device B stamps newer `updatedAt` values that overwrite real edits (`groupId`, `order`, `title`, `url`) from Device A. |
| **7** | **Medium** | [NotesView.tsx](file:///d:/tab-manager/src/components/canvas/NotesView.tsx#L102-L133), [useNoteEditor.ts](file:///d:/tab-manager/src/components/canvas/notes/useNoteEditor.ts#L300), [TasksView.tsx](file:///d:/tab-manager/src/components/canvas/TasksView.tsx#L165), [useResourceActions.ts](file:///d:/tab-manager/src/components/canvas/resources/useResourceActions.ts#L182), [spaceImport.ts](file:///d:/tab-manager/src/services/spaces/spaceImport.ts#L386), [tabSync.ts](file:///d:/tab-manager/src/services/tabManager/tabSync.ts#L246) | **Data Integrity Edge Cases:** (a) Reordering/sorting notes omits `updatedAt: Date.now()`, so note order never syncs across devices; (b) `recordTombstone` in Notes, Tasks, and Resources is not `await`ed before `db.*.delete()`, risking deleted items resurrecting if a sync runs mid-delete; (c) If a Space open in a local window is deleted remotely via Drive Sync, `tabSync.ts` keeps the deleted `spaceId` and writes orphaned tab rows; (d) Full backup imports retain stale `updatedAt` timestamps on non-tombstoned items, causing the next Drive sync to overwrite imported backups; (e) `status.ts` scans 6 full IndexedDB tables on every status event for `itemStats`, which is unused in the UI. |

---

## User Review Required

> [!IMPORTANT]
> **Hybrid Auto-Sync Model (Event-Driven + Periodic Polling):**
> Instead of waiting blindly for a 5m/15m alarm, SpaceTabs will now **both**:
> 1. **Auto-sync ~15 seconds after any Saved Space change** (saving a space, dragging/moving/closing/grouping tabs in a Saved Space, creating/renaming/reordering/archiving/deleting spaces, or editing notes/tasks/resources), with a **60-second max-wait ceiling** during continuous heavy editing so active sessions still sync at least once per minute. (Browsing in local-only `Unsaved` sessions will **never** trigger Drive sync.)
> 2. **Poll every `5m / 15m / 30m / 60m` in the background** using a single lightweight metadata check (`modifiedTime`) to pull remote updates from other computers without uploading duplicate Drive revisions when idle.

> [!WARNING]
> **Silent OAuth Renewal in Brave / Privacy Browsers:**
> Adding `prompt=none&login_hint=<email>` enables silent background token renewal in Brave/Edge/Vivaldi/Arc as long as you remain signed into Google in that browser profile and allow Google auth cookies. If your browser Google session ever expires or blocks silent renewal, SpaceTabs will **no longer show a false green "Drive Synced" badge** — it will immediately display **`Reconnect Drive` / `Sync Error`** in the sidebar, and clicking **Sync Now** will interactively refresh your token in one click without needing to Sign Out first.

---

## Open Questions

> [!NOTE]
> Please confirm if the defaults below look good before we implement:
> 1. **Mutation Auto-Sync Timing:** Is a **15-second debounce** (with a **60-second max-wait** during continuous edits) ideal for workspace changes, or would you prefer faster (e.g., `10s`) or slower (`30s`)?
> 2. **`Last synced` Display on Idle Periodic Checks:** When the 5-minute background poll checks Google Drive and confirms zero local or remote changes occurred, should `Last synced` update to that verification timestamp (e.g., `11:17 PM`), so you always know background sync is alive and up to date? (Recommended: **Yes**.)

---

## Proposed Changes

### 1. Drive Sync Core (`types`, `storage`, `status`, `dirtyTracker`, `alarm`)

Persist cross-context sync state & dirty watermarks in `chrome.storage.local`, add automatic Dexie mutation tracking for Saved Spaces, and make alarm scheduling idempotent and MV3-resilient.

#### [MODIFY] [types.ts](file:///d:/tab-manager/src/services/driveSync/types.ts)
- Add `SyncMeta` interface with cross-context fields: `syncState?: SyncStatus`, `syncStartedAt?: number`, `lastLocalMutationAt?: number`, `lastSyncedMutationAt?: number`, `remoteModifiedTime?: string`, `authExpired?: boolean`.
- Add `hasPendingChanges?: boolean` and `authExpired?: boolean` to `DriveSyncInfo`, and remove the unused `itemStats` field.
- Export `DRIVE_SYNC_DIRTY_ALARM = 'spacetabs-drive-sync-dirty'`.

#### [MODIFY] [storage.ts](file:///d:/tab-manager/src/services/driveSync/storage.ts)
- Serialize `updateSyncMeta` writes through an in-memory promise queue (matching `tombstoneWriteQueue`) so concurrent status/meta updates across rapid operations never race on read-modify-write in `chrome.storage.local`.
- Add `markLocalSyncDirty()` helper that stamps `lastLocalMutationAt: Date.now()` in `STORAGE_KEY_META`, and invoke it automatically at the end of `recordTombstones()`.

#### [MODIFY] [status.ts](file:///d:/tab-manager/src/services/driveSync/status.ts)
- Derive `status` in `getDriveSyncInfo()` directly from persisted `SyncMeta` across all extension contexts:
  - `'syncing'` if `meta.syncState === 'syncing'` and `Date.now() - (meta.syncStartedAt || 0) < 120_000` (auto-recovering if a worker was ever killed mid-sync).
  - `'error'` if `Boolean(meta.lastError)`.
  - `'synced'` if `Boolean(meta.lastSyncTime)`.
  - `'idle'` otherwise.
- Compute `hasPendingChanges = Boolean(meta.lastLocalMutationAt && meta.lastLocalMutationAt > (meta.lastSyncedMutationAt || 0))`.
- Update `setSyncStatus` / `resetSyncStatus` to persist `syncState`, `syncStartedAt`, and `lastError` via `updateSyncMeta`.
- Remove the unused 6-table IndexedDB `itemStats` scan.

#### [NEW] [dirtyTracker.ts](file:///d:/tab-manager/src/services/driveSync/dirtyTracker.ts)
- Export `runWithRemoteSyncApply<T>(fn: () => Promise<T>): Promise<T>` using a scoped depth counter so DB writes performed by `mergeRemoteAndLocal` and `forcePullFromDrive` do not mark local state dirty.
- Export `installDriveSyncDirtyMiddleware(db: TabManagerDB)` using Dexie's `db.use({ stack: 'dbcore', name: 'DriveSyncDirtyTracker', ... })`:
  - Inspects `mutate` operations (`add`, `put`, `delete`, `deleteRange`) on `spaces`, `tabs`, `tabGroups`, `resourceSections`, `resourceItems`, `notes`, and `tasks`.
  - Ignores mutations while `isApplyingRemoteSync()` is active.
  - Ignores records belonging to local-only `Unsaved` spaces (`isUnsaved === true` or `UNSAVED_SPACE_ID`), while catching `Unsaved → Saved` quick-save transitions (`spaces.put` with `!isUnsaved`).
  - Ignores runtime-only `tabs` updates where `updatedAt` did not advance.
  - Calls `markLocalSyncDirty()` (coalesced microtask/500ms batch) whenever any Saved Space entity mutates.

#### [MODIFY] [alarm.ts](file:///d:/tab-manager/src/services/driveSync/alarm.ts)
- Change signature to `setupDriveSyncAlarm(intervalMinutes?: number)` and resolve `const targetMinutes = Math.max(5, intervalMinutes ?? settings.syncIntervalMinutes ?? 15)`.
- `await chrome.alarms.create(DRIVE_SYNC_ALARM, { periodInMinutes: targetMinutes, delayInMinutes: targetMinutes })`.
- Add idempotent `ensureDriveSyncAlarm()` that checks `await chrome.alarms.get(DRIVE_SYNC_ALARM)` and only creates/replaces the alarm if missing or if `existing.periodInMinutes !== targetMinutes` (or clears it if `!(settings.enabled && settings.autoSync && profile)`).
- Export `initDriveSyncScheduler(onTriggerSync: () => Promise<void>)` for `background.ts`:
  - Listens to `chrome.alarms.onAlarm` for both `DRIVE_SYNC_ALARM` (periodic poll) and `DRIVE_SYNC_DIRTY_ALARM` (MV3 worker termination fallback).
  - Listens to `chrome.storage.onChanged` on `STORAGE_KEY_META`: when `lastLocalMutationAt > (lastSyncedMutationAt || 0)` and auto-sync is enabled, schedules a **15s debounced sync** with a **60s `maxWait` ceiling**, backed by a `0.5`-minute `DRIVE_SYNC_DIRTY_ALARM` safety net.

#### [MODIFY] [driveSync.ts](file:///d:/tab-manager/src/services/driveSync.ts)
- Re-export `./driveSync/dirtyTracker`.

---

### 2. OAuth Silent Renewal, Incremental Drive API & Sync Engine

Fix non-interactive OAuth renewal on Brave/Edge/Vivaldi/Arc, allow interactive token recovery on manual sync actions, and eliminate redundant Drive downloads/uploads when nothing changed.

#### [MODIFY] [auth.ts](file:///d:/tab-manager/src/services/driveSync/auth.ts)
- In `getAuthToken(interactive = true)`:
  - When `interactive === true`, attempt silent token retrieval (`interactive = false`) first before falling back to an interactive popup so valid sessions renew seamlessly without flashing a window.
  - Increase Official Google Chrome `chrome.identity.getAuthToken` timeout from `1500ms` to `10_000ms` for non-interactive calls and `60_000ms` for interactive calls; only fall back to `WEB_OAUTH_CLIENT_ID` if `getAuthToken` fails with an unsupported/client configuration error rather than a slow network refresh.
- In `launchCustomOAuthFlow(clientId, interactive)`:
  - When `!interactive`, look up `profile = await getGoogleProfile()` and append `&prompt=none` plus `&login_hint=${encodeURIComponent(profile.email)}` (when a valid email is present) to the Google OAuth URL so Google immediately 302-redirects with a fresh 1-hour access token instead of rendering an HTML chooser page.
  - Parse OAuth `#error=...` parameters in redirect responses and normalize silent-renewal failures into a clear, actionable message (`"Google session expired — click Sync Now to reconnect"`), setting `authExpired: true` in `SyncMeta`.
- In `signInWithGoogle`: `await syncNow({ interactive: false, forceFull: true })` (or let `syncNow` manage `syncing → synced/error` status instead of prematurely setting `'synced'` before `syncNow` starts).

#### [MODIFY] [driveApi.ts](file:///d:/tab-manager/src/services/driveSync/driveApi.ts)
- Add `getDataFileMeta(token: string, fileId: string): Promise<{ fileId: string; modifiedTime?: string } | null>` (`GET /drive/v3/files/${fileId}?fields=id,name,modifiedTime,trashed`) returning `null` on `404` or `trashed === true`.
- Add `ensureDriveFolderByIdOrName(token: string, cachedFolderId?: string, cachedFolderUrl?: string)` to verify cached `folderId` before searching/creating folders.
- Append `&fields=id,modifiedTime` to both `PATCH` and multipart `POST` endpoints in `uploadDataToDrive` and return `{ fileId: string; modifiedTime?: string }`.

#### [MODIFY] [sync.ts](file:///d:/tab-manager/src/services/driveSync/sync.ts)
- Update `syncNow(options?: { interactive?: boolean; forceFull?: boolean })`:
  - Snapshot `meta` at start (`mutationWatermark = meta.lastLocalMutationAt || 0`, `localDirty = mutationWatermark > (meta.lastSyncedMutationAt || 0) || !meta.lastSyncTime`).
  - Resolve remote file metadata via cached `meta.fileId` (`getDataFileMeta`), falling back to `ensureDriveFolderByIdOrName` + `findDataFile`.
  - **Fast-path idle check**: If `!options?.forceFull && !localDirty && existingFile && meta.remoteModifiedTime && existingFile.modifiedTime === meta.remoteModifiedTime`, update `lastSyncTime: Date.now(), lastError: null, authExpired: false, syncState: 'synced'` and return without downloading `data.json`, rewriting Dexie, or creating a duplicate Drive file revision.
  - **Merge & conditional upload**: Wrap `mergeRemoteAndLocal` in `runWithRemoteSyncApply`. Skip `uploadDataToDrive` if `remoteData` already exists, `!localDirty`, and merged entity payloads match `remoteData` (preventing no-op `PATCH` revisions on pure remote pulls).
  - Record `remoteModifiedTime` from `uploadRes.modifiedTime || existingFile?.modifiedTime` and advance `lastSyncedMutationAt: Math.max(meta.lastSyncedMutationAt || 0, mutationWatermark)`.
  - Clean up any local browser window bindings pointing to spaces deleted during remote merge/pull so open tabs fall back cleanly to Unsaved sessions.
- Update `forcePushToDrive(options?: { interactive?: boolean })` and `forcePullFromDrive(options?: { interactive?: boolean })` to accept `interactive`, wrap `forcePullFromDrive`'s DB transaction in `runWithRemoteSyncApply`, record `remoteModifiedTime` / `lastSyncedMutationAt`, and persist `lastError` to `SyncMeta` on failure.

---

### 3. Database Wiring, Service Worker & Mutation Integrity Fixes

Wire the dirty-tracking middleware into Dexie, hook up the background scheduler, and fix all timestamp, tombstone, and window-binding edge cases.

#### [MODIFY] [index.ts](file:///d:/tab-manager/src/db/index.ts)
- Install `installDriveSyncDirtyMiddleware(db)` on the singleton `TabManagerDB` instance.

#### [MODIFY] [background.ts](file:///d:/tab-manager/src/entrypoints/background.ts)
- Replace manual `DRIVE_SYNC_ALARM` listener with `initDriveSyncScheduler()` so both periodic alarms and 15s debounced dirty-sync triggers are handled cleanly.
- Call `ensureDriveSyncAlarm()` on Service Worker top-level initialization and in `onInstalled` / `onStartup` (fixing the `onInstalled` 15m reset bug and ensuring alarms survive worker/extension reloads).

#### [MODIFY] [tabSync.ts](file:///d:/tab-manager/src/services/tabManager/tabSync.ts)
- If `targetSpaceId` is set on a window (`getWindowActiveSpaceId`) but `targetSpace` is `undefined` in `db.spaces` (e.g., deleted remotely via Drive Sync), clear the stale window space binding and reset `targetSpaceId = null` so live open tabs fall back to an Unsaved session rather than becoming orphaned rows.
- In both Saved-Space tab update paths (`L308-L316` and `L484-L492`), diff portable fields (`url`, `title`, `favIconUrl`, `order`) separately from runtime fields (`chromeTabId`, `windowId`): skip `db.tabs.update` completely when nothing changed, and only update `updatedAt: now` when a portable field changed. Keep net line count under the 600-line lint ceiling.

#### [MODIFY] [tabOperations.ts](file:///d:/tab-manager/src/services/tabManager/tabOperations.ts)
- Omit `updatedAt: Date.now()` on pure runtime `chromeTabId` / `windowId` binding updates in `locateOrOpenTab`, `openTabInNewWindow`, and `openSelectedTabsInNewWindow`.

#### [MODIFY] [tabBulkActions.ts](file:///d:/tab-manager/src/services/tabManager/tabBulkActions.ts)
- Omit `updatedAt` on runtime-only `chromeTabId` / `windowId` updates in `suspendAllTabsInCurrentWindow`, `closeTabsFromStripKeepInSpace`, and `openTabsInCurrentWindow`.

#### [MODIFY] [suspension.ts](file:///d:/tab-manager/src/services/suspension.ts)
- Omit `updatedAt: Date.now()` when updating `chromeTabId` after `chrome.tabs.discard()`.

#### [MODIFY] [NotesView.tsx](file:///d:/tab-manager/src/components/canvas/NotesView.tsx)
- Include `updatedAt: Date.now()` in `handleReorderNotes` and `handleSortNotes` so custom note ordering syncs across devices.

#### [MODIFY] [useNoteEditor.ts](file:///d:/tab-manager/src/components/canvas/notes/useNoteEditor.ts), [TasksView.tsx](file:///d:/tab-manager/src/components/canvas/TasksView.tsx), [useResourceActions.ts](file:///d:/tab-manager/src/components/canvas/resources/useResourceActions.ts)
- `await recordTombstone(...)` / `await recordTombstones(...)` before `db.*.delete(...)` so deletions can never race an outgoing sync snapshot.

#### [MODIFY] [spaceImport.ts](file:///d:/tab-manager/src/services/spaces/spaceImport.ts)
- Bump `updatedAt: Math.max(entity.updatedAt || 0, now)` on all imported entities during Full Workspace Backup imports so restored backups are not overwritten by older-content/newer-timestamp remote records on the next sync.

---

### 4. UI Status & Settings Feedback (`SidebarBrandHeader`, `CloudSyncTab`, `useSettingsController`)

Surface truthful real-time sync status across all windows and enable 1-click interactive recovery when OAuth expires.

#### [MODIFY] [useSettingsController.ts](file:///d:/tab-manager/src/components/settings/useSettingsController.ts)
- Pass `{ interactive: true, forceFull: true }` in `handleSyncNow()` and `{ interactive: true }` in `handleForcePush()` / `handleForcePull()` so manual sync buttons seamlessly re-authenticate expired OAuth tokens without requiring Sign Out.

#### [MODIFY] [SidebarBrandHeader.tsx](file:///d:/tab-manager/src/components/sidebar/SidebarBrandHeader.tsx)
- Reflect accurate cross-context states under the SpaceTabs brand header and avatar dot:
  - `status === 'syncing'` → Amber spinning `Syncing...`
  - `status === 'error'` → Rose `Reconnect Drive` (when `syncInfo.authExpired`) or `Sync Error`
  - `!syncInfo.settings.autoSync` → Slate/muted `Sync Paused`
  - `syncInfo.hasPendingChanges` → Blue/amber subtle `Changes Pending`
  - Otherwise → Emerald `Drive Synced`

#### [MODIFY] [CloudSyncTab.tsx](file:///d:/tab-manager/src/components/settings/tabs/CloudSyncTab.tsx)
- Clarify the `Background Auto-Sync` and `Sync Frequency` descriptions so users know workspace changes auto-sync shortly after edits (~15s) **and** background polling checks Google Drive on the selected interval (`5m / 15m / 30m / 60m`).
- Show a `Reconnect & Sync Now` CTA label on the primary sync button when `syncInfo.authExpired` is true, and show a subtle `Unsynced local changes pending...` indicator next to `Last synced` when `hasPendingChanges` is true.

---

## Verification Plan

### Automated Tests
1. **TypeScript Compilation & File-Size Gate** (enforces 0 type errors and `< 600` lines across all `src/**/*.{ts,tsx}` files):
   ```powershell
   npm run check
   ```
2. **Production Extension Bundle Build**:
   ```powershell
   npm run build
   ```
3. **Sync Logic Verification Script** (scratch test executed via Node to validate merge conflict rules, dirty-watermark concurrency when mutations arrive mid-sync, silent vs. interactive OAuth URL parameter construction with `prompt=none` & `login_hint`, and cross-context `getDriveSyncInfo` status derivation).

### Manual Verification
1. **Reload unpacked extension (`dist` / `.output/chrome-mv3`) in Brave**:
   - Open Settings → **Google Drive Sync** with `5m` selected.
   - Save an Unsaved space, drag a tab between Saved Spaces, or create/delete a Space.
   - Verify the sidebar header transitions `Changes Pending → Syncing... → Drive Synced` within ~15 seconds and `Last synced` updates automatically without clicking `Sync Now`.
2. **Verify `Unsaved` Isolation**:
   - Open/close/switch normal tabs in an `Unsaved` session and confirm `Last synced` / Drive uploads are **not** triggered by Unsaved tab activity.
3. **Verify Idle 5m Poll & Alarm Persistence**:
   - Leave SpaceTabs untouched for 5 minutes; confirm `Last synced` advances on schedule without creating a new file revision in Google Drive (`Manage versions` on `SpaceTabs_Data/data.json` remains clean when no edits occurred).
4. **Verify Expired Token Recovery in Brave**:
   - Simulate token expiry by clearing `spacetabs_google_token` in `chrome.storage.local` via DevTools; trigger a sync and verify silent `prompt=none&login_hint=...` renewal succeeds automatically (or, if logged out of Google in Brave, immediately displays `Reconnect Drive` in the sidebar and reconnects in 1 click via `Sync Now`).
