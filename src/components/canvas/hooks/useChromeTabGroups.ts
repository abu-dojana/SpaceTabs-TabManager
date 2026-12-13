import React from 'react';
import { useUserSettings } from '@/hooks/useUserSettings';
import { getHostWindowId } from '@/utils/chromeWindow';
import {
  CHROME_GROUP_MAP_SESSION_KEY,
  disableChromeTabGroupsSync,
  enableChromeTabGroupsSync,
  getChromeGroupMappings,
  hasTabGroupsPermission,
  isChromeTabGroupsApiSupported,
  toggleChromeGroupCollapsedInWindow,
} from '@/services/tabManager';

export interface StripGroupState {
  isInStrip: boolean;
  isCollapsedInStrip: boolean;
}

interface NativeStripEntry {
  chromeGroupId: number;
  collapsed: boolean;
}

/**
 * Tracks live native Chrome Tab Group state (presence & collapsed flag) for SpaceTabs groups
 * inside the current Dashboard host window, and exposes direct strip-collapse & opt-in handlers.
 */
export function useChromeTabGroups() {
  const { syncChromeTabGroups } = useUserSettings();
  const isApiSupported = isChromeTabGroupsApiSupported();
  const [hasPermission, setHasPermission] = React.useState(false);
  const [hostWindowId, setHostWindowId] = React.useState<number | null>(null);
  const [stripMap, setStripMap] = React.useState<Map<string, NativeStripEntry>>(new Map());

  const isChromeSyncActive = Boolean(syncChromeTabGroups && hasPermission && isApiSupported);

  React.useEffect(() => {
    let mounted = true;
    getHostWindowId().then((wId) => {
      if (mounted && wId) setHostWindowId(wId);
    });
    hasTabGroupsPermission().then((granted) => {
      if (mounted) setHasPermission(granted);
    });

    const onPermAdded = (perms: chrome.permissions.Permissions) => {
      if (mounted && perms?.permissions?.includes('tabGroups')) {
        setHasPermission(true);
      }
    };
    const onPermRemoved = (perms: chrome.permissions.Permissions) => {
      if (mounted && perms?.permissions?.includes('tabGroups')) {
        setHasPermission(false);
        setStripMap(new Map());
      }
    };

    chrome.permissions?.onAdded?.addListener(onPermAdded);
    chrome.permissions?.onRemoved?.addListener(onPermRemoved);
    return () => {
      mounted = false;
      chrome.permissions?.onAdded?.removeListener(onPermAdded);
      chrome.permissions?.onRemoved?.removeListener(onPermRemoved);
    };
  }, [syncChromeTabGroups]);

  React.useEffect(() => {
    if (!isChromeSyncActive || !hostWindowId || !chrome.tabGroups) {
      setStripMap(new Map());
      return;
    }

    let mounted = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const refresh = async () => {
      try {
        const [nativeGroups, mappings] = await Promise.all([
          chrome.tabGroups.query({ windowId: hostWindowId }),
          getChromeGroupMappings(),
        ]);
        const nativeById = new Map<number, chrome.tabGroups.TabGroup>(
          nativeGroups.map((g) => [g.id, g])
        );
        const next = new Map<string, NativeStripEntry>();
        for (const entry of mappings) {
          if (entry.windowId !== hostWindowId) continue;
          const cg = nativeById.get(entry.chromeGroupId);
          if (cg) {
            next.set(entry.spaceGroupId, {
              chromeGroupId: cg.id,
              collapsed: Boolean(cg.collapsed),
            });
          }
        }
        if (mounted) setStripMap(next);
      } catch {
        if (mounted) setStripMap(new Map());
      }
    };

    void refresh();

    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void refresh();
      }, 60);
    };

    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => {
      if (areaName === 'session' && CHROME_GROUP_MAP_SESSION_KEY in changes) {
        scheduleRefresh();
      }
    };

    chrome.tabGroups.onCreated?.addListener(scheduleRefresh);
    chrome.tabGroups.onUpdated?.addListener(scheduleRefresh);
    chrome.tabGroups.onRemoved?.addListener(scheduleRefresh);
    chrome.storage?.onChanged?.addListener(onStorageChange);

    return () => {
      mounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      chrome.tabGroups?.onCreated?.removeListener(scheduleRefresh);
      chrome.tabGroups?.onUpdated?.removeListener(scheduleRefresh);
      chrome.tabGroups?.onRemoved?.removeListener(scheduleRefresh);
      chrome.storage?.onChanged?.removeListener(onStorageChange);
    };
  }, [isChromeSyncActive, hostWindowId]);

  const getStripGroupState = React.useCallback(
    (spaceGroupId: string): StripGroupState => {
      const entry = stripMap.get(spaceGroupId);
      if (!entry) return { isInStrip: false, isCollapsedInStrip: false };
      return { isInStrip: true, isCollapsedInStrip: entry.collapsed };
    },
    [stripMap]
  );

  const handleToggleStripCollapse = React.useCallback(
    async (spaceGroupId: string) => {
      if (!isChromeSyncActive || !hostWindowId) return;
      const nextCollapsed = await toggleChromeGroupCollapsedInWindow(spaceGroupId, hostWindowId);
      if (nextCollapsed !== null) {
        setStripMap((prev) => {
          const existing = prev.get(spaceGroupId);
          if (!existing) return prev;
          const copy = new Map(prev);
          copy.set(spaceGroupId, { ...existing, collapsed: nextCollapsed });
          return copy;
        });
      }
    },
    [isChromeSyncActive, hostWindowId]
  );

  const handleToggleChromeSync = React.useCallback(async () => {
    if (syncChromeTabGroups) {
      await disableChromeTabGroupsSync();
      return { enabled: false };
    }
    const res = await enableChromeTabGroupsSync();
    if (res.enabled) {
      setHasPermission(true);
    }
    return res;
  }, [syncChromeTabGroups]);

  return {
    isApiSupported,
    isChromeSyncActive,
    syncChromeTabGroupsEnabled: Boolean(syncChromeTabGroups),
    getStripGroupState,
    handleToggleStripCollapse,
    handleToggleChromeSync,
  };
}
