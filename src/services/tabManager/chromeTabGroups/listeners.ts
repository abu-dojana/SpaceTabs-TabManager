import { updateUserSettings } from '@/services/settings';
import { isGroupSyncing, isTabOrWindowClosing, isTransitioning } from '../windowLocks';
import { isChromeTabGroupSyncActive } from './permissions';
import {
  handleNativeGroupRemoved,
  schedulePullChromeGroupsForWindow,
} from './pullFromChrome';
import { clearAllChromeGroupMappings } from './sessionMap';

let nativeListenersAttached = false;
let permissionListenersAttached = false;

async function handleNativeGroupEvent(windowId?: number): Promise<void> {
  if (typeof windowId !== 'number' || windowId < 0) return;
  if (isTabOrWindowClosing(undefined, windowId)) return;
  if (!(await isChromeTabGroupSyncActive())) return;
  if ((await isTransitioning(windowId)) || (await isGroupSyncing(windowId))) return;
  schedulePullChromeGroupsForWindow(windowId);
}

function attachNativeTabGroupListeners(): void {
  if (nativeListenersAttached) return;
  if (typeof chrome === 'undefined' || !chrome.tabGroups) return;

  nativeListenersAttached = true;

  chrome.tabGroups.onCreated?.addListener((group) => {
    void handleNativeGroupEvent(group.windowId);
  });

  chrome.tabGroups.onUpdated?.addListener((group) => {
    void handleNativeGroupEvent(group.windowId);
  });

  chrome.tabGroups.onMoved?.addListener((group) => {
    void handleNativeGroupEvent(group.windowId);
  });

  chrome.tabGroups.onRemoved?.addListener((group) => {
    void handleNativeGroupRemoved(group);
  });
}

/**
 * Synchronously registers Chrome Tab Group and optional-permission lifecycle listeners
 * for the MV3 background service worker. Safe to invoke even before the user grants
 * the optional 'tabGroups' permission.
 */
export function initChromeTabGroupsListeners(): void {
  if (typeof chrome === 'undefined') return;

  // Bind synchronously at boot if optional permission was already granted in a prior session
  attachNativeTabGroupListeners();

  if (permissionListenersAttached || !chrome.permissions) return;
  permissionListenersAttached = true;

  chrome.permissions.onAdded?.addListener((perms) => {
    if (perms?.permissions?.includes('tabGroups')) {
      attachNativeTabGroupListeners();
    }
  });

  chrome.permissions.onRemoved?.addListener((perms) => {
    if (perms?.permissions?.includes('tabGroups')) {
      nativeListenersAttached = false;
      void clearAllChromeGroupMappings();
      void updateUserSettings({ syncChromeTabGroups: false });
    }
  });
}

export function resetChromeTabGroupListenerStateForTests(): void {
  nativeListenersAttached = false;
  permissionListenersAttached = false;
}
