import { db } from '@/db';
import { type Tab } from '@/db/schema';
import { decodeRealUrl, extractDomain, isSystemOrExtensionUrl } from '@/utils/urlFilter';
import { getHostWindowId } from '@/utils/chromeWindow';
import { setTransitionLock } from './windowSpaces';
import {
  withWindowLock,
  withMultiWindowLocks,
  markTabsStashedFromStrip,
  unmarkTabsStashedFromStrip,
} from './windowLocks';
import { closeTabs } from './tabOperations';
import {
  isChromeTabGroupSyncActive,
  pushSpaceGroupsToAllOpenWindows,
  pushSpaceGroupsToWindow,
} from './chromeTabGroups';

/**
 * Reorders tabs in Dexie AND synchronously reorders open Chrome tabs in the browser window.
 */
export async function reorderTabsAndSyncBrowser(sortedTabs: Tab[]): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.tabs, async () => {
    for (let i = 0; i < sortedTabs.length; i++) {
      await db.tabs.update(sortedTabs[i].id, {
        order: i,
        updatedAt: now,
      });
    }
  });

  if (sortedTabs.length > 0 && (await isChromeTabGroupSyncActive())) {
    const spaceIds = Array.from(new Set(sortedTabs.map((t) => t.spaceId).filter(Boolean)));
    if (spaceIds.length === 1) {
      await pushSpaceGroupsToAllOpenWindows(spaceIds[0]);
      return;
    }
  }

  try {
    const allBrowserTabs = await chrome.tabs.query({});
    const windowIds = Array.from(
      new Set(
        allBrowserTabs
          .map((t) => t.windowId)
          .filter((id): id is number => typeof id === 'number')
      )
    );

    for (const winId of windowIds) {
      const windowTabs = allBrowserTabs.filter((t) => t.windowId === winId);
      const pinnedCount = windowTabs.filter((t) => t.pinned).length;

      const usedBrowserTabIds = new Set<number>();
      const orderedTabIds: number[] = [];

      for (const st of sortedTabs) {
        let match = windowTabs.find(
          (wt) =>
            wt.id &&
            !usedBrowserTabIds.has(wt.id) &&
            st.chromeTabId &&
            wt.id === st.chromeTabId
        );
        if (!match) {
          const stRealUrl = decodeRealUrl(st.url);
          match = windowTabs.find((wt) => {
            if (!wt.id || usedBrowserTabIds.has(wt.id) || wt.pinned) return false;
            const wtUrl = wt.url || wt.pendingUrl || '';
            if (!wtUrl || isSystemOrExtensionUrl(wtUrl)) return false;
            return decodeRealUrl(wtUrl) === stRealUrl;
          });
        }
        if (match?.id) {
          usedBrowserTabIds.add(match.id);
          orderedTabIds.push(match.id);
        }
      }

      if (orderedTabIds.length > 0) {
        await setTransitionLock(winId, true);
        try {
          try {
            await chrome.tabs.move(orderedTabIds, { index: pinnedCount });
          } catch {
            for (let idx = 0; idx < orderedTabIds.length; idx++) {
              try {
                await chrome.tabs.move(orderedTabIds[idx], { index: pinnedCount + idx });
              } catch {}
            }
          }
        } finally {
          await setTransitionLock(winId, false);
        }
      }
    }
  } catch (err) {
    console.error('Failed to reorder Chrome tabs:', err);
  }
}

export async function sortTabsAlphabetically(tabs: Tab[]): Promise<void> {
  if (!tabs || tabs.length <= 1) return;
  const sorted = [...tabs].sort((a, b) =>
    (a.title || a.url).localeCompare(b.title || b.url, undefined, {
      sensitivity: 'base',
      numeric: true,
    })
  );
  if (sorted.every((t, idx) => t.id === tabs[idx].id)) {
    sorted.reverse();
  }
  await reorderTabsAndSyncBrowser(sorted);
}

export async function sortTabsByDomain(tabs: Tab[]): Promise<void> {
  if (!tabs || tabs.length <= 1) return;
  const sorted = [...tabs].sort((a, b) => {
    const domainA = extractDomain(a.url).toLowerCase();
    const domainB = extractDomain(b.url).toLowerCase();
    if (domainA !== domainB) {
      return domainA.localeCompare(domainB);
    }
    return (a.title || a.url).localeCompare(b.title || b.url, undefined, {
      sensitivity: 'base',
      numeric: true,
    });
  });
  if (sorted.every((t, idx) => t.id === tabs[idx].id)) {
    sorted.reverse();
  }
  await reorderTabsAndSyncBrowser(sorted);
}

