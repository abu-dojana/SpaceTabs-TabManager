import React from 'react';
import { getAllWindowSpaces } from '@/services/tabManager';
import { getHostWindowId } from '@/utils/chromeWindow';

/**
 * Custom hook to subscribe and track active spaces across all browser windows.
 * The host window ID is anchored to this dashboard tab and kept stable.
 */
export function useWindowSpaces() {
  const [windowSpaces, setWindowSpaces] = React.useState<Map<number, string | null>>(new Map());
  const [currentWindowId, setCurrentWindowId] = React.useState<number | null>(null);

  // Initialize and keep host window ID in sync with the dashboard/popup context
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
    chrome.tabs?.onAttached?.addListener(syncHostWin);
    return () => {
      isMounted = false;
      chrome.tabs?.onAttached?.removeListener(syncHostWin);
    };
  }, []);

  const refreshWindowSpaces = React.useCallback(async () => {
    try {
      const spacesMap = await getAllWindowSpaces();
      setWindowSpaces(spacesMap);
    } catch (err) {
      console.warn('Failed to refresh window spaces:', err);
    }
  }, []);

  React.useEffect(() => {
    refreshWindowSpaces();

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string
    ) => {
      if (area === 'session') {
        const hasWindowSpaceChange = Object.keys(changes).some(
          (k) => k.startsWith('window_') && k.endsWith('_space')
        );
        if (hasWindowSpaceChange) {
          refreshWindowSpaces();
        }
      }
    };

    const handleWindowEvents = () => {
      refreshWindowSpaces();
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    chrome.windows.onRemoved.addListener(handleWindowEvents);
    chrome.windows.onCreated.addListener(handleWindowEvents);

    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
      chrome.windows.onRemoved.removeListener(handleWindowEvents);
      chrome.windows.onCreated.removeListener(handleWindowEvents);
    };
  }, [refreshWindowSpaces]);

  return { windowSpaces, currentWindowId, refreshWindowSpaces };
}
