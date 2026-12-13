const inProcessWindowQueues = new Map<number, Promise<unknown>>();
const closingWindowIds = new Map<number, number>();
const closingWindowTabIds = new Map<number, number>();
const CLOSING_TTL_MS = 10000;
const STASHED_TABS_SESSION_KEY = 'spacetabs_stashed_tab_ids';
const STASHED_TTL_MS = 15000;
let inProcessStashedQueue: Promise<unknown> = Promise.resolve();

async function withStashedTabsLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
    return navigator.locks.request('spacetabs-stashed-tabs', fn);
  }
  const next = inProcessStashedQueue.catch(() => {}).then(fn);
  inProcessStashedQueue = next;
  return next;
}

export function markWindowClosing(windowId: number): void {
  closingWindowIds.set(windowId, Date.now() + CLOSING_TTL_MS);
}

export function markTabClosingWithWindow(tabId: number, windowId?: number): void {
  const exp = Date.now() + CLOSING_TTL_MS;
  closingWindowTabIds.set(tabId, exp);
  if (typeof windowId === 'number') {
    closingWindowIds.set(windowId, exp);
  }
}

export function isTabOrWindowClosing(tabId?: number, windowId?: number): boolean {
  const now = Date.now();
  if (typeof tabId === 'number') {
    const exp = closingWindowTabIds.get(tabId);
    if (exp && now < exp) return true;
  }
  if (typeof windowId === 'number') {
    const exp = closingWindowIds.get(windowId);
    if (exp && now < exp) return true;
  }
  return false;
}

/**
 * Persists tab IDs closed via "Close from tab strip (keep saved in space)" in both
 * local memory and chrome.storage.session so Background Service Worker syncs and
 * event listeners across isolated JS contexts never delete or tombstone those tabs.
 */
export async function markTabsStashedFromStrip(tabIds: number[]): Promise<void> {
  const validIds = tabIds.filter((id) => typeof id === 'number' && id > 0);
  if (validIds.length === 0) return;

  const now = Date.now();
  const exp = now + STASHED_TTL_MS;
  for (const id of validIds) {
    closingWindowTabIds.set(id, exp);
  }

  await withStashedTabsLock(async () => {
    try {
      const data = await chrome.storage.session.get(STASHED_TABS_SESSION_KEY);
      const raw = (data?.[STASHED_TABS_SESSION_KEY] || {}) as Record<string, number>;
      const updated: Record<string, number> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === 'number' && now < v) {
          updated[k] = v;
        }
      }
      for (const id of validIds) {
        updated[String(id)] = exp;
      }
      await chrome.storage.session.set({ [STASHED_TABS_SESSION_KEY]: updated });
    } catch {
      // Ignore session storage errors during browser shutdown
    }
  });
}

export async function unmarkTabsStashedFromStrip(tabIds: number[]): Promise<void> {
  const validIds = tabIds.filter((id) => typeof id === 'number' && id > 0);
  if (validIds.length === 0) return;

  for (const id of validIds) {
    closingWindowTabIds.delete(id);
  }

  await withStashedTabsLock(async () => {
    try {
      const data = await chrome.storage.session.get(STASHED_TABS_SESSION_KEY);
      const raw = (data?.[STASHED_TABS_SESSION_KEY] || {}) as Record<string, number>;
      const now = Date.now();
      const removeSet = new Set(validIds.map(String));
      const updated: Record<string, number> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (!removeSet.has(k) && typeof v === 'number' && now < v) {
          updated[k] = v;
        }
      }
      await chrome.storage.session.set({ [STASHED_TABS_SESSION_KEY]: updated });
    } catch {
      // Ignore session storage errors
    }
  });
}

export async function getStashedTabIds(): Promise<Set<number>> {
  const now = Date.now();
  const out = new Set<number>();

  for (const [id, exp] of closingWindowTabIds.entries()) {
    if (now < exp) {
      out.add(id);
    } else {
      closingWindowTabIds.delete(id);
    }
  }

  try {
    const data = await chrome.storage.session.get(STASHED_TABS_SESSION_KEY);
    const raw = (data?.[STASHED_TABS_SESSION_KEY] || {}) as Record<string, number>;
    let hasExpired = false;
    for (const [k, v] of Object.entries(raw)) {
      const numId = Number(k);
      if (Number.isFinite(numId) && typeof v === 'number' && now < v) {
        out.add(numId);
      } else {
        hasExpired = true;
      }
    }
    if (hasExpired) {
      withStashedTabsLock(async () => {
        const freshData = await chrome.storage.session.get(STASHED_TABS_SESSION_KEY);
        const freshRaw = (freshData?.[STASHED_TABS_SESSION_KEY] || {}) as Record<string, number>;
        const tNow = Date.now();
        const freshClean: Record<string, number> = {};
        let changed = false;
        for (const [fk, fv] of Object.entries(freshRaw)) {
          if (typeof fv === 'number' && tNow < fv) {
            freshClean[fk] = fv;
          } else {
            changed = true;
          }
        }
        if (changed) {
          await chrome.storage.session.set({ [STASHED_TABS_SESSION_KEY]: freshClean });
        }
      }).catch(() => {});
    }
  } catch {
    // Fallback to in-memory map if session storage fails
  }

  return out;
}

