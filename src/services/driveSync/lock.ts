import { type Tab } from '@/db/schema';

export const SYNC_LOCK_NAME = 'spacetabs-sync';
export const SIGNIN_LOCK_NAME = 'spacetabs-signin';

/**
 * Strips browser-local runtime fields (chromeTabId, windowId) from a Tab record
 * so cloud exports and backups remain portable across devices and browser sessions.
 */
export function stripRuntimeTabFields({ chromeTabId, windowId, ...rest }: Tab): Tab {
  return rest as Tab;
}

/**
 * Cross-context sync mutex shared between the background Service Worker and Dashboard tabs
 * via the standard Web Locks API. Prevents concurrent alarm and manual sync interleaving.
 */
export async function withSyncLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
    return navigator.locks.request(SYNC_LOCK_NAME, fn);
  }
  return fn();
}

/**
 * Holds an inspectable origin-wide Web Lock while interactive Google OAuth sign-in is active
 * so `hasActiveSyncLock()` never misclassifies an in-progress sign-in flow as orphaned.
 */
export async function withSignInLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
    return navigator.locks.request(SIGNIN_LOCK_NAME, fn);
  }
  return fn();
}

/**
 * Queries the browser's origin-wide Web Locks manager to check whether any extension context
 * (Service Worker or Dashboard tab) is actively executing or queued for a Drive sync / sign-in.
 * Returns `null` when the Web Locks query API is unavailable (e.g. unit-test mocks).
 */
export async function hasActiveSyncLock(): Promise<boolean | null> {
  if (
    typeof navigator !== 'undefined' &&
    'locks' in navigator &&
    typeof navigator.locks?.query === 'function'
  ) {
    try {
      const snapshot = await navigator.locks.query();
      const active = [...(snapshot.held ?? []), ...(snapshot.pending ?? [])];
      return active.some(
        (lock) => lock.name === SYNC_LOCK_NAME || lock.name === SIGNIN_LOCK_NAME
      );
    } catch {
      return null;
    }
  }
  return null;
}
