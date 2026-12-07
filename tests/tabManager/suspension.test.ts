import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeMock } from '../driveSync/setupChromeMock';
import { db } from '@/db';
import {
  discardAllInactiveTabsInWindow,
  discardInactiveTabs,
  forgetTabActivity,
  recordTabActivity,
  resetSuspensionCacheForTests,
} from '@/services/suspension';

const STORAGE_KEY = 'tab_activity_timestamps';

describe('Tab Suspension Service — MV3 Worker Restart Resilience & Discard Parity', () => {
  let env: ReturnType<typeof installChromeMock>;

  beforeEach(async () => {
    env = installChromeMock();
    resetSuspensionCacheForTests();
    await db.tabs.clear();
    await db.spaces.clear();
  });

  afterEach(() => {
    resetSuspensionCacheForTests();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('preserves existing session timestamps when Service Worker wakes up cold on recordTabActivity', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));

    // Simulate timestamps saved during a previous Service Worker lifetime
    await env.chromeMock.storage.session.set({
      [STORAGE_KEY]: {
        10: 1_000_000,
        20: 2_000_000,
        30: 3_000_000,
      },
    });

    // Cold Service Worker restart (empty in-memory cache, isHydrated = false)
    resetSuspensionCacheForTests();

    // Single tab event wakes the worker
    const expectedTs = Date.now();
    recordTabActivity(40);

    await vi.advanceTimersByTimeAsync(1100);

    const saved = (await env.chromeMock.storage.session.get(STORAGE_KEY))[STORAGE_KEY];
    expect(saved).toEqual({
      10: 1_000_000,
      20: 2_000_000,
      30: 3_000_000,
      40: expectedTs,
    });
  });

  it('does not resurrect closed tabs when forgetTabActivity fires before hydration completes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T12:05:00Z'));

    await env.chromeMock.storage.session.set({
      [STORAGE_KEY]: {
        10: 1_000_000,
        20: 2_000_000,
        30: 3_000_000,
      },
    });

    // Cold Service Worker wakeup caused by closing tab 20 and opening tab 50
    resetSuspensionCacheForTests();
    forgetTabActivity(20);
    const tab50Ts = Date.now();
    recordTabActivity(50);

    await vi.advanceTimersByTimeAsync(1100);

    const saved = (await env.chromeMock.storage.session.get(STORAGE_KEY))[STORAGE_KEY];
    expect(saved).toEqual({
      10: 1_000_000,
      30: 3_000_000,
      50: tab50Ts,
    });
    expect(saved[20]).toBeUndefined();
  });

  it('hydrates single-flight, discards only genuinely idle web tabs, and updates Dexie when Chrome reassigns tabId', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const now = new Date('2026-12-06T13:00:00Z').getTime();
    vi.setSystemTime(now);

    // Tab 101 idle for 30m (should discard), Tab 102 idle for 3m (should NOT discard)
    await env.chromeMock.storage.session.set({
      [STORAGE_KEY]: {
        101: now - 30 * 60_000,
        102: now - 3 * 60_000,
      },
    });

    await db.spaces.add({
      id: 'sp-1',
      name: 'Work',
      order: 0,
      createdAt: 100,
      updatedAt: 100,
      isArchived: false,
    });
    await db.tabs.add({
      id: 'rec-101',
      spaceId: 'sp-1',
      chromeTabId: 101,
      windowId: 1,
      url: 'https://example.com/old',
      title: 'Idle Article',
      order: 0,
      createdAt: 100,
      updatedAt: 100,
    });

    const getSpy = vi.spyOn(env.chromeMock.storage.session, 'get');
    const discardedIds: number[] = [];

    env.chromeMock.tabs = {
      query: async (q: chrome.tabs.QueryInfo) => {
        if (q.active === true) {
          return [{ id: 1, windowId: 1, active: true, url: 'https://active.example.com' }];
        }
        return [
          {
            id: 101,
            windowId: 1,
            active: false,
            pinned: false,
            audible: false,
            discarded: false,
            status: 'complete',
            url: 'https://example.com/old',
          },
          {
            id: 102,
            windowId: 1,
            active: false,
            pinned: false,
            audible: false,
            discarded: false,
            status: 'complete',
            url: 'https://example.com/recent',
          },
          {
            id: 103,
            windowId: 1,
            active: false,
            pinned: false,
            audible: false,
            discarded: false,
            status: 'complete',
            url: 'brave://settings/',
          },
        ];
      },
      discard: async (tabId: number) => {
        discardedIds.push(tabId);
        // Simulate Chromium reassigning discarded tab 101 -> 901
        return { id: tabId === 101 ? 901 : tabId, discarded: true };
      },
    };

    resetSuspensionCacheForTests();

    // Trigger pre-hydration activity and auto-discard pass concurrently
    recordTabActivity(205);
    await discardInactiveTabs(15);
    await vi.advanceTimersByTimeAsync(1100);

    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(discardedIds).toEqual([101]);

    const updatedRec = await db.tabs.get('rec-101');
    expect(updatedRec?.chromeTabId).toBe(901);

    const saved = (await env.chromeMock.storage.session.get(STORAGE_KEY))[STORAGE_KEY];
    expect(saved[101]).toBeUndefined();
    expect(saved[901]).toBeGreaterThanOrEqual(now);
    expect(saved[102]).toBe(now - 3 * 60_000);
    expect(saved[205]).toBeGreaterThanOrEqual(now);
  });

  it('skips internal browser/extension URLs in discardAllInactiveTabsInWindow and updates replaced tab IDs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const now = new Date('2026-12-06T14:00:00Z').getTime();
    vi.setSystemTime(now);

    await db.tabs.add({
      id: 'rec-301',
      spaceId: 'sp-1',
      chromeTabId: 301,
      windowId: 2,
      url: 'https://docs.example.com',
      title: 'Docs',
      order: 0,
      createdAt: 100,
      updatedAt: 100,
    });

    const discardedIds: number[] = [];
    env.chromeMock.tabs = {
      query: async () => [
        { id: 301, windowId: 2, url: 'https://docs.example.com' },
        { id: 302, windowId: 2, url: 'chrome://extensions/' },
        { id: 303, windowId: 2, url: 'chrome-extension://testext/dashboard.html' },
        { id: 304, windowId: 2, url: 'chrome-extension://testext/suspended.html?u=abc' },
      ],
      discard: async (tabId: number) => {
        discardedIds.push(tabId);
        return { id: 801, discarded: true };
      },
    };

    await discardAllInactiveTabsInWindow(2);
    await vi.advanceTimersByTimeAsync(1100);

    expect(discardedIds).toEqual([301]);
    expect((await db.tabs.get('rec-301'))?.chromeTabId).toBe(801);
  });
});
