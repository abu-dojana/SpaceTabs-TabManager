import { db } from '@/db';
import { type Tab } from '@/db/schema';
import { getUserSettings } from '@/services/settings';
import { decodeRealUrl, isSystemOrExtensionUrl } from '@/utils/urlFilter';
import { setGroupSyncLock, setTransitionLock, withWindowLock } from '../windowLocks';
import { getAllWindowSpaces } from '../windowSpaces';
import { isChromeTabGroupSyncActive } from './permissions';
import {
  getAllChromeGroupsForSpaceGroup,
  getChromeGroupIdForSpaceGroup,
  getChromeGroupMappings,
  getCollapsedTabGroupIds,
  removeChromeGroupMapping,
  replaceWindowChromeGroupMappings,
  updateCollapsedTabGroupStates,
  withChromiumTabEditRetry,
} from './sessionMap';
import {
  CHROME_TAB_GROUP_ID_NONE,
  asNonEmptyTabIds,
  hexToChromeGroupColor,
  type ChromeGroupMappingEntry,
} from './types';

function getTabRawUrl(bt: chrome.tabs.Tab): string {
  return bt.url || bt.pendingUrl || '';
}

function isManageableBrowserTab(bt: chrome.tabs.Tab, dashboardUrl: string): boolean {
  if (!bt.id || bt.pinned) return false;
  const raw = getTabRawUrl(bt);
  if (!raw || raw.startsWith(dashboardUrl)) return false;
  if (isSystemOrExtensionUrl(raw)) return false;
  return true;
}

function matchSpaceTabsToBrowserTabs(
  spaceTabs: Tab[],
  windowTabs: chrome.tabs.Tab[],
  dashboardUrl: string
): Map<string, chrome.tabs.Tab> {
  const manageable = windowTabs.filter((bt) => isManageableBrowserTab(bt, dashboardUrl));
  const usedBrowserTabIds = new Set<number>();
  const matched = new Map<string, chrome.tabs.Tab>();

  // Pass 1: exact chromeTabId match
  for (const st of spaceTabs) {
    if (typeof st.chromeTabId !== 'number') continue;
    const hit = manageable.find(
      (bt) => bt.id === st.chromeTabId && !usedBrowserTabIds.has(bt.id!)
    );
    if (hit?.id) {
      usedBrowserTabIds.add(hit.id);
      matched.set(st.id, hit);
    }
  }

  // Pass 2: decoded URL fallback for unclaimed live tabs
  for (const st of spaceTabs) {
    if (matched.has(st.id)) continue;
    const stReal = decodeRealUrl(st.url);
    if (!stReal) continue;
    const hit = manageable.find((bt) => {
      if (!bt.id || usedBrowserTabIds.has(bt.id)) return false;
      return decodeRealUrl(getTabRawUrl(bt)) === stReal;
    });
    if (hit?.id) {
      usedBrowserTabIds.add(hit.id);
      matched.set(st.id, hit);
    }
  }

  return matched;
}

export interface PushSpaceGroupsOptions {
  alreadyLocked?: boolean;
  applyCollapse?: boolean;
  skipReorder?: boolean;
}

/**
 * Projects a Space's Dexie TabGroups onto native Chrome Tab Groups inside `windowId`
 * and aligns strip ordering without breaking group membership.
 */