export async function closeDuplicateTabs(tabs: Tab[]): Promise<number> {
  if (!tabs || tabs.length <= 1) return 0;

  const hostWinId = await getHostWindowId();
  const openTabWindowMap = new Map<number, number>();
  try {
    const allOpen = await chrome.tabs.query({});
    for (const bt of allOpen) {
      if (typeof bt.id === 'number' && typeof bt.windowId === 'number') {
        openTabWindowMap.set(bt.id, bt.windowId);
      }
    }
  } catch {}

  const groups = new Map<string, Tab[]>();
  for (const t of tabs) {
    const real = decodeRealUrl(t.url).trim();
    let normalized = real;
    try {
      normalized = new URL(real).href;
    } catch {
      normalized = real;
    }
    const list = groups.get(normalized);
    if (list) {
      list.push(t);
    } else {
      groups.set(normalized, [t]);
    }
  }

  const duplicateTabIds: string[] = [];

  for (const group of groups.values()) {
    if (group.length <= 1) continue;

    const scoreTab = (t: Tab): number => {
      if (typeof t.chromeTabId === 'number') {
        const winId = openTabWindowMap.get(t.chromeTabId);
        if (winId !== undefined) {
          return hostWinId && winId === hostWinId ? 3 : 2;
        }
        return 1;
      }
      return 0;
    };

    let keeper = group[0];
    let bestScore = scoreTab(keeper);
    for (let i = 1; i < group.length; i++) {
      const candidateScore = scoreTab(group[i]);
      if (candidateScore > bestScore) {
        keeper = group[i];
        bestScore = candidateScore;
      }
    }

    if (keeper.id !== group[0].id && keeper.order > group[0].order) {
      await db.tabs.update(keeper.id, {
        order: group[0].order,
        updatedAt: Date.now(),
      });
    }

    for (const item of group) {
      if (item.id !== keeper.id) {
        duplicateTabIds.push(item.id);
      }
    }
  }

  if (duplicateTabIds.length > 0) {
    await closeTabs(duplicateTabIds);
  }
  return duplicateTabIds.length;
}

export async function suspendAllTabsInCurrentWindow(): Promise<void> {
  try {
    const winId = await getHostWindowId();
    if (!winId) return;

    const browserTabs = await chrome.tabs.query({ windowId: winId });
    const dashboardUrl = chrome.runtime.getURL('/dashboard.html');

    for (const t of browserTabs) {
      if (!t.id || !t.url) continue;
      if (t.pinned || t.active || t.audible) continue;
      if (t.url.startsWith(dashboardUrl) || t.url.includes('/suspended.html')) continue;

      try {
        const oldTabId = t.id;
        const discarded = await chrome.tabs.discard(oldTabId);
        if (discarded?.id && discarded.id !== oldTabId) {
          await db.tabs
            .where('chromeTabId')
            .equals(oldTabId)
            .modify({ chromeTabId: discarded.id, updatedAt: Date.now() });
        }
      } catch {}
    }
  } catch (e) {
    console.warn('Failed to discard all tabs:', e);
  }
}

export async function reloadAllTabsInCurrentWindow(): Promise<void> {
  try {
    const winId = await getHostWindowId();
    if (!winId) return;

    const browserTabs = await chrome.tabs.query({ windowId: winId });
    const dashboardUrl = chrome.runtime.getURL('/dashboard.html');

    for (const t of browserTabs) {
      if (!t.id || !t.url) continue;
      if (t.url.startsWith(dashboardUrl)) continue;

      try {
        if (t.url.includes('/suspended.html')) {
          const cleanUrl = decodeRealUrl(t.url);
          if (cleanUrl && cleanUrl !== t.url) {
            await chrome.tabs.update(t.id, { url: cleanUrl });
            continue;
          }
        }
        await chrome.tabs.reload(t.id);
      } catch {}
    }
  } catch (e) {
    console.warn('Failed to reload all tabs:', e);
  }
}

function urlsEquivalent(a: string, b: string): boolean {
  const realA = decodeRealUrl(a).trim();
  const realB = decodeRealUrl(b).trim();
  if (!realA || !realB) return false;
  if (realA === realB) return true;
  try {
    return new URL(realA).href === new URL(realB).href;
  } catch {
    return false;
  }
}

/**
 * Closes one or more open tabs from Chrome's top tab strip while keeping
 * their tab records saved inside the Space as dormant tabs (0 RAM, 0 tab-strip clutter).
 * Serialized via cross-context window locks + session-persisted stashed tab IDs so
 * concurrent loading-tab syncs in the Background Service Worker never delete saved tabs.
 */
