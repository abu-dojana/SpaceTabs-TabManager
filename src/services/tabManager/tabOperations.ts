import { db } from '@/db';
import { type Tab, UNSAVED_SPACE_ID } from '@/db/schema';
import { decodeRealUrl } from '@/utils/urlFilter';
import { getHostWindowId } from '@/utils/chromeWindow';
import { recordTombstones } from '@/services/driveSync';
import {
  ensureWindowUnsavedSpace,
  getAllWindowSpaces,
  setPendingNewWindowSpace,
  setTransitionLock,
  setWindowActiveSpaceId,
  withWindowLock,
} from './windowSpaces';
import { syncWindowTabsToUnsaved } from './tabSync';
import { setGroupSyncLock } from './windowLocks';
import { pushSpaceGroupsToWindow } from './chromeTabGroups';

/**
 * Single Tab Click: Focus if already open, or create new tab
 */
export async function focusOrOpenTab(url: string, windowId?: number) {
  const realUrl = decodeRealUrl(url);
  const tabs = await chrome.tabs.query({ currentWindow: true });

  const existingTab = tabs.find((t) => decodeRealUrl(t.url) === realUrl);
  if (existingTab?.id) {
    await chrome.tabs.update(existingTab.id, { active: true });
    if (existingTab.windowId) {
      try {
        await chrome.windows.update(existingTab.windowId, { focused: true });
      } catch {}
    }
  } else {
    await chrome.tabs.create({
      url: realUrl,
      windowId,
      active: true,
    });
  }
}

/**
 * Locates an existing open tab across ANY window, activates it,
 * and brings its window to the foreground.
 * If not currently open anywhere, creates it in the current window.
 */
export async function locateOrOpenTab(tabRecord: {
  id: string;
  url: string;
  chromeTabId?: number;
  windowId?: number;
}) {
  const realUrl = decodeRealUrl(tabRecord.url);
  const dashboardUrl = chrome.runtime.getURL('/dashboard.html');

  // 1. Check if the tab's recorded chromeTabId is still open
  if (tabRecord.chromeTabId) {
    try {
      const liveTab = await chrome.tabs.get(tabRecord.chromeTabId);
      if (liveTab && liveTab.id) {
        const isSuspendedPlaceholder = Boolean(liveTab.url?.includes('/suspended.html'));
        await chrome.tabs.update(
          liveTab.id,
          isSuspendedPlaceholder ? { active: true, url: realUrl } : { active: true }
        );
        if (liveTab.windowId) {
          await chrome.windows.update(liveTab.windowId, { focused: true });
        }
        return;
      }
    } catch {
      // Tab may have been closed or reloaded
    }
  }

  // 2. Search across ALL open windows for a tab matching realUrl
  try {
    const allTabs = await chrome.tabs.query({});
    const match = allTabs.find((t) => {
      if (!t.url) return false;
      if (t.url.startsWith(dashboardUrl)) return false;
      const tabReal = decodeRealUrl(t.url);
      const tabPending = decodeRealUrl(t.pendingUrl || '');
      return tabReal === realUrl || tabPending === realUrl;
    });

    if (match && match.id) {
      const isSuspendedPlaceholder = Boolean(match.url?.includes('/suspended.html'));
      await chrome.tabs.update(
        match.id,
        isSuspendedPlaceholder ? { active: true, url: realUrl } : { active: true }
      );
      if (match.windowId) {
        await chrome.windows.update(match.windowId, { focused: true });
      }
      await db.tabs.update(tabRecord.id, {
        chromeTabId: match.id,
        windowId: match.windowId,
        updatedAt: Date.now(),
      });
      return;
    }
  } catch (err) {
    console.error('Failed to locate tab across windows:', err);
  }

  // 3. Not currently open anywhere: open it in current window
  try {
    const winId = await getHostWindowId();
    const spawnAndBind = async () => {
      const newTab = await chrome.tabs.create({
        url: realUrl,
        windowId: winId || undefined,
        active: true,
      });
      if (newTab.id && winId) {
        await db.tabs.update(tabRecord.id, { chromeTabId: newTab.id, windowId: winId, updatedAt: Date.now() });
        const rec = await db.tabs.get(tabRecord.id);
        if (rec?.groupId && rec.spaceId) await pushSpaceGroupsToWindow(winId, rec.spaceId, { alreadyLocked: true });
      }
    };
    if (winId) await withWindowLock(winId, spawnAndBind);
    else await spawnAndBind();
  } catch (err) {
    console.error('Failed to open tab:', err);
  }
}

