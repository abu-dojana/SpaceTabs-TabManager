import { db } from '@/db';
import { type Tab, type TabGroup, UNSAVED_SPACE_ID } from '@/db/schema';
import { recordTombstone } from '@/services/driveSync';
import { getUserSettings } from '@/services/settings';
import { decodeRealUrl, isSystemOrExtensionUrl } from '@/utils/urlFilter';
import {
  getStashedTabIds,
  isGroupSyncing,
  isTabOrWindowClosing,
  isTransitioning,
  markTabsStashedFromStrip,
  withWindowLock,
} from '../windowLocks';
import { getWindowActiveSpaceId } from '../windowSpaces';
import { isChromeTabGroupSyncActive } from './permissions';
import {
  getChromeGroupMappingByChromeId,
  getChromeGroupMappings,
  removeChromeGroupMapping,
  replaceWindowChromeGroupMappings,
  updateCollapsedTabGroupStates,
} from './sessionMap';
import {
  CHROME_TAB_GROUP_ID_NONE,
  chromeGroupColorToHex,
  isSameChromeGroupColor,
  type ChromeGroupMappingEntry,
} from './types';

const pullDebounceTimers = new Map<number, ReturnType<typeof setTimeout>>();

export function cancelScheduledChromeGroupPull(windowId: number): void {
  const timer = pullDebounceTimers.get(windowId);
  if (timer) {
    clearTimeout(timer);
    pullDebounceTimers.delete(windowId);
  }
}

/**
 * Debounces inbound Chrome Tab Group reconciliation per window so rapid multi-tab drags
 * or live typing inside Chrome's native group-name bubble coalesce cleanly.
 */
export function schedulePullChromeGroupsForWindow(windowId: number, delayMs = 350): void {
  if (!windowId || windowId < 0) return;
  cancelScheduledChromeGroupPull(windowId);
  pullDebounceTimers.set(
    windowId,
    setTimeout(() => {
      pullDebounceTimers.delete(windowId);
      pullChromeGroupsForWindow(windowId).catch((err) => {
        console.warn('[ChromeTabGroups] Debounced pull failed:', err);
      });
    }, delayMs)
  );
}

function getTabRawUrl(bt: chrome.tabs.Tab): string {
  return bt.url || bt.pendingUrl || '';
}

function isManageableTab(bt: chrome.tabs.Tab, dashboardUrl: string): boolean {
  if (!bt.id || bt.pinned) return false;
  const raw = getTabRawUrl(bt);
  if (!raw || raw.startsWith(dashboardUrl)) return false;
  if (isSystemOrExtensionUrl(raw)) return false;
  return true;
}

export interface PullChromeGroupsOptions {
  alreadyLocked?: boolean;
  pruneRemovedGroups?: boolean;
}

/**
 * Reconciles native Chrome Tab Groups inside `windowId` back into Dexie (`db.tabGroups` + `db.tabs.groupId`).
 * Strictly inbound: never triggers outbound pushes back to Chrome, and never touches dormant or other-window tabs.
 */