export async function pushSpaceGroupsToWindow(
  windowId: number,
  spaceId: string,
  options?: PushSpaceGroupsOptions
): Promise<void> {
  if (!(await isChromeTabGroupSyncActive())) return;

  const execute = async () => {
    try {
      const win = await chrome.windows.get(windowId);
      if (win.type !== 'normal') return;
    } catch {
      return;
    }

    await setGroupSyncLock(windowId, true);
    if (!options?.alreadyLocked) {
      await setTransitionLock(windowId, true);
    }

    try {
      const dashboardUrl = chrome.runtime.getURL('/dashboard.html');
      const [windowTabs, nativeGroups, spaceGroups, spaceTabs, settings, allMappings, collapsedIds] =
        await Promise.all([
          chrome.tabs.query({ windowId }),
          chrome.tabGroups.query({ windowId }).catch(() => [] as chrome.tabGroups.TabGroup[]),
          db.tabGroups.where('spaceId').equals(spaceId).sortBy('order'),
          db.tabs.where('spaceId').equals(spaceId).sortBy('order'),
          getUserSettings(),
          getChromeGroupMappings(),
          getCollapsedTabGroupIds(),
        ]);

      const spaceGroupIdSet = new Set(spaceGroups.map((g) => g.id));
      const matchedMap = matchSpaceTabsToBrowserTabs(spaceTabs, windowTabs, dashboardUrl);

      const groupToLiveTabs = new Map<string, chrome.tabs.Tab[]>();
      const ungroupedLiveTabs: chrome.tabs.Tab[] = [];
      const liveTabDesiredSpaceGroup = new Map<number, string | undefined>();

      for (const st of spaceTabs) {
        const bt = matchedMap.get(st.id);
        if (!bt?.id) continue;
        const validGrpId = st.groupId && spaceGroupIdSet.has(st.groupId) ? st.groupId : undefined;
        liveTabDesiredSpaceGroup.set(bt.id, validGrpId);
        if (validGrpId) {
          const list = groupToLiveTabs.get(validGrpId) || [];
          list.push(bt);
          groupToLiveTabs.set(validGrpId, list);
        } else {
          ungroupedLiveTabs.push(bt);
        }
      }

      const nativeGroupById = new Map<number, chrome.tabGroups.TabGroup>(
        nativeGroups.map((g) => [g.id, g])
      );

      // Step A: Ungroup live tabs belonging to this space that should be Ungrouped
      const toUngroupIds = ungroupedLiveTabs
        .filter((bt) => bt.id && bt.groupId !== undefined && bt.groupId !== CHROME_TAB_GROUP_ID_NONE)
        .map((bt) => bt.id!);
      const nonEmptyUngroup = asNonEmptyTabIds(toUngroupIds);
      if (nonEmptyUngroup) {
        await withChromiumTabEditRetry(() => chrome.tabs.ungroup(nonEmptyUngroup)).catch(() => {});
      }

      // Build existing valid mappings for this window
      const mappedChromeIdBySpaceGroup = new Map<string, number>();
      const preservedOtherSpaceMappings: ChromeGroupMappingEntry[] = [];
      for (const entry of allMappings) {
        if (entry.windowId !== windowId) continue;
        if (!nativeGroupById.has(entry.chromeGroupId)) continue;
        if (spaceGroupIdSet.has(entry.spaceGroupId)) {
          mappedChromeIdBySpaceGroup.set(entry.spaceGroupId, entry.chromeGroupId);
        } else {
          preservedOtherSpaceMappings.push(entry);
        }
      }

      const claimedChromeGroupIds = new Set<number>(
        preservedOtherSpaceMappings.map((e) => e.chromeGroupId)
      );
      const nextWindowMappings: ChromeGroupMappingEntry[] = [...preservedOtherSpaceMappings];
      const resolvedChromeGroupBySpaceGroup = new Map<string, number>();
      const shouldApplyCollapse = Boolean(
        settings.syncTabGroupCollapseWithStrip || options?.applyCollapse
      );

      // Step B: Create or update native Chrome Tab Groups for each SpaceTabs group with open tabs
      for (const grp of spaceGroups) {
        const liveTabs = groupToLiveTabs.get(grp.id) || [];
        const liveIds = liveTabs.map((t) => t.id!).filter(Boolean);
        const nonEmptyLive = asNonEmptyTabIds(liveIds);
        if (!nonEmptyLive) continue;

        let targetChromeGroupId = mappedChromeIdBySpaceGroup.get(grp.id);
        if (targetChromeGroupId !== undefined && claimedChromeGroupIds.has(targetChromeGroupId)) {
          targetChromeGroupId = undefined;
        }

        // Smart reuse: adopt an unclaimed native group already holding tabs from this group
        if (targetChromeGroupId === undefined) {
          for (const bt of liveTabs) {
            if (
              bt.groupId !== undefined &&
              bt.groupId !== CHROME_TAB_GROUP_ID_NONE &&
              nativeGroupById.has(bt.groupId) &&
              !claimedChromeGroupIds.has(bt.groupId)
            ) {
              targetChromeGroupId = bt.groupId;
              break;
            }
          }
        }

        let createdFresh = false;
        if (targetChromeGroupId !== undefined) {
          const missingIds = liveTabs
            .filter((bt) => bt.id && bt.groupId !== targetChromeGroupId)
            .map((bt) => bt.id!);
          const nonEmptyMissing = asNonEmptyTabIds(missingIds);
          if (nonEmptyMissing) {
            try {
              targetChromeGroupId = await withChromiumTabEditRetry(() =>
                chrome.tabs.group({ groupId: targetChromeGroupId, tabIds: nonEmptyMissing })
              );
            } catch {
              targetChromeGroupId = await withChromiumTabEditRetry(() =>
                chrome.tabs.group({ createProperties: { windowId }, tabIds: nonEmptyLive })
              );
              createdFresh = true;
            }
          }
        } else {
          targetChromeGroupId = await withChromiumTabEditRetry(() =>
            chrome.tabs.group({ createProperties: { windowId }, tabIds: nonEmptyLive })
          );
          createdFresh = true;
        }

        claimedChromeGroupIds.add(targetChromeGroupId);
        resolvedChromeGroupBySpaceGroup.set(grp.id, targetChromeGroupId);
        nextWindowMappings.push({
          windowId,
          spaceGroupId: grp.id,
          chromeGroupId: targetChromeGroupId,
        });

        // Update title / color / (optional) collapsed only when needed
        const existingNative = createdFresh ? undefined : nativeGroupById.get(targetChromeGroupId);
        const desiredColor = hexToChromeGroupColor(grp.color);
        const desiredCollapsed = collapsedIds.has(grp.id);
        const updateProps: chrome.tabGroups.UpdateProperties = {};
        if (!existingNative || existingNative.title !== grp.title) {
          updateProps.title = grp.title;
        }
        if (!existingNative || existingNative.color !== desiredColor) {
          updateProps.color = desiredColor;
        }
        if (shouldApplyCollapse && (!existingNative || existingNative.collapsed !== desiredCollapsed)) {
          updateProps.collapsed = desiredCollapsed;
        }
        if (Object.keys(updateProps).length > 0) {
          await withChromiumTabEditRetry(() =>
            chrome.tabGroups.update(targetChromeGroupId!, updateProps)
          ).catch(() => {});
        }
      }

      // Step C: Align visual strip order left-to-right using tabGroups.move + tabs.move
      if (!options?.skipReorder) {
        const freshTabs = await chrome.tabs.query({ windowId });
        let cursor = freshTabs.filter((t) => t.pinned).length;
        const groupedOnTop = settings.groupedTabsOnTop !== false;

        type OrderBucket =
          | { kind: 'group'; chromeGroupId: number; tabIds: number[] }
          | { kind: 'ungrouped'; tabIds: number[] };

        const groupBuckets: OrderBucket[] = [];
        for (const grp of spaceGroups) {
          const chromeGroupId = resolvedChromeGroupBySpaceGroup.get(grp.id);
          const tabIds = (groupToLiveTabs.get(grp.id) || []).map((t) => t.id!).filter(Boolean);
          if (chromeGroupId !== undefined && tabIds.length > 0) {
            groupBuckets.push({ kind: 'group', chromeGroupId, tabIds });
          }
        }
        const ungroupedIds = ungroupedLiveTabs.map((t) => t.id!).filter(Boolean);
        const ungroupedBucket: OrderBucket[] =
          ungroupedIds.length > 0 ? [{ kind: 'ungrouped', tabIds: ungroupedIds }] : [];

        const buckets = groupedOnTop
          ? [...groupBuckets, ...ungroupedBucket]
          : [...ungroupedBucket, ...groupBuckets];

        for (const bucket of buckets) {
          if (bucket.kind === 'group') {
            if (typeof chrome.tabGroups.move === 'function') {
              await withChromiumTabEditRetry(() =>
                chrome.tabGroups.move(bucket.chromeGroupId, { index: cursor })
              ).catch(() => {});
            }
            for (let k = 0; k < bucket.tabIds.length; k++) {
              await withChromiumTabEditRetry(() =>
                chrome.tabs.move(bucket.tabIds[k], { index: cursor + k })
              ).catch(() => {});
            }
            cursor += bucket.tabIds.length;
          } else {
            for (const tid of bucket.tabIds) {
              await withChromiumTabEditRetry(() => chrome.tabs.move(tid, { index: cursor })).catch(
                () => {}
              );
              cursor++;
            }
          }
        }
      }

      await replaceWindowChromeGroupMappings(windowId, nextWindowMappings);
    } catch (err) {
      console.warn('[ChromeTabGroups] Failed to push groups to window:', windowId, err);
    } finally {
      await setGroupSyncLock(windowId, false, 250);
      if (!options?.alreadyLocked) {
        await setTransitionLock(windowId, false, 200);
      }
    }
  };

  if (options?.alreadyLocked) {
    await execute();
  } else {
    await withWindowLock(windowId, execute);
  }
}

