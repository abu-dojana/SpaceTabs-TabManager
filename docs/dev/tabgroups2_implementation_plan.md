# Hybrid 2-Way Chrome Tab Groups Synchronization — Implementation Plan

## Goal Description

Integrate Chromium's native `chrome.tabGroups` API with SpaceTabs's existing Dexie-backed in-canvas tab groups (`db.tabGroups` + `Tab.groupId`) using a **Hybrid 2-Way Sync** architecture:

- **Dexie (`db.tabGroups`) stays the persistent source of truth**, preserving dormant/stashed tabs (*Close from strip, keep in space*), empty groups, space switching, multi-window spaces, JSON/HTML export/import, and Google Drive sync with zero Dexie schema migration or backup-format changes.
- **Native Chrome Tab Groups mirror open tabs in real time**, turning flat browser tab strips into colored, collapsible native tab groups (`youtube.com`, etc.) and syncing edits made directly in Chrome's top tab bar (create, rename, recolor, reorder, drag tabs in/out, ungroup, and optional collapse) back into SpaceTabs.
- **Zero disruption to existing Chrome Web Store installs**: `"tabGroups"` is declared in `optional_permissions` and requested on demand via a user gesture when the user enables sync in Settings or the Tabs card menu.
- **Dual collapse modes**: Independent collapse by default (with a dedicated collapse/expand-in-strip button on each `TabGroupCard` header and menu), plus a Settings toggle for 2-way synced collapse between SpaceTabs cards and Chrome's tab strip.

---

## User Review Required

> [!IMPORTANT]
> **Branch Isolation (`main` Untouched) & Release Bump (`v1.8.0`)**
> All work will be performed on a new branch **`feat/chrome-tab-groups-sync`** created from `main`, leaving `main` completely untouched. The branch will bump SpaceTabs to **`v1.8.0`** across `package.json` (which WXT propagates into `manifest.json`), `package-lock.json`, `src/utils/appVersion.ts`, `src/components/settings/data/changelog.ts`, and the top version badge in `README.md` (leaving the developer message untouched).

> [!IMPORTANT]
> **Optional Permission & Opt-In Default**
> Because `"tabGroups"` is placed in `optional_permissions` to prevent Chrome Web Store from auto-disabling existing v1.7.1 installs on update, `syncChromeTabGroups` defaults to `false`. Enabling it in **Settings → General** or via **Tabs ⋮ Menu → Sync groups to browser strip** triggers Chrome's one-time *"View and manage your tab groups"* prompt and immediately reconciles all open windows.

> [!NOTE]
> **Initial Enable Merge Behavior (Non-Destructive)**
> The first time a user turns on **Sync Tab Groups with Browser Tab Strip**, SpaceTabs performs a two-step merge per open window:
> 1. **Adopt & import** any pre-existing native Chrome Tab Groups into the window's active space (so existing browser groups are never wiped).
> 2. **Push** SpaceTabs's existing Dexie groups to Chrome's tab strip (so groups like `youtube.com (6)` immediately appear as colored native groups).

