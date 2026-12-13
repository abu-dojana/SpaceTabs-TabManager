import { updateUserSettings } from '@/services/settings';
import { getAllWindowSpaces } from '../windowSpaces';
import {
  isChromeTabGroupSyncActive,
  isChromeTabGroupsApiSupported,
  requestTabGroupsPermission,
} from './permissions';
import { pullChromeGroupsForWindow } from './pullFromChrome';
import { pushSpaceGroupsToWindow } from './pushToChrome';

/**
 * Non-destructive bidirectional reconciliation across all open normal windows:
 * 1. First adopts/imports any pre-existing native Chrome Tab Groups (without pruning).
 * 2. Then projects SpaceTabs Dexie TabGroups onto Chrome's tab strip.
 */
export async function reconcileAllWindowsOnEnableOrStartup(
  options?: { applyCollapse?: boolean }
): Promise<void> {
  if (!(await isChromeTabGroupSyncActive())) return;
  const winSpaces = await getAllWindowSpaces();
  for (const [windowId, spaceId] of winSpaces.entries()) {
    if (!spaceId) continue;
    await pullChromeGroupsForWindow(windowId, { pruneRemovedGroups: false });
    await pushSpaceGroupsToWindow(windowId, spaceId, {
      applyCollapse: options?.applyCollapse,
    });
  }
}

/**
 * Re-pushes all open windows' active spaces to Chrome (e.g., after toggling Sync Collapse ON
 * or pulling remote updates from Google Drive).
 */
export async function pushAllActiveWindowsGroupsToChrome(
  options?: { applyCollapse?: boolean }
): Promise<void> {
  if (!(await isChromeTabGroupSyncActive())) return;
  const winSpaces = await getAllWindowSpaces();
  for (const [windowId, spaceId] of winSpaces.entries()) {
    if (!spaceId) continue;
    await pushSpaceGroupsToWindow(windowId, spaceId, {
      applyCollapse: options?.applyCollapse,
    });
  }
}

/**
 * Enables native Chrome Tab Groups sync.
 * Must be called directly from a user gesture so chrome.permissions.request() succeeds.
 */
export async function enableChromeTabGroupsSync(): Promise<{
  enabled: boolean;
  reason?: 'unsupported' | 'denied';
}> {
  if (!isChromeTabGroupsApiSupported()) {
    return { enabled: false, reason: 'unsupported' };
  }

  const granted = await requestTabGroupsPermission();
  if (!granted) {
    await updateUserSettings({ syncChromeTabGroups: false });
    return { enabled: false, reason: 'denied' };
  }

  await updateUserSettings({ syncChromeTabGroups: true });
  await reconcileAllWindowsOnEnableOrStartup();
  return { enabled: true };
}

/**
 * Disables native Chrome Tab Groups sync without disrupting open tabs in the browser strip.
 */
export async function disableChromeTabGroupsSync(): Promise<void> {
  await updateUserSettings({ syncChromeTabGroups: false });
}