export async function isTabStashedFromStrip(tabId?: number): Promise<boolean> {
  if (typeof tabId !== 'number' || tabId <= 0) return false;
  const exp = closingWindowTabIds.get(tabId);
  if (exp && Date.now() < exp) return true;
  const stashed = await getStashedTabIds();
  return stashed.has(tabId);
}

export function resetInMemoryClosingLocks(): void {
  closingWindowIds.clear();
  closingWindowTabIds.clear();
}

export async function withUnsavedLock<T>(windowId: number, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
    return navigator.locks.request(`spacetabs-unsaved-win-${windowId}`, fn);
  }
  return fn();
}

/**
 * Serializes window-level tab/space operations across all extension contexts
 * (Service Worker background sync and Dashboard space switching) so they never interleave.
 */
export async function withWindowLock<T>(windowId: number, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
    return navigator.locks.request(`spacetabs-window-op-${windowId}`, fn);
  }
  const prev = inProcessWindowQueues.get(windowId) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  inProcessWindowQueues.set(windowId, next);
  try {
    return await next;
  } finally {
    if (inProcessWindowQueues.get(windowId) === next) {
      inProcessWindowQueues.delete(windowId);
    }
  }
}

/**
 * Acquires withWindowLock across multiple window IDs in strictly ascending numeric order
 * so multi-window batch operations never deadlock with single-window syncs.
 */
export async function withMultiWindowLocks<T>(
  windowIds: Iterable<number | undefined>,
  fn: () => Promise<T>
): Promise<T> {
  const uniqueSorted = Array.from(
    new Set(
      Array.from(windowIds).filter(
        (id): id is number => typeof id === 'number' && Number.isFinite(id) && id > 0
      )
    )
  ).sort((a, b) => a - b);

  const runAt = (idx: number): Promise<T> => {
    if (idx >= uniqueSorted.length) {
      return fn();
    }
    return withWindowLock(uniqueSorted[idx], () => runAt(idx + 1));
  };

  return runAt(0);
}

/**
 * Transition Lock management to prevent race conditions during batch tab operations.
 * Uses an expiry timestamp so a previous switch's cooldown never prematurely unlocks a newer switch.
 */
export async function setTransitionLock(
  windowId: number,
  locked: boolean,
  cooldownMs = 0
) {
  try {
    const key = `transition_lock_${windowId}`;
    if (locked) {
      await chrome.storage.session.set({ [key]: Date.now() + 30000 });
    } else if (cooldownMs > 0) {
      await chrome.storage.session.set({ [key]: Date.now() + cooldownMs });
    } else {
      await chrome.storage.session.remove(key);
    }
  } catch {
    // Session storage may fail if unsupported or extension reloading
  }
}

export async function isTransitioning(windowId: number): Promise<boolean> {
  try {
    const key = `transition_lock_${windowId}`;
    const result = await chrome.storage.session.get(key);
    const val = result[key];
    if (typeof val === 'number') {
      if (Date.now() < val) {
        return true;
      }
      chrome.storage.session.remove(key).catch(() => {});
      return false;
    }
    return !!val;
  } catch {
    return false;
  }
}

/**
 * Echo-loop guard for programmatic Chrome Tab Group mutations.
 * Uses an expiry timestamp in chrome.storage.session so Service Worker listeners ignore
 * events fired by SpaceTabs's own chrome.tabs.group / chrome.tabGroups.update calls.
 */
export async function setGroupSyncLock(
  windowId: number,
  locked: boolean,
  cooldownMs = 0
): Promise<void> {
  try {
    const key = `group_sync_lock_${windowId}`;
    if (locked) {
      await chrome.storage.session.set({ [key]: Date.now() + 30000 });
    } else if (cooldownMs > 0) {
      await chrome.storage.session.set({ [key]: Date.now() + cooldownMs });
    } else {
      await chrome.storage.session.remove(key);
    }
  } catch {
    // Session storage may fail if unsupported or extension reloading
  }
}

export async function isGroupSyncing(windowId: number): Promise<boolean> {
  try {
    const key = `group_sync_lock_${windowId}`;
    const result = await chrome.storage.session.get(key);
    const val = result[key];
    if (typeof val === 'number') {
      if (Date.now() < val) {
        return true;
      }
      chrome.storage.session.remove(key).catch(() => {});
      return false;
    }
    return !!val;
  } catch {
    return false;
  }
}