/**
 * Opens a single tab in a brand-new Chrome window.
 * If the tab is currently open, moves it to the new window and preserves its Space binding.
 */
export async function openTabInNewWindow(tab: {
  id: string;
  url: string;
  chromeTabId?: number;
}) {
  const realUrl = decodeRealUrl(tab.url);
  const record = await db.tabs.get(tab.id);
  const space = record?.spaceId ? await db.spaces.get(record.spaceId) : undefined;
  const savedSpaceId = space && !space.isUnsaved ? space.id : null;

  if (savedSpaceId) {
    await setPendingNewWindowSpace(savedSpaceId);
  }

  try {
    const dashboardUrl = chrome.runtime.getURL('/dashboard.html');
    const targetChromeTabId = tab.chromeTabId || record?.chromeTabId;
    let liveTab = targetChromeTabId
      ? await chrome.tabs.get(targetChromeTabId).catch(() => null)
      : null;

    // Fallback: if chromeTabId is missing/stale, check if an unclaimed live tab with this URL is open in the source window
    if (!liveTab) {
      const preferredWinId = record?.windowId || (await getHostWindowId());
      if (preferredWinId) {
        const winTabs = await chrome.tabs.query({ windowId: preferredWinId }).catch(() => []);
        const spaceTabs = record?.spaceId
          ? await db.tabs.where('spaceId').equals(record.spaceId).toArray()
          : [];
        const claimedTabIds = new Set<number>(
          spaceTabs
            .filter((st) => st.id !== tab.id && typeof st.chromeTabId === 'number')
            .map((st) => st.chromeTabId!)
        );
        liveTab =
          winTabs.find((wt) => {
            if (!wt.id || wt.pinned || claimedTabIds.has(wt.id)) return false;
            const raw = wt.url || wt.pendingUrl || '';
            if (!raw || raw.startsWith(dashboardUrl)) return false;
            return decodeRealUrl(raw) === realUrl;
          }) || null;
      }
    }

    if (liveTab && liveTab.id) {
      const sourceWinId = liveTab.windowId;
      const newWin = await chrome.windows.create({ tabId: liveTab.id, focused: true });
      if (newWin?.id) {
        if (savedSpaceId) {
          await setWindowActiveSpaceId(newWin.id, savedSpaceId);
          await setPendingNewWindowSpace(null);
        }
        await db.tabs.update(tab.id, {
          chromeTabId: liveTab.id,
          windowId: newWin.id,
          updatedAt: Date.now(),
        });
        setTimeout(async () => {
          if (newWin.id) {
            await setTransitionLock(newWin.id, false);
            await syncWindowTabsToUnsaved(newWin.id);
          }
          if (sourceWinId && sourceWinId !== newWin.id) {
            await syncWindowTabsToUnsaved(sourceWinId);
          }
        }, 300);
      } else {
        await setPendingNewWindowSpace(null);
      }
      return;
    }

    const newWin = await chrome.windows.create({ url: realUrl, focused: true });
    if (newWin?.id) {
      if (savedSpaceId) {
        await setWindowActiveSpaceId(newWin.id, savedSpaceId);
        await setPendingNewWindowSpace(null);
      }
      const winTabs =
        newWin.tabs && newWin.tabs.length > 0
          ? newWin.tabs
          : await chrome.tabs.query({ windowId: newWin.id }).catch(() => []);
      const isNonDash = (t: chrome.tabs.Tab) =>
        !t.pinned && !(t.url || t.pendingUrl || '').startsWith(dashboardUrl);
      const createdTab = winTabs.find(isNonDash) || winTabs[0];
      await db.tabs.update(tab.id, {
        chromeTabId: createdTab?.id,
        windowId: newWin.id,
        updatedAt: Date.now(),
      });
      setTimeout(async () => {
        if (newWin.id) {
          await setTransitionLock(newWin.id, false);
          await syncWindowTabsToUnsaved(newWin.id);
        }
      }, 300);
    } else {
      await setPendingNewWindowSpace(null);
    }
  } catch (err) {
    console.error('Failed to open tab in new window:', err);
    await setPendingNewWindowSpace(null);
    await chrome.windows.create({ url: realUrl, focused: true }).catch(() => {});
  }
}

/**
 * Opens multiple selected tabs in a brand-new Chrome window and preserves their Space binding.
 */
