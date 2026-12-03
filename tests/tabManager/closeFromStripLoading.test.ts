import { beforeEach, describe, expect, it } from 'vitest';
import { installChromeMock } from '../driveSync/setupChromeMock';
import { db } from '@/db';
import { getTombstones, setTombstones } from '@/services/driveSync/storage';
import {
  closeTabsFromStripKeepInSpace,
  openTabsInCurrentWindow,
  performSyncWindowTabs,
  resetInMemoryClosingLocks,
  setWindowActiveSpaceId,
} from '@/services/tabManager';

describe('Close from tab strip while tabs are still loading', () => {
  let liveTabs: chrome.tabs.Tab[];
  let env: ReturnType<typeof installChromeMock>;

  beforeEach(async () => {
    env = installChromeMock();
    resetInMemoryClosingLocks();

    await Promise.all([
      db.spaces.clear(),
      db.tabs.clear(),
      db.tabGroups.clear(),
      db.resourceSections.clear(),
      db.resourceItems.clear(),
      db.notes.clear(),
      db.tasks.clear(),
    ]);
    await setTombstones([]);

    // Mark session initialized so ensureSessionInitialized doesn't wipe runtime bindings mid-test
    await env.chromeMock.storage.session.set({
      spacetabs_session_initialized: true,
      spacetabs_session_init_status: 'done',
    });

    liveTabs = [
      {
        id: 1,
        windowId: 1,
        index: 0,
        pinned: true,
        active: true,
        status: 'complete',
        url: 'chrome-extension://testext/dashboard.html',
        title: 'SpaceTabs',
      } as chrome.tabs.Tab,
    ];

    env.chromeMock.windows = {
      getAll: async () => [{ id: 1, type: 'normal' }],
      get: async (winId: number) => ({ id: winId, type: 'normal' }),
      getCurrent: async () => ({ id: 1, type: 'normal' }),
    };

    let nextTabId = 500;
    env.chromeMock.tabs = {
      getCurrent: async () => liveTabs[0],
      query: async (queryInfo?: chrome.tabs.QueryInfo) => {
        if (queryInfo?.windowId !== undefined) {
          return liveTabs
            .filter((t) => t.windowId === queryInfo.windowId)
            .map((t) => ({ ...t }));
        }
        return liveTabs.map((t) => ({ ...t }));
      },
      get: async (tabId: number) => {
        const found = liveTabs.find((t) => t.id === tabId);
        if (!found) throw new Error(`No tab with id: ${tabId}`);
        return { ...found };
      },
      create: async (props: chrome.tabs.CreateProperties) => {
        const id = nextTabId++;
        const created: chrome.tabs.Tab = {
          id,
          windowId: props.windowId ?? 1,
          index: liveTabs.length,
          pinned: Boolean(props.pinned),
          active: Boolean(props.active),
          status: 'loading',
          url: '',
          pendingUrl: props.url,
          title: 'Loading...',
        } as chrome.tabs.Tab;
        liveTabs.push(created);
        return { ...created };
      },
      update: async (tabId: number, props: chrome.tabs.UpdateProperties) => {
        const idx = liveTabs.findIndex((t) => t.id === tabId);
        if (idx === -1) throw new Error(`No tab with id: ${tabId}`);
        liveTabs[idx] = { ...liveTabs[idx], ...props } as chrome.tabs.Tab;
        return { ...liveTabs[idx] };
      },
      remove: async (tabIds: number | number[]) => {
        const toRemove = new Set(Array.isArray(tabIds) ? tabIds : [tabIds]);
        liveTabs = liveTabs.filter((t) => !t.id || !toRemove.has(t.id));
      },
    };
  });

  async function seedBspSavedSpace() {
    const now = 1000;
    await db.spaces.add({
      id: 'space-bsp',
      name: 'BSP- Driving license',
      icon: '📁',
      order: 0,
      createdAt: now,
      updatedAt: now,
      isArchived: false,
    });
    await setWindowActiveSpaceId(1, 'space-bsp');

    await db.tabs.bulkAdd([
      {
        id: 'rec-1',
        spaceId: 'space-bsp',
        chromeTabId: 101,
        windowId: 1,
        url: 'https://bsp.brta.gov.bd/bsp',
        title: 'BSP',
        order: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'rec-2',
        spaceId: 'space-bsp',
        chromeTabId: 102,
        windowId: 1,
        url: 'https://bsp.brta.gov.bd/printDopeTest',
        title: 'printDopeTest',
        order: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'rec-3',
        spaceId: 'space-bsp',
        chromeTabId: 103,
        windowId: 1,
        url: 'https://bsp.brta.gov.bd/login',
        title: 'User Login',
        order: 2,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    liveTabs.push(
      {
        id: 101,
        windowId: 1,
        index: 1,
        pinned: false,
        active: false,
        status: 'loading',
        url: '',
        pendingUrl: 'https://bsp.brta.gov.bd/bsp',
        title: 'bsp.brta.gov.bd/bsp',
      } as chrome.tabs.Tab,
      {
        id: 102,
        windowId: 1,
        index: 2,
        pinned: false,
        active: false,
        status: 'loading',
        url: 'https://bsp.brta.gov.bd/printDopeTest',
        title: 'printDopeTest',
      } as chrome.tabs.Tab,
      {
        id: 103,
        windowId: 1,
        index: 3,
        pinned: false,
        active: false,
        status: 'loading',
        url: '',
        pendingUrl: 'https://bsp.brta.gov.bd/login',
        title: 'Loading...',
      } as chrome.tabs.Tab
    );
  }

  it('keeps a loading tab saved in its Space when closed from strip concurrently with background sync', async () => {
    await seedBspSavedSpace();

    // Delay the first tabs.query inside performSyncWindowTabs to simulate an active onUpdated sync
    // running concurrently right as the user clicks "Close from tab strip" in the Dashboard
    const baseQuery = env.chromeMock.tabs.query;
    let firstSyncQuery = true;
    env.chromeMock.tabs.query = async (q?: chrome.tabs.QueryInfo) => {
      const snap = await baseQuery(q);
      if (firstSyncQuery) {
        firstSyncQuery = false;
        await new Promise((r) => setTimeout(r, 25));
      }
      return snap;
    };

    const inFlightLoadingSync = performSyncWindowTabs(1);
    await new Promise((r) => setTimeout(r, 5));
    const dashboardCloseAction = closeTabsFromStripKeepInSpace(['rec-1']);

    await Promise.all([inFlightLoadingSync, dashboardCloseAction]);

    // Simulate isolated Service Worker JS heap (no in-memory closingWindowTabIds shared with Dashboard)
    resetInMemoryClosingLocks();

    // Run the subsequent onRemoved background sync in the Service Worker
    await performSyncWindowTabs(1);

    // Physical Chrome tab 101 must be closed while 102 and 103 remain open
    expect(liveTabs.map((t) => t.id)).toEqual([1, 102, 103]);

    // All 3 saved tabs must still exist in the Space, with rec-1 cleanly dormant
    const stored = await db.tabs.where('spaceId').equals('space-bsp').sortBy('order');
    expect(stored.map((t) => t.id)).toEqual(['rec-1', 'rec-2', 'rec-3']);
    expect(stored[0].chromeTabId).toBeUndefined();
    expect(stored[0].windowId).toBeUndefined();
    expect(stored[0].url).toBe('https://bsp.brta.gov.bd/bsp');
    expect(stored[0].title).toBe('BSP');
    expect(stored[1].chromeTabId).toBe(102);
    expect(stored[2].chromeTabId).toBe(103);

    expect(await getTombstones()).toEqual([]);
  });

  it('protects stashed tabs across isolated extension contexts via chrome.storage.session even if chromeTabId was still attached', async () => {
    await seedBspSavedSpace();

    await closeTabsFromStripKeepInSpace(['rec-1']);

    // Simulate worst-case race: Dashboard in-memory map is NOT present in Service Worker,
    // AND rec-1 still had chromeTabId: 101 in IndexedDB when Service Worker sync runs
    resetInMemoryClosingLocks();
    await db.tabs.update('rec-1', { chromeTabId: 101, windowId: 1 });

    await performSyncWindowTabs(1);

    const rec1 = await db.tabs.get('rec-1');
    expect(rec1).toBeDefined();
    expect(rec1?.chromeTabId).toBeUndefined();
    expect(rec1?.windowId).toBeUndefined();
    expect(rec1?.url).toBe('https://bsp.brta.gov.bd/bsp');
    expect(await getTombstones()).toEqual([]);
  });

  it('preserves all tabs during batch "Close all from tab strip" while multiple same-domain tabs are loading and redirecting', async () => {
    await seedBspSavedSpace();

    // Simulate Tab 101 redirecting while loading and Tab 102 missing trailing slash
    liveTabs[1].pendingUrl = 'https://bsp.brta.gov.bd/auth-redirect';
    await db.tabs.update('rec-2', { url: 'https://bsp.brta.gov.bd', chromeTabId: undefined });
    liveTabs[2].url = '';
    liveTabs[2].pendingUrl = 'https://bsp.brta.gov.bd/';

    await Promise.all([
      performSyncWindowTabs(1),
      closeTabsFromStripKeepInSpace(['rec-1', 'rec-2', 'rec-3']),
    ]);

    resetInMemoryClosingLocks();
    await performSyncWindowTabs(1);

    // Only pinned dashboard tab remains in Chrome
    expect(liveTabs.map((t) => t.id)).toEqual([1]);

    // All 3 saved tabs survive intact as dormant records in the Space
    const stored = await db.tabs.where('spaceId').equals('space-bsp').sortBy('order');
    expect(stored.map((t) => t.id)).toEqual(['rec-1', 'rec-2', 'rec-3']);
    for (const tab of stored) {
      expect(tab.chromeTabId).toBeUndefined();
      expect(tab.windowId).toBeUndefined();
    }
    expect(await getTombstones()).toEqual([]);
  });

  it('never overwrites a saved tab URL with chrome://newtab/ or about:blank when closed before navigation commits', async () => {
    await seedBspSavedSpace();

    // Tab 101 is spinning up: both url and pendingUrl are temporarily empty, and Tab 103 is at about:blank
    liveTabs[1].url = '';
    liveTabs[1].pendingUrl = '';
    liveTabs[1].status = 'loading';
    liveTabs[1].title = 'New Tab';

    liveTabs[3].url = 'about:blank';
    liveTabs[3].pendingUrl = undefined;
    liveTabs[3].status = 'loading';
    liveTabs[3].title = 'about:blank';

    await performSyncWindowTabs(1);
    await closeTabsFromStripKeepInSpace(['rec-1', 'rec-3']);
    resetInMemoryClosingLocks();
    await performSyncWindowTabs(1);

    const rec1 = await db.tabs.get('rec-1');
    const rec3 = await db.tabs.get('rec-3');
    expect(rec1?.url).toBe('https://bsp.brta.gov.bd/bsp');
    expect(rec1?.title).toBe('BSP');
    expect(rec1?.chromeTabId).toBeUndefined();

    expect(rec3?.url).toBe('https://bsp.brta.gov.bd/login');
    expect(rec3?.title).toBe('User Login');
    expect(rec3?.chromeTabId).toBeUndefined();
  });

  it('serializes openTabsInCurrentWindow + immediate closeTabsFromStripKeepInSpace without losing tabs, while still deleting genuinely closed tabs', async () => {
    await seedBspSavedSpace();
    await closeTabsFromStripKeepInSpace(['rec-1', 'rec-2', 'rec-3']);
    resetInMemoryClosingLocks();

    // Spawn all 3 dormant tabs via "Open Here" and immediately close rec-1 from strip while loading
    const openPromise = openTabsInCurrentWindow(['rec-1', 'rec-2', 'rec-3']);
    const stashPromise = closeTabsFromStripKeepInSpace(['rec-1']);
    await Promise.all([openPromise, stashPromise]);

    resetInMemoryClosingLocks();
    await performSyncWindowTabs(1);

    let stored = await db.tabs.where('spaceId').equals('space-bsp').sortBy('order');
    expect(stored.map((t) => t.id)).toEqual(['rec-1', 'rec-2', 'rec-3']);
    expect(stored[0].chromeTabId).toBeUndefined();
    expect(stored[1].chromeTabId).toBeDefined();
    expect(stored[2].chromeTabId).toBeDefined();

    // Now simulate the user genuinely closing rec-2 via Chrome's native X button (NOT "Close from tab strip")
    const rec2ChromeId = stored[1].chromeTabId!;
    liveTabs = liveTabs.filter((t) => t.id !== rec2ChromeId);
    await performSyncWindowTabs(1);

    stored = await db.tabs.where('spaceId').equals('space-bsp').sortBy('order');
    expect(stored.map((t) => t.id)).toEqual(['rec-1', 'rec-3']);
    const tombstones = await getTombstones();
    expect(tombstones.map((t) => t.id)).toEqual(['rec-2']);
  });
});
