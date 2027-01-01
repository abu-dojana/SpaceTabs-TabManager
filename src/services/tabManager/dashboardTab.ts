import {
  SETTINGS_STORAGE_KEY,
  getUserSettings,
  normalizeUserSettings,
} from '@/services/settings';
import { resetOnboardingState } from '@/services/onboarding';

export const DASHBOARD_PAGE = '/dashboard.html';
export const POPUP_PAGE = 'popup.html';

const pinnedCheckLocks = new Set<number>();
const dashboardTabIds = new Map<number, number>();
const activeCloseTimers = new Set<ReturnType<typeof setTimeout>>();

let cachedPinEnabled: boolean | null = null;
let pinCacheEpoch = 0;
let storageListenerFn:
  | ((changes: Record<string, chrome.storage.StorageChange>, areaName: string) => void)
  | null = null;

export function getDashboardUrl(): string {
  return chrome.runtime.getURL(DASHBOARD_PAGE);
}

export function isDashboardTab(tab: chrome.tabs.Tab): boolean {
  const dashboardUrl = getDashboardUrl();
  return Boolean(
    tab.url?.startsWith(dashboardUrl) || tab.pendingUrl?.startsWith(dashboardUrl)
  );
}

export function clearTrackedDashboardTab(windowId: number): void {
  dashboardTabIds.delete(windowId);
}

export function untrackDashboardTabIfMatches(windowId: number, tabId: number): void {
  if (dashboardTabIds.get(windowId) === tabId) {
    dashboardTabIds.delete(windowId);
  }
}

function setCachedPinDashboardTab(enabled: boolean): void {
  pinCacheEpoch++;
  cachedPinEnabled = enabled;
}

function clearPendingCloseTimers(): void {
  for (const timer of activeCloseTimers) {
    clearTimeout(timer);
  }
  activeCloseTimers.clear();
}

export function resetDashboardTabStateForTests(): void {
  clearPendingCloseTimers();
  pinnedCheckLocks.clear();
  dashboardTabIds.clear();
  cachedPinEnabled = null;
  pinCacheEpoch = 0;
  if (storageListenerFn) {
    chrome.storage?.onChanged?.removeListener?.(storageListenerFn);
    storageListenerFn = null;
  }
}

/**
 * MV3 cold-wakeup-safe reader for `pinDashboardTab` (defaults to `false`).
 */
export async function isPinDashboardTabEnabled(): Promise<boolean> {
  if (cachedPinEnabled !== null) {
    return cachedPinEnabled;
  }
  const startEpoch = pinCacheEpoch;
  const settings = await getUserSettings();
  const enabled = Boolean(settings.pinDashboardTab);
  if (pinCacheEpoch === startEpoch) {
    cachedPinEnabled = enabled;
  }
  return cachedPinEnabled ?? enabled;
}

/**
 * Syncs `chrome.action.setPopup` with the user's chosen launch mode:
 * - `false` (default): `'popup.html'` so clicking the toolbar icon opens the 800x600 dropdown popup (0 tabs).
 * - `true` (opted in): `''` so clicking the toolbar icon fires `chrome.action.onClicked` to focus Tab 0.
 */
export async function syncActionPopupMode(pinEnabled?: boolean): Promise<void> {
  try {
    const enabled =
      typeof pinEnabled === 'boolean' ? pinEnabled : await isPinDashboardTabEnabled();
    await chrome.action?.setPopup?.({ popup: enabled ? '' : POPUP_PAGE });
  } catch (err) {
    console.warn('[SpaceTabs] Failed to update action popup mode:', err);
  }
}

async function removeTabIdsSafely(tabIds: number[]): Promise<void> {
  if (tabIds.length === 0) return;
  try {
    await chrome.tabs.remove(tabIds);
  } catch {
    for (const id of tabIds) {
      await chrome.tabs.remove(id).catch(() => {});
    }
  }
}