/**
 * Pushes a Space's tab groups to every open browser window currently showing that Space
 * or hosting live tabs belonging to that Space.
 */
export async function pushSpaceGroupsToAllOpenWindows(
  spaceId: string,
  options?: Omit<PushSpaceGroupsOptions, 'alreadyLocked'>
): Promise<void> {
  if (!(await isChromeTabGroupSyncActive())) return;

  const targetWindowIds = new Set<number>();
  const [winSpaces, spaceTabs] = await Promise.all([
    getAllWindowSpaces(),
    db.tabs.where('spaceId').equals(spaceId).toArray(),
  ]);

  for (const [wId, activeSpace] of winSpaces.entries()) {
    if (activeSpace === spaceId) targetWindowIds.add(wId);
  }
  for (const tab of spaceTabs) {
    if (typeof tab.windowId === 'number' && typeof tab.chromeTabId === 'number') {
      targetWindowIds.add(tab.windowId);
    }
  }

  for (const wId of targetWindowIds) {
    await pushSpaceGroupsToWindow(wId, spaceId, options);
  }
}

/**
 * Fast-path metadata update (title, color, collapsed) directly onto mapped native Chrome groups.
 */
export async function syncGroupMetadataToChrome(
  spaceGroupId: string,
  updates: { title?: string; color?: string; collapsed?: boolean }
): Promise<void> {
  if (!(await isChromeTabGroupSyncActive())) return;
  const mappings = await getAllChromeGroupsForSpaceGroup(spaceGroupId);
  if (mappings.length === 0) return;

  const patch: chrome.tabGroups.UpdateProperties = {};
  if (updates.title !== undefined) patch.title = updates.title;
  if (updates.color !== undefined) patch.color = hexToChromeGroupColor(updates.color);
  if (updates.collapsed !== undefined) patch.collapsed = updates.collapsed;
  if (Object.keys(patch).length === 0) return;

  for (const entry of mappings) {
    await withWindowLock(entry.windowId, async () => {
      await setGroupSyncLock(entry.windowId, true);
      try {
        await withChromiumTabEditRetry(() =>
          chrome.tabGroups.update(entry.chromeGroupId, patch)
        );
      } catch {
        await removeChromeGroupMapping(entry.windowId, entry.chromeGroupId);
      } finally {
        await setGroupSyncLock(entry.windowId, false, 250);
      }
    });
  }
}