export async function openSelectedTabsInNewWindow(tabIds: string[]) {
  if (!tabIds || tabIds.length === 0) return;
  const records = await db.tabs.where('id').anyOf(tabIds).sortBy('order');
  if (records.length === 0) return;

  const firstSpaceId = records[0]?.spaceId;
  const space = firstSpaceId ? await db.spaces.get(firstSpaceId) : undefined;
  const savedSpaceId = space && !space.isUnsaved ? space.id : null;

  if (savedSpaceId) {
    await setPendingNewWindowSpace(savedSpaceId);
  }

  const sourceWindowIds = new Set<number>();

  try {
    const firstRecord = records[0];
    const firstUrl = decodeRealUrl(firstRecord.url);
    let newWin: chrome.windows.Window | undefined;
    let firstLiveTab: chrome.tabs.Tab | null = null;

    if (firstRecord.chromeTabId) {
      firstLiveTab = await chrome.tabs.get(firstRecord.chromeTabId).catch(() => null);
    }

    if (firstLiveTab && firstLiveTab.id) {
      if (firstLiveTab.windowId) sourceWindowIds.add(firstLiveTab.windowId);
      newWin = await chrome.windows.create({
        tabId: firstLiveTab.id,
        focused: true,
      });
      if (newWin?.id) {
        await db.tabs.update(firstRecord.id, {
          chromeTabId: firstLiveTab.id,
          windowId: newWin.id,
          updatedAt: Date.now(),
        });
      }
    } else {
      newWin = await chrome.windows.create({
        url: firstUrl,
        focused: true,
      });
      if (newWin?.id) {
        const dashUrl = chrome.runtime.getURL('/dashboard.html');
        const createdTab =
          newWin.tabs?.find((t) => !t.pinned && !(t.url || t.pendingUrl || '').startsWith(dashUrl)) ||
          newWin.tabs?.[0];
        await db.tabs.update(firstRecord.id, {
          chromeTabId: createdTab?.id,
          windowId: newWin.id,
          updatedAt: Date.now(),
        });
      }
    }

    if (!newWin?.id) {
      await setPendingNewWindowSpace(null);
      return;
    }

    if (savedSpaceId) {
      await setWindowActiveSpaceId(newWin.id, savedSpaceId);
      await setPendingNewWindowSpace(null);
    }

    for (let i = 1; i < records.length; i++) {
      const rec = records[i];
      const recUrl = decodeRealUrl(rec.url);
      let moved = false;

      if (rec.chromeTabId) {
        const liveTab = await chrome.tabs.get(rec.chromeTabId).catch(() => null);
        if (liveTab && liveTab.id) {
          if (liveTab.windowId) sourceWindowIds.add(liveTab.windowId);
          try {
            await chrome.tabs.move(liveTab.id, { windowId: newWin.id, index: -1 });
            await db.tabs.update(rec.id, {
              chromeTabId: liveTab.id,
              windowId: newWin.id,
              updatedAt: Date.now(),
            });
            moved = true;
          } catch {}
        }
      }

      if (!moved && recUrl) {
        const created = await chrome.tabs.create({
          windowId: newWin.id,
          url: recUrl,
          active: false,
        });
        await db.tabs.update(rec.id, {
          chromeTabId: created.id,
          windowId: newWin.id,
          updatedAt: Date.now(),
        });
      }
    }

    const targetWinId = newWin.id;
    if (firstSpaceId && records.some((r) => r.groupId)) {
      await pushSpaceGroupsToWindow(targetWinId, firstSpaceId);
    }
    setTimeout(async () => {
      await setTransitionLock(targetWinId, false);
      await syncWindowTabsToUnsaved(targetWinId);
      for (const sWinId of sourceWindowIds) {
        if (sWinId !== targetWinId) {
          await syncWindowTabsToUnsaved(sWinId);
        }
      }
    }, 350);
  } catch (err) {
    console.error('Failed to open selected tabs in new window:', err);
    await setPendingNewWindowSpace(null);
  }
}

/**
 * Moves one or more tabs to a target space.
 * Closes the tab from the active Chrome window if it was open,
 * so the workspace remains clean.
 */
