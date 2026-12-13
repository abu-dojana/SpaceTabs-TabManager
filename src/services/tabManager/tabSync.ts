import { db } from '@/db';
import { type Tab, UNSAVED_SPACE_ID } from '@/db/schema';
import {
  isSystemOrExtensionUrl,
  isBlankOrNewTabUrl,
  decodeRealUrl,
  extractDomain,
  isMeaningfulTitle,
  isValidWebFavicon,
} from '@/utils/urlFilter';
import {
  isTransitioning,
  getWindowActiveSpaceId,
  setWindowActiveSpaceId,
  ensureWindowUnsavedSpace,
  ensureSessionInitialized,
  getAllWindowSpaces,
  withWindowLock,
} from './windowSpaces';
import { isTabOrWindowClosing, getStashedTabIds } from './windowLocks';
import {
  CHROME_TAB_GROUP_ID_NONE,
  getSpaceGroupIdForChromeGroup,
} from './chromeTabGroups';
import { recordTombstone } from '@/services/driveSync';
import {
  isSessionEmpty,
  deleteUnsavedSession,
} from '@/services/spaces/unsavedSessions';
export { migrateLegacyUnsavedTabs } from './legacyMigration';

const syncDebounceTimers = new Map<number, ReturnType<typeof setTimeout>>();
const activeSyncPromises = new Map<number, Promise<void>>();
const pendingSyncWindows = new Set<number>();

/**
 * Debounced sync of currently open tabs in a window to the window's active space
 */
export async function syncWindowTabsToUnsaved(windowId: number) {
  const existingTimer = syncDebounceTimers.get(windowId);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }

  syncDebounceTimers.set(
    windowId,
    setTimeout(async () => {
      syncDebounceTimers.delete(windowId);
      await performSyncWindowTabs(windowId);
    }, 250)
  );
}

export function getEffectiveTabUrl(t: chrome.tabs.Tab): string {
  return t.url || t.pendingUrl || 'chrome://newtab/';
}

export function getEffectiveTabTitle(t: chrome.tabs.Tab, realUrl: string): string {
  const rawUrl = t.url || t.pendingUrl || '';
  if (rawUrl.includes('/suspended.html')) {
    try {
      const parsed = new URL(rawUrl);
      const paramTitle = parsed.searchParams.get('title');
      if (paramTitle && paramTitle !== realUrl) return paramTitle;
    } catch {}
  }
  if (t.title && t.title !== realUrl && t.title !== 'Suspended Tab') return t.title;
  if (realUrl.startsWith('chrome://newtab') || realUrl.startsWith('about:blank')) {
    return 'New Tab';
  }
  if (realUrl.startsWith('chrome://extensions')) {
    return 'Extensions';
  }
  if (realUrl.startsWith('chrome://settings')) {
    return 'Settings';
  }
  if (realUrl.startsWith('chrome://downloads')) {
    return 'Downloads';
  }
  if (realUrl.startsWith('chrome://history')) {
    return 'History';
  }
  if (realUrl.startsWith('chrome://bookmarks')) {
    return 'Bookmarks';
  }
  return t.title || realUrl;
}

/**
 * Prevents overwriting a saved non-blank URL with an uncommitted blank/newtab URL
 * while a browser tab is still spinning up, discarded, or mid-navigation.
 */
export function shouldPreserveSavedUrlWhileLoading(
  bt: chrome.tabs.Tab,
  decodedEffectiveUrl: string,
  savedUrl: string
): boolean {
  if (isBlankOrNewTabUrl(savedUrl)) return false;
  if (!bt.url && !bt.pendingUrl) return true;
  if (bt.discarded && (!bt.url || isBlankOrNewTabUrl(bt.url))) return true;
  if (bt.status === 'loading' && isBlankOrNewTabUrl(decodedEffectiveUrl)) return true;
  return false;
}

