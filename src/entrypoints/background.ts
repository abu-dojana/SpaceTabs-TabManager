import { defineBackground } from 'wxt/sandbox';
import { db } from '@/db';
import {
  syncWindowTabsToUnsaved,
  ensureWindowUnsavedSpace,
  ensureSessionInitialized,
  resetSessionInitialization,
  getWindowActiveSpaceId,
  setWindowActiveSpaceId,
  removeWindowSpaceBinding,
  setTransitionLock,
  consumePendingNewWindowSpace,
  migrateLegacyUnsavedTabs,
  isSessionEmpty,
  deleteUnsavedSession,
  markWindowClosing,
  markTabClosingWithWindow,
  isTabStashedFromStrip,
  initChromeTabGroupsListeners,
  schedulePullChromeGroupsForWindow,
  cancelScheduledChromeGroupPull,
  clearWindowChromeGroupMappings,
  reconcileAllWindowsOnEnableOrStartup,
  rehydrateSuspendedTabsInWindows,
  isDashboardTab,
  ensurePinnedIndexTab,
  openOrFocusSpaceTabs,
  syncActionPopupMode,
  isPinDashboardTabEnabled,
  closeAllDashboardTabsSafely,
  triggerFirstRunInstallExperience,
  initDashboardPinSettingListener,
  handleTabUpdatedForDashboard,
  clearTrackedDashboardTab,
  untrackDashboardTabIfMatches,
} from '@/services/tabManager';
import {
  setupSuspensionAlarms,
  initSuspensionListener,
  recordTabActivity,
  forgetTabActivity,
} from '@/services/suspension';
import {
  DRIVE_SYNC_ALARM,
  DRIVE_SYNC_SOON_ALARM,
  ensureDriveSyncAlarm,
  flushUnsyncedOnClose,
  reconcileOrphanedSyncState,
  syncNow,
  getCloudSyncSettings,
  getGoogleProfile,
} from '@/services/driveSync';

