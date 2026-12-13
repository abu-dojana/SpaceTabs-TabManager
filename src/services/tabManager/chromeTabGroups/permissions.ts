import { getUserSettings } from '@/services/settings';

/**
 * Checks whether the browser supports Chromium's optional permissions / tabGroups API.
 */
export function isChromeTabGroupsApiSupported(): boolean {
  if (typeof chrome === 'undefined') return false;
  return Boolean(
    (chrome.tabGroups && typeof chrome.tabs?.group === 'function') ||
      (chrome.permissions && typeof chrome.permissions.request === 'function')
  );
}

/**
 * Checks whether the optional 'tabGroups' permission is currently granted.
 */
export async function hasTabGroupsPermission(): Promise<boolean> {
  if (typeof chrome === 'undefined') return false;
  if (chrome.permissions?.contains) {
    try {
      return await chrome.permissions.contains({ permissions: ['tabGroups'] });
    } catch {
      return Boolean(chrome.tabGroups && typeof chrome.tabs?.group === 'function');
    }
  }
  return Boolean(chrome.tabGroups && typeof chrome.tabs?.group === 'function');
}

/**
 * Requests the optional 'tabGroups' permission.
 * Must be invoked directly from a user gesture (click handler).
 */
export async function requestTabGroupsPermission(): Promise<boolean> {
  if (typeof chrome === 'undefined') return false;
  if (await hasTabGroupsPermission()) return true;
  if (!chrome.permissions?.request) {
    return Boolean(chrome.tabGroups && typeof chrome.tabs?.group === 'function');
  }
  try {
    return await chrome.permissions.request({ permissions: ['tabGroups'] });
  } catch {
    return false;
  }
}

/**
 * Returns true only when:
 * 1. The user enabled syncChromeTabGroups in Settings, AND
 * 2. The optional 'tabGroups' permission is granted, AND
 * 3. Native chrome.tabGroups + chrome.tabs.group APIs are available in this context.
 */
export async function isChromeTabGroupSyncActive(): Promise<boolean> {
  if (typeof chrome === 'undefined') return false;
  if (!chrome.tabGroups || typeof chrome.tabs?.group !== 'function') return false;
  const settings = await getUserSettings();
  if (!settings.syncChromeTabGroups) return false;
  return await hasTabGroupsPermission();
}
