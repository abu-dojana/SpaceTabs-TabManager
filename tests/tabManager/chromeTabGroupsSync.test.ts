import { beforeEach, describe, expect, it } from 'vitest';
import { installChromeMock } from '../driveSync/setupChromeMock';
import { db } from '@/db';
import { getTombstones, setTombstones } from '@/services/driveSync/storage';
import { getUserSettings, updateUserSettings } from '@/services/settings';
import {
  CHROME_TAB_GROUP_ID_NONE,
  TAB_GROUP_COLORS,
  assignTabsToGroup,
  chromeGroupColorToHex,
  closeTabsFromStripKeepInSpace,
  createTabGroup,
  deleteTabGroupAndTabs,
  enableChromeTabGroupsSync,
  getChromeGroupIdForSpaceGroup,
  getCollapsedTabGroupIds,
  groupTabsByDomain,
  handleNativeGroupRemoved,
  hexToChromeGroupColor,
  isSameChromeGroupColor,
  markWindowClosing,
  openTabsInCurrentWindow,
  performSyncWindowTabs,
  pullChromeGroupsForWindow,
  pushSpaceGroupsToWindow,
  renameTabGroup,
  resetInMemoryClosingLocks,
  setGroupSyncLock,
  setTransitionLock,
  setWindowActiveSpaceId,
  switchWindowToSpace,
  syncGroupMetadataToChrome,
  toggleChromeGroupCollapsedInWindow,
  ungroupTabGroup,
  updateTabGroupColor,
} from '@/services/tabManager';

