import React from 'react';
import { type Tab } from '@/db/schema';
import { getHostWindowId } from '@/utils/chromeWindow';
import { decodeRealUrl, isSystemOrExtensionUrl } from '@/utils/urlFilter';

interface LiveTabEntry {
  windowId: number;
  isSleeping: boolean;
}

function isBrowserTabSleeping(bt: chrome.tabs.Tab): boolean {
  return Boolean(
    bt.discarded ||
    bt.url?.includes('/suspended.html') ||
    bt.pendingUrl?.includes('/suspended.html')
  );
}

/**
 * Tracks all open Chrome tabs across windows and resolves the host window ID of this dashboard.
 */
export function useLiveBrowserTabs(allSpaceTabs?: Tab[]) {
  const [currentWindowId, setCurrentWindowId] = React.useState<number | null>(null);
  const [liveTabsMap, setLiveTabsMap] = React.useState<Map<number, LiveTabEntry>>(new Map());
  const [allLiveTabsList, setAllLiveTabsList] = React.useState<chrome.tabs.Tab[]>([]);

  React.useEffect(() => {
    let isMounted = true;

    const syncHostWin = () => {
      getHostWindowId().then((winId) => {
        if (isMounted && winId) {
          setCurrentWindowId(winId);
        }
      });
    };
    syncHostWin();

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const refreshLiveTabs = async () => {
      try {
        const all = await chrome.tabs.query({});
        const map = new Map<number, LiveTabEntry>();
        for (const t of all) {
          if (t.id && t.windowId) {
            map.set(t.id, {
              windowId: t.windowId,
              isSleeping: isBrowserTabSleeping(t),
            });
          }
        }
        if (isMounted) {
          setLiveTabsMap(map);
          setAllLiveTabsList(all);
        }
      } catch {}
    };

    refreshLiveTabs();

    const onEvent = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        refreshLiveTabs();
      }, 60);
    };

    const onAttached = () => {
      syncHostWin();
      onEvent();
    };

    chrome.tabs.onCreated.addListener(onEvent);
    chrome.tabs.onRemoved.addListener(onEvent);
    chrome.tabs.onUpdated.addListener(onEvent);
    chrome.tabs.onActivated.addListener(onEvent);
    chrome.tabs.onAttached?.addListener(onAttached);
    chrome.tabs.onDetached?.addListener(onEvent);
    chrome.tabs.onReplaced?.addListener(onEvent);

    return () => {
      isMounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      chrome.tabs.onCreated.removeListener(onEvent);
      chrome.tabs.onRemoved.removeListener(onEvent);
      chrome.tabs.onUpdated.removeListener(onEvent);
      chrome.tabs.onActivated.removeListener(onEvent);
      chrome.tabs.onAttached?.removeListener(onAttached);
      chrome.tabs.onDetached?.removeListener(onEvent);
      chrome.tabs.onReplaced?.removeListener(onEvent);
    };
  }, []);

  const claimedChromeTabIds = React.useMemo(
    () =>
      new Set(
        (allSpaceTabs || [])
          .map((t) => t.chromeTabId)
          .filter((id): id is number => typeof id === 'number')
      ),
    [allSpaceTabs]
  );

  const resolveTabLiveState = React.useCallback(
    (tab: Tab) => {
      let resolvedChromeTabId = tab.chromeTabId;
      const liveEntry = tab.chromeTabId ? liveTabsMap.get(tab.chromeTabId) : undefined;
      let liveWindowId = liveEntry?.windowId;
      let sleeping = Boolean(liveEntry?.isSleeping);

      if (
        liveWindowId === undefined &&
        tab.chromeTabId !== undefined &&
        allLiveTabsList.length > 0
      ) {
        const realUrl = decodeRealUrl(tab.url);
        const match = allLiveTabsList.find((bt) => {
          if (bt.pinned || (bt.id && claimedChromeTabIds.has(bt.id))) return false;
          const raw = bt.url || bt.pendingUrl || '';
          if (!raw || isSystemOrExtensionUrl(raw)) return false;
          return (
            decodeRealUrl(bt.url || '') === realUrl ||
            decodeRealUrl(bt.pendingUrl || '') === realUrl
          );
        });
        if (match && match.windowId) {
          liveWindowId = match.windowId;
          resolvedChromeTabId = match.id;
          sleeping = isBrowserTabSleeping(match);
        }
      }
      return {
        resolvedChromeTabId,
        isOpenInThisWindow: liveWindowId !== undefined && liveWindowId === currentWindowId,
        isOpenInOtherWindow: liveWindowId !== undefined && liveWindowId !== currentWindowId,
        isSleeping: liveWindowId !== undefined && sleeping,
      };
    },
    [liveTabsMap, allLiveTabsList, claimedChromeTabIds, currentWindowId]
  );

  return { currentWindowId, liveTabsMap, allLiveTabsList, resolveTabLiveState };
}