export async function performSyncWindowTabs(windowId: number): Promise<void> {
  if (activeSyncPromises.has(windowId)) {
    pendingSyncWindows.add(windowId);
    return activeSyncPromises.get(windowId);
  }

  const runSync = async () => {
    try {
      await withWindowLock(windowId, () => executeSyncWindowTabs(windowId));
    } finally {
      activeSyncPromises.delete(windowId);
      if (pendingSyncWindows.has(windowId)) {
        pendingSyncWindows.delete(windowId);
        await performSyncWindowTabs(windowId);
      }
    }
  };

  const promise = runSync();
  activeSyncPromises.set(windowId, promise);
  return promise;
}

async function executeSyncWindowTabs(windowId: number) {
  try {
    await ensureSessionInitialized();
    if (await isTransitioning(windowId)) return;

    let win: chrome.windows.Window;
    try {
      win = await chrome.windows.get(windowId);
    } catch {
      return; // Window already closed
    }
    if (win.type !== 'normal') return;

    const [allBrowserTabs, stashedTabIds] = await Promise.all([
      chrome.tabs.query({}),
      getStashedTabIds(),
    ]);
    const allOpenTabIds = new Set(
      allBrowserTabs
        .map((t) => t.id)
        .filter((id): id is number => typeof id === 'number' && !stashedTabIds.has(id))
    );
    const tabs = allBrowserTabs.filter((t) => t.windowId === windowId);
    const dashboardUrl = chrome.runtime.getURL('/dashboard.html');

    let validTabs = tabs.filter((t) => {
      if (t.pinned) return false;
      if (typeof t.id === 'number' && stashedTabIds.has(t.id)) return false;
      const effectiveUrl = getEffectiveTabUrl(t);
      if (effectiveUrl.startsWith(dashboardUrl)) return false;
      if (isSystemOrExtensionUrl(effectiveUrl)) return false;
      return true;
    });

    // Determine active space for this window (assign dedicated unsaved space if none yet):
    let targetSpaceId = await getWindowActiveSpaceId(windowId);
    let targetSpace = targetSpaceId ? await db.spaces.get(targetSpaceId) : undefined;
    let isUnsavedSpace = !targetSpace || !!targetSpace.isUnsaved;

    const now = Date.now();

    // If this window is currently unbound or bound to an Unsaved space, check whether its open tabs
    // actually belong to a saved Space (e.g., opened in a new window or detached from a saved Space):
    if (!targetSpaceId || isUnsavedSpace) {
      const allSpaces = await db.spaces.toArray();
      const savedSpaceIds = new Set(
        allSpaces.filter((s) => !s.isUnsaved && !s.isArchived).map((s) => s.id)
      );

      if (savedSpaceIds.size > 0 && validTabs.length > 0) {
        const savedSpaceTabs = await db.tabs
          .where('spaceId')
          .anyOf(Array.from(savedSpaceIds))
          .toArray();

        const savedByChromeTabId = new Map<number, Tab>();
        for (const st of savedSpaceTabs) {
          if (typeof st.chromeTabId === 'number') {
            savedByChromeTabId.set(st.chromeTabId, st);
          }
        }

        const matchedSavedSpaceIds = new Set<string>();
        for (const bt of validTabs) {
          if (bt.id && savedByChromeTabId.has(bt.id)) {
            matchedSavedSpaceIds.add(savedByChromeTabId.get(bt.id)!.spaceId);
          }
        }

        // If all open tabs in this window belong to a single saved Space, bind this window to that Space
        // and clean up any truly empty auto-created Unsaved space:
        if (
          matchedSavedSpaceIds.size === 1 &&
          validTabs.every((bt) => bt.id && savedByChromeTabId.has(bt.id))
        ) {
          const [adoptedSpaceId] = Array.from(matchedSavedSpaceIds);
          if (targetSpaceId && targetSpace?.isUnsaved) {
            if (await isSessionEmpty(targetSpaceId)) {
              await deleteUnsavedSession(targetSpaceId);
            }
          }
          await setWindowActiveSpaceId(windowId, adoptedSpaceId);
          targetSpaceId = adoptedSpaceId;
          targetSpace = await db.spaces.get(targetSpaceId);
          isUnsavedSpace = false;
        } else if (savedByChromeTabId.size > 0) {
          // Otherwise, exclude any tab whose chromeTabId already belongs to a saved Space so it isn't duplicated into Unsaved
          for (const bt of validTabs) {
            if (bt.id && savedByChromeTabId.has(bt.id)) {
              const savedRec = savedByChromeTabId.get(bt.id)!;
              const effUrl = getEffectiveTabUrl(bt);
              const rUrl = decodeRealUrl(effUrl);
              const preserveUrl = shouldPreserveSavedUrlWhileLoading(bt, rUrl, savedRec.url);
              const resolvedUrl = preserveUrl ? savedRec.url : rUrl || savedRec.url;
              const nextTitle = getEffectiveTabTitle(bt, resolvedUrl);
              const keepSavedTitle =
                preserveUrl ||
                (decodeRealUrl(savedRec.url) === decodeRealUrl(resolvedUrl) &&
                  !isMeaningfulTitle(bt.title, resolvedUrl) &&
                  isMeaningfulTitle(savedRec.title, resolvedUrl));
              await db.tabs.update(savedRec.id, {
                windowId,
                url: resolvedUrl,
                title: keepSavedTitle ? savedRec.title : nextTitle || savedRec.title,
                favIconUrl: isValidWebFavicon(bt.favIconUrl)
                  ? bt.favIconUrl!
                  : savedRec.favIconUrl,
                updatedAt: now,
              });
            }
          }
          validTabs = validTabs.filter((bt) => !bt.id || !savedByChromeTabId.has(bt.id));
        }
      }
    }

    if (!targetSpaceId) {
      const allWinSpaces = await getAllWindowSpaces();
      const otherActiveSpaceIds = Array.from(allWinSpaces.entries())
        .filter(([wId, sId]) => wId !== windowId && !!sId)
        .map(([, sId]) => sId as string);

      if (otherActiveSpaceIds.length > 0) {
        const otherSpaceTabs = await db.tabs
          .where('spaceId')
          .anyOf(otherActiveSpaceIds)
          .toArray();
        const otherSpaceUrls = new Set(otherSpaceTabs.map((t) => decodeRealUrl(t.url)));

        validTabs = validTabs.filter(
          (t) => !otherSpaceUrls.has(decodeRealUrl(getEffectiveTabUrl(t)))
        );
        if (validTabs.length === 0) {
          return;
        }
      }

      targetSpaceId = await ensureWindowUnsavedSpace(windowId);
      targetSpace = await db.spaces.get(targetSpaceId);
      isUnsavedSpace = !targetSpace || !!targetSpace.isUnsaved;
    }

    // Read existing tabs in DB for this space
    const existing = await db.tabs
      .where('spaceId')
      .equals(targetSpaceId)
      .sortBy('order');

    const validTabIds = new Set(validTabs.map((t) => t.id));
    const matchedRecordIds = new Set<string>();
    const tabMatches = new Map<number, Tab>();

    // Pass 1: Match by exact chromeTabId across all open tabs in this window first
    for (let i = 0; i < validTabs.length; i++) {
      const browserTab = validTabs[i];
      if (!browserTab.id) continue;
      const match = existing.find(
        (e) => !matchedRecordIds.has(e.id) && e.chromeTabId === browserTab.id
      );
      if (match) {
        matchedRecordIds.add(match.id);
        tabMatches.set(i, match);
      }
    }

    // Pass 2: Match remaining open tabs by decoded URL against unclaimed records in this space
    // (or records already bound to a live tab in another window sharing this space)
    for (let i = 0; i < validTabs.length; i++) {
      if (tabMatches.has(i)) continue;
      const browserTab = validTabs[i];
      const effectiveUrl = getEffectiveTabUrl(browserTab);
      const realUrl = decodeRealUrl(effectiveUrl);

      let match = existing.find(
        (e) =>
          !matchedRecordIds.has(e.id) &&
          decodeRealUrl(e.url) === realUrl &&
          (!e.chromeTabId || !allOpenTabIds.has(e.chromeTabId))
      );

      if (!match) {
        match = existing.find(
          (e) =>
            !matchedRecordIds.has(e.id) &&
            decodeRealUrl(e.url) === realUrl &&
            !!e.chromeTabId &&
            allOpenTabIds.has(e.chromeTabId) &&
            e.windowId !== windowId
        );
      }

      if (match) {
        matchedRecordIds.add(match.id);
        tabMatches.set(i, match);
      }
    }

    // Pass 3: If counts match (e.g. startup restore where a tab redirected within the same site),
    // match by tab order AND same hostname
    if (existing.length === validTabs.length) {
      for (let i = 0; i < validTabs.length; i++) {
        if (tabMatches.has(i)) continue;
        const browserHost = extractDomain(
          decodeRealUrl(getEffectiveTabUrl(validTabs[i]))
        ).toLowerCase();
        const match = existing.find(
          (e) =>
            !matchedRecordIds.has(e.id) &&
            e.order === i &&
            (!e.chromeTabId || !allOpenTabIds.has(e.chromeTabId)) &&
            Boolean(browserHost) &&
            extractDomain(decodeRealUrl(e.url)).toLowerCase() === browserHost
        );
        if (match) {
          matchedRecordIds.add(match.id);
          tabMatches.set(i, match);
        }
      }
    }

    // Preserve relative order slots when a Space's tabs are split across multiple windows or dormant
    const hasTabsOutsideThisWindow = existing.some(
      (e) =>
        !matchedRecordIds.has(e.id) &&
        ((e.chromeTabId && allOpenTabIds.has(e.chromeTabId) && e.windowId !== windowId) ||
          (!e.chromeTabId && (!isUnsavedSpace || Boolean(e.groupId))))
    );
    const sortedMatchedOrders = Array.from(tabMatches.values())
      .map((m) => m.order)
      .sort((a, b) => a - b);
    let matchedOrderCursor = 0;
    let nextNewOrder =
      existing.length > 0 ? Math.max(...existing.map((e) => e.order)) + 1 : validTabs.length;

    // Guard before writing: abort if a space switch started or active space changed mid-sync
    if (await isTransitioning(windowId)) return;
    const latestActiveSpaceId = await getWindowActiveSpaceId(windowId);
    if (latestActiveSpaceId && latestActiveSpaceId !== targetSpaceId) return;
    const preWriteStashedIds = await getStashedTabIds();

    // Apply updates or insert new records
    for (let i = 0; i < validTabs.length; i++) {
      const browserTab = validTabs[i];
      const wasStashedMidSync =
        typeof browserTab.id === 'number' && preWriteStashedIds.has(browserTab.id);
      const effectiveUrl = getEffectiveTabUrl(browserTab);
      const realUrl = decodeRealUrl(effectiveUrl);
      const title = getEffectiveTabTitle(browserTab, realUrl);
      const favIconUrl = browserTab.favIconUrl || '';
      const match = tabMatches.get(i);

      if (match) {
        const preserveUrl = shouldPreserveSavedUrlWhileLoading(browserTab, realUrl, match.url);
        const tabUrl = preserveUrl ? match.url : realUrl;
        const sameUrl = decodeRealUrl(match.url) === decodeRealUrl(tabUrl);
        const tabTitle =
          preserveUrl ||
          (browserTab.discarded && (!browserTab.title || browserTab.title === 'New Tab')) ||
          (sameUrl &&
            !isMeaningfulTitle(browserTab.title, tabUrl) &&
            isMeaningfulTitle(match.title, tabUrl))
            ? match.title
            : title;
        const tabFavicon = isValidWebFavicon(favIconUrl) ? favIconUrl : match.favIconUrl;

        // If this record was matched by URL to a DIFFERENT live tab in another window, preserve that binding;
        // if match.chromeTabId === browserTab.id, it is the same tab now located in this window.
        const isLiveInOtherWindow =
          !!match.chromeTabId &&
          match.chromeTabId !== browserTab.id &&
          allOpenTabIds.has(match.chromeTabId) &&
          !!match.windowId &&
          match.windowId !== windowId;

        const targetOrder = hasTabsOutsideThisWindow
          ? (sortedMatchedOrders[matchedOrderCursor++] ?? match.order)
          : i;

        await db.tabs.update(match.id, {
          chromeTabId: wasStashedMidSync
            ? undefined
            : isLiveInOtherWindow
            ? match.chromeTabId
            : browserTab.id,
          windowId: wasStashedMidSync
            ? undefined
            : isLiveInOtherWindow
            ? match.windowId
            : windowId,
          title: tabTitle,
          url: tabUrl,
          favIconUrl: tabFavicon,
          order: targetOrder,
          updatedAt: now,
        });
      } else if (!wasStashedMidSync) {
        const newId = crypto.randomUUID();
        matchedRecordIds.add(newId);
        const targetOrder = hasTabsOutsideThisWindow ? nextNewOrder++ : i;
        let inheritedGroupId: string | undefined;
        if (
          typeof browserTab.groupId === 'number' &&
          browserTab.groupId !== CHROME_TAB_GROUP_ID_NONE
        ) {
          const mappedGrpId = await getSpaceGroupIdForChromeGroup(windowId, browserTab.groupId);
          if (mappedGrpId) {
            const grpRec = await db.tabGroups.get(mappedGrpId);
            if (grpRec && grpRec.spaceId === targetSpaceId) {
              inheritedGroupId = mappedGrpId;
            }
          }
        }
        await db.tabs.add({
          id: newId,
          chromeTabId: browserTab.id,
          spaceId: targetSpaceId,
          groupId: inheritedGroupId,
          windowId,
          url: realUrl,
          title,
          favIconUrl: isValidWebFavicon(favIconUrl) ? favIconUrl : '',
          order: targetOrder,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    const latestStashedIds = await getStashedTabIds();

    // Clean up closed tabs in this space
    for (const record of existing) {
      // Critical Guard: NEVER delete a record that was matched or updated during this sync cycle!
      if (matchedRecordIds.has(record.id)) continue;

      if (record.chromeTabId && !validTabIds.has(record.chromeTabId)) {
        // 1. If this tab or its window is closing as part of a window close (or stashed from strip),
        // unlink runtime IDs so the tab remains saved in the space!
        if (
          latestStashedIds.has(record.chromeTabId) ||
          isTabOrWindowClosing(record.chromeTabId, record.windowId) ||
          isTabOrWindowClosing(record.chromeTabId, windowId)
        ) {
          await db.tabs.update(record.id, {
            chromeTabId: undefined,
            windowId: undefined,
          });
          continue;
        }

        // 2. Safe check: Verify if the tab is truly alive as a normal tab in another window
        let stillExistsInOtherWindow = false;
        try {
          const checkTab = await chrome.tabs.get(record.chromeTabId);
          if (
            checkTab &&
            checkTab.windowId !== windowId &&
            !checkTab.pinned &&
            !getEffectiveTabUrl(checkTab).startsWith(dashboardUrl)
          ) {
            stillExistsInOtherWindow = true;
            await db.tabs.update(record.id, { windowId: checkTab.windowId, updatedAt: now });
          }
        } catch {
          stillExistsInOtherWindow = false;
        }

        if (!stillExistsInOtherWindow) {
          // 3. Verify this window is still open and that this tab was not owned by another window
          // that just closed (e.g. opened/dragged to a new window and closed before loading).
          let currentWindowStillOpen = true;
          try {
            await chrome.windows.get(windowId);
          } catch {
            currentWindowStillOpen = false;
          }

          if (
            !currentWindowStillOpen ||
            latestStashedIds.has(record.chromeTabId) ||
            isTabOrWindowClosing(record.chromeTabId, record.windowId) ||
            isTabOrWindowClosing(record.chromeTabId, windowId) ||
            (!isUnsavedSpace && record.windowId !== windowId)
          ) {
            await db.tabs.update(record.id, {
              chromeTabId: undefined,
              windowId: undefined,
            });
            continue;
          }

          if (record.spaceId && record.spaceId !== UNSAVED_SPACE_ID && !isUnsavedSpace) {
            await recordTombstone(record.id, 'tabs');
          }
          await db.tabs.delete(record.id);
        }
      }
    }
  } catch (err) {
    console.error('Error syncing window tabs:', err);
  }
}