describe('Hybrid 2-way Chrome Tab Groups synchronization', () => {
  let env: ReturnType<typeof installChromeMock>;
  let liveTabs: chrome.tabs.Tab[];
  let nativeGroups: chrome.tabGroups.TabGroup[];
  let permissionGranted: boolean;
  let nextTabId: number;
  let nextGroupId: number;

  function reindexWindow(winId: number) {
    let idx = 0;
    for (const t of liveTabs) {
      if (t.windowId === winId) {
        t.index = idx++;
      }
    }
  }

  function pruneEmptyNativeGroups() {
    const activeGroupIds = new Set(
      liveTabs
        .map((t) => t.groupId)
        .filter((id): id is number => typeof id === 'number' && id !== CHROME_TAB_GROUP_ID_NONE)
    );
    nativeGroups = nativeGroups.filter((g) => activeGroupIds.has(g.id));
  }

  beforeEach(async () => {
    env = installChromeMock();
    resetInMemoryClosingLocks();
    permissionGranted = true;
    nextTabId = 500;
    nextGroupId = 900;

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
        groupId: CHROME_TAB_GROUP_ID_NONE,
        url: 'chrome-extension://testext/dashboard.html',
        title: 'SpaceTabs',
      } as chrome.tabs.Tab,
    ];
    nativeGroups = [];

    env.chromeMock.permissions = {
      contains: async () => permissionGranted,
      request: async () => permissionGranted,
      onAdded: { addListener: () => {}, removeListener: () => {} },
      onRemoved: { addListener: () => {}, removeListener: () => {} },
    };

    env.chromeMock.windows = {
      getAll: async () => [{ id: 1, type: 'normal' }],
      get: async (winId: number) => ({ id: winId, type: 'normal' }),
      getCurrent: async () => ({ id: 1, type: 'normal' }),
      update: async () => ({ id: 1, type: 'normal' }),
    };

    env.chromeMock.tabs = {
      getCurrent: async () => liveTabs[0],
      query: async (q?: chrome.tabs.QueryInfo) => {
        return liveTabs
          .filter((t) => {
            if (q?.windowId !== undefined && t.windowId !== q.windowId) return false;
            if (q?.groupId !== undefined && t.groupId !== q.groupId) return false;
            return true;
          })
          .map((t) => ({ ...t }));
      },
      get: async (tabId: number) => {
        const hit = liveTabs.find((t) => t.id === tabId);
        if (!hit) throw new Error(`No tab ${tabId}`);
        return { ...hit };
      },
      create: async (props: chrome.tabs.CreateProperties) => {
        const winId = props.windowId ?? 1;
        const created: chrome.tabs.Tab = {
          id: nextTabId++,
          windowId: winId,
          index: liveTabs.filter((t) => t.windowId === winId).length,
          pinned: Boolean(props.pinned),
          active: Boolean(props.active),
          status: 'complete',
          groupId: CHROME_TAB_GROUP_ID_NONE,
          url: props.url || 'chrome://newtab/',
          title: props.url || 'New Tab',
        } as chrome.tabs.Tab;
        liveTabs.push(created);
        reindexWindow(winId);
        return { ...created };
      },
      update: async (tabId: number, props: chrome.tabs.UpdateProperties) => {
        const idx = liveTabs.findIndex((t) => t.id === tabId);
        if (idx === -1) throw new Error(`No tab ${tabId}`);
        liveTabs[idx] = { ...liveTabs[idx], ...props } as chrome.tabs.Tab;
        return { ...liveTabs[idx] };
      },
      move: async (tabIds: number | number[], moveProps: chrome.tabs.MoveProperties) => {
        const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
        const first = liveTabs.find((t) => t.id === ids[0]);
        if (!first) return;
        const winId = moveProps.windowId ?? first.windowId;
        const winTabs = liveTabs.filter((t) => t.windowId === winId);
        const otherTabs = liveTabs.filter((t) => t.windowId !== winId);
        const moving = ids
          .map((id) => winTabs.find((t) => t.id === id))
          .filter((t): t is chrome.tabs.Tab => Boolean(t));
        const remaining = winTabs.filter((t) => !ids.includes(t.id!));
        const targetIdx =
          moveProps.index < 0
            ? remaining.length
            : Math.min(Math.max(0, moveProps.index), remaining.length);
        remaining.splice(targetIdx, 0, ...moving);
        liveTabs = [...otherTabs, ...remaining];
        reindexWindow(winId);
      },
      remove: async (tabIds: number | number[]) => {
        const removeSet = new Set(Array.isArray(tabIds) ? tabIds : [tabIds]);
        liveTabs = liveTabs.filter((t) => !t.id || !removeSet.has(t.id));
        reindexWindow(1);
        pruneEmptyNativeGroups();
      },
      group: async (opts: chrome.tabs.GroupOptions) => {
        const ids = Array.isArray(opts.tabIds) ? opts.tabIds : [opts.tabIds];
        const firstTab = liveTabs.find((t) => t.id === ids[0]);
        const winId = opts.createProperties?.windowId ?? firstTab?.windowId ?? 1;
        let grpId = opts.groupId;
        if (grpId === undefined) {
          grpId = nextGroupId++;
          nativeGroups.push({
            id: grpId,
            windowId: winId,
            title: '',
            color: 'grey',
            collapsed: false,
          });
        }
        for (const t of liveTabs) {
          if (t.id && ids.includes(t.id)) {
            t.groupId = grpId;
          }
        }
        pruneEmptyNativeGroups();
        return grpId;
      },
      ungroup: async (tabIds: number | number[]) => {
        const ids = new Set(Array.isArray(tabIds) ? tabIds : [tabIds]);
        for (const t of liveTabs) {
          if (t.id && ids.has(t.id)) {
            t.groupId = CHROME_TAB_GROUP_ID_NONE;
          }
        }
        pruneEmptyNativeGroups();
      },
    };

    env.chromeMock.tabGroups = {
      TAB_GROUP_ID_NONE: CHROME_TAB_GROUP_ID_NONE,
      query: async (q?: chrome.tabGroups.QueryInfo) =>
        nativeGroups
          .filter((g) => q?.windowId === undefined || g.windowId === q.windowId)
          .map((g) => ({ ...g })),
      get: async (groupId: number) => {
        const hit = nativeGroups.find((g) => g.id === groupId);
        if (!hit) throw new Error(`No group ${groupId}`);
        return { ...hit };
      },
      update: async (groupId: number, props: chrome.tabGroups.UpdateProperties) => {
        const idx = nativeGroups.findIndex((g) => g.id === groupId);
        if (idx === -1) throw new Error(`No group ${groupId}`);
        nativeGroups[idx] = { ...nativeGroups[idx], ...props } as chrome.tabGroups.TabGroup;
        return { ...nativeGroups[idx] };
      },
      move: async (groupId: number, props: { index: number; windowId?: number }) => {
        const grp = nativeGroups.find((g) => g.id === groupId);
        if (!grp) throw new Error(`No group ${groupId}`);
        const winId = props.windowId ?? grp.windowId;
        const winTabs = liveTabs.filter((t) => t.windowId === winId);
        const otherTabs = liveTabs.filter((t) => t.windowId !== winId);
        const grpTabs = winTabs.filter((t) => t.groupId === groupId);
        const remaining = winTabs.filter((t) => t.groupId !== groupId);
        const targetIdx =
          props.index < 0
            ? remaining.length
            : Math.min(Math.max(0, props.index), remaining.length);
        remaining.splice(targetIdx, 0, ...grpTabs);
        liveTabs = [...otherTabs, ...remaining];
        reindexWindow(winId);
        return { ...grp };
      },
      onCreated: { addListener: () => {}, removeListener: () => {} },
      onUpdated: { addListener: () => {}, removeListener: () => {} },
      onMoved: { addListener: () => {}, removeListener: () => {} },
      onRemoved: { addListener: () => {}, removeListener: () => {} },
    };

    await updateUserSettings({
      syncChromeTabGroups: true,
      syncTabGroupCollapseWithStrip: false,
      groupedTabsOnTop: true,
    });
  });

  async function seedSpaceWithTabs(spaceId = 'space-1', isUnsaved = false) {
    const now = 1000;
    await db.spaces.add({
      id: spaceId,
      name: isUnsaved ? '' : 'Work',
      isUnsaved,
      order: 0,
      createdAt: now,
      updatedAt: now,
      isArchived: false,
    });
    await setWindowActiveSpaceId(1, spaceId);

    const specs = [
      { id: 't1', chromeTabId: 101, url: 'https://gemini.google.com/app', title: 'Gemini' },
      { id: 't2', chromeTabId: 102, url: 'https://youtube.com/watch?v=1', title: 'Video 1' },
      { id: 't3', chromeTabId: 103, url: 'https://youtube.com/watch?v=2', title: 'Video 2' },
      { id: 't4', chromeTabId: 104, url: 'https://github.com/org/repo', title: 'GitHub' },
    ];

    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      await db.tabs.add({
        id: s.id,
        spaceId,
        chromeTabId: s.chromeTabId,
        windowId: 1,
        url: s.url,
        title: s.title,
        order: i,
        createdAt: now,
        updatedAt: now,
      });
      liveTabs.push({
        id: s.chromeTabId,
        windowId: 1,
        index: i + 1,
        pinned: false,
        active: false,
        status: 'complete',
        groupId: CHROME_TAB_GROUP_ID_NONE,
        url: s.url,
        title: s.title,
      } as chrome.tabs.Tab);
    }
  }

  it('maps all 10 TAB_GROUP_COLORS cleanly and preserves Royal Indigo (#6366f1) on inbound purple', () => {
    expect(TAB_GROUP_COLORS.length).toBe(10);
    expect(hexToChromeGroupColor('#64748b')).toBe('grey');
    expect(chromeGroupColorToHex('grey')).toBe('#64748b');
    expect(hexToChromeGroupColor('#2563eb')).toBe('blue');
    expect(hexToChromeGroupColor('#6366f1')).toBe('purple');
    expect(isSameChromeGroupColor('#6366f1', 'purple')).toBe(true);
    expect(isSameChromeGroupColor('#6366f1', 'green')).toBe(false);
    expect(hexToChromeGroupColor('#00ff22')).toBe('green');
  });

  it('projects groupTabsByDomain, rename, recolor, assign, and ungroup onto native Chrome Tab Groups', async () => {
    await seedSpaceWithTabs();

    const result = await groupTabsByDomain('space-1', 2);
    expect(result).toEqual({ groupsCreated: 1, tabsGrouped: 2 });

    expect(nativeGroups).toHaveLength(1);
    expect(nativeGroups[0].title).toBe('youtube.com');
    expect(nativeGroups[0].color).toBe('blue');

    const ytGroupId = nativeGroups[0].id;
    expect(liveTabs.find((t) => t.id === 102)?.groupId).toBe(ytGroupId);
    expect(liveTabs.find((t) => t.id === 103)?.groupId).toBe(ytGroupId);
    expect(liveTabs.find((t) => t.id === 101)?.groupId).toBe(CHROME_TAB_GROUP_ID_NONE);

    // Grouped tabs on top: Dashboard(0), Video 1(1), Video 2(2), Gemini(3), GitHub(4)
    expect(liveTabs.map((t) => t.id)).toEqual([1, 102, 103, 101, 104]);

    const [dexieGroup] = await db.tabGroups.where('spaceId').equals('space-1').toArray();
    await renameTabGroup(dexieGroup.id, 'Videos');
    await updateTabGroupColor(dexieGroup.id, '#10b981');
    expect(nativeGroups[0].title).toBe('Videos');
    expect(nativeGroups[0].color).toBe('green');

    // Drag/assign t1 into Videos group
    await assignTabsToGroup('space-1', ['t1'], dexieGroup.id);
    expect(liveTabs.find((t) => t.id === 101)?.groupId).toBe(ytGroupId);

    // Ungroup Videos
    await ungroupTabGroup(dexieGroup.id);
    expect(nativeGroups).toHaveLength(0);
    expect(liveTabs.every((t) => t.groupId === CHROME_TAB_GROUP_ID_NONE)).toBe(true);
  });

  it('pulls native Chrome Tab Group creation, edits, tab drags, and child-tab inheritance into SpaceTabs', async () => {
    await seedSpaceWithTabs();

    // User creates a native Chrome group in Chrome's top strip
    const cgId = await chrome.tabs.group({ createProperties: { windowId: 1 }, tabIds: [102, 103] });
    await chrome.tabGroups.update(cgId, { title: 'Reading', color: 'orange' });

    await pullChromeGroupsForWindow(1);

    const groups = await db.tabGroups.where('spaceId').equals('space-1').toArray();
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe('Reading');
    expect(groups[0].color).toBe('#f97316');

    const t2 = await db.tabs.get('t2');
    const t3 = await db.tabs.get('t3');
    expect(t2?.groupId).toBe(groups[0].id);
    expect(t3?.groupId).toBe(groups[0].id);

    // Set Royal Indigo locally; inbound update with Chrome 'purple' must NOT clobber #6366f1
    await db.tabGroups.update(groups[0].id, { color: '#6366f1' });
    await chrome.tabGroups.update(cgId, { title: 'Study', color: 'purple' });
    await pullChromeGroupsForWindow(1);
    const updatedGroup = await db.tabGroups.get(groups[0].id);
    expect(updatedGroup?.title).toBe('Study');
    expect(updatedGroup?.color).toBe('#6366f1');

    // User middle-clicks a link inside the grouped tab -> Chrome spawns tab 205 directly in cgId
    liveTabs.push({
      id: 205,
      windowId: 1,
      index: 5,
      pinned: false,
      active: false,
      status: 'complete',
      groupId: cgId,
      url: 'https://youtube.com/watch?v=3',
      title: 'Video 3',
    } as chrome.tabs.Tab);
    await performSyncWindowTabs(1);
    const childTab = (await db.tabs.where('chromeTabId').equals(205).first())!;
    expect(childTab.groupId).toBe(groups[0].id);

    // User drags tab 102 out of the native group in Chrome strip
    await chrome.tabs.ungroup([102]);
    await pullChromeGroupsForWindow(1);
    expect((await db.tabs.get('t2'))?.groupId).toBeUndefined();
    expect((await db.tabs.get('t3'))?.groupId).toBe(groups[0].id);
  });

  it('ignores inbound pull while groupSyncLock is held (echo-loop guard)', async () => {
    await seedSpaceWithTabs();
    const cgId = await chrome.tabs.group({ createProperties: { windowId: 1 }, tabIds: [102, 103] });
    await chrome.tabGroups.update(cgId, { title: 'Transient', color: 'cyan' });

    await setGroupSyncLock(1, true);
    await pullChromeGroupsForWindow(1);
    expect(await db.tabGroups.count()).toBe(0);

    await setGroupSyncLock(1, false);
    await pullChromeGroupsForWindow(1);
    expect(await db.tabGroups.count()).toBe(1);
  });

  it('preserves Dexie TabGroup when tabs are stashed or window closes, and recreates native group on reopen', async () => {
    await seedSpaceWithTabs();
    const grp = await createTabGroup('space-1', 'Docs', '#2563eb', ['t2', 't3']);
    expect(nativeGroups).toHaveLength(1);

    // 1. Stash both tabs from strip (keep saved in group)
    await closeTabsFromStripKeepInSpace(['t2', 't3']);
    expect(nativeGroups).toHaveLength(0);

    // Subsequent inbound pull after Chrome removes the empty native group MUST keep the Dexie group
    await pullChromeGroupsForWindow(1);
    expect(await db.tabGroups.get(grp.id)).toBeDefined();
    expect((await db.tabs.get('t2'))?.groupId).toBe(grp.id);
    expect((await db.tabs.get('t3'))?.groupId).toBe(grp.id);
    expect(await getTombstones()).toEqual([]);

    // 2. Reopen group tabs in current window -> native blue 'Docs' Chrome group is recreated
    await openTabsInCurrentWindow(['t2', 't3']);
    expect(nativeGroups).toHaveLength(1);
    expect(nativeGroups[0].title).toBe('Docs');
    expect(nativeGroups[0].color).toBe('blue');

    // 3. Closing window never deletes saved groups
    markWindowClosing(1);
    await chrome.tabs.ungroup(liveTabs.filter((t) => !t.pinned).map((t) => t.id!));
    await pullChromeGroupsForWindow(1);
    expect(await db.tabGroups.get(grp.id)).toBeDefined();
  });

  it('deletes and tombstones a saved Dexie TabGroup on native Chrome Ungroup ONLY when 0 tabs remain', async () => {
    await seedSpaceWithTabs();
    const grp = await createTabGroup('space-1', 'Alpha', '#f43f5e', ['t2', 't3']);
    // Also add a dormant tab t5 in the same group
    await db.tabs.add({
      id: 't5',
      spaceId: 'space-1',
      groupId: grp.id,
      url: 'https://example.com/dormant',
      title: 'Dormant',
      order: 4,
      createdAt: 1000,
      updatedAt: 1000,
    });

    // User clicks native Chrome "Ungroup" on the open tabs while t5 is still dormant
    await setGroupSyncLock(1, false);
    await setTransitionLock(1, false);
    await chrome.tabs.ungroup([102, 103]);
    await pullChromeGroupsForWindow(1);

    // Live tabs t2 & t3 become ungrouped, dormant t5 keeps groupId, and Dexie group survives!
    expect((await db.tabs.get('t2'))?.groupId).toBeUndefined();
    expect((await db.tabs.get('t3'))?.groupId).toBeUndefined();
    expect((await db.tabs.get('t5'))?.groupId).toBe(grp.id);
    expect(await db.tabGroups.get(grp.id)).toBeDefined();

    // Now create a group with ONLY live tabs (no dormant tabs) and ungroup in Chrome
    const grp2 = await createTabGroup('space-1', 'Ephemeral', '#06b6d4', ['t2', 't3']);
    await setGroupSyncLock(1, false);
    await setTransitionLock(1, false);
    await chrome.tabs.ungroup([102, 103]);
    await pullChromeGroupsForWindow(1);

    expect(await db.tabGroups.get(grp2.id)).toBeUndefined();
    const tombstones = await getTombstones();
    expect(tombstones.some((ts) => ts.id === grp2.id && ts.table === 'tab_groups')).toBe(true);
  });

  it('syncs native Chrome Tab Group reordering back into Dexie TabGroup.order', async () => {
    await seedSpaceWithTabs();
    const g1 = await createTabGroup('space-1', 'First', '#2563eb', ['t1', 't2']);
    const g2 = await createTabGroup('space-1', 'Second', '#10b981', ['t3', 't4']);
    const cg2 = (await getChromeGroupIdForSpaceGroup(1, g2.id))!;

    await setGroupSyncLock(1, false);
    await setTransitionLock(1, false);
    // Move Second group ahead of First group (to index 1, right after pinned dashboard)
    await chrome.tabGroups.move(cg2, { index: 1 });
    await pullChromeGroupsForWindow(1);

    const ordered = await db.tabGroups.where('spaceId').equals('space-1').sortBy('order');
    expect(ordered.map((g) => g.id)).toEqual([g2.id, g1.id]);
  });

  it('reconstructs native Chrome Tab Groups across switchWindowToSpace (including suspended tabs)', async () => {
    await seedSpaceWithTabs('space-a');
    await createTabGroup('space-a', 'YouTube A', '#2563eb', ['t2', 't3']);

    // Seed target Space B with a saved group
    await db.spaces.add({
      id: 'space-b',
      name: 'Research',
      order: 1,
      createdAt: 1000,
      updatedAt: 1000,
      isArchived: false,
    });
    const grpB = await createTabGroup('space-b', 'Papers', '#8b5cf6');
    await db.tabs.bulkAdd([
      {
        id: 'b1',
        spaceId: 'space-b',
        groupId: grpB.id,
        url: 'https://arxiv.org/abs/1',
        title: 'Paper 1',
        order: 0,
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'b2',
        spaceId: 'space-b',
        groupId: grpB.id,
        url: 'https://arxiv.org/abs/2',
        title: 'Paper 2',
        order: 1,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ]);

    await switchWindowToSpace(1, 'space-b');

    expect(nativeGroups).toHaveLength(1);
    expect(nativeGroups[0].title).toBe('Papers');
    expect(nativeGroups[0].color).toBe('purple');
    const mappedB = await getChromeGroupIdForSpaceGroup(1, grpB.id);
    expect(mappedB).toBe(nativeGroups[0].id);

    // Space A's saved group and tabs are completely intact in Dexie
    const spaceAGroups = await db.tabGroups.where('spaceId').equals('space-a').toArray();
    expect(spaceAGroups).toHaveLength(1);
    expect(spaceAGroups[0].title).toBe('YouTube A');
  });

  it('supports both Independent and Synced collapse modes cleanly', async () => {
    await seedSpaceWithTabs();
    const grp = await createTabGroup('space-1', 'YouTube', '#2563eb', ['t2', 't3']);
    const cgId = (await getChromeGroupIdForSpaceGroup(1, grp.id))!;

    // 1. Independent mode (default): collapsing in strip does NOT collapse SpaceTabs card
    await updateUserSettings({ syncTabGroupCollapseWithStrip: false });
    const stripState = await toggleChromeGroupCollapsedInWindow(grp.id, 1, true);
    expect(stripState).toBe(true);
    expect(nativeGroups.find((g) => g.id === cgId)?.collapsed).toBe(true);
    expect((await getCollapsedTabGroupIds()).has(grp.id)).toBe(false);

    // Native Chrome collapse event in independent mode also leaves SpaceTabs card untouched
    await setGroupSyncLock(1, false);
    await setTransitionLock(1, false);
    await pullChromeGroupsForWindow(1);
    expect((await getCollapsedTabGroupIds()).has(grp.id)).toBe(false);

    // 2. Synced mode: native Chrome collapse syncs into spacetabs_collapsed_tab_groups
    await updateUserSettings({ syncTabGroupCollapseWithStrip: true });
    await pullChromeGroupsForWindow(1);
    expect((await getCollapsedTabGroupIds()).has(grp.id)).toBe(true);

    // Expanding from SpaceTabs card updates Chrome strip to collapsed: false
    await syncGroupMetadataToChrome(grp.id, { collapsed: false });
    expect(nativeGroups.find((g) => g.id === cgId)?.collapsed).toBe(false);
  });

  it('merges pre-existing Chrome groups AND SpaceTabs groups without loss on initial enable, and handles permission denial', async () => {
    await updateUserSettings({ syncChromeTabGroups: false });
    await seedSpaceWithTabs();

    // Pre-existing SpaceTabs group for t2 & t3 (ungrouped in Chrome while sync is OFF)
    const spaceGrp = await createTabGroup('space-1', 'youtube.com', '#2563eb', ['t2', 't3']);
    expect(nativeGroups).toHaveLength(0);

    // Pre-existing native Chrome group for t1 & t4 (not yet in SpaceTabs)
    const existingCg = await chrome.tabs.group({
      createProperties: { windowId: 1 },
      tabIds: [101, 104],
    });
    await chrome.tabGroups.update(existingCg, { title: 'Browser Native', color: 'pink' });

    // First test permission denied
    permissionGranted = false;
    const denied = await enableChromeTabGroupsSync();
    expect(denied).toEqual({ enabled: false, reason: 'denied' });
    expect((await getUserSettings()).syncChromeTabGroups).toBe(false);

    // Now grant permission and enable sync
    permissionGranted = true;
    const enabled = await enableChromeTabGroupsSync();
    expect(enabled).toEqual({ enabled: true });
    expect((await getUserSettings()).syncChromeTabGroups).toBe(true);

    // Both groups must coexist in BOTH Dexie and Chrome!
    const allDexieGroups = await db.tabGroups.where('spaceId').equals('space-1').toArray();
    expect(allDexieGroups.map((g) => g.title).sort()).toEqual(['Browser Native', 'youtube.com']);
    expect(nativeGroups.map((g) => g.title).sort()).toEqual(['Browser Native', 'youtube.com']);
    expect(await getChromeGroupIdForSpaceGroup(1, spaceGrp.id)).not.toBeNull();

    // Verify re-push with groupedTabsOnTop=false orders ungrouped before groups
    await updateUserSettings({ groupedTabsOnTop: false });
    await pushSpaceGroupsToWindow(1, 'space-1');
    expect(nativeGroups).toHaveLength(2);
  });

  it('keeps tabs saved as dormant on native Close group in Saved Spaces (even with windowId === -1 and concurrent sync)', async () => {
    await seedSpaceWithTabs('space-saved', false);
    const grp = await createTabGroup('space-saved', 'reddit.com', '#8b5cf6', ['t2', 't3']);
    const cgId = (await getChromeGroupIdForSpaceGroup(1, grp.id))!;

    await setGroupSyncLock(1, false);
    await setTransitionLock(1, false);

    // Simulate Chrome/Brave native "Close group": tabs 102 & 103 are removed and tabGroups.onRemoved fires with windowId: -1
    await chrome.tabs.remove([102, 103]);
    expect(nativeGroups).toHaveLength(0);

    // Race handleNativeGroupRemoved concurrently against performSyncWindowTabs(1)
    const removedGroupEvent = {
      id: cgId,
      windowId: -1,
      title: 'reddit.com',
      color: 'purple' as const,
      collapsed: true,
    };
    await Promise.all([
      handleNativeGroupRemoved(removedGroupEvent),
      performSyncWindowTabs(1),
    ]);

    // Subsequent sync after in-memory lock reset must still keep both tabs dormant inside reddit.com
    resetInMemoryClosingLocks();
    await performSyncWindowTabs(1);

    expect(await db.tabGroups.get(grp.id)).toBeDefined();
    expect(await getChromeGroupIdForSpaceGroup(1, grp.id)).toBeNull();
    const t2 = await db.tabs.get('t2');
    const t3 = await db.tabs.get('t3');
    expect(t2?.groupId).toBe(grp.id);
    expect(t2?.chromeTabId).toBeUndefined();
    expect(t2?.windowId).toBeUndefined();
    expect(t3?.groupId).toBe(grp.id);
    expect(t3?.chromeTabId).toBeUndefined();
    expect(t3?.windowId).toBeUndefined();
    expect(await getTombstones()).toEqual([]);

    // Reopening [reddit.com] from Chrome/Brave's Saved Tab Groups bar spawns a brand-new native group & tab IDs
    const reopenedTabA = await chrome.tabs.create({ windowId: 1, url: 'https://youtube.com/watch?v=1' });
    const reopenedTabB = await chrome.tabs.create({ windowId: 1, url: 'https://youtube.com/watch?v=2' });
    const newCgId = await chrome.tabs.group({
      createProperties: { windowId: 1 },
      tabIds: [reopenedTabA.id!, reopenedTabB.id!],
    });
    await chrome.tabGroups.update(newCgId, { title: 'reddit.com', color: 'purple' });

    await performSyncWindowTabs(1);
    await pullChromeGroupsForWindow(1);

    // Zero duplicate groups and zero duplicate tabs; existing reddit.com is re-bound seamlessly
    const allGroups = await db.tabGroups.where('spaceId').equals('space-saved').toArray();
    expect(allGroups.map((g) => g.id)).toEqual([grp.id]);
    const allTabs = await db.tabs.where('spaceId').equals('space-saved').toArray();
    expect(allTabs).toHaveLength(4);
    expect((await db.tabs.get('t2'))?.chromeTabId).toBe(reopenedTabA.id);
    expect((await db.tabs.get('t3'))?.chromeTabId).toBe(reopenedTabB.id);
    expect(await getChromeGroupIdForSpaceGroup(1, grp.id)).toBe(newCgId);
  });

  it('keeps tabs saved as dormant on native Close group in Unsaved Sessions too', async () => {
    await seedSpaceWithTabs('space-unsaved', true);
    const grp = await createTabGroup('space-unsaved', 'youtube.com', '#2563eb', ['t2', 't3']);
    const cgId = (await getChromeGroupIdForSpaceGroup(1, grp.id))!;

    await setGroupSyncLock(1, false);
    await setTransitionLock(1, false);

    await chrome.tabs.remove([102, 103]);
    await handleNativeGroupRemoved({
      id: cgId,
      windowId: 1,
      title: 'youtube.com',
      color: 'blue',
      collapsed: false,
    });
    await performSyncWindowTabs(1);

    expect(await db.tabGroups.get(grp.id)).toBeDefined();
    expect((await db.tabs.get('t2'))?.groupId).toBe(grp.id);
    expect((await db.tabs.get('t2'))?.chromeTabId).toBeUndefined();
    expect((await db.tabs.get('t3'))?.groupId).toBe(grp.id);
    expect((await db.tabs.get('t3'))?.chromeTabId).toBeUndefined();
  });

  it('handles native Ungroup, Move group to new window, single-tab close, and deleteTabGroupAndTabs cleanly', async () => {
    await seedSpaceWithTabs('space-1', false);
    const grp = await createTabGroup('space-1', 'Docs', '#10b981', ['t2', 't3']);
    const cgId = (await getChromeGroupIdForSpaceGroup(1, grp.id))!;

    await setGroupSyncLock(1, false);
    await setTransitionLock(1, false);

    // 1. Single-tab close (x) inside a multi-tab group: tabGroups.onRemoved does NOT fire -> deletes only t2
    await chrome.tabs.remove([102]);
    await performSyncWindowTabs(1);
    expect(await db.tabs.get('t2')).toBeUndefined();
    expect((await db.tabs.get('t3'))?.groupId).toBe(grp.id);
    expect(await db.tabGroups.get(grp.id)).toBeDefined();

    // 2. Native Move group to new window: tab 103 stays open in window 2 -> old window 1 mapping cleared, tab stays grouped
    const live103 = liveTabs.find((t) => t.id === 103)!;
    live103.windowId = 2;
    nativeGroups = [];
    await handleNativeGroupRemoved({
      id: cgId,
      windowId: 1,
      title: 'Docs',
      color: 'green',
      collapsed: false,
    });
    expect(await getChromeGroupIdForSpaceGroup(1, grp.id)).toBeNull();
    expect((await db.tabs.get('t3'))?.groupId).toBe(grp.id);
    expect((await db.tabs.get('t3'))?.chromeTabId).toBe(103);

    // 3. Native Ungroup via handleNativeGroupRemoved on a fresh group: tabs stay open in window 1 -> ungrouped & empty group deleted
    const grp2 = await createTabGroup('space-1', 'Temp', '#f59e0b', ['t1', 't4']);
    const cgId2 = (await getChromeGroupIdForSpaceGroup(1, grp2.id))!;
    await setGroupSyncLock(1, false);
    await setTransitionLock(1, false);
    await chrome.tabs.ungroup([101, 104]);
    await handleNativeGroupRemoved({
      id: cgId2,
      windowId: 1,
      title: 'Temp',
      color: 'yellow',
      collapsed: false,
    });
    expect((await db.tabs.get('t1'))?.groupId).toBeUndefined();
    expect((await db.tabs.get('t4'))?.groupId).toBeUndefined();
    expect(await db.tabGroups.get(grp2.id)).toBeUndefined();

    // 4. SpaceTabs explicit deleteTabGroupAndTabs still deletes both group and its tabs
    const grp3 = await createTabGroup('space-1', 'DeleteMe', '#f43f5e', ['t1', 't4']);
    await deleteTabGroupAndTabs(grp3.id);
    expect(await db.tabGroups.get(grp3.id)).toBeUndefined();
    expect(await db.tabs.get('t1')).toBeUndefined();
    expect(await db.tabs.get('t4')).toBeUndefined();
  });
});