export async function pullChromeGroupsForWindow(
  windowId: number,
  options?: PullChromeGroupsOptions
): Promise<void> {
  if (!(await isChromeTabGroupSyncActive())) return;
  if (isTabOrWindowClosing(undefined, windowId)) return;
  if (!options?.alreadyLocked) {
    if ((await isTransitioning(windowId)) || (await isGroupSyncing(windowId))) return;
  }

  const execute = async () => {
    if (isTabOrWindowClosing(undefined, windowId)) return;
    if (!options?.alreadyLocked) {
      if ((await isTransitioning(windowId)) || (await isGroupSyncing(windowId))) return;
    }

    try {
      const win = await chrome.windows.get(windowId);
      if (win.type !== 'normal') return;
    } catch {
      return;
    }

    const activeSpaceId = await getWindowActiveSpaceId(windowId);
    if (!activeSpaceId) return;

    const dashboardUrl = chrome.runtime.getURL('/dashboard.html');
    const [windowTabs, nativeGroups, spaceGroups, spaceTabs, activeSpace, settings, allMappings, stashedIds] =
      await Promise.all([
        chrome.tabs.query({ windowId }),
        chrome.tabGroups.query({ windowId }).catch(() => [] as chrome.tabGroups.TabGroup[]),
        db.tabGroups.where('spaceId').equals(activeSpaceId).sortBy('order'),
        db.tabs.where('spaceId').equals(activeSpaceId).sortBy('order'),
        db.spaces.get(activeSpaceId),
        getUserSettings(),
        getChromeGroupMappings(),
        getStashedTabIds(),
      ]);

    const manageableTabs = windowTabs.filter((bt) => isManageableTab(bt, dashboardUrl));
    const usedRecordIds = new Set<string>();
    const liveTabToRecord = new Map<number, Tab>();

    // Pass 1: Match manageable live tabs to Dexie records by exact chromeTabId
    for (const bt of manageableTabs) {
      if (!bt.id) continue;
      const rec = spaceTabs.find((t) => !usedRecordIds.has(t.id) && t.chromeTabId === bt.id);
      if (rec) {
        usedRecordIds.add(rec.id);
        liveTabToRecord.set(bt.id, rec);
      }
    }

    // Pass 2: Fallback match by decoded URL
    for (const bt of manageableTabs) {
      if (!bt.id || liveTabToRecord.has(bt.id)) continue;
      const btReal = decodeRealUrl(getTabRawUrl(bt));
      if (!btReal) continue;
      const rec = spaceTabs.find(
        (t) =>
          !usedRecordIds.has(t.id) &&
          decodeRealUrl(t.url) === btReal &&
          (!t.windowId || t.windowId === windowId)
      );
      if (rec) {
        usedRecordIds.add(rec.id);
        liveTabToRecord.set(bt.id, rec);
      }
    }

    const groupById = new Map<string, TabGroup>(spaceGroups.map((g) => [g.id, g]));
    const prevByChromeGroupId = new Map<number, string>();
    const prevMappedSpaceGroupIds = new Set<string>();
    const preservedOtherSpaceMappings: ChromeGroupMappingEntry[] = [];
    const nativeGroupIdSet = new Set(nativeGroups.map((g) => g.id));

    for (const entry of allMappings) {
      if (entry.windowId !== windowId) continue;
      if (groupById.has(entry.spaceGroupId)) {
        prevByChromeGroupId.set(entry.chromeGroupId, entry.spaceGroupId);
        prevMappedSpaceGroupIds.add(entry.spaceGroupId);
      } else if (nativeGroupIdSet.has(entry.chromeGroupId)) {
        preservedOtherSpaceMappings.push(entry);
      }
    }

    // Sort native groups left-to-right by the lowest tab index of their live tabs
    const groupMinIndex = new Map<number, number>();
    const nativeGroupTabs = new Map<number, { bt: chrome.tabs.Tab; rec: Tab }[]>();
    for (const bt of manageableTabs) {
      if (!bt.id) continue;
      const rec = liveTabToRecord.get(bt.id);
      if (!rec) continue;
      if (bt.groupId !== undefined && bt.groupId !== CHROME_TAB_GROUP_ID_NONE) {
        const list = nativeGroupTabs.get(bt.groupId) || [];
        list.push({ bt, rec });
        nativeGroupTabs.set(bt.groupId, list);
        const curMin = groupMinIndex.get(bt.groupId);
        if (curMin === undefined || bt.index < curMin) {
          groupMinIndex.set(bt.groupId, bt.index);
        }
      }
    }

    const sortedNativeGroups = [...nativeGroups].sort(
      (a, b) => (groupMinIndex.get(a.id) ?? 99999) - (groupMinIndex.get(b.id) ?? 99999)
    );

    const now = Date.now();
    const claimedSpaceGroupIds = new Set<string>();
    const nextWindowMappings: ChromeGroupMappingEntry[] = [...preservedOtherSpaceMappings];
    const orderedMappedSpaceGroupIds: string[] = [];
    const collapseUpdates = new Map<string, boolean>();

    let nextOrder =
      spaceGroups.length > 0 ? Math.max(...spaceGroups.map((g) => g.order)) + 1 : 0;

    const groupsToAdd: TabGroup[] = [];
    const groupUpdates: { id: string; changes: Partial<TabGroup> }[] = [];
    const tabGroupChanges = new Map<string, string | undefined>();

    for (const cg of sortedNativeGroups) {
      const members = nativeGroupTabs.get(cg.id);
      if (!members || members.length === 0) continue;

      let spaceGroupId = prevByChromeGroupId.get(cg.id);
      if (spaceGroupId && (!groupById.has(spaceGroupId) || claimedSpaceGroupIds.has(spaceGroupId))) {
        spaceGroupId = undefined;
      }

      const incomingTitle = (cg.title || '').trim();
      const incomingHex = chromeGroupColorToHex(cg.color);

      // Smart Adoption:
      // 1. Reuse an unclaimed Dexie TabGroup already assigned to these tabs (majority vote)
      // 2. Fallback: match an unclaimed Dexie TabGroup with the same non-empty title
      //    (e.g. reopening a closed group from Chrome/Brave's Saved Tab Groups bar while tabs load)
      if (!spaceGroupId) {
        const voteCounts = new Map<string, number>();
        for (const { rec } of members) {
          if (rec.groupId && groupById.has(rec.groupId) && !claimedSpaceGroupIds.has(rec.groupId)) {
            voteCounts.set(rec.groupId, (voteCounts.get(rec.groupId) || 0) + 1);
          }
        }
        let bestId: string | undefined;
        let bestVotes = 0;
        for (const [candidateId, votes] of voteCounts.entries()) {
          if (votes > bestVotes) {
            bestVotes = votes;
            bestId = candidateId;
          }
        }
        if (bestId) {
          spaceGroupId = bestId;
        } else if (incomingTitle) {
          const lowerTitle = incomingTitle.toLowerCase();
          const titleMatch = spaceGroups.find(
            (g) =>
              !claimedSpaceGroupIds.has(g.id) &&
              !prevMappedSpaceGroupIds.has(g.id) &&
              g.title.trim().toLowerCase() === lowerTitle
          );
          if (titleMatch) {
            spaceGroupId = titleMatch.id;
          }
        }
      }

      if (!spaceGroupId) {
        const createdGroup: TabGroup = {
          id: crypto.randomUUID(),
          spaceId: activeSpaceId,
          title: incomingTitle || 'Untitled Group',
          color: incomingHex,
          order: nextOrder++,
          createdAt: now,
          updatedAt: now,
        };
        spaceGroupId = createdGroup.id;
        groupsToAdd.push(createdGroup);
        groupById.set(createdGroup.id, createdGroup);
      } else {
        const existing = groupById.get(spaceGroupId)!;
        const patch: Partial<TabGroup> = {};
        if (incomingTitle && incomingTitle !== existing.title) {
          patch.title = incomingTitle;
        }
        if (!isSameChromeGroupColor(existing.color, cg.color)) {
          patch.color = incomingHex;
        }
        if (Object.keys(patch).length > 0) {
          patch.updatedAt = now;
          groupUpdates.push({ id: spaceGroupId, changes: patch });
        }
      }

      claimedSpaceGroupIds.add(spaceGroupId);
      orderedMappedSpaceGroupIds.push(spaceGroupId);
      nextWindowMappings.push({
        windowId,
        spaceGroupId,
        chromeGroupId: cg.id,
      });

      if (settings.syncTabGroupCollapseWithStrip) {
        collapseUpdates.set(spaceGroupId, Boolean(cg.collapsed));
      }

      for (const { rec } of members) {
        if (rec.groupId !== spaceGroupId) {
          tabGroupChanges.set(rec.id, spaceGroupId);
        }
      }
    }

    // Detect live tabs in THIS window that were ungrouped in Chrome's strip
    for (const bt of manageableTabs) {
      if (!bt.id) continue;
      if (bt.groupId !== undefined && bt.groupId !== CHROME_TAB_GROUP_ID_NONE) continue;
      const rec = liveTabToRecord.get(bt.id);
      if (!rec || !rec.groupId) continue;
      // Only clear groupId if that group was actively mapped in this window
      if (prevMappedSpaceGroupIds.has(rec.groupId)) {
        tabGroupChanges.set(rec.id, undefined);
      }
    }

    // Detect native group reordering in Chrome's strip
    if (orderedMappedSpaceGroupIds.length > 1) {
      const existingOrders = orderedMappedSpaceGroupIds
        .map((id) => groupById.get(id)?.order ?? 0);
      const isAlreadyOrdered = existingOrders.every(
        (val, idx) => idx === 0 || val >= existingOrders[idx - 1]
      );
      if (!isAlreadyOrdered) {
        const sortedSlots = [...existingOrders].sort((a, b) => a - b);
        for (let i = 0; i < orderedMappedSpaceGroupIds.length; i++) {
          const id = orderedMappedSpaceGroupIds[i];
          const grp = groupById.get(id);
          if (grp && grp.order !== sortedSlots[i]) {
            groupUpdates.push({ id, changes: { order: sortedSlots[i], updatedAt: now } });
          }
        }
      }
    }

    // Commit group & tab updates atomically to Dexie
    if (groupsToAdd.length > 0 || groupUpdates.length > 0 || tabGroupChanges.size > 0) {
      await db.transaction('rw', [db.tabGroups, db.tabs], async () => {
        if (groupsToAdd.length > 0) {
          await db.tabGroups.bulkAdd(groupsToAdd);
        }
        for (const u of groupUpdates) {
          await db.tabGroups.update(u.id, u.changes);
        }
        for (const [tabId, nextGroupId] of tabGroupChanges.entries()) {
          await db.tabs
            .where('id')
            .equals(tabId)
            .modify((t) => {
              if (nextGroupId) {
                t.groupId = nextGroupId;
              } else {
                delete t.groupId;
              }
              t.updatedAt = now;
            });
        }
      });
    }

    // Sync collapse states into chrome.storage.local when 2-way collapse sync is enabled
    if (settings.syncTabGroupCollapseWithStrip && collapseUpdates.size > 0) {
      await updateCollapsedTabGroupStates(collapseUpdates);
    }

    // Safe cleanup of native groups removed in Chrome (e.g., native Ungroup or Close Group)
    if (options?.pruneRemovedGroups !== false) {
      const isSavedSpace = Boolean(
        activeSpace && !activeSpace.isUnsaved && activeSpaceId !== UNSAVED_SPACE_ID
      );
      for (const [prevChromeId, prevSpaceGroupId] of prevByChromeGroupId.entries()) {
        if (nativeGroupIdSet.has(prevChromeId)) continue;
        if (claimedSpaceGroupIds.has(prevSpaceGroupId)) continue;

        // Verify window is still open and not closing before deleting any group
        if (isTabOrWindowClosing(undefined, windowId)) continue;
        let winStillOpen = true;
        try {
          await chrome.windows.get(windowId);
        } catch {
          winStillOpen = false;
        }
        if (!winStillOpen) continue;

        // Check surviving tabs across ALL windows and dormant records in Dexie
        const remainingTabs = await db.tabs
          .where('groupId')
          .equals(prevSpaceGroupId)
          .toArray();
        if (remainingTabs.length > 0) continue;

        // Never delete if any live tab from this group was just stashed from strip
        const hadStashedTab = spaceTabs.some(
          (t) =>
            t.groupId === prevSpaceGroupId &&
            typeof t.chromeTabId === 'number' &&
            stashedIds.has(t.chromeTabId)
        );
        if (hadStashedTab) continue;

        await db.tabGroups.delete(prevSpaceGroupId);
        if (isSavedSpace) {
          await recordTombstone(prevSpaceGroupId, 'tab_groups');
        }
      }
    }

    await replaceWindowChromeGroupMappings(windowId, nextWindowMappings);
  };

  if (options?.alreadyLocked) {
    await execute();
  } else {
    await withWindowLock(windowId, execute);
  }
}