/**
 * Closes open `dashboard.html` tabs across normal windows when switching to Toolbar Popup Mode,
 * ensuring any window whose sole open tab was `dashboard.html` gets a replacement New Tab first
 * so no browser window ever closes unexpectedly.
 */
export async function closeAllDashboardTabsSafely(options?: {
  delayActiveMs?: number;
}): Promise<void> {
  clearPendingCloseTimers();
  dashboardTabIds.clear();
  const delayActiveMs = options?.delayActiveMs ?? 0;

  try {
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    for (const win of windows) {
      if (!win.id) continue;
      const winId = win.id;
      const tabs = await chrome.tabs.query({ windowId: winId }).catch(() => []);
      const dashTabs = tabs.filter((t) => typeof t.id === 'number' && isDashboardTab(t));
      if (dashTabs.length === 0) continue;

      const nonDashTabs = tabs.filter((t) => !isDashboardTab(t));
      const activeDashIds = dashTabs
        .filter((t) => t.active)
        .map((t) => t.id)
        .filter((id): id is number => typeof id === 'number');
      const inactiveDashIds = dashTabs
        .filter((t) => !t.active)
        .map((t) => t.id)
        .filter((id): id is number => typeof id === 'number');

      if (nonDashTabs.length === 0 && (delayActiveMs <= 0 || activeDashIds.length === 0)) {
        await chrome.tabs.create({ windowId: winId, active: true }).catch(() => {});
      }

      await removeTabIdsSafely(inactiveDashIds);

      if (activeDashIds.length > 0) {
        if (delayActiveMs > 0) {
          const timer = setTimeout(async () => {
            activeCloseTimers.delete(timer);
            if (await isPinDashboardTabEnabled()) return;
            try {
              const latestTabs = await chrome.tabs.query({ windowId: winId });
              const remainingNonDash = latestTabs.filter((t) => !isDashboardTab(t));
              if (remainingNonDash.length === 0) {
                await chrome.tabs.create({ windowId: winId, active: true }).catch(() => {});
              }
              await removeTabIdsSafely(activeDashIds);
            } catch {
              // Window may have closed
            }
          }, delayActiveMs);
          activeCloseTimers.add(timer);
        } else {
          await removeTabIdsSafely(activeDashIds);
        }
      }
    }
  } catch (err) {
    console.warn('[SpaceTabs] Failed to close dashboard tabs:', err);
  }
}

/**
 * Idempotent check: when `pinDashboardTab` is enabled, ensures exactly one pinned
 * dashboard tab at index 0 for a normal browser window. No-op when `pinDashboardTab` is false.
 */
export async function ensurePinnedIndexTab(
  windowId: number,
  activateIfCreated?: boolean,
  retryCount = 0
): Promise<void> {
  if (!(await isPinDashboardTabEnabled())) return;
  if (pinnedCheckLocks.has(windowId)) return;
  pinnedCheckLocks.add(windowId);
  let shouldRetry = false;

  try {
    const win = await chrome.windows.get(windowId);
    if (win.type !== 'normal') return;

    const tabs = await chrome.tabs.query({ windowId });
    if (!(await isPinDashboardTabEnabled())) return;

    const dashboardTabs = tabs.filter(isDashboardTab);
    const dashboardUrl = getDashboardUrl();

    if (dashboardTabs.length === 0) {
      const created = await chrome.tabs.create({
        windowId,
        url: dashboardUrl,
        pinned: true,
        index: 0,
        active: activateIfCreated ?? tabs.length === 0,
      });
      if (created.id) {
        dashboardTabIds.set(windowId, created.id);
      }
    } else if (dashboardTabs.length > 1) {
      const keep = dashboardTabs.find((t) => t.active) || dashboardTabs[0];
      const duplicates = dashboardTabs.filter((t) => t !== keep);
      if (keep.id) {
        dashboardTabIds.set(windowId, keep.id);
        if (!keep.pinned) {
          await chrome.tabs.update(keep.id, { pinned: true });
        }
        if (keep.index !== 0) {
          await chrome.tabs.move(keep.id, { index: 0 });
        }
        if (activateIfCreated) {
          await chrome.tabs.update(keep.id, { active: true });
        }
      }
      for (const dup of duplicates) {
        if (dup.id) await chrome.tabs.remove(dup.id);
      }
    } else {
      const dash = dashboardTabs[0];
      if (dash.id) {
        dashboardTabIds.set(windowId, dash.id);
        if (!dash.pinned) {
          await chrome.tabs.update(dash.id, { pinned: true });
        }
        if (dash.index !== 0) {
          await chrome.tabs.move(dash.id, { index: 0 });
        }
        if (activateIfCreated) {
          await chrome.tabs.update(dash.id, { active: true });
        }
      }
    }
  } catch {
    if (retryCount < 15) {
      try {
        const checkWin = await chrome.windows.get(windowId);
        if (checkWin && checkWin.type === 'normal') {
          shouldRetry = true;
        }
      } catch {
        // Window was closed
      }
    }
  } finally {
    pinnedCheckLocks.delete(windowId);
    if (shouldRetry) {
      setTimeout(async () => {
        if (await isPinDashboardTabEnabled()) {
          void ensurePinnedIndexTab(windowId, activateIfCreated, retryCount + 1);
        }
      }, 200);
    }
  }
}