export async function moveTabsToSpace(
  tabIds: string[],
  targetSpaceId: string | null
) {
  if (!tabIds || tabIds.length === 0) return;
  const now = Date.now();
  let normalizedTarget = targetSpaceId;

  if (!normalizedTarget || normalizedTarget === UNSAVED_SPACE_ID) {
    const hostWinId = await getHostWindowId();
    if (hostWinId) {
      const winSpaceId = await getAllWindowSpaces().then((m) => m.get(hostWinId));
      const winSpace = winSpaceId ? await db.spaces.get(winSpaceId) : undefined;
      if (winSpace?.isUnsaved && !winSpace.isArchived) {
        normalizedTarget = winSpace.id;
      }
    }
    if (!normalizedTarget || normalizedTarget === UNSAVED_SPACE_ID) {
      let unsavedSpace = await db.spaces
        .filter((s) => !!s.isUnsaved && !s.isArchived)
        .first();
      if (!unsavedSpace) {
        const hostWin = await getHostWindowId();
        if (hostWin) {
          normalizedTarget = await ensureWindowUnsavedSpace(hostWin, true);
        } else {
          const newId = crypto.randomUUID();
          unsavedSpace = {
            id: newId,
            name: '',
            isUnsaved: true,
            order: now,
            createdAt: now,
            updatedAt: now,
            isArchived: false,
          };
          await db.spaces.add(unsavedSpace);
          normalizedTarget = unsavedSpace.id;
        }
      } else {
        normalizedTarget = unsavedSpace.id;
      }
    }
  }

  const [targetTabs, allSpaces] = await Promise.all([
    db.tabs.where('spaceId').equals(normalizedTarget).sortBy('order'),
    db.spaces.toArray(),
  ]);
  const unsavedSpaceIds = new Set<string>([
    UNSAVED_SPACE_ID,
    ...allSpaces.filter((s) => !!s.isUnsaved).map((s) => s.id),
  ]);
  const targetIsUnsaved = unsavedSpaceIds.has(normalizedTarget);
  const tombstonesToRecord: { id: string; table: 'tabs' }[] = [];
  let nextOrder = targetTabs.length > 0 ? targetTabs[targetTabs.length - 1].order + 1 : 0;

  for (const id of tabIds) {
    const tab = await db.tabs.get(id);
    if (!tab) continue;
    if (tab.spaceId === normalizedTarget) continue;

    const oldChromeTabId = tab.chromeTabId;
    const sourceIsUnsaved = !tab.spaceId || unsavedSpaceIds.has(tab.spaceId);

    if (!sourceIsUnsaved && targetIsUnsaved) {
      // Moving from a cloud-synced Saved Space into a local-only Unsaved session:
      // Tombstone the old Saved Space tab ID and re-key the tab in the Unsaved session
      // so Drive Sync deletes it from the Saved Space and never pulls it back out of Unsaved.
      tombstonesToRecord.push({ id: tab.id, table: 'tabs' });
      await db.transaction('rw', db.tabs, async () => {
        await db.tabs.delete(tab.id);
        await db.tabs.add({
          ...tab,
          id: crypto.randomUUID(),
          spaceId: normalizedTarget!,
          groupId: undefined,
          chromeTabId: undefined,
          windowId: undefined,
          order: nextOrder++,
          updatedAt: now,
        });
      });
    } else if (sourceIsUnsaved && !targetIsUnsaved) {
      // Moving from a local-only Unsaved session into a Saved Space:
      // Re-key with a fresh UUID so it enters cloud sync with a clean, untombstoned ID.
      await db.transaction('rw', db.tabs, async () => {
        await db.tabs.delete(tab.id);
        await db.tabs.add({
          ...tab,
          id: crypto.randomUUID(),
          spaceId: normalizedTarget!,
          groupId: undefined,
          chromeTabId: undefined,
          windowId: undefined,
          order: nextOrder++,
          updatedAt: now,
        });
      });
    } else {
      await db.tabs
        .where('id')
        .equals(id)
        .modify((rec) => {
          rec.spaceId = normalizedTarget!;
          delete rec.groupId;
          delete rec.chromeTabId;
          delete rec.windowId;
          rec.order = nextOrder++;
          rec.updatedAt = now;
        });
    }

    if (oldChromeTabId) {
      if (tab.windowId) await setGroupSyncLock(tab.windowId, true);
      try { await chrome.tabs.remove(oldChromeTabId); } catch {}
      if (tab.windowId) await setGroupSyncLock(tab.windowId, false, 450);
    }
  }

  if (tombstonesToRecord.length > 0) {
    await recordTombstones(tombstonesToRecord);
  }
}

