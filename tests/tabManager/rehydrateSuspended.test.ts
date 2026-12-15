import { beforeEach, describe, expect, it } from 'vitest';
import { installChromeMock } from '../driveSync/setupChromeMock';
import { db } from '@/db';
import {
  needsSuspendedRehydration,
  performSyncWindowTabs,
  rehydrateSuspendedTabsInWindows,
  resetInMemoryClosingLocks,
  setTransitionLock,
  setWindowActiveSpaceId,
} from '@/services/tabManager';

const SUSPENDED_YT =
  'chrome-extension://testext/suspended.html?title=Video&fav=https%3A%2F%2Fyoutube.com%2Ffavicon.ico#https://youtube.com/watch?v=1';

describe('Suspended tab startup rehydration & data-URI favicon protection', () => {
  let env: ReturnType<typeof installChromeMock>;
  let liveTabs: chrome.tabs.Tab[];
  let reloadedTabIds: number[];

  beforeEach(async () => {
    env = installChromeMock();
    resetInMemoryClosingLocks();
    reloadedTabIds = [];

    await Promise.all([db.spaces.clear(), db.tabs.clear(), db.tabGroups.clear()]);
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
        favIconUrl: 'chrome-extension://testext/icon-16.png',
      } as chrome.tabs.Tab,
    ];

    env.chromeMock.windows = {
      getAll: async () => [{ id: 1, type: 'normal' }],
      get: async (winId: number) => ({ id: winId, type: 'normal' }),
    };

    env.chromeMock.tabs = {
      query: async (q?: chrome.tabs.QueryInfo) =>
        liveTabs
          .filter((t) => q?.windowId === undefined || t.windowId === q.windowId)
          .map((t) => ({ ...t })),
      get: async (tabId: number) => {
        const hit = liveTabs.find((t) => t.id === tabId);
        if (!hit) throw new Error(`No tab ${tabId}`);
        return { ...hit };
      },
      reload: async (tabId: number) => {
        reloadedTabIds.push(tabId);
        const tab = liveTabs.find((t) => t.id === tabId);
        if (tab) {
          tab.discarded = false;
          tab.status = 'complete';
          tab.title = 'Video';
          tab.favIconUrl = 'data:image/png;base64,DIMMED_YT_ICON';
        }
      },
    };
  });

  it('needsSuspendedRehydration identifies unloaded, raw-URL, and manifest-icon suspended tabs only', () => {
    expect(
      needsSuspendedRehydration({
        id: 10,
        active: false,
        pinned: false,
        discarded: true,
        url: SUSPENDED_YT,
        title: 'Video',
        favIconUrl: 'data:image/png;base64,ABC',
      } as chrome.tabs.Tab)
    ).toBe(true);

    expect(
      needsSuspendedRehydration({
        id: 11,
        active: false,
        pinned: false,
        status: 'unloaded',
        url: SUSPENDED_YT,
        title: 'chrome-extension://testext/suspended.html?title=Video',
        favIconUrl: 'chrome-extension://testext/icon-16.png',
      } as chrome.tabs.Tab)
    ).toBe(true);

    expect(
      needsSuspendedRehydration({
        id: 12,
        active: false,
        pinned: false,
        status: 'complete',
        url: SUSPENDED_YT,
        title: 'Video',
        favIconUrl: 'chrome-extension://testext/icon-16.png',
      } as chrome.tabs.Tab)
    ).toBe(true);

    // Already hydrated with real title + dimmed PNG data URL -> no reload needed
    expect(
      needsSuspendedRehydration({
        id: 13,
        active: false,
        pinned: false,
        status: 'complete',
        discarded: false,
        url: SUSPENDED_YT,
        title: 'Video',
        favIconUrl: 'data:image/png;base64,DIMMED_YT_ICON',
      } as chrome.tabs.Tab)
    ).toBe(false);

    // Active suspended tab -> NEVER reload (user is restoring it)
    expect(
      needsSuspendedRehydration({
        id: 14,
        active: true,
        pinned: false,
        discarded: true,
        url: SUSPENDED_YT,
        title: 'chrome-extension://testext/suspended.html',
      } as chrome.tabs.Tab)
    ).toBe(false);

    // Live web tab -> ignored
    expect(
      needsSuspendedRehydration({
        id: 15,
        active: false,
        pinned: false,
        discarded: true,
        url: 'https://youtube.com/watch?v=1',
        title: 'YouTube',
      } as chrome.tabs.Tab)
    ).toBe(false);
  });

  it('reloads only unloaded inactive suspended tabs, skips active & transitioning windows, and is idempotent', async () => {
    liveTabs.push(
      {
        id: 101,
        windowId: 1,
        index: 1,
        pinned: false,
        active: false,
        discarded: true,
        status: 'unloaded',
        url: SUSPENDED_YT,
        title: 'chrome-extension://testext/suspended.html?title=Video',
        favIconUrl: 'chrome-extension://testext/icon-16.png',
      } as chrome.tabs.Tab,
      {
        id: 102,
        windowId: 1,
        index: 2,
        pinned: false,
        active: false,
        discarded: false,
        status: 'complete',
        url: SUSPENDED_YT,
        title: 'Video',
        favIconUrl: 'data:image/png;base64,ALREADY_HYDRATED',
      } as chrome.tabs.Tab,
      {
        id: 103,
        windowId: 1,
        index: 3,
        pinned: false,
        active: true,
        discarded: true,
        url: SUSPENDED_YT,
        title: 'chrome-extension://testext/suspended.html',
      } as chrome.tabs.Tab,
      {
        id: 104,
        windowId: 1,
        index: 4,
        pinned: false,
        active: false,
        discarded: true,
        url: 'https://patreon.com/abudojana',
        title: 'Patreon',
      } as chrome.tabs.Tab
    );

    // Transitioning window is skipped cleanly
    await setTransitionLock(1, true);
    expect(await rehydrateSuspendedTabsInWindows()).toBe(0);
    expect(reloadedTabIds).toEqual([]);

    // Once unlocked, only unloaded inactive suspended tab 101 is reloaded
    await setTransitionLock(1, false);
    expect(await rehydrateSuspendedTabsInWindows()).toBe(1);
    expect(reloadedTabIds).toEqual([101]);

    // Second pass is a no-op because 101 now has its real title and data-URI favicon
    expect(await rehydrateSuspendedTabsInWindows()).toBe(0);
    expect(reloadedTabIds).toEqual([101]);
  });

  it('preserves stored https favIconUrl in Dexie when a rehydrated suspended tab reports a data:image/png favicon', async () => {
    const now = 1000;
    await db.spaces.add({
      id: 'space-test',
      name: 'test',
      order: 0,
      createdAt: now,
      updatedAt: now,
      isArchived: false,
    });
    await setWindowActiveSpaceId(1, 'space-test');
    await db.tabs.add({
      id: 'tab-yt',
      spaceId: 'space-test',
      chromeTabId: 201,
      windowId: 1,
      url: 'https://youtube.com/watch?v=1',
      title: 'Video',
      favIconUrl: 'https://youtube.com/favicon.ico',
      order: 0,
      createdAt: now,
      updatedAt: now,
    });

    liveTabs.push({
      id: 201,
      windowId: 1,
      index: 1,
      pinned: false,
      active: false,
      discarded: false,
      status: 'complete',
      url: SUSPENDED_YT,
      title: 'Video',
      favIconUrl: 'data:image/png;base64,DIMMED_YT_ICON',
    } as chrome.tabs.Tab);

    await performSyncWindowTabs(1);

    const stored = await db.tabs.get('tab-yt');
    expect(stored?.favIconUrl).toBe('https://youtube.com/favicon.ico');
    expect(stored?.url).toBe('https://youtube.com/watch?v=1');
    expect(stored?.title).toBe('Video');
  });
});