/**
 * Immediate (0ms) handler for `chrome.tabGroups.onRemoved`.
 * Distinguishes native "Close group" (member tabs closed -> stash as dormant across both
 * Saved Spaces and Unsaved Sessions) from native "Ungroup" (member tabs remain open)
 * and "Move group to new window" (member tabs remain open in another window).
 */
export async function handleNativeGroupRemoved(
  group: chrome.tabGroups.TabGroup
): Promise<void> {
  if (!(await isChromeTabGroupSyncActive())) return;

  const mapping = await getChromeGroupMappingByChromeId(group.id, group.windowId);
  if (!mapping) {
    if (typeof group.windowId === 'number' && group.windowId >= 0) {
      if (isTabOrWindowClosing(undefined, group.windowId)) return;
      if ((await isTransitioning(group.windowId)) || (await isGroupSyncing(group.windowId))) {
        return;
      }
      schedulePullChromeGroupsForWindow(group.windowId);
    }
    return;
  }

  const { windowId: mappedWindowId, spaceGroupId } = mapping;

  if (isTabOrWindowClosing(undefined, mappedWindowId)) {
    await removeChromeGroupMapping(mappedWindowId, group.id);
    return;
  }
  if ((await isTransitioning(mappedWindowId)) || (await isGroupSyncing(mappedWindowId))) {
    return;
  }

  const classifyMembers = async () => {
    const [memberTabs, allOpenTabs] = await Promise.all([
      db.tabs.where('groupId').equals(spaceGroupId).toArray(),
      chrome.tabs.query({}).catch(() => [] as chrome.tabs.Tab[]),
    ]);
    const openTabById = new Map<number, chrome.tabs.Tab>();
    for (const bt of allOpenTabs) {
      if (typeof bt.id === 'number') {
        openTabById.set(bt.id, bt);
      }
    }

    const liveWindowMembers = memberTabs.filter(
      (t) =>
        typeof t.chromeTabId === 'number' &&
        (!t.windowId || t.windowId === mappedWindowId)
    );

    const closedMembers: Tab[] = [];
    const stillOpenInSameWindow: Tab[] = [];
    const movedToOtherWindow: Tab[] = [];

    for (const rec of liveWindowMembers) {
      const openTab = openTabById.get(rec.chromeTabId!);
      if (!openTab) {
        closedMembers.push(rec);
      } else if (openTab.windowId === mappedWindowId) {
        stillOpenInSameWindow.push(rec);
      } else {
        movedToOtherWindow.push(rec);
      }
    }

    return { closedMembers, stillOpenInSameWindow, movedToOtherWindow };
  };

  // Pre-lock race guard: immediately protect closed group tabs before waiting on withWindowLock
  // so any concurrently executing performSyncWindowTabs unlinks them instead of deleting them.
  const preCheck = await classifyMembers();
  if (
    preCheck.closedMembers.length > 0 &&
    preCheck.stillOpenInSameWindow.length === 0 &&
    preCheck.movedToOtherWindow.length === 0
  ) {
    await markTabsStashedFromStrip(preCheck.closedMembers.map((t) => t.chromeTabId!));
  }

  await withWindowLock(mappedWindowId, async () => {
    if (isTabOrWindowClosing(undefined, mappedWindowId)) {
      await removeChromeGroupMapping(mappedWindowId, group.id);
      return;
    }
    if ((await isTransitioning(mappedWindowId)) || (await isGroupSyncing(mappedWindowId))) {
      return;
    }

    const { closedMembers, stillOpenInSameWindow, movedToOtherWindow } = await classifyMembers();

    // Case A: Native "Close group" -> stash closed member tabs as dormant, keep TabGroup intact
    if (
      closedMembers.length > 0 &&
      stillOpenInSameWindow.length === 0 &&
      movedToOtherWindow.length === 0
    ) {
      await markTabsStashedFromStrip(closedMembers.map((t) => t.chromeTabId!));
      await db.transaction('rw', db.tabs, async () => {
        await db.tabs
          .where('id')
          .anyOf(closedMembers.map((t) => t.id))
          .modify({ chromeTabId: undefined, windowId: undefined });
      });
      await removeChromeGroupMapping(mappedWindowId, group.id);
      return;
    }

    // Case B: Native "Ungroup" -> tabs remained open in this window; reconcile ungrouping cleanly
    if (stillOpenInSameWindow.length > 0) {
      await pullChromeGroupsForWindow(mappedWindowId, { alreadyLocked: true });
      return;
    }

    // Case C: Moved to another window OR already safely unlinked by concurrent sync after preCheck
    if (movedToOtherWindow.length > 0 || preCheck.closedMembers.length > 0) {
      await removeChromeGroupMapping(mappedWindowId, group.id);
      return;
    }

    await removeChromeGroupMapping(mappedWindowId, group.id);
  });
}