/**
 * Closes one or more tabs:
 * 1. Removes the tab records from the database first (preventing onRemoved sync races).
 * 2. Closes the physical Chrome browser tab only if it is not owned by a surviving tab record.
 */
export async function closeTabs(tabIds: string[]) {
  if (!tabIds || tabIds.length === 0) return;
  const dashboardUrl = chrome.runtime.getURL('/dashboard.html');
  const currentWindowId = (await getHostWindowId()) ?? undefined;

  let allBrowserTabs: chrome.tabs.Tab[] = [];
  try {
    allBrowserTabs = await chrome.tabs.query({});
  } catch {}

  const deletingSet = new Set(tabIds);
  const [allStoredTabs, allSpaces, allWinSpaces] = await Promise.all([
    db.tabs.toArray(),
    db.spaces.toArray(),
    getAllWindowSpaces(),
  ]);

  const unsavedSpaceIds = new Set(
    allSpaces.filter((s) => s.isUnsaved).map((s) => s.id)
  );
  unsavedSpaceIds.add(UNSAVED_SPACE_ID);

  const survivingRecords = allStoredTabs.filter((r) => !deletingSet.has(r.id));
  const protectedChromeTabIds = new Set<number>(
    survivingRecords
      .map((r) => r.chromeTabId)
      .filter((id): id is number => typeof id === 'number')
  );
  const survivingSpaceUrls = new Set<string>(
    survivingRecords.map((r) => `${r.spaceId}::${decodeRealUrl(r.url)}`)
  );

  const recordMap = new Map(allStoredTabs.map((r) => [r.id, r]));
  const browserTabIdsToClose: number[] = [];
  const tombstonesToRecord: { id: string; table: 'tabs' }[] = [];

  for (const id of tabIds) {
    const record = recordMap.get(id);
    if (!record) continue;

    const realUrl = decodeRealUrl(record.url);
    let targetBrowserTabId: number | undefined;

    // 1. Try exact match by chromeTabId (unless claimed by a surviving tab record)
    if (record.chromeTabId && !protectedChromeTabIds.has(record.chromeTabId)) {
      const match = allBrowserTabs.find((t) => t.id === record.chromeTabId);
      if (match?.id && !match.pinned && !match.url?.startsWith(dashboardUrl)) {
        targetBrowserTabId = match.id;
      }
    }

    // 2. Fallback: match by URL ONLY if no surviving record in the same space shares this URL
    const spaceUrlKey = `${record.spaceId}::${realUrl}`;
    if (!targetBrowserTabId && !survivingSpaceUrls.has(spaceUrlKey)) {
      const preferredWinId = record.windowId || currentWindowId;
      const match = allBrowserTabs.find((t) => {
        if (!t.id || t.pinned || protectedChromeTabIds.has(t.id)) return false;
        const rawUrl = t.url || t.pendingUrl || '';
        if (!rawUrl || rawUrl.startsWith(dashboardUrl)) return false;
        if (preferredWinId && t.windowId !== preferredWinId) return false;
        if (!record.windowId && t.windowId) {
          const winBoundSpace = allWinSpaces.get(t.windowId);
          if (winBoundSpace && winBoundSpace !== record.spaceId) return false;
        }
        const tReal = decodeRealUrl(t.url || '');
        const tPending = decodeRealUrl(t.pendingUrl || '');
        return tReal === realUrl || tPending === realUrl;
      });
      if (match?.id) {
        targetBrowserTabId = match.id;
      }
    }

    if (targetBrowserTabId) {
      browserTabIdsToClose.push(targetBrowserTabId);
      allBrowserTabs = allBrowserTabs.filter((t) => t.id !== targetBrowserTabId);
    }

    // Collect tombstone for cloud sync only if this is a saved workspace tab
    if (record.spaceId && !unsavedSpaceIds.has(record.spaceId)) {
      tombstonesToRecord.push({ id, table: 'tabs' });
    }
  }

  // Delete from Dexie BEFORE removing Chrome tabs so onRemoved background sync sees the updated DB state
  await db.tabs.bulkDelete(tabIds);

  if (tombstonesToRecord.length > 0) {
    await recordTombstones(tombstonesToRecord);
  }

  if (browserTabIdsToClose.length > 0) {
    try {
      await chrome.tabs.remove(browserTabIdsToClose);
    } catch {
      for (const bId of browserTabIdsToClose) {
        await chrome.tabs.remove(bId).catch(() => {});
      }
    }
  }
}
