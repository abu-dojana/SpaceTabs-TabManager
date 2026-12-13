import { type ChromeGroupMappingEntry } from './types';

export const CHROME_GROUP_MAP_SESSION_KEY = 'spacetabs_chrome_group_map';
export const COLLAPSED_TAB_GROUPS_LOCAL_KEY = 'spacetabs_collapsed_tab_groups';

let inProcessMapQueue: Promise<unknown> = Promise.resolve();
let inProcessCollapseQueue: Promise<unknown> = Promise.resolve();

async function withMapLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
    return navigator.locks.request('spacetabs-chrome-group-map', fn);
  }
  const next = inProcessMapQueue.catch(() => {}).then(fn);
  inProcessMapQueue = next;
  return next;
}

async function withCollapseLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
    return navigator.locks.request('spacetabs-collapsed-groups-local', fn);
  }
  const next = inProcessCollapseQueue.catch(() => {}).then(fn);
  inProcessCollapseQueue = next;
  return next;
}

function makeKey(windowId: number, chromeGroupId: number): string {
  return `${windowId}:${chromeGroupId}`;
}

async function readRawMap(): Promise<Record<string, ChromeGroupMappingEntry>> {
  try {
    const data = await chrome.storage.session.get(CHROME_GROUP_MAP_SESSION_KEY);
    const raw = data?.[CHROME_GROUP_MAP_SESSION_KEY];
    if (raw && typeof raw === 'object') {
      return { ...(raw as Record<string, ChromeGroupMappingEntry>) };
    }
  } catch {
    // Ignore session storage errors during shutdown/test teardown
  }
  return {};
}

async function writeRawMap(map: Record<string, ChromeGroupMappingEntry>): Promise<void> {
  try {
    await chrome.storage.session.set({ [CHROME_GROUP_MAP_SESSION_KEY]: map });
  } catch {
    // Ignore session storage errors
  }
}

export async function getChromeGroupMappings(): Promise<ChromeGroupMappingEntry[]> {
  const raw = await readRawMap();
  return Object.values(raw).filter(
    (e) =>
      e &&
      typeof e.windowId === 'number' &&
      typeof e.chromeGroupId === 'number' &&
      typeof e.spaceGroupId === 'string'
  );
}

export async function getSpaceGroupIdForChromeGroup(
  windowId: number,
  chromeGroupId: number
): Promise<string | null> {
  const raw = await readRawMap();
  return raw[makeKey(windowId, chromeGroupId)]?.spaceGroupId ?? null;
}

/**
 * Resolves a session mapping entry by native chromeGroupId, preferring `preferredWindowId`
 * when valid (>= 0) and falling back to scanning all windows (needed when Chromium emits
 * `group.windowId === -1` during `chrome.tabGroups.onRemoved`).
 */
export async function getChromeGroupMappingByChromeId(
  chromeGroupId: number,
  preferredWindowId?: number
): Promise<ChromeGroupMappingEntry | null> {
  const entries = await getChromeGroupMappings();
  if (typeof preferredWindowId === 'number' && preferredWindowId >= 0) {
    const exact = entries.find(
      (e) => e.windowId === preferredWindowId && e.chromeGroupId === chromeGroupId
    );
    if (exact) return exact;
  }
  return entries.find((e) => e.chromeGroupId === chromeGroupId) ?? null;
}

export async function getChromeGroupIdForSpaceGroup(
  windowId: number,
  spaceGroupId: string
): Promise<number | null> {
  const entries = await getChromeGroupMappings();
  const match = entries.find(
    (e) => e.windowId === windowId && e.spaceGroupId === spaceGroupId
  );
  return match ? match.chromeGroupId : null;
}

export async function getAllChromeGroupsForSpaceGroup(
  spaceGroupId: string
): Promise<ChromeGroupMappingEntry[]> {
  const entries = await getChromeGroupMappings();
  return entries.filter((e) => e.spaceGroupId === spaceGroupId);
}

export async function setChromeGroupMapping(
  windowId: number,
  spaceGroupId: string,
  chromeGroupId: number
): Promise<void> {
  await withMapLock(async () => {
    const raw = await readRawMap();
    // Ensure a 1:1 mapping per (windowId, spaceGroupId)
    for (const [k, entry] of Object.entries(raw)) {
      if (entry.windowId === windowId && entry.spaceGroupId === spaceGroupId) {
        delete raw[k];
      }
    }
    raw[makeKey(windowId, chromeGroupId)] = { windowId, spaceGroupId, chromeGroupId };
    await writeRawMap(raw);
  });
}

