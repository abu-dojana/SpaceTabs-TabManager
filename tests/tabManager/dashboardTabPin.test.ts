import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeMock } from '../driveSync/setupChromeMock';
import { db } from '@/db';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  getUserSettings,
  normalizeUserSettings,
  updateUserSettings,
} from '@/services/settings';
import {
  completeOnboarding,
  getOnboardingState,
  resetOnboardingState,
} from '@/services/onboarding';
import {
  POPUP_PAGE,
  closeAllDashboardTabsSafely,
  ensurePinnedIndexTab,
  getDashboardUrl,
  handleTabUpdatedForDashboard,
  initDashboardPinSettingListener,
  isPinDashboardTabEnabled,
  openOrFocusSpaceTabs,
  resetDashboardTabStateForTests,
  resetInMemoryClosingLocks,
  setWindowActiveSpaceId,
  switchWindowToSpace,
  syncActionPopupMode,
  triggerFirstRunInstallExperience,
} from '@/services/tabManager';

describe('Toolbar Popup Default Mode, First-Run Onboarding & Pinned Tab 0 Toggle', () => {
  let env: ReturnType<typeof installChromeMock>;
  let liveTabs: chrome.tabs.Tab[];
  let minWindow1TabCountObserved: number;
  let currentPopupSetting: string;
  let badgeText: string;
  let openPopupCalls: Array<{ windowId?: number } | undefined>;

  function reindexWindowTabs(windowId: number) {
    const winTabs = liveTabs.filter((t) => t.windowId === windowId);
    winTabs.forEach((t, idx) => {
      t.index = idx;
    });
  }

  beforeEach(async () => {
    env = installChromeMock();
    resetDashboardTabStateForTests();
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

    await env.chromeMock.storage.session.set({
      spacetabs_session_initialized: true,
      spacetabs_session_init_status: 'done',
    });

    liveTabs = [];
    minWindow1TabCountObserved = Number.POSITIVE_INFINITY;
    currentPopupSetting = POPUP_PAGE;
    badgeText = '';
    openPopupCalls = [];

    env.chromeMock.action = {
      setPopup: async ({ popup }: { popup: string }) => {
        currentPopupSetting = popup;
      },
      openPopup: async (options?: { windowId?: number }) => {
        openPopupCalls.push(options);
      },
      setBadgeText: async ({ text }: { text: string }) => {
        badgeText = text;
      },
      setBadgeBackgroundColor: async () => {},
    };

    env.chromeMock.windows = {
      getAll: async () => [
        { id: 1, type: 'normal' },
        { id: 2, type: 'normal' },
      ],
      get: async (winId: number) => ({ id: winId, type: 'normal' }),
      getCurrent: async () => ({ id: 1, type: 'normal' }),
      getLastFocused: async () => ({ id: 1, type: 'normal' }),
      update: async (winId: number) => ({ id: winId, type: 'normal', focused: true }),
    };

    let nextTabId = 100;
    env.chromeMock.tabs = {
      getCurrent: async () => undefined,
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
        const windowId = props.windowId ?? 1;
        const winTabs = liveTabs.filter((t) => t.windowId === windowId);
        if (props.active) {
          for (const wt of liveTabs) {
            if (wt.windowId === windowId) wt.active = false;
          }
        }
        const created: chrome.tabs.Tab = {
          id,
          windowId,
          index: props.index ?? winTabs.length,
          pinned: Boolean(props.pinned),
          active: Boolean(props.active),
          status: 'complete',
          url: props.url || 'chrome://newtab/',
          title: props.url ? 'Page' : 'New Tab',
        } as chrome.tabs.Tab;

        if (typeof props.index === 'number' && props.index === 0) {
          const firstIdx = liveTabs.findIndex((t) => t.windowId === windowId);
          if (firstIdx === -1) {
            liveTabs.push(created);
          } else {
            liveTabs.splice(firstIdx, 0, created);
          }
        } else {
          liveTabs.push(created);
        }
        reindexWindowTabs(windowId);
        return { ...created };
      },
      update: async (tabId: number, props: chrome.tabs.UpdateProperties) => {
        const found = liveTabs.find((t) => t.id === tabId);
        if (!found) throw new Error(`No tab with id: ${tabId}`);
        if (props.active && found.windowId) {
          for (const wt of liveTabs) {
            if (wt.windowId === found.windowId) wt.active = false;
          }
        }
        Object.assign(found, props);
        return { ...found };
      },
      move: async (tabIds: number | number[], moveProps: chrome.tabs.MoveProperties) => {
        const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
        for (const id of ids) {
          const idx = liveTabs.findIndex((t) => t.id === id);
          if (idx === -1) continue;
          const [moved] = liveTabs.splice(idx, 1);
          const winId = moveProps.windowId ?? moved.windowId;
          moved.windowId = winId;
          if (moveProps.index === 0) {
            const firstWinIdx = liveTabs.findIndex((t) => t.windowId === winId);
            if (firstWinIdx === -1) liveTabs.push(moved);
            else liveTabs.splice(firstWinIdx, 0, moved);
          } else {
            liveTabs.push(moved);
          }
          reindexWindowTabs(winId);
        }
      },
      remove: async (tabIds: number | number[]) => {
        const removeSet = new Set(Array.isArray(tabIds) ? tabIds : [tabIds]);
        liveTabs = liveTabs.filter((t) => !t.id || !removeSet.has(t.id));
        reindexWindowTabs(1);
        reindexWindowTabs(2);
        const win1Count = liveTabs.filter((t) => t.windowId === 1).length;
        if (win1Count < minWindow1TabCountObserved) {
          minWindow1TabCountObserved = win1Count;
        }
      },
    };
  });

  it('defaults pinDashboardTab to false for fresh and legacy settings', async () => {
    expect(DEFAULT_SETTINGS.pinDashboardTab).toBe(false);
    expect(normalizeUserSettings(undefined).pinDashboardTab).toBe(false);
    expect(normalizeUserSettings({ autoSuspendEnabled: true }).pinDashboardTab).toBe(false);
    expect(normalizeUserSettings({ pinDashboardTab: 'yes' as any }).pinDashboardTab).toBe(false);
    expect(normalizeUserSettings({ pinDashboardTab: true }).pinDashboardTab).toBe(true);

    const loaded = await getUserSettings();
    expect(loaded.pinDashboardTab).toBe(false);
    expect(await isPinDashboardTabEnabled()).toBe(false);
  });

  it('handles first-run install onboarding state, popup auto-open, and NEW badge fallback without spawning tabs', async () => {
    expect(await getOnboardingState()).toEqual({ completed: false });

    await triggerFirstRunInstallExperience();
    expect(currentPopupSetting).toBe('popup.html');
    expect(openPopupCalls.length).toBe(1);
    expect(liveTabs.length).toBe(0);
    expect((await getOnboardingState()).completed).toBe(false);

    // Fallback when openPopup is blocked by browser focus rules during installation
    env.chromeMock.action.openPopup = async () => {
      throw new Error('No active browser window');
    };
    await triggerFirstRunInstallExperience();
    expect(badgeText).toBe('NEW');
    expect(liveTabs.length).toBe(0);

    // Completing onboarding persists completion and clears the toolbar badge
    const done = await completeOnboarding();
    expect(done.completed).toBe(true);
    expect(typeof done.completedAt).toBe('number');
    expect(badgeText).toBe('');
    expect((await getOnboardingState()).completed).toBe(true);

    await resetOnboardingState();
    expect((await getOnboardingState()).completed).toBe(false);
  });

  it('stays completely non-intrusive when pinDashboardTab is false (no tab 0 creation, opens popup, respects user-pinned tabs)', async () => {
    liveTabs.push({
      id: 10,
      windowId: 1,
      index: 0,
      pinned: true,
      active: true,
      status: 'complete',
      url: 'https://mail.google.com/mail/u/0/#inbox',
      title: 'Gmail',
    } as chrome.tabs.Tab);

    // ensurePinnedIndexTab is a no-op
    await ensurePinnedIndexTab(1);
    expect(liveTabs).toHaveLength(1);
    expect(liveTabs[0].url).toContain('mail.google.com');

    // Pressing shortcut / toolbar trigger opens the Popup instead of creating a tab
    await openOrFocusSpaceTabs(1);
    expect(currentPopupSetting).toBe('popup.html');
    expect(openPopupCalls).toEqual([{ windowId: 1 }]);
    expect(liveTabs).toHaveLength(1);

    // Navigating a user-pinned tab at index 0 is never unpinned or moved
    liveTabs[0].url = 'https://mail.google.com/mail/u/0/#sent';
    const outcome = await handleTabUpdatedForDashboard(
      10,
      { url: liveTabs[0].url, status: 'complete' },
      liveTabs[0]
    );
    expect(outcome).toBe('not-dashboard');
    expect(liveTabs[0].pinned).toBe(true);
    expect(liveTabs[0].index).toBe(0);
    expect(liveTabs).toHaveLength(1);
  });

  it('enforces pinned index-0 dashboard, deduplicates keeping active tab, and rescues navigations when pinDashboardTab is true', async () => {
    await updateUserSettings({ pinDashboardTab: true });
    resetDashboardTabStateForTests();

    expect(await isPinDashboardTabEnabled()).toBe(true);
    await syncActionPopupMode(true);
    expect(currentPopupSetting).toBe('');

    const dashUrl = getDashboardUrl();
    liveTabs.push(
      {
        id: 21,
        windowId: 1,
        index: 0,
        pinned: false,
        active: false,
        status: 'complete',
        url: dashUrl,
        title: 'SpaceTabs 1',
      } as chrome.tabs.Tab,
      {
        id: 22,
        windowId: 1,
        index: 1,
        pinned: false,
        active: true,
        status: 'complete',
        url: dashUrl,
        title: 'SpaceTabs Active',
      } as chrome.tabs.Tab
    );

    // Deduplication preserves the active dashboard tab (id 22), pins it, and moves it to index 0
    await ensurePinnedIndexTab(1, false);
    const win1Tabs = liveTabs.filter((t) => t.windowId === 1);
    expect(win1Tabs).toHaveLength(1);
    expect(win1Tabs[0].id).toBe(22);
    expect(win1Tabs[0].pinned).toBe(true);
    expect(win1Tabs[0].index).toBe(0);

    // Navigating away from the pinned dashboard tab rescues it and recreates pinned index-0 dashboard
    win1Tabs[0].url = 'https://news.ycombinator.com/';
    const rescueOutcome = await handleTabUpdatedForDashboard(
      22,
      { url: 'https://news.ycombinator.com/', status: 'loading' },
      win1Tabs[0]
    );
    expect(rescueOutcome).toBe('rescued');

    const afterRescue = liveTabs.filter((t) => t.windowId === 1);
    expect(afterRescue).toHaveLength(2);
    expect(afterRescue[0].url).toBe(dashUrl);
    expect(afterRescue[0].pinned).toBe(true);
    expect(afterRescue[0].index).toBe(0);
    expect(afterRescue[1].id).toBe(22);
    expect(afterRescue[1].pinned).toBe(false);
  });

  it('reactively switches between Popup Mode and Pinned Tab 0 Mode across windows without closing sole-tab windows', async () => {
    vi.useFakeTimers();
    try {
      initDashboardPinSettingListener();
      const dashUrl = getDashboardUrl();

      // Window 1 has a normal web tab; Window 2 initially has a pinned Gmail tab
      liveTabs.push(
        {
          id: 31,
          windowId: 1,
          index: 0,
          pinned: false,
          active: true,
          status: 'complete',
          url: 'https://example.com',
          title: 'Example',
        } as chrome.tabs.Tab,
        {
          id: 32,
          windowId: 2,
          index: 0,
          pinned: true,
          active: true,
          status: 'complete',
          url: 'https://mail.google.com',
          title: 'Gmail',
        } as chrome.tabs.Tab
      );

      // Toggle OFF -> ON: clears popup and pins SpaceTabs at index 0 in both windows
      await updateUserSettings({ pinDashboardTab: true });
      await vi.advanceTimersByTimeAsync(20);

      expect(currentPopupSetting).toBe('');
      const win1Pinned = liveTabs.filter((t) => t.windowId === 1);
      const win2Pinned = liveTabs.filter((t) => t.windowId === 2);
      expect(win1Pinned[0].url).toBe(dashUrl);
      expect(win1Pinned[0].pinned).toBe(true);
      expect(win2Pinned[0].url).toBe(dashUrl);
      expect(win2Pinned[0].pinned).toBe(true);

      // Simulate Window 1 closing its web tab so dashboard.html is the SOLE tab in Window 1, and make it active
      liveTabs = liveTabs.filter((t) => t.id !== 31);
      const win1Dash = liveTabs.find((t) => t.windowId === 1)!;
      win1Dash.active = true;

      // Toggle ON -> OFF: restores popup.html, closes background dashboard immediately,
      // and spawns a replacement New Tab before closing Window 1's sole active dashboard tab after 450ms
      await updateUserSettings({ pinDashboardTab: false });
      await vi.advanceTimersByTimeAsync(500);

      expect(currentPopupSetting).toBe('popup.html');
      expect(liveTabs.some((t) => t.url === dashUrl)).toBe(false);

      // Window 1 stayed alive with a replacement New Tab!
      const win1AfterOff = liveTabs.filter((t) => t.windowId === 1);
      expect(win1AfterOff.length).toBeGreaterThanOrEqual(1);

      // Window 2 kept its pinned Gmail tab completely untouched!
      const win2AfterOff = liveTabs.filter((t) => t.windowId === 2);
      expect(win2AfterOff).toHaveLength(1);
      expect(win2AfterOff[0].id).toBe(32);
      expect(win2AfterOff[0].pinned).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads persisted pinDashboardTab state reliably after an MV3 service worker restart', async () => {
    await env.chromeMock.storage.local.set({
      [SETTINGS_STORAGE_KEY]: { ...DEFAULT_SETTINGS, pinDashboardTab: false },
    });
    resetDashboardTabStateForTests();
    expect(await isPinDashboardTabEnabled()).toBe(false);

    await closeAllDashboardTabsSafely();
    expect(liveTabs).toHaveLength(0);
  });

  it('switches Spaces in Toolbar Popup Mode (no dashboard tab) without ever dropping the browser window to 0 tabs', async () => {
    const now = Date.now();
    await db.spaces.bulkAdd([
      {
        id: 'space-a',
        name: 'Space A',
        order: 1,
        createdAt: now,
        updatedAt: now,
        isArchived: false,
      },
      {
        id: 'space-b',
        name: 'Space B',
        order: 2,
        createdAt: now,
        updatedAt: now,
        isArchived: false,
      },
      {
        id: 'space-empty',
        name: 'Empty Space',
        order: 3,
        createdAt: now,
        updatedAt: now,
        isArchived: false,
      },
    ]);

    await db.tabs.bulkAdd([
      {
        id: 'tab-a1',
        spaceId: 'space-a',
        chromeTabId: 10,
        windowId: 1,
        url: 'https://github.com',
        title: 'GitHub',
        favIconUrl: '',
        order: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tab-b1',
        spaceId: 'space-b',
        url: 'https://arxiv.org',
        title: 'arXiv',
        favIconUrl: '',
        order: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tab-b2',
        spaceId: 'space-b',
        url: 'https://scholar.google.com',
        title: 'Scholar',
        favIconUrl: '',
        order: 1,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // Window 1 has NO pinned dashboard tab (Toolbar Popup Mode) — only Space A's single live tab
    liveTabs.push({
      id: 10,
      windowId: 1,
      index: 0,
      pinned: false,
      active: true,
      status: 'complete',
      url: 'https://github.com',
      title: 'GitHub',
    } as chrome.tabs.Tab);
    await setWindowActiveSpaceId(1, 'space-a');

    // 1. Switch Space A -> Space B: window 1 never drops to 0 tabs!
    minWindow1TabCountObserved = Number.POSITIVE_INFINITY;
    await switchWindowToSpace(1, 'space-b');
    expect(minWindow1TabCountObserved).toBeGreaterThanOrEqual(1);
    const win1SpaceB = liveTabs.filter((t) => t.windowId === 1);
    expect(win1SpaceB).toHaveLength(2);
    expect(win1SpaceB[0].active).toBe(true);

    // 2. Switch Space B -> Empty Space (0 saved tabs): creates a New Tab BEFORE closing Space B tabs!
    minWindow1TabCountObserved = Number.POSITIVE_INFINITY;
    await switchWindowToSpace(1, 'space-empty');
    expect(minWindow1TabCountObserved).toBeGreaterThanOrEqual(1);
    const win1Empty = liveTabs.filter((t) => t.windowId === 1);
    expect(win1Empty).toHaveLength(1);
    expect(win1Empty[0].url).toBe('chrome://newtab/');
  });
});