export async function resolveTargetNormalWindowId(
  preferredWindowId?: number
): Promise<number | undefined> {
  let winId = preferredWindowId;
  if (winId) {
    try {
      const win = await chrome.windows.get(winId);
      if (win.type !== 'normal') winId = undefined;
    } catch {
      winId = undefined;
    }
  }
  if (!winId) {
    try {
      const lastWin = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
      winId = lastWin?.id;
    } catch {
      const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
      winId = wins[0]?.id;
    }
  }
  return winId;
}

/**
 * Opens the SpaceTabs Toolbar Popup (when `pinDashboardTab` is false — zero tabs created)
 * or focuses/creates the pinned index-0 Dashboard tab (when `pinDashboardTab` is true).
 */
export async function openOrFocusSpaceTabs(preferredWindowId?: number): Promise<void> {
  try {
    const pinEnabled = await isPinDashboardTabEnabled();
    const winId = await resolveTargetNormalWindowId(preferredWindowId);

    if (!pinEnabled) {
      await syncActionPopupMode(false);
      if (winId) {
        await chrome.windows.update(winId, { focused: true }).catch(() => {});
        try {
          await chrome.action?.openPopup?.({ windowId: winId });
          return;
        } catch {
          // Fallback to parameterless openPopup
        }
      }
      await chrome.action?.openPopup?.();
      return;
    }

    await syncActionPopupMode(true);
    if (!winId) return;

    const tabs = await chrome.tabs.query({ windowId: winId });
    const dashTab =
      tabs.find((t) => t.active && isDashboardTab(t)) || tabs.find(isDashboardTab);

    if (dashTab?.id) {
      if (!dashTab.pinned || dashTab.index !== 0) {
        await ensurePinnedIndexTab(winId, true);
      } else {
        await chrome.tabs.update(dashTab.id, { active: true });
      }
      await chrome.windows.update(winId, { focused: true });
    } else {
      await ensurePinnedIndexTab(winId, true);
      await chrome.windows.update(winId, { focused: true });
    }
  } catch (err) {
    console.warn('[SpaceTabs] Failed to open or focus SpaceTabs:', err);
  }
}

/**
 * Invoked on `chrome.runtime.onInstalled` (`reason === 'install'`).
 * Marks first-run onboarding pending and opens the Toolbar Popup immediately (0 tabs created);
 * falls back to a `'NEW'` toolbar badge if no browser window is focused during installation.
 */