export async function replaceWindowChromeGroupMappings(
  windowId: number,
  entries: ChromeGroupMappingEntry[]
): Promise<void> {
  await withMapLock(async () => {
    const raw = await readRawMap();
    for (const [k, entry] of Object.entries(raw)) {
      if (entry.windowId === windowId) {
        delete raw[k];
      }
    }
    for (const entry of entries) {
      if (entry.windowId === windowId) {
        raw[makeKey(entry.windowId, entry.chromeGroupId)] = entry;
      }
    }
    await writeRawMap(raw);
  });
}

export async function removeChromeGroupMapping(
  windowId: number,
  chromeGroupId: number
): Promise<void> {
  await withMapLock(async () => {
    const raw = await readRawMap();
    const key = makeKey(windowId, chromeGroupId);
    if (key in raw) {
      delete raw[key];
      await writeRawMap(raw);
    }
  });
}

export async function removeMappingsForSpaceGroup(spaceGroupId: string): Promise<void> {
  await withMapLock(async () => {
    const raw = await readRawMap();
    let changed = false;
    for (const [k, entry] of Object.entries(raw)) {
      if (entry.spaceGroupId === spaceGroupId) {
        delete raw[k];
        changed = true;
      }
    }
    if (changed) {
      await writeRawMap(raw);
    }
  });
}

export async function clearWindowChromeGroupMappings(windowId: number): Promise<void> {
  await withMapLock(async () => {
    const raw = await readRawMap();
    let changed = false;
    for (const [k, entry] of Object.entries(raw)) {
      if (entry.windowId === windowId) {
        delete raw[k];
        changed = true;
      }
    }
    if (changed) {
      await writeRawMap(raw);
    }
  });
}

export async function clearAllChromeGroupMappings(): Promise<void> {
  await withMapLock(async () => {
    try {
      await chrome.storage.session.remove(CHROME_GROUP_MAP_SESSION_KEY);
    } catch {
      // Ignore session storage errors
    }
  });
}

/**
 * Reads the persisted collapsed tab group IDs set from chrome.storage.local
 * (shared with Dashboard's usePersistedSet('spacetabs_collapsed_tab_groups')).
 */
export async function getCollapsedTabGroupIds(): Promise<Set<string>> {
  try {
    const data = await chrome.storage.local.get(COLLAPSED_TAB_GROUPS_LOCAL_KEY);
    const stored = data?.[COLLAPSED_TAB_GROUPS_LOCAL_KEY];
    if (Array.isArray(stored)) {
      return new Set(stored.filter((id): id is string => typeof id === 'string'));
    }
  } catch {
    // Ignore storage read errors
  }
  return new Set();
}

/**
 * Updates one or more spaceGroupId collapse states in chrome.storage.local so
 * usePersistedSet in all open Dashboard tabs reflects native Chrome collapse changes live.
 */
export async function updateCollapsedTabGroupStates(
  updates: Map<string, boolean>
): Promise<void> {
  if (updates.size === 0) return;
  await withCollapseLock(async () => {
    const current = await getCollapsedTabGroupIds();
    let changed = false;
    for (const [groupId, collapsed] of updates.entries()) {
      if (collapsed && !current.has(groupId)) {
        current.add(groupId);
        changed = true;
      } else if (!collapsed && current.has(groupId)) {
        current.delete(groupId);
        changed = true;
      }
    }
    if (!changed) return;
    const arr = Array.from(current);
    try {
      await chrome.storage.local.set({ [COLLAPSED_TAB_GROUPS_LOCAL_KEY]: arr });
    } catch {
      // Ignore storage write errors
    }
  });
}

function isTransientTabDragError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err || '').toLowerCase();
  return msg.includes('cannot be edited right now') || msg.includes('dragging a tab');
}

/**
 * Retries native Chromium tab/group edit operations briefly if the user is mid-drag
 * in Chrome's top tab strip (Chromium throws "Tabs cannot be edited right now").
 */
export async function withChromiumTabEditRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 6,
  delayMs = 180
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= maxRetries || !isTransientTabDragError(err)) {
        throw err;
      }
      attempt++;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}