export default defineBackground(() => {
  // Synchronously bind alarm, Chrome Tab Group, and dashboard pin-mode listeners for MV3 wakeups
  initSuspensionListener();
  initChromeTabGroupsListeners();
  initDashboardPinSettingListener();

  // Background Drive Sync alarm listener (periodic schedule + coalesced big-action sync)
  chrome.alarms?.onAlarm?.addListener(async (alarm) => {
    if (alarm.name === DRIVE_SYNC_ALARM || alarm.name === DRIVE_SYNC_SOON_ALARM) {
      try {
        const settings = await getCloudSyncSettings();
        const profile = await getGoogleProfile();
        if (settings.enabled && settings.autoSync && profile) {
          const trigger = alarm.name === DRIVE_SYNC_SOON_ALARM ? 'action' : 'alarm';
          console.log(`[Background] Executing Google Drive sync (${trigger})...`);
          await syncNow({ interactive: false, trigger });
        }
      } catch (err) {
        console.warn('[Background] Drive sync alarm failed:', err);
      }
    }
  });

  let initWindowsPromise: Promise<void> | null = null;
  let startupSyncDispatched = false;

  async function recoverInterruptedSyncOnBoot() {
    try {
      const { healed } = await reconcileOrphanedSyncState({ immediate: true });
      if (healed && !startupSyncDispatched) {
        const [syncSettings, profile] = await Promise.all([
          getCloudSyncSettings(),
          getGoogleProfile(),
        ]);
        if (
          syncSettings.enabled &&
          (syncSettings.autoSync || syncSettings.syncOnStartup) &&
          profile
        ) {
          startupSyncDispatched = true;
          syncNow({ interactive: false, trigger: 'startup' }).catch((e) =>
            console.warn('[Background] Resumed Drive sync after reload failed:', e)
          );
        }
      }
    } catch (err) {
      console.warn('[Background] Failed to reconcile sync state on boot:', err);
    }
  }

  /**
   * Initializes all existing normal browser windows, syncs the action popup mode,
   * and (only when opted in) ensures the pinned dashboard index-0 tab is present.
   */
  async function initializeAllWindows() {
    if (initWindowsPromise) {
      return initWindowsPromise;
    }

    initWindowsPromise = (async () => {
      try {
        await ensureSessionInitialized();
        await migrateLegacyUnsavedTabs();
        const pinEnabled = await isPinDashboardTabEnabled();
        await syncActionPopupMode(pinEnabled);

        const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
        for (const win of windows) {
          if (win.id) {
            const activeSpaceId = await getWindowActiveSpaceId(win.id);
            if (!activeSpaceId) {
              await ensureWindowUnsavedSpace(win.id);
            }
            if (pinEnabled) {
              await ensurePinnedIndexTab(win.id);
            }
            await syncWindowTabsToUnsaved(win.id);
          }
        }
        setTimeout(() => {
          void reconcileAllWindowsOnEnableOrStartup();
          void rehydrateSuspendedTabsInWindows();
        }, 600);
        setTimeout(() => {
          void rehydrateSuspendedTabsInWindows();
        }, 2000);
      } catch (err) {
        console.warn('[Background] Error initializing windows:', err);
      } finally {
        initWindowsPromise = null;
      }
    })();

    return initWindowsPromise;
  }

  // 1. Startup & Window Lifecycle
  chrome.runtime.onStartup.addListener(async () => {
    await migrateLegacyUnsavedTabs();
    await setupSuspensionAlarms();
    const [syncSettings, profile] = await Promise.all([
      getCloudSyncSettings(),
      getGoogleProfile(),
    ]);
    if (syncSettings.enabled && syncSettings.syncOnStartup && profile && !startupSyncDispatched) {
      startupSyncDispatched = true;
      syncNow({ interactive: false, trigger: 'startup' }).catch((e) =>
        console.warn('[Background] Startup Drive sync error:', e)
      );
    }
    await ensureDriveSyncAlarm();
    await initializeAllWindows();
  });

  chrome.runtime.onInstalled.addListener(async (details) => {
    await recoverInterruptedSyncOnBoot();
    await migrateLegacyUnsavedTabs();
    await setupSuspensionAlarms();
    await ensureDriveSyncAlarm();
    await initializeAllWindows();

    if (details.reason === 'install') {
      await triggerFirstRunInstallExperience();
    } else if (details.reason === 'update') {
      if (!(await isPinDashboardTabEnabled())) {
        await closeAllDashboardTabsSafely({ delayActiveMs: 0 });
      }
    }
  });

  chrome.windows.onCreated.addListener(async (window) => {
    if (window.type === 'normal' && window.id) {
      const pendingSpaceId = await consumePendingNewWindowSpace();
      if (pendingSpaceId) {
        await setTransitionLock(window.id, true);
        await setWindowActiveSpaceId(window.id, pendingSpaceId);
      } else {
        let adoptedSpaceId: string | null = null;
        try {
          const winTabs = await chrome.tabs.query({ windowId: window.id });
          for (const wt of winTabs) {
            if (wt.id && !wt.pinned && !isDashboardTab(wt)) {
              const existingRec = await db.tabs.where('chromeTabId').equals(wt.id).first();
              if (existingRec?.spaceId) {
                const sp = await db.spaces.get(existingRec.spaceId);
                if (sp && !sp.isUnsaved && !sp.isArchived) {
                  adoptedSpaceId = sp.id;
                  await db.tabs.update(existingRec.id, {
                    windowId: window.id,
                    updatedAt: Date.now(),
                  });
                  break;
                }
              }
            }
          }
        } catch {}

        if (adoptedSpaceId) {
          await setWindowActiveSpaceId(window.id, adoptedSpaceId);
        } else {
          await ensureWindowUnsavedSpace(window.id);
        }
      }
      await ensurePinnedIndexTab(window.id, false);
      await syncWindowTabsToUnsaved(window.id);
      const createdWinId = window.id;
      setTimeout(() => {
        void rehydrateSuspendedTabsInWindows([createdWinId]);
      }, 600);
    }
  });

  chrome.windows.onRemoved.addListener(async (windowId) => {
    try {
      markWindowClosing(windowId);
      await db.tabs
        .where('windowId')
        .equals(windowId)
        .modify({ chromeTabId: undefined, windowId: undefined });

      const spaceId = await getWindowActiveSpaceId(windowId);
      if (spaceId) {
        const space = await db.spaces.get(spaceId);
        if (space?.isUnsaved && (await isSessionEmpty(spaceId))) {
          await deleteUnsavedSession(spaceId);
        }
      }
      clearTrackedDashboardTab(windowId);
      cancelScheduledChromeGroupPull(windowId);
      await clearWindowChromeGroupMappings(windowId);
      await removeWindowSpaceBinding(windowId);

      // If this profile has no windows left but the browser process stays alive (another profile is
      // open, or macOS), treat it as a session end so reopening the profile restores saved Spaces.
      const remaining = await chrome.windows.getAll({ windowTypes: ['normal'] });
      if (remaining.filter((w) => w.id !== windowId).length === 0) {
        await resetSessionInitialization();
        await flushUnsyncedOnClose();
      }
    } catch {
      // Ignored
    }
  });

  // 2. Tab Removed Guard (Prevents Zombie Windows & Early Window-Close Tab Loss)
  chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
    forgetTabActivity(tabId);
    untrackDashboardTabIfMatches(removeInfo.windowId, tabId);

    // Critical Guard: When an entire window is closing, immediately unlink runtime tab/window IDs
    // by both chromeTabId and windowId so no concurrent sync in another window deletes the tab!
    if (removeInfo.isWindowClosing) {
      markTabClosingWithWindow(tabId, removeInfo.windowId);
      try {
        await db.tabs
          .where('chromeTabId')
          .equals(tabId)
          .modify({ chromeTabId: undefined, windowId: undefined });
        await db.tabs
          .where('windowId')
          .equals(removeInfo.windowId)
          .modify({ chromeTabId: undefined, windowId: undefined });
      } catch {}
      return;
    }

    if (await isTabStashedFromStrip(tabId)) {
      try {
        await db.tabs
          .where('chromeTabId')
          .equals(tabId)
          .modify({ chromeTabId: undefined, windowId: undefined });
      } catch {}
    }

    await ensurePinnedIndexTab(removeInfo.windowId);
    await syncWindowTabsToUnsaved(removeInfo.windowId);
  });

  // 3. Tab Updated: Sync immediately and record activity on load/navigation
  chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (!tab.windowId) return;

    if (changeInfo.status === 'complete' || changeInfo.url) {
      recordTabActivity(tabId);
    }

    const dashOutcome = await handleTabUpdatedForDashboard(tabId, changeInfo, tab);
    if (dashOutcome === 'handled') {
      return;
    }
    if (dashOutcome === 'rescued') {
      await syncWindowTabsToUnsaved(tab.windowId);
      return;
    }

    // Sync immediately on any update (loading, url, title, favIconUrl, groupId)
    syncWindowTabsToUnsaved(tab.windowId);
    if (changeInfo.groupId !== undefined) {
      schedulePullChromeGroupsForWindow(tab.windowId);
    }
  });

  // 4. Tab Created, Moved & Activated
  chrome.tabs.onCreated.addListener((tab) => {
    if (tab.id) recordTabActivity(tab.id);
    if (tab.windowId) {
      void ensurePinnedIndexTab(tab.windowId);
      syncWindowTabsToUnsaved(tab.windowId);
    }
  });

  chrome.tabs.onAttached.addListener(async (tabId, attachInfo) => {
    recordTabActivity(tabId);
    try {
      const existingRec = await db.tabs.where('chromeTabId').equals(tabId).first();
      if (existingRec?.spaceId) {
        await db.tabs.update(existingRec.id, {
          windowId: attachInfo.newWindowId,
          updatedAt: Date.now(),
        });

        const sp = await db.spaces.get(existingRec.spaceId);
        if (sp && !sp.isUnsaved && !sp.isArchived) {
          const curWinSpaceId = await getWindowActiveSpaceId(attachInfo.newWindowId);
          const curWinSpace = curWinSpaceId ? await db.spaces.get(curWinSpaceId) : undefined;
          if (!curWinSpaceId || curWinSpace?.isUnsaved) {
            const winTabs = await chrome.tabs.query({ windowId: attachInfo.newWindowId });
            const nonDashTabs = winTabs.filter((t) => !t.pinned && !isDashboardTab(t));
            if (nonDashTabs.length === 1 && nonDashTabs[0].id === tabId) {
              if (curWinSpaceId && curWinSpace?.isUnsaved && (await isSessionEmpty(curWinSpaceId))) {
                await deleteUnsavedSession(curWinSpaceId);
              }
              await setWindowActiveSpaceId(attachInfo.newWindowId, sp.id);
            }
          }
        }
      }
    } catch {}

    await ensurePinnedIndexTab(attachInfo.newWindowId, false);
    await syncWindowTabsToUnsaved(attachInfo.newWindowId);
  });

  chrome.tabs.onDetached.addListener(async (tabId, detachInfo) => {
    try {
      await db.tabs
        .where('chromeTabId')
        .equals(tabId)
        .modify({ windowId: undefined });
    } catch {}
    await ensurePinnedIndexTab(detachInfo.oldWindowId, false);
    await syncWindowTabsToUnsaved(detachInfo.oldWindowId);
  });

  chrome.tabs.onMoved.addListener((_tabId, moveInfo) => {
    syncWindowTabsToUnsaved(moveInfo.windowId);
  });

  chrome.tabs.onActivated.addListener((activeInfo) => {
    recordTabActivity(activeInfo.tabId);
    syncWindowTabsToUnsaved(activeInfo.windowId);
  });

  // 5. Tab Replaced (Chromium discards, prerenders, or process swaps)
  chrome.tabs.onReplaced.addListener(async (addedTabId, removedTabId) => {
    recordTabActivity(addedTabId);
    forgetTabActivity(removedTabId);

    try {
      const records = await db.tabs
        .where('chromeTabId')
        .equals(removedTabId)
        .toArray();

      if (await isTabStashedFromStrip(removedTabId)) {
        for (const rec of records) {
          await db.tabs.update(rec.id, {
            chromeTabId: undefined,
            windowId: undefined,
          });
        }
        return;
      }

      for (const rec of records) {
        await db.tabs.update(rec.id, {
          chromeTabId: addedTabId,
          updatedAt: Date.now(),
        });
      }

      const tab = await chrome.tabs.get(addedTabId);
      if (tab?.windowId) {
        syncWindowTabsToUnsaved(tab.windowId);
      }
    } catch {
      // Ignored
    }
  });

  // 6. Keyboard Shortcut (Alt+Shift+W), Toolbar Icon Click & Runtime Message
  chrome.commands.onCommand.addListener(async (command, tab) => {
    if (command === 'focus-dashboard') {
      await openOrFocusSpaceTabs(tab?.windowId);
    }
  });

  chrome.action?.onClicked?.addListener(async (tab) => {
    await openOrFocusSpaceTabs(tab?.windowId);
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'FOCUS_DASHBOARD') {
      openOrFocusSpaceTabs(sender.tab?.windowId).finally(() => {
        sendResponse({ ok: true });
      });
      return true;
    }
    return false;
  });

  // Immediate check on Service Worker startup / load unpacked
  recoverInterruptedSyncOnBoot();
  ensureDriveSyncAlarm();
  initializeAllWindows();
});