/**
 * Ungroups all live tabs belonging to `spaceGroupId` across open windows and clears its mappings.
 */
export async function ungroupSpaceGroupInChrome(spaceGroupId: string): Promise<void> {
  if (!(await isChromeTabGroupSyncActive())) return;
  const mappings = await getAllChromeGroupsForSpaceGroup(spaceGroupId);
  if (mappings.length === 0) return;

  for (const entry of mappings) {
    await withWindowLock(entry.windowId, async () => {
      await setGroupSyncLock(entry.windowId, true);
      try {
        const tabsInGroup = await chrome.tabs.query({
          windowId: entry.windowId,
          groupId: entry.chromeGroupId,
        });
        const nonEmpty = asNonEmptyTabIds(tabsInGroup.map((t) => t.id!).filter(Boolean));
        if (nonEmpty) {
          await withChromiumTabEditRetry(() => chrome.tabs.ungroup(nonEmpty)).catch(() => {});
        }
        await removeChromeGroupMapping(entry.windowId, entry.chromeGroupId);
      } finally {
        await setGroupSyncLock(entry.windowId, false, 250);
      }
    });
  }
}

/**
 * Directly toggles (or sets) a native Chrome Tab Group's collapsed state in a specific window.
 * Works in both independent and synced collapse modes.
 */
export async function toggleChromeGroupCollapsedInWindow(
  spaceGroupId: string,
  windowId: number,
  explicitCollapsed?: boolean
): Promise<boolean | null> {
  if (!(await isChromeTabGroupSyncActive())) return null;

  let chromeGroupId = await getChromeGroupIdForSpaceGroup(windowId, spaceGroupId);
  if (chromeGroupId === null) {
    const grp = await db.tabGroups.get(spaceGroupId);
    if (!grp) return null;
    await pushSpaceGroupsToWindow(windowId, grp.spaceId);
    chromeGroupId = await getChromeGroupIdForSpaceGroup(windowId, spaceGroupId);
    if (chromeGroupId === null) return null;
  }

  let resultCollapsed: boolean | null = null;
  await withWindowLock(windowId, async () => {
    await setGroupSyncLock(windowId, true);
    try {
      const currentGroup = await chrome.tabGroups.get(chromeGroupId!);
      const nextCollapsed =
        explicitCollapsed !== undefined ? explicitCollapsed : !currentGroup.collapsed;
      await withChromiumTabEditRetry(() =>
        chrome.tabGroups.update(chromeGroupId!, { collapsed: nextCollapsed })
      );
      resultCollapsed = nextCollapsed;

      const settings = await getUserSettings();
      if (settings.syncTabGroupCollapseWithStrip) {
        await updateCollapsedTabGroupStates(new Map([[spaceGroupId, nextCollapsed]]));
      }
    } catch {
      await removeChromeGroupMapping(windowId, chromeGroupId!);
      resultCollapsed = null;
    } finally {
      await setGroupSyncLock(windowId, false, 250);
    }
  });

  return resultCollapsed;
}