> [!NOTE]
> **Color Palette Alignment & Chromium Active-Tab Expansion**
> - Adding `Slate Grey (#64748b)` as a 10th swatch in `TAB_GROUP_COLORS` maps all 9 Chrome colors (`grey`, `blue`, `red`, `yellow`, `green`, `pink`, `purple`, `cyan`, `orange`) losslessly while keeping existing `Royal Indigo (#6366f1)` saved groups backward-compatible (mapped to Chrome's `purple` without overwriting `#6366f1` on inbound sync).
> - In Chromium, activating a tab inside a collapsed native Chrome Tab Group always expands that native group in the top strip. Browsing, reordering, stashing, or selecting tabs while staying on the pinned SpaceTabs Dashboard tab keeps the native group collapsed.

---

## Architecture Overview

```mermaid
flowchart LR
    subgraph Persistent["Dexie IndexedDB (Source of Truth) + Drive Sync"]
        DG["db.tabGroups<br/>(id, spaceId, title, color, order)"]
        DT["db.tabs<br/>(chromeTabId, windowId, groupId, order)"]
    end

    subgraph Runtime["chrome.storage.session + local"]
        SM["spacetabs_chrome_group_map<br/>(windowId, chromeGroupId) <-> spaceGroupId"]
        LK["withWindowLock + group_sync_lock_<winId>"]
        CL["spacetabs_collapsed_tab_groups<br/>(chrome.storage.local)"]
    end

    subgraph Browser["Native Browser Strip (chrome.tabGroups)"]
        CG["chrome.tabGroups<br/>(title, color, collapsed, tabs)"]
    end

    DG & DT -- "Outbound Push<br/>(pushSpaceGroupsToWindow / metadata)" --> LK
    LK -- "Group, Move, Update<br/>(with drag-retry)" --> CG
    CG -- "chrome.tabGroups.* & tabs.onUpdated(groupId)<br/>(debounced 350ms, ignored while locked)" --> LK
    LK -- "Inbound Pull<br/>(adopt, create, rename, recolor, ungroup)" --> DG & DT
    CG <-- "2-way when syncTabGroupCollapseWithStrip = true<br/>(or explicit card strip-collapse button)" --> CL
    SM -. "Multi-window runtime bindings" .- LK
```

### Key Safety Invariants
1. **Echo-loop prevention**: Every SpaceTabs → Chrome call sets a session-persisted `group_sync_lock_<windowId>` (with a 450ms cooldown on release) inside `withWindowLock(windowId)`. Inbound `chrome.tabGroups.*` listeners ignore events while `isTransitioning(windowId)` or `isGroupSyncing(windowId)` is active, and inbound pulls never trigger outbound pushes.
2. **Dormant & multi-window tab protection**: Inbound pulls ONLY update `Tab.groupId` for tabs currently live in `windowId`. Dormant/stashed tabs (`!chromeTabId`) and tabs open in other windows are never ungrouped by another window's Chrome events.
3. **Safe `chrome.tabGroups.onRemoved` handling**: Native group removal never deletes a Dexie `TabGroup` during window close, space switch, tab stashing, or when the group still owns dormant or other-window tabs. Only when a group reaches 0 surviving tabs across all windows (e.g., user clicked native Chrome *Ungroup* or *Close group*) is the empty Dexie `TabGroup` cleaned up (and tombstoned if in a saved space).
4. **File size compliance**: Every modified and newly created file stays strictly under the 600-line ceiling enforced by [`scripts/check-file-size.js`](file:///d:/tab-manager/scripts/check-file-size.js).

---

## Proposed Changes

### Component 0: Git Branch Isolation (First Step — Before Any Code Edits)

Create a dedicated feature branch off `main` matching the repository's existing `feat/*` naming convention so `main` stays completely untouched:

```powershell
git checkout -b feat/chrome-tab-groups-sync
```

- Record the initial `main` commit SHA (`9a0cc6b`) before making changes.
- Perform all code edits, test additions, version bump, and builds exclusively on `feat/chrome-tab-groups-sync`.
- Do **not** commit to, merge into, or modify `main`.

---

### Component 1: Manifest, Settings & Cross-Context Locks

#### [MODIFY] [wxt.config.ts](file:///d:/tab-manager/wxt.config.ts)
Declare `optional_permissions: ['tabGroups']` in the Manifest V3 config (leaving required `permissions` untouched so existing Chrome Web Store installs remain enabled on update).

```diff
     permissions: [
       'tabs',
       'storage',
       'identity',
       'alarms',
       'favicon',
     ],
+    optional_permissions: ['tabGroups'],
     host_permissions: ['https://www.googleapis.com/*'],
```

---

#### [MODIFY] [settings.ts](file:///d:/tab-manager/src/services/settings.ts)
Add two boolean preferences to `UserSettings`, `DEFAULT_SETTINGS`, and `getUserSettings()` normalization:

```ts
export interface UserSettings {
  // ...existing fields
  groupedTabsOnTop: boolean;
  syncChromeTabGroups: boolean;
  syncTabGroupCollapseWithStrip: boolean;
  // ...
}

export const DEFAULT_SETTINGS: UserSettings = {
  // ...
  groupedTabsOnTop: true,
  syncChromeTabGroups: false,
  syncTabGroupCollapseWithStrip: false,
  // ...
};
```

---

#### [MODIFY] [windowLocks.ts](file:///d:/tab-manager/src/services/tabManager/windowLocks.ts)
Add session-persisted `setGroupSyncLock(windowId, locked, cooldownMs)` and `isGroupSyncing(windowId)` helpers mirroring the existing expiry-timestamp pattern of `setTransitionLock` / `isTransitioning`:

```ts
export async function setGroupSyncLock(
  windowId: number,
  locked: boolean,
  cooldownMs = 0
): Promise<void> {
  const key = `group_sync_lock_${windowId}`;
  // Store Date.now() + 30000 when locked, Date.now() + cooldownMs on cooldown, or remove when 0
}

export async function isGroupSyncing(windowId: number): Promise<boolean> {
  // Return true if Date.now() < expiry timestamp in chrome.storage.session
}
```

---

#### [MODIFY] [windowSpaces.ts](file:///d:/tab-manager/src/services/tabManager/windowSpaces.ts)
In `ensureSessionInitialized()`, call `clearAllChromeGroupMappings()` right alongside clearing stale `chromeTabId` / `windowId` values so expired native group IDs from previous browser sessions never leak into a fresh session.

---

### Component 2: Modular `chromeTabGroups` Bridge Service

All native Chrome Tab Groups logic lives under a dedicated folder (`src/services/tabManager/chromeTabGroups/`), keeping each file focused (~80–280 lines) and easily unit-testable.

#### [NEW] [types.ts](file:///d:/tab-manager/src/services/tabManager/chromeTabGroups/types.ts)
- Defines `CHROME_TAB_GROUP_ID_NONE = -1`, `ChromeTabGroupColor`, `ChromeGroupMappingEntry = { windowId: number; spaceGroupId: string; chromeGroupId: number }`.
- Exports deterministic bidirectional color conversion helpers:
  - `hexToChromeGroupColor(hex: string): ChromeTabGroupColor` — exact preset lookup for all 10 `TAB_GROUP_COLORS` hexes + Euclidean RGB nearest-color fallback for any custom/imported hex.
  - `chromeGroupColorToHex(color: ChromeTabGroupColor): string` — maps Chrome's 9 colors to SpaceTabs presets (`grey` → `#64748b`, `blue` → `#2563eb`, `purple` → `#8b5cf6`, `green` → `#10b981`, `pink` → `#ec4899`, `red` → `#f43f5e`, `yellow` → `#f59e0b`, `cyan` → `#06b6d4`, `orange` → `#f97316`).
  - `isSameChromeGroupColor(hex: string, chromeColor: ChromeTabGroupColor): boolean` — prevents inbound updates for `purple` from overwriting a user's `Royal Indigo (#6366f1)`.

#### [NEW] [sessionMap.ts](file:///d:/tab-manager/src/services/tabManager/chromeTabGroups/sessionMap.ts)
- Cross-context Web-Lock-serialized (`spacetabs-chrome-group-map`) CRUD around `chrome.storage.session` key `'spacetabs_chrome_group_map'`:
  - `getChromeGroupMappings()`, `getSpaceGroupIdForChromeGroup(windowId, chromeGroupId)`, `getChromeGroupIdForSpaceGroup(windowId, spaceGroupId)`, `getAllChromeGroupsForSpaceGroup(spaceGroupId)`
  - `setChromeGroupMapping(windowId, spaceGroupId, chromeGroupId)`, `replaceWindowChromeGroupMappings(windowId, entries)`, `removeChromeGroupMapping(windowId, chromeGroupId)`, `removeMappingsForSpaceGroup(spaceGroupId)`, `clearWindowChromeGroupMappings(windowId)`, `clearAllChromeGroupMappings()`
- Shared collapse-set helpers reading/writing `'spacetabs_collapsed_tab_groups'` in `chrome.storage.local` (the same key watched by `usePersistedSet` in [`useTabGroups.ts`](file:///d:/tab-manager/src/components/canvas/tabs/useTabGroups.ts#L32-L34)) so Service Worker updates propagate reactively to the Dashboard UI.
- Bounded `withChromiumTabEditRetry<T>(fn)` helper (up to 6 retries, 180ms backoff) handling Chromium's transient `"Tabs cannot be edited right now (user may be dragging a tab)"` error.

#### [NEW] [permissions.ts](file:///d:/tab-manager/src/services/tabManager/chromeTabGroups/permissions.ts)
- `isChromeTabGroupsApiSupported(): boolean` — checks `chrome.tabGroups` or `chrome.permissions` availability.
- `hasTabGroupsPermission(): Promise<boolean>` — checks `chrome.permissions.contains({ permissions: ['tabGroups'] })` (falling back to `Boolean(chrome.tabGroups)` in unit-test environments without `chrome.permissions`).
- `requestTabGroupsPermission(): Promise<boolean>` — calls `chrome.permissions.request({ permissions: ['tabGroups'] })` (invoked directly from UI click handlers to preserve user gesture).
- `isChromeTabGroupSyncActive(): Promise<boolean>` — verifies `settings.syncChromeTabGroups`, `hasTabGroupsPermission()`, and `Boolean(chrome.tabGroups && chrome.tabs?.group)`.
- `enableChromeTabGroupsSync(): Promise<{ enabled: boolean; reason?: 'unsupported' | 'denied' }>` — requests permission, updates `{ syncChromeTabGroups: true }`, and runs `reconcileAllWindowsOnEnableOrStartup()`.
- `disableChromeTabGroupsSync(): Promise<void>` — updates `{ syncChromeTabGroups: false }` without disrupting the user's open tabs.

#### [NEW] [pushToChrome.ts](file:///d:/tab-manager/src/services/tabManager/chromeTabGroups/pushToChrome.ts)
Handles SpaceTabs → Chrome Tab Strip projection:
- **`pushSpaceGroupsToWindow(windowId, spaceId, options?)`**:
  1. Exits early if `!isChromeTabGroupSyncActive()`.
  2. Acquires `withWindowLock(windowId)` (unless `options?.alreadyLocked` is true) + `setGroupSyncLock(windowId, true)` + `setTransitionLock(windowId, true)`.
  3. Queries open browser tabs & native groups in `windowId`, and loads `db.tabGroups` + `db.tabs` for `spaceId` plus `settings` (`groupedTabsOnTop`, `syncTabGroupCollapseWithStrip`) and `collapsedIds`.
  4. Matches open non-pinned non-dashboard browser tabs to Dexie `Tab` records (exact `chromeTabId` first, decoded URL fallback).
  5. **Ungroups** open tabs belonging to `spaceId` whose Dexie `groupId` is unset/invalid while `bt.groupId !== -1`.
  6. **Groups** open tabs per Dexie `TabGroup` (in `g.order`):
     - Reuses mapped `chromeGroupId` if still present in `windowId`, or adopts an unclaimed native group whose tabs overlap `g`; otherwise calls `chrome.tabs.group({ createProperties: { windowId }, tabIds })`.
     - Removes any stray tabs inside that `chromeGroupId` that no longer belong to `g`.
     - Calls `chrome.tabGroups.update(chromeGroupId, ...)` only for changed `title` / `color` / (when `syncTabGroupCollapseWithStrip` is ON or `options.applyCollapse` is true) `collapsed`.
  7. **Preserves strip order without breaking groups**: positions groups and ungrouped tabs starting at `pinnedCount` using `chrome.tabGroups.move(chromeGroupId, { index })` for grouped blocks and `chrome.tabs.move` for ungrouped tabs / intra-group ordering.
  8. Persists the updated window mappings via `replaceWindowChromeGroupMappings(windowId, ...)` and releases `setGroupSyncLock(windowId, false, 450)`.
- **`pushSpaceGroupsToAllOpenWindows(spaceId)`**: finds all normal windows bound to `spaceId` or hosting open tabs of `spaceId`, calling `pushSpaceGroupsToWindow` on each.
- **`syncGroupMetadataToChrome(groupId, updates)`**: fast-path update (`title`, `color`, `collapsed`) directly on all mapped `chromeGroupId`s for `groupId` without moving tabs.
- **`ungroupSpaceGroupInChrome(groupId)`**: ungroups all open tabs in mapped `chromeGroupId`(s) for `groupId` under `groupSyncLock` and removes mappings.
- **`toggleChromeGroupCollapsedInWindow(spaceGroupId, windowId, explicitCollapsed?)`**: queries current native group in `windowId` (creating/syncing first if missing while tabs are open), toggles `collapsed` via `chrome.tabGroups.update`, and returns the new `collapsed` boolean. If `syncTabGroupCollapseWithStrip` is ON, also updates `spacetabs_collapsed_tab_groups`.

#### [NEW] [pullFromChrome.ts](file:///d:/tab-manager/src/services/tabManager/chromeTabGroups/pullFromChrome.ts)
Handles Chrome Tab Strip → SpaceTabs synchronization:
- **`schedulePullChromeGroupsForWindow(windowId, delayMs = 350)`**: per-window debounced trigger so rapid multi-tab drags or live typing inside Chrome's group-name editor bubble coalesce into a single clean reconciliation.
- **`pullChromeGroupsForWindow(windowId, options?)`**:
  1. Exits early if `!isChromeTabGroupSyncActive()`, `isTransitioning(windowId)`, `isGroupSyncing(windowId)`, or `isTabOrWindowClosing(undefined, windowId)`.
  2. Runs inside `withWindowLock(windowId)`. Verifies the window still exists (`win.type === 'normal'`) and resolves `activeSpaceId` via `getWindowActiveSpaceId(windowId)`.
  3. Loads live `chrome.tabs.query({ windowId })`, `chrome.tabGroups.query({ windowId })`, `getStashedTabIds()`, Dexie `tabGroups` and `tabs` for `activeSpaceId`, and current session mappings.
  4. **Adopt / Create / Update native groups**:
     - For each native Chrome group `cg` containing >= 1 matched SpaceTabs tab in `activeSpaceId`:
       - Looks up `spaceGroupId` in session map; if missing, attempts **Smart Adoption** (reuses an unclaimed Dexie `TabGroup` already assigned to the matched tabs); otherwise inserts a new Dexie `TabGroup` (`title: cg.title?.trim() || 'Untitled Group'`, `color: chromeGroupColorToHex(cg.color)`).
       - Updates Dexie `TabGroup.title` (when `cg.title?.trim()` is non-empty and changed) and `TabGroup.color` (only when `!isSameChromeGroupColor(existing.color, cg.color)`).
       - If `settings.syncTabGroupCollapseWithStrip` is ON, syncs `cg.collapsed` into `spacetabs_collapsed_tab_groups`.
       - Sets `tab.groupId = spaceGroupId` on every matched live tab in `cg`.
  5. **Detect ungrouped live tabs**:
     - For matched live tabs in `windowId` with `bt.groupId === -1` whose Dexie `tab.groupId` was previously mapped to a native group in `windowId`, clears `tab.groupId = undefined` (strictly skipping dormant tabs and tabs in other windows).
  6. **Detect group reordering**:
     - Orders mapped groups by the minimum `tab.index` of their live tabs in `windowId` and updates `TabGroup.order` if relative strip order changed.
  7. **Safe cleanup of removed native groups** (when `options?.pruneRemovedGroups !== false`):
     - For any previously-mapped `chromeGroupId` in `windowId` absent from `nativeGroups`:
       - Checks remaining tabs in Dexie with `groupId === spaceGroupId` (excluding none — dormant tabs & other-window tabs count as remaining!) and ensures none were stashed via `getStashedTabIds()`.
       - If `remainingCount === 0`, deletes the Dexie `TabGroup` (recording a `'tab_groups'` tombstone if in a saved space); otherwise keeps the Dexie `TabGroup` intact.
  8. Updates `replaceWindowChromeGroupMappings(windowId, ...)` — never calls back into `pushToChrome`.
- **`reconcileAllWindowsOnEnableOrStartup()`**: iterates open normal windows; for each window bound to an active space, first runs `pullChromeGroupsForWindow(winId, { pruneRemovedGroups: false })` (preserving any pre-existing native Chrome groups), then `pushSpaceGroupsToWindow(winId, activeSpaceId)` (projecting SpaceTabs groups onto Chrome).

#### [NEW] [listeners.ts](file:///d:/tab-manager/src/services/tabManager/chromeTabGroups/listeners.ts)
- Exports `initChromeTabGroupsListeners()` (idempotent):
  - Synchronously attaches `chrome.tabGroups.onCreated`, `onUpdated`, `onMoved`, `onRemoved` at Service Worker boot if `chrome.tabGroups` is already granted (required for MV3 wakeups).
  - Synchronously attaches `chrome.permissions.onAdded` (binds `chrome.tabGroups.*` listeners immediately upon runtime grant — no reload needed!) and `chrome.permissions.onRemoved` (clears mappings and turns `syncChromeTabGroups` off if the user revokes permission externally).
  - Listener callbacks call `schedulePullChromeGroupsForWindow(group.windowId)` (skipping immediately if `isTransitioning` / `isGroupSyncing`).

#### [NEW] [index.ts](file:///d:/tab-manager/src/services/tabManager/chromeTabGroups/index.ts)
Barrel exporting the public `chromeTabGroups` API, re-exported from [`src/services/tabManager.ts`](file:///d:/tab-manager/src/services/tabManager.ts).

---

### Component 3: Wire Existing Tab Manager, Space Switcher & Background Hooks

#### [MODIFY] [tabManager.ts](file:///d:/tab-manager/src/services/tabManager.ts)
Re-export `./tabManager/chromeTabGroups`.

#### [MODIFY] [tabGroups.ts](file:///d:/tab-manager/src/services/tabManager/tabGroups.ts)
- Add `{ name: 'Slate Grey', hex: '#64748b' }` to `TAB_GROUP_COLORS` (preserving all 9 existing presets).
- Wire Chrome Tab Group push hooks into every group mutation:
  - `syncSpaceVisualTabOrder` → calls `pushSpaceGroupsToAllOpenWindows(spaceId)` (or delegates inside `reorderTabsAndSyncBrowser`).
  - `renameTabGroup` → calls `syncGroupMetadataToChrome(groupId, { title: trimmed })`.
  - `updateTabGroupColor` → calls `syncGroupMetadataToChrome(groupId, { color })`.
  - `ungroupTabGroup` → calls `ungroupSpaceGroupInChrome(groupId)` before/alongside reordering.
  - `deleteTabGroupAndTabs` → cleans up mappings via `removeMappingsForSpaceGroup(groupId)` while guarding with `setGroupSyncLock`.
  - `ungroupAllTabsInSpace` → ungroups all mapped groups for that space in open windows.

#### [MODIFY] [tabBulkActions.ts](file:///d:/tab-manager/src/services/tabManager/tabBulkActions.ts)
- In `reorderTabsAndSyncBrowser(sortedTabs)`: when `isChromeTabGroupSyncActive()` is true and all tabs belong to a single `spaceId`, delegate strip ordering + grouping to `pushSpaceGroupsToAllOpenWindows(spaceId)` (preventing mixed `chrome.tabs.move` from breaking native Chrome Tab Groups). When sync is off, run the exact existing `chrome.tabs.move` path unchanged.
- In `openTabsInCurrentWindow(tabIds)`: after opening/moving tabs into `winId`, if any opened record has a `groupId`, call `pushSpaceGroupsToWindow(winId, spaceId, { alreadyLocked: true })` so reopened group tabs immediately enter their native Chrome group.

#### [MODIFY] [spaceSwitcher.ts](file:///d:/tab-manager/src/services/tabManager/spaceSwitcher.ts)
- In `switchWindowToSpace(windowId, targetSpaceId)`:
  - Before closing old space's tabs: clear old window group mappings (`clearWindowChromeGroupMappings(windowId)`).
  - After creating target space's tabs (step 5) and before re-asserting dashboard focus: call `pushSpaceGroupsToWindow(windowId, normalizedTarget, { alreadyLocked: true })` so both active and `/suspended.html` tabs immediately appear inside their native Chrome Tab Groups!
- In `openSpaceInNewWindow(spaceId)`:
  - After restoring space tabs in `winId`, call `pushSpaceGroupsToWindow(winId, spaceId, { alreadyLocked: true })`.

#### [MODIFY] [tabOperations.ts](file:///d:/tab-manager/src/services/tabManager/tabOperations.ts)
- In `locateOrOpenTab`: when creating a new live tab for a dormant record that has `groupId`, call `pushSpaceGroupsToWindow(winId, record.spaceId, { alreadyLocked: true })`.
- In `openSelectedTabsInNewWindow`: if any opened records have `groupId`, call `pushSpaceGroupsToWindow(newWin.id, firstSpaceId)`.
- In `moveTabsToSpace`: wrap physical tab removal with `setGroupSyncLock` on affected source windows so closing tabs moved out of a space doesn't spuriously delete an empty source group.
*(All changes kept concise to stay strictly under the 600-line lint threshold.)*

#### [MODIFY] [tabSync.ts](file:///d:/tab-manager/src/services/tabManager/tabSync.ts)
- When `executeSyncWindowTabs` adds a brand-new browser tab (`!match && !wasStashedMidSync`), if `browserTab.groupId !== undefined && browserTab.groupId !== -1`, look up `getSpaceGroupIdForChromeGroup(windowId, browserTab.groupId)` and populate `groupId` on the new Dexie `Tab` record automatically! (So middle-clicking links inside a grouped tab in Chrome automatically joins that SpaceTabs group!)

#### [MODIFY] [background.ts](file:///d:/tab-manager/src/entrypoints/background.ts)
- Call `initChromeTabGroupsListeners()` synchronously inside `defineBackground`.
- In `chrome.tabs.onUpdated`: when `changeInfo.groupId !== undefined`, call `schedulePullChromeGroupsForWindow(tab.windowId)`.
- In `chrome.windows.onRemoved`: call `clearWindowChromeGroupMappings(windowId)`.
- At the end of `initializeAllWindows()`: after initial tab sync completes, trigger `reconcileAllWindowsOnEnableOrStartup()` if `isChromeTabGroupSyncActive()`.

#### [MODIFY] [sync.ts](file:///d:/tab-manager/src/services/driveSync/sync.ts) *(optional light hook)*
- After a Drive sync pull commits remote updates (`mergeRemoteAndLocal`), if `isChromeTabGroupSyncActive()`, push open windows' active spaces to Chrome so remotely renamed/created/recolored groups appear immediately in the tab strip.

---

### Component 4: Dashboard UI & Settings Controls

#### [NEW] [useChromeTabGroups.ts](file:///d:/tab-manager/src/components/canvas/hooks/useChromeTabGroups.ts)
Lightweight React hook for `TabsView` (~110 lines):
- Queries live native `chrome.tabGroups` in the host window (when `settings.syncChromeTabGroups` is ON and `chrome.tabGroups` is available) and joins with `spacetabs_chrome_group_map` to produce a reactive `Map<string, { chromeGroupId: number; collapsed: boolean }>` keyed by SpaceTabs `TabGroup.id`.
- Subscribes to `chrome.tabGroups.onCreated / onUpdated / onRemoved` and `chrome.storage.onChanged` (on `'spacetabs_chrome_group_map'`) with a 60ms debounce (same pattern as [`useLiveBrowserTabs.ts`](file:///d:/tab-manager/src/components/canvas/hooks/useLiveBrowserTabs.ts)).
- Exposes:
  - `isChromeSyncActive: boolean`
  - `getStripGroupState(spaceGroupId: string): { isInStrip: boolean; isCollapsedInStrip: boolean }`
  - `handleToggleStripCollapse(spaceGroupId: string): Promise<void>`
  - `handleEnableChromeSync(): Promise<{ enabled: boolean; reason?: 'unsupported' | 'denied' }>`

#### [MODIFY] [useTabGroups.ts](file:///d:/tab-manager/src/components/canvas/tabs/useTabGroups.ts)
- In `toggleGroupCollapse(groupId)`: when `settings.syncChromeTabGroups && settings.syncTabGroupCollapseWithStrip`, also call `syncGroupMetadataToChrome(groupId, { collapsed: nextCollapsed })`!

#### [MODIFY] [TabGroupCard.tsx](file:///d:/tab-manager/src/components/canvas/tabs/TabGroupCard.tsx)
- Add optional props:
  - `isChromeSyncActive?: boolean`
  - `isCollapsedInStrip?: boolean`
  - `onToggleStripCollapse?: () => void`
- In the group header (when `isChromeSyncActive && openInWindowCount > 0`):
  - Show a crisp quick-action button using `FoldHorizontal` (collapse in browser tab strip) / `UnfoldHorizontal` (expand in browser tab strip) right next to `Open group here` and `Close group from strip`:
    - When `isCollapsedInStrip` is `true`, render a subtle always-visible pill/button (`Strip collapsed` or highlighted icon) so the user immediately sees the group is collapsed in Chrome's top bar and can expand it in one click.
    - When `isCollapsedInStrip` is `false`, reveal on header hover (`Collapse in browser tab strip`).
  - Also include **"Collapse in tab strip"** / **"Expand in tab strip"** inside the group's 3-dot dropdown menu.

#### [MODIFY] [TabsGroupedBody.tsx](file:///d:/tab-manager/src/components/canvas/tabs/TabsGroupedBody.tsx) & [TabsView.tsx](file:///d:/tab-manager/src/components/canvas/TabsView.tsx) & [TabsContainerMenu.tsx](file:///d:/tab-manager/src/components/canvas/TabsContainerMenu.tsx)
- Wire `useChromeTabGroups` in `TabsView` and pass strip state + `onToggleStripCollapse` through `TabsGroupedBody` to each `TabGroupCard`.
- In `TabsContainerMenu`, add a clean menu item right below `Group by domain` / `Ungroup all tabs`:
  - When OFF: **"Sync groups to browser strip"** (invokes `enableChromeTabGroupsSync()` directly from the click handler so the optional permission prompt fires smoothly).
  - When ON: **"Browser strip group sync: ON"** with an emerald dot indicator (clicking disables or opens a toggle) so users can control it without opening Settings.

#### [MODIFY] [GeneralTab.tsx](file:///d:/tab-manager/src/components/settings/tabs/GeneralTab.tsx), [useSettingsController.ts](file:///d:/tab-manager/src/components/settings/useSettingsController.ts), & [SettingsModal.tsx](file:///d:/tab-manager/src/components/settings/SettingsModal.tsx)
- Add two toggles to **Settings → General**:
  1. **Sync Tab Groups with Browser Tab Strip** (`syncChromeTabGroups`):
     - Clicking ON calls `enableChromeTabGroupsSync()` directly in the handler (preserving the user gesture for `chrome.permissions.request`), updates state, and shows a toast (`"Chrome Tab Group sync enabled!"` or error toast if denied/unsupported).
     - Clicking OFF calls `disableChromeTabGroupsSync()` and shows `"Chrome Tab Group sync disabled"`.
  2. **Sync Group Collapse with Browser Strip** (`syncTabGroupCollapseWithStrip`, visually indented under the parent toggle and disabled/muted while `syncChromeTabGroups` is OFF):
     - Description explains both modes clearly: OFF = independent collapse (with per-group strip-collapse button on each card); ON = 2-way synced collapse between SpaceTabs cards and Chrome's tab strip.
     - When toggled ON, pushes current dashboard collapsed states (`spacetabs_collapsed_tab_groups`) to open mapped native Chrome groups.

---

### Component 5: Version Bump to `v1.8.0` & What's New Changelog

#### [MODIFY] [package.json](file:///d:/tab-manager/package.json)
Bump `"version"` from `"1.7.1"` to `"1.8.0"` (WXT automatically writes this into `.output/chrome-mv3/manifest.json` and `dist/manifest.json` on build).

```diff
-  "version": "1.7.1",
+  "version": "1.8.0",
```

#### [MODIFY] [package-lock.json](file:///d:/tab-manager/package-lock.json)
Update the root `"version"` and `packages[""].version` from `"1.7.1"` to `"1.8.0"`.

#### [MODIFY] [appVersion.ts](file:///d:/tab-manager/src/utils/appVersion.ts)
Update the runtime fallback version string from `'1.7.1'` to `'1.8.0'`.

```diff
-    return chrome.runtime?.getManifest?.()?.version || '1.7.1';
+    return chrome.runtime?.getManifest?.()?.version || '1.8.0';
   } catch {
-    return '1.7.1';
+    return '1.8.0';
```

#### [MODIFY] [changelog.ts](file:///d:/tab-manager/src/components/settings/data/changelog.ts)
Prepend a new `1.8.0` entry to `CHANGELOG_RELEASES` (for **Settings → About → What's New**) documenting:
- Hybrid 2-Way Chrome Tab Groups Sync (SpaceTabs ↔ browser tab strip) via safe opt-in `optional_permissions`
- Dual Collapse Modes (Independent collapse with per-group strip-collapse button, plus optional 2-way synced collapse in Settings)
- Full 10-color palette including Slate Grey (`#64748b`) aligned with Chrome's 9 native tab group colors

#### [MODIFY] [README.md](file:///d:/tab-manager/README.md)
Update only the top shield version badge on line 26 (`Version-1.7.1-blue` → `Version-1.8.0-blue`, `alt="Version 1.8.0"`), leaving the developer's personal message untouched.

---

## Verification Plan

### Automated Tests

1. **Branch & `main` isolation check:**
   ```powershell
   git branch --show-current   # must be feat/chrome-tab-groups-sync
   git rev-parse main          # must remain unchanged at 9a0cc6b...
   ```

2. **TypeScript compilation & file-size check:**
   ```powershell
   npm run check
   ```
   Verifies `tsc --noEmit` passes with zero errors and every file in `src/` remains under `scripts/check-file-size.js`'s 600-line ceiling.

3. **New dedicated Vitest suite — [NEW] `tests/tabManager/chromeTabGroupsSync.test.ts`:**
   Extends the mock pattern in [`tests/tabManager/closeFromStripLoading.test.ts`](file:///d:/tab-manager/tests/tabManager/closeFromStripLoading.test.ts) with an in-memory `chrome.tabGroups` + `chrome.tabs.group/ungroup/move` + `chrome.permissions` mock covering:
   - Color mapping round-trip across all 10 presets (including `Slate Grey <-> grey` and preserving `Royal Indigo #6366f1` when Chrome reports `purple`).
   - Outbound push: creating a group, `groupTabsByDomain`, renaming, recoloring, dragging tabs between groups, ungrouping, and `groupedTabsOnTop` ordering via `chrome.tabGroups.move`.
   - Inbound pull: creating a native Chrome group, renaming/recoloring in Chrome, dragging a tab into/out of a native group, reordering groups in Chrome, and auto-grouping newly opened child tabs (`executeSyncWindowTabs` with `browserTab.groupId`).
   - Echo-loop guard: programmatic push sets `group_sync_lock` so immediate inbound events do not trigger duplicate groups or clobber state.
   - Data-safety edge cases:
     - Stashing tabs (*Close from strip, keep in space*) destroys the native Chrome group while preserving the Dexie `TabGroup` and its dormant tabs.
     - Window close (`markWindowClosing`) never deletes or ungroups Dexie `TabGroup`s.
     - Space switch (`switchWindowToSpace`) recreates native Chrome groups (including `/suspended.html` tabs) in the target space without harming the previous space's saved groups.
     - Native Chrome *Ungroup* / *Close group* cleans up a Dexie `TabGroup` ONLY when 0 dormant or other-window tabs remain, and records a tombstone for saved spaces.
   - Dual collapse modes:
     - Independent mode (`syncTabGroupCollapseWithStrip: false`): native Chrome collapse does NOT alter `spacetabs_collapsed_tab_groups`, and `toggleChromeGroupCollapsedInWindow` collapses only the native strip group.
     - Synced mode (`syncTabGroupCollapseWithStrip: true`): collapsing in SpaceTabs updates Chrome `collapsed: true`, and collapsing in Chrome updates `spacetabs_collapsed_tab_groups`.
   - Initial enable merge: pre-existing native Chrome groups are adopted/imported first and SpaceTabs-only groups are pushed second, with zero loss on either side.
   - Optional permission denied / unavailable: gracefully stays disabled with zero crashes.

4. **Full test suite, production build & built manifest check:**
   ```powershell
   npm test
   npm run build
   ```
   Verify `dist/manifest.json` contains `"version": "1.8.0"` and `"optional_permissions": ["tabGroups"]` (and does **not** add `"tabGroups"` to `"permissions"`).

### Manual Verification (in Brave / Chrome with `dist/` loaded unpacked)

1. **Permission & Opt-in Flow:**
   - Load updated `dist/` in `chrome://extensions` (or `brave://extensions`). Confirm extension loads enabled with no forced install-time `tabGroups` prompt.
   - Open SpaceTabs Dashboard → verify existing `youtube.com (6)` group is flat in the strip while setting is OFF.
   - Click **Settings → General → Sync Tab Groups with Browser Tab Strip** (or **Tabs ⋮ → Sync groups to browser strip**). Accept Chrome's optional permission prompt.
   - Confirm `youtube.com` immediately turns into a blue native Chrome Tab Group wrapping the 6 tabs in the top tab strip, while any pre-existing native Chrome group is imported into SpaceTabs.
2. **SpaceTabs → Chrome Strip:**
   - Rename `youtube.com` to `Videos` and change color to Emerald Green → verify browser tab strip pill updates immediately.
   - Drag an ungrouped tab into `Videos` card → verify tab joins the green native Chrome group.
   - Drag a tab out to `Ungrouped` → verify tab leaves the native Chrome group.
   - Click **Tabs ⋮ → Group by domain** → verify multi-tab domains become colored native Chrome groups.
3. **Chrome Strip → SpaceTabs (2-Way):**
   - Right-click two ungrouped tabs in Chrome's top strip → *Add tabs to new group* → type `"Reading"` & pick Orange → verify `"Reading"` card appears in SpaceTabs in orange with those 2 tabs.
   - Middle-click a link inside a grouped tab → verify the new tab appears automatically inside that group in SpaceTabs.
   - Rename/recolor `"Reading"` in Chrome's top strip → verify SpaceTabs card updates.
   - Right-click `"Reading"` in Chrome's top strip → *Ungroup* → verify tabs return to `Ungrouped` and `"Reading"` card disappears (when no dormant tabs remain).
4. **Dual Collapse Modes:**
   - With **Sync Group Collapse** OFF (default): click the `FoldHorizontal` button on the `Videos` card header → verify the Chrome tab strip collapses into a single green `Videos` chip while the `Videos` card stays expanded inside SpaceTabs! Click again to expand.
   - Turn **Sync Group Collapse** ON in Settings → click the `Videos` card header in SpaceTabs → verify Chrome strip collapses simultaneously; click the `Videos` chip in Chrome's top strip → verify SpaceTabs card expands simultaneously.
5. **Space Switching, Stashing & Restart Safety:**
   - Click *Close group from tab strip* (stash) on `Videos` → verify tabs close from top strip, native group disappears, and `Videos` group + dormant tabs stay intact in SpaceTabs. Click *Open group here* → verify tabs reopen back inside a green `Videos` native group.
   - Switch to another saved Space and back → verify native groups cleanly tear down and reconstruct (even with *Suspend Tabs on Space Switch* enabled).
   - Close the browser window completely and reopen → verify saved spaces and groups remain intact with zero lost tabs.