export async function triggerFirstRunInstallExperience(): Promise<void> {
  await resetOnboardingState();
  setCachedPinDashboardTab(false);
  await syncActionPopupMode(false);

  try {
    if (!chrome.action?.openPopup) {
      throw new Error('chrome.action.openPopup unavailable');
    }
    const winId = await resolveTargetNormalWindowId();
    if (winId) {
      await chrome.action.openPopup({ windowId: winId });
    } else {
      await chrome.action.openPopup();
    }
  } catch {
    try {
      await chrome.action?.setBadgeBackgroundColor?.({ color: '#2563eb' });
      await chrome.action?.setBadgeText?.({ text: 'NEW' });
    } catch {
      // Ignore if badge API unavailable
    }
  }
}

export async function applyPinDashboardTabSetting(
  enabled: boolean,
  options?: { delayActiveCloseMs?: number }
): Promise<void> {
  setCachedPinDashboardTab(enabled);
  await syncActionPopupMode(enabled);

  if (enabled) {
    clearPendingCloseTimers();
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    for (const win of windows) {
      if (win.id) {
        await ensurePinnedIndexTab(win.id, false);
      }
    }
  } else {
    await closeAllDashboardTabsSafely({
      delayActiveMs: options?.delayActiveCloseMs ?? 450,
    });
  }
}

export function initDashboardPinSettingListener(): void {
  if (storageListenerFn) return;
  storageListenerFn = (changes, areaName) => {
    if (areaName !== 'local' || !changes[SETTINGS_STORAGE_KEY]) return;
    const change = changes[SETTINGS_STORAGE_KEY];
    const prevEnabled = normalizeUserSettings(change.oldValue).pinDashboardTab;
    const nextEnabled = normalizeUserSettings(change.newValue).pinDashboardTab;
    setCachedPinDashboardTab(nextEnabled);
    if (prevEnabled !== nextEnabled) {
      void applyPinDashboardTabSetting(nextEnabled);
    }
  };
  chrome.storage?.onChanged?.addListener?.(storageListenerFn);
}

/**
 * Handles `chrome.tabs.onUpdated` for dashboard tabs and Pinned Dashboard Rescue.
 * Completely skips index-0 rescue when `pinDashboardTab` is false so user-pinned tabs stay untouched.
 */
export async function handleTabUpdatedForDashboard(
  tabId: number,
  changeInfo: chrome.tabs.TabChangeInfo,
  tab: chrome.tabs.Tab
): Promise<'handled' | 'rescued' | 'not-dashboard'> {
  if (!tab.windowId) return 'not-dashboard';
  const pinEnabled = await isPinDashboardTabEnabled();

  if (isDashboardTab(tab)) {
    if (pinEnabled) {
      dashboardTabIds.set(tab.windowId, tabId);
      if (changeInfo.status === 'complete') {
        void ensurePinnedIndexTab(tab.windowId);
      }
    }
    return 'handled';
  }

  if (!pinEnabled) {
    untrackDashboardTabIfMatches(tab.windowId, tabId);
    return 'not-dashboard';
  }

  const currentUrl = tab.url || tab.pendingUrl || changeInfo.url;
  const wasDashboardTab = dashboardTabIds.get(tab.windowId) === tabId;

  if (
    currentUrl &&
    (wasDashboardTab ||
      (tab.pinned && tab.index === 0 && !dashboardTabIds.has(tab.windowId)))
  ) {
    let shouldRescue = wasDashboardTab;
    if (!shouldRescue) {
      try {
        const winTabs = await chrome.tabs.query({ windowId: tab.windowId });
        const existingDash = winTabs.find(isDashboardTab);
        if (existingDash?.id) {
          dashboardTabIds.set(tab.windowId, existingDash.id);
        } else {
          shouldRescue = true;
        }
      } catch {}
    }

    if (shouldRescue) {
      dashboardTabIds.delete(tab.windowId);
      try {
        await chrome.tabs.update(tabId, { pinned: false });
        await chrome.tabs.move(tabId, { index: -1 });
      } catch {}
      await ensurePinnedIndexTab(tab.windowId, false);
      return 'rescued';
    }
  }

  return 'not-dashboard';
}