export async function closeTabsFromStripKeepInSpace(
  tabIds: string[],
  chromeTabIdHints?: Record<string, number>
): Promise<void> {
  if (!tabIds || tabIds.length === 0) return;
  const dashboardUrl = chrome.runtime.getURL('/dashboard.html');
  const currentWindowId = (await getHostWindowId()) ?? undefined;

  const isDashTab = (t: chrome.tabs.Tab) =>
    Boolean(t.url?.startsWith(dashboardUrl) || t.pendingUrl?.startsWith(dashboardUrl));

  const candidateWindowIds = new Set<number>();
  if (typeof currentWindowId === 'number') {
    candidateWindowIds.add(currentWindowId);
  }
  try {
    const [initialRecords, initialBrowserTabs] = await Promise.all([
      db.tabs.where('id').anyOf(tabIds).toArray(),
      chrome.tabs.query({}).catch(() => [] as chrome.tabs.Tab[]),
    ]);
    const hintedIds = new Set<number>(
      Object.values(chromeTabIdHints || {}).filter((v): v is number => typeof v === 'number')
    );
    const recChromeIds = new Set<number>(
      initialRecords
        .map((r) => r.chromeTabId)
        .filter((v): v is number => typeof v === 'number')
    );
    for (const r of initialRecords) {
      if (typeof r.windowId === 'number') candidateWindowIds.add(r.windowId);
    }
    for (const bt of initialBrowserTabs) {
      if (typeof bt.windowId !== 'number' || !bt.id) continue;
      if (recChromeIds.has(bt.id) || hintedIds.has(bt.id)) {
        candidateWindowIds.add(bt.windowId);
      }
    }
  } catch {}

  await withMultiWindowLocks(candidateWindowIds, async () => {
    let allBrowserTabs: chrome.tabs.Tab[] = [];
    try {
      allBrowserTabs = await chrome.tabs.query({});
    } catch {}

    const allStoredTabs = await db.tabs.toArray();
    const targetSet = new Set(tabIds);
    const otherRecords = allStoredTabs.filter((r) => !targetSet.has(r.id));
    const claimedByOtherRecords = new Set<number>(
      otherRecords
        .map((r) => r.chromeTabId)
        .filter((id): id is number => typeof id === 'number')
    );

    const recordMap = new Map(allStoredTabs.map((r) => [r.id, r]));
    const matchedBrowserTabByRecord = new Map<string, chrome.tabs.Tab>();
    const browserTabIdsToClose: number[] = [];
    const existingTargetIds: string[] = [];

    for (const id of tabIds) {
      const record = recordMap.get(id);
      if (!record) continue;
      existingTargetIds.push(id);

      const realUrl = decodeRealUrl(record.url);
      let matchedTab: chrome.tabs.Tab | undefined;

      // 1. Exact match by stored chromeTabId
      if (record.chromeTabId && !claimedByOtherRecords.has(record.chromeTabId)) {
        const match = allBrowserTabs.find((t) => t.id === record.chromeTabId);
        if (match?.id && !match.pinned && !isDashTab(match)) {
          matchedTab = match;
        }
      }

      // 2. Fallback match by live UI resolvedChromeTabId hint (e.g. swapped/discarded before DB sync)
      const hintedTabId = chromeTabIdHints?.[id];
      if (!matchedTab && hintedTabId && !claimedByOtherRecords.has(hintedTabId)) {
        const match = allBrowserTabs.find((t) => t.id === hintedTabId);
        if (match?.id && !match.pinned && !isDashTab(match)) {
          matchedTab = match;
        }
      }

      // 3. Fallback match by decoded / normalized URL against url or pendingUrl
      if (!matchedTab && realUrl) {
        const preferredWinId = record.windowId || currentWindowId;
        const match = allBrowserTabs.find((t) => {
          if (!t.id || t.pinned || claimedByOtherRecords.has(t.id) || isDashTab(t)) return false;
          const rawUrl = t.url || t.pendingUrl || '';
          if (!rawUrl) return false;
          if (preferredWinId && t.windowId !== preferredWinId) return false;
          return (
            urlsEquivalent(t.url || '', realUrl) ||
            urlsEquivalent(t.pendingUrl || '', realUrl)
          );
        });
        if (match?.id) {
          matchedTab = match;
        }
      }

      if (matchedTab?.id) {
        matchedBrowserTabByRecord.set(id, matchedTab);
        browserTabIdsToClose.push(matchedTab.id);
        allBrowserTabs = allBrowserTabs.filter((t) => t.id !== matchedTab!.id);
      }
    }

    if (existingTargetIds.length === 0) return;

    // 1. Persist stashed browser tab IDs across extension contexts BEFORE touching DB or removing tabs
    if (browserTabIdsToClose.length > 0) {
      await markTabsStashedFromStrip(browserTabIdsToClose);
    }

    // 2. Atomically unlink chromeTabId and windowId in Dexie BEFORE closing physical browser tabs
    await db.transaction('rw', db.tabs, async () => {
      await db.tabs
        .where('id')
        .anyOf(existingTargetIds)
        .modify({ chromeTabId: undefined, windowId: undefined });
    });

    // 3. Close physical browser tabs while still holding the window lock(s)
    const failedTabIds: number[] = [];
    if (browserTabIdsToClose.length > 0) {
      try {
        await chrome.tabs.remove(browserTabIdsToClose);
      } catch {
        for (const bId of browserTabIdsToClose) {
          try {
            await chrome.tabs.remove(bId);
          } catch {
            const stillOpen = await chrome.tabs.get(bId).catch(() => null);
            if (stillOpen?.id) {
              failedTabIds.push(stillOpen.id);
            }
          }
        }
      }
    }

    // 4. Restore runtime binding only if Chrome refused to close a tab; ensure closed tabs stay dormant
    if (failedTabIds.length > 0) {
      await unmarkTabsStashedFromStrip(failedTabIds);
      const failedSet = new Set(failedTabIds);
      for (const [recId, bt] of matchedBrowserTabByRecord.entries()) {
        if (bt.id && failedSet.has(bt.id)) {
          await db.tabs.update(recId, {
            chromeTabId: bt.id,
            windowId: bt.windowId,
          });
        }
      }
    }

    const closedRecordIds = existingTargetIds.filter((recId) => {
      const bt = matchedBrowserTabByRecord.get(recId);
      return !bt?.id || !failedTabIds.includes(bt.id);
    });
    if (closedRecordIds.length > 0) {
      await db.tabs
        .where('id')
        .anyOf(closedRecordIds)
        .modify({ chromeTabId: undefined, windowId: undefined });
    }
  });
}

