import { SUSPENDED_URL_PREFIX } from './suspensionUrls';
import { isTransitioning } from './windowLocks';

const REHYDRATE_BATCH_SIZE = 5;
const REHYDRATE_BATCH_DELAY_MS = 100;

let rehydrateInFlight: Promise<number> | null = null;

/**
 * Returns true when an inactive suspended placeholder tab is unloaded/discarded or still
 * showing the raw chrome-extension:// URL or SpaceTabs manifest icon (common after browser
 * restart with "Continue where you left off").
 */
export function needsSuspendedRehydration(tab: chrome.tabs.Tab): boolean {
  if (!tab.id || tab.pinned || tab.active) return false;

  const rawUrl = tab.url || tab.pendingUrl || '';
  if (!rawUrl.includes(SUSPENDED_URL_PREFIX)) return false;

  if (tab.discarded || tab.status === 'unloaded') return true;

  const title = (tab.title || '').trim();
  if (!title || title === 'Suspended Tab' || title.startsWith('chrome-extension://')) {
    return true;
  }

  const fav = (tab.favIconUrl || '').trim();
  if (!fav) return true;
  if (fav.startsWith('chrome-extension://') && !fav.includes('/_favicon/')) {
    return true;
  }

  return false;
}

/**
 * Quietly reloads unloaded inactive `suspended.html` tabs in small paced batches so
 * `suspended/main.ts` paints the real page title and dimmed website favicon into the
 * browser tab strip while keeping the actual websites 100% suspended.
 */
export async function rehydrateSuspendedTabsInWindows(
  windowIds?: number[]
): Promise<number> {
  if (rehydrateInFlight) return rehydrateInFlight;

  rehydrateInFlight = (async () => {
    let reloadedCount = 0;
    try {
      const targetWindowIds: number[] = [];
      if (windowIds && windowIds.length > 0) {
        for (const wId of windowIds) {
          if (typeof wId === 'number' && wId > 0) targetWindowIds.push(wId);
        }
      } else {
        const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
        for (const w of wins) {
          if (typeof w.id === 'number') targetWindowIds.push(w.id);
        }
      }

      const candidateTabIds: number[] = [];
      for (const winId of targetWindowIds) {
        if (await isTransitioning(winId)) continue;
        let tabs: chrome.tabs.Tab[] = [];
        try {
          tabs = await chrome.tabs.query({ windowId: winId });
        } catch {
          continue;
        }
        for (const tab of tabs) {
          if (tab.id && needsSuspendedRehydration(tab)) {
            candidateTabIds.push(tab.id);
          }
        }
      }

      for (let i = 0; i < candidateTabIds.length; i += REHYDRATE_BATCH_SIZE) {
        const batch = candidateTabIds.slice(i, i + REHYDRATE_BATCH_SIZE);
        await Promise.all(
          batch.map(async (tabId) => {
            try {
              const fresh = await chrome.tabs.get(tabId);
              if (!fresh.id || fresh.active || !needsSuspendedRehydration(fresh)) return;
              if (fresh.windowId && (await isTransitioning(fresh.windowId))) return;
              await chrome.tabs.reload(fresh.id);
              reloadedCount++;
            } catch {
              // Tab may have been closed or navigated away
            }
          })
        );
        if (i + REHYDRATE_BATCH_SIZE < candidateTabIds.length) {
          await new Promise((r) => setTimeout(r, REHYDRATE_BATCH_DELAY_MS));
        }
      }
    } catch (err) {
      console.warn('[SpaceTabs] Failed to rehydrate suspended tabs:', err);
    } finally {
      rehydrateInFlight = null;
    }
    return reloadedCount;
  })();

  return rehydrateInFlight;
}