/**
 * Opens one or more selected (closed/dormant or other-window) tabs directly
 * into the current browser window's tab strip.
 */
export async function openTabsInCurrentWindow(tabIds: string[]): Promise<void> {
  if (!tabIds || tabIds.length === 0) return;
  const winId = await getHostWindowId();
  if (!winId) return;

  await withWindowLock(winId, async () => {
    const dashboardUrl = chrome.runtime.getURL('/dashboard.html');
    const records = await db.tabs.where('id').anyOf(tabIds).sortBy('order');
    if (records.length === 0) return;

    let allBrowserTabs: chrome.tabs.Tab[] = [];
    try {
      allBrowserTabs = await chrome.tabs.query({});
    } catch {}

    const openByTabId = new Map<number, chrome.tabs.Tab>();
    for (const bt of allBrowserTabs) {
      if (typeof bt.id === 'number') {
        openByTabId.set(bt.id, bt);
      }
    }

    const usedBrowserTabIds = new Set<number>();
    for (const rec of records) {
      if (typeof rec.chromeTabId === 'number' && openByTabId.has(rec.chromeTabId)) {
        usedBrowserTabIds.add(rec.chromeTabId);
      }
    }

    const groupedSpaceIds = new Set<string>();
    for (const rec of records) {
      if (rec.groupId && rec.spaceId) groupedSpaceIds.add(rec.spaceId);
      const realUrl = decodeRealUrl(rec.url);
      if (!realUrl) continue;

      let liveTab =
        typeof rec.chromeTabId === 'number' ? openByTabId.get(rec.chromeTabId) : undefined;

      if (!liveTab) {
        liveTab = allBrowserTabs.find((bt) => {
          if (!bt.id || bt.pinned || bt.windowId !== winId || usedBrowserTabIds.has(bt.id)) {
            return false;
          }
          const raw = bt.url || bt.pendingUrl || '';
          if (!raw || raw.startsWith(dashboardUrl)) return false;
          return (
            urlsEquivalent(bt.url || '', realUrl) ||
            urlsEquivalent(bt.pendingUrl || '', realUrl)
          );
        });
        if (liveTab?.id) {
          usedBrowserTabIds.add(liveTab.id);
        }
      }

      if (liveTab && liveTab.id) {
        if (liveTab.windowId === winId) {
          await db.tabs.update(rec.id, {
            chromeTabId: liveTab.id,
            windowId: winId,
          });
          if (records.length === 1) {
            await chrome.tabs.update(liveTab.id, { active: true }).catch(() => {});
          }
          continue;
        }

        try {
          await chrome.tabs.move(liveTab.id, { windowId: winId, index: -1 });
          await db.tabs.update(rec.id, {
            chromeTabId: liveTab.id,
            windowId: winId,
          });
          continue;
        } catch {}
      }

      try {
        const created = await chrome.tabs.create({
          windowId: winId,
          url: realUrl,
          active: records.length === 1,
        });
        if (created.id) {
          usedBrowserTabIds.add(created.id);
          await db.tabs.update(rec.id, {
            chromeTabId: created.id,
            windowId: winId,
          });
        }
      } catch {}
    }

    for (const sId of groupedSpaceIds) {
      await pushSpaceGroupsToWindow(winId, sId, { alreadyLocked: true });
    }
  });
}
