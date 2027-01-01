import { db } from '@/db';
import { type DriveDataExport, UNSAVED_SPACE_ID } from '@/db/schema';
import { discardAllInactiveTabsInWindow } from './suspension';
import { decodeRealUrl } from '@/utils/urlFilter';
import { downloadFile } from '@/utils/download';
import { stripRuntimeTabFields } from './driveSync';
import { buildWorkspaceHtml, type ExportFormat } from './spaces/spaceExport';
import { importSpacesFromFile, type ImportResult } from './spaces/spaceImport';
import {
  DEFAULT_AUTO_RETURN_SETTINGS,
  getEffectiveAutoReturnSeconds,
  isValidAutoReturnDuration,
  normalizeAutoReturnSettings,
  type AutoReturnDurationSeconds,
  type AutoReturnSettings,
  type AutoReturnView,
  type ChatAutoReturnSeconds,
  type ViewAutoReturnConfig,
} from './autoReturnSettings';

export {
  AUTO_RETURN_VIEWS,
  DEFAULT_AUTO_RETURN_SETTINGS,
  VALID_AUTO_RETURN_DURATIONS,
  VALID_CHAT_AUTO_RETURN_SECONDS,
  formatAutoReturnDurationLabel,
  formatAutoReturnDurationSummary,
  getEffectiveAutoReturnSeconds,
  normalizeAutoReturnSettings,
  type AutoReturnDurationSeconds,
  type AutoReturnSettings,
  type AutoReturnView,
  type ChatAutoReturnSeconds,
  type ViewAutoReturnConfig,
} from './autoReturnSettings';

export type DarkPalette =
  | 'slate'
  | 'midnight'
  | 'obsidian'
  | 'indigo'
  | 'afterglow'
  | 'forest'
  | 'purplespace';
export type LightPalette = 'snow' | 'zinc' | 'sky' | 'mint' | 'sakura' | 'serenity';

export interface UserSettings {
  pinDashboardTab: boolean;
  autoSuspendEnabled: boolean;
  idleThresholdMinutes: number;
  chatAutoReturnSeconds: ChatAutoReturnSeconds;
  autoReturn: AutoReturnSettings;
  defaultOpenInNewWindow: boolean;
  discardOnSpaceSwitch: boolean;
  showTabFavicons: boolean;
  showTabDomain: boolean;
  groupedTabsOnTop: boolean;
  syncChromeTabGroups: boolean;
  syncTabGroupCollapseWithStrip: boolean;
  sidebarTheme: 'dark' | 'light';
  dashboardTheme: 'dark' | 'light';
  accentColor: string;
  darkPalette: DarkPalette;
  lightPalette: LightPalette;
  sidebarWidth: number;
  rightFloatingPanel: boolean;
  rightPanelWidth: number;
  showSectionActiveDot: boolean;
  searchInArchive: boolean;
  patreonUrl: string;
}

export const DEFAULT_ACCENT_COLOR = '#f5be86';

export const DEFAULT_SETTINGS: UserSettings = {
  pinDashboardTab: false,
  autoSuspendEnabled: true,
  idleThresholdMinutes: 15,
  chatAutoReturnSeconds: 15,
  autoReturn: DEFAULT_AUTO_RETURN_SETTINGS,
  defaultOpenInNewWindow: false,
  discardOnSpaceSwitch: true,
  showTabFavicons: true,
  showTabDomain: true,
  groupedTabsOnTop: true,
  syncChromeTabGroups: false,
  syncTabGroupCollapseWithStrip: false,
  sidebarTheme: 'dark',
  dashboardTheme: 'dark',
  accentColor: DEFAULT_ACCENT_COLOR,
  darkPalette: 'obsidian',
  lightPalette: 'snow',
  sidebarWidth: 260,
  rightFloatingPanel: false,
  rightPanelWidth: 240,
  showSectionActiveDot: true,
  searchInArchive: false,
  patreonUrl: 'https://www.patreon.com/abudojana',
};

export const SETTINGS_STORAGE_KEY = 'spacetabs_user_settings';

/**
 * Pure normalizer ensuring persisted or storage-event UserSettings always have valid fields
 * and deep-merged autoReturn configuration.
 */
export function normalizeUserSettings(rawInput: Record<string, any> | undefined | null): UserSettings {
  if (!rawInput || typeof rawInput !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      autoReturn: normalizeAutoReturnSettings(undefined),
    };
  }
  const raw = { ...rawInput };
  if (raw.darkPalette === 'espresso') {
    raw.darkPalette = 'obsidian';
  }
  if (raw.lightPalette === 'paper') {
    raw.lightPalette = 'snow';
  }
  const merged: UserSettings = { ...DEFAULT_SETTINGS, ...raw };
  if (typeof merged.pinDashboardTab !== 'boolean') {
    merged.pinDashboardTab = false;
  }
  if (typeof merged.showSectionActiveDot !== 'boolean') {
    merged.showSectionActiveDot = true;
  }
  if (typeof merged.groupedTabsOnTop !== 'boolean') {
    merged.groupedTabsOnTop = true;
  }
  if (typeof merged.syncChromeTabGroups !== 'boolean') {
    merged.syncChromeTabGroups = false;
  }
  if (typeof merged.syncTabGroupCollapseWithStrip !== 'boolean') {
    merged.syncTabGroupCollapseWithStrip = false;
  }
  if (typeof merged.showTabDomain !== 'boolean') {
    merged.showTabDomain = true;
  }
  const normalizedAutoReturn = normalizeAutoReturnSettings(
    raw.autoReturn,
    raw.chatAutoReturnSeconds
  );
  merged.autoReturn = normalizedAutoReturn;
  merged.chatAutoReturnSeconds = getEffectiveAutoReturnSeconds(normalizedAutoReturn.views.chat);
  return merged;
}

/**
 * Retrieves persisted user settings from chrome.storage.local
 */
export async function getUserSettings(): Promise<UserSettings> {
  try {
    const data = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    if (data && data[SETTINGS_STORAGE_KEY]) {
      const raw = { ...data[SETTINGS_STORAGE_KEY] };
      if ('nativeCleanUrlSuspension' in raw) {
        if (raw.nativeCleanUrlSuspension) {
          raw.discardOnSpaceSwitch = true;
        }
        delete raw.nativeCleanUrlSuspension;
        await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: normalizeUserSettings(raw) });
      }
      return normalizeUserSettings(raw);
    }
  } catch (err) {
    console.warn('Failed to load user settings from storage:', err);
  }
  return normalizeUserSettings(undefined);
}

/**
 * Saves partial user settings to chrome.storage.local
 */
export async function updateUserSettings(partial: Partial<UserSettings>): Promise<UserSettings> {
  const current = await getUserSettings();
  const nextRaw: UserSettings = { ...current, ...partial };

  // Keep legacy `chatAutoReturnSeconds` and `autoReturn.views.chat` bidirectionally synced
  if (partial.autoReturn !== undefined) {
    const normalizedAutoReturn = normalizeAutoReturnSettings(
      partial.autoReturn,
      nextRaw.chatAutoReturnSeconds
    );
    nextRaw.autoReturn = normalizedAutoReturn;
    nextRaw.chatAutoReturnSeconds = getEffectiveAutoReturnSeconds(normalizedAutoReturn.views.chat);
  } else if (partial.chatAutoReturnSeconds !== undefined) {
    const secs = partial.chatAutoReturnSeconds;
    const prevChat = current.autoReturn.views.chat;
    const nextChat: ViewAutoReturnConfig =
      secs === 0
        ? { enabled: false, seconds: prevChat.seconds }
        : {
            enabled: true,
            seconds: isValidAutoReturnDuration(secs) ? secs : prevChat.seconds,
          };
    nextRaw.autoReturn = {
      ...current.autoReturn,
      views: {
        ...current.autoReturn.views,
        chat: nextChat,
      },
    };
    nextRaw.chatAutoReturnSeconds = getEffectiveAutoReturnSeconds(nextChat);
  }

  const updated = normalizeUserSettings(nextRaw);
  try {
    await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: updated });
  } catch (err) {
    console.error('Failed to save user settings:', err);
  }
  return updated;
}

/**
 * Updates a single view's auto-return enabled flag and/or countdown duration while
 * preserving the remembered duration when toggled OFF.
 */
export async function setViewAutoReturn(
  view: AutoReturnView,
  patch: Partial<ViewAutoReturnConfig>
): Promise<UserSettings> {
  const current = await getUserSettings();
  const prevView = current.autoReturn.views[view];
  const nextSeconds: AutoReturnDurationSeconds =
    patch.seconds !== undefined && isValidAutoReturnDuration(patch.seconds)
      ? patch.seconds
      : prevView.seconds;
  const nextEnabled =
    typeof patch.enabled === 'boolean' ? patch.enabled : prevView.enabled;

  return updateUserSettings({
    autoReturn: {
      ...current.autoReturn,
      views: {
        ...current.autoReturn.views,
        [view]: {
          enabled: nextEnabled,
          seconds: nextSeconds,
        },
      },
    },
  });
}

/**
 * Updates inline Back-to-Tabs UI visibility preferences (button/timer and toggle switch).
 */
export async function updateAutoReturnUiSettings(
  patch: Partial<Pick<AutoReturnSettings, 'showBackToTabsButton' | 'showInlineToggle'>>
): Promise<UserSettings> {
  const current = await getUserSettings();
  return updateUserSettings({
    autoReturn: {
      ...current.autoReturn,
      showBackToTabsButton:
        typeof patch.showBackToTabsButton === 'boolean'
          ? patch.showBackToTabsButton
          : current.autoReturn.showBackToTabsButton,
      showInlineToggle:
        typeof patch.showInlineToggle === 'boolean'
          ? patch.showInlineToggle
          : current.autoReturn.showInlineToggle,
    },
  });
}

/**
 * Exports all saved spaces, tabs, resources, notes, and tasks to a JSON or HTML file
 */
export async function exportAllSpacesBackup(
  format: ExportFormat = 'json'
): Promise<DriveDataExport> {
  const [allSpaces, allTabs, allGroups, allSections, allItems, allNotes, allTasks] =
    await Promise.all([
      db.spaces.toArray(),
      db.tabs.toArray(),
      db.tabGroups.toArray(),
      db.resourceSections.toArray(),
      db.resourceItems.toArray(),
      db.notes.toArray(),
      db.tasks.toArray(),
    ]);

  const spaces = allSpaces.filter((s) => !s.isUnsaved && s.id !== UNSAVED_SPACE_ID);
  const localOnlySpaceIds = new Set<string>([
    UNSAVED_SPACE_ID,
    ...allSpaces.filter((s) => s.isUnsaved).map((s) => s.id),
  ]);

  const tabGroups = allGroups.filter((g) => !localOnlySpaceIds.has(g.spaceId));
  const validGroupIds = new Set(tabGroups.map((g) => g.id));
  const tabs = allTabs
    .filter((t) => !localOnlySpaceIds.has(t.spaceId))
    .map((t) => {
      const clean = stripRuntimeTabFields(t);
      if (clean.groupId && !validGroupIds.has(clean.groupId)) {
        const { groupId: _, ...rest } = clean;
        return rest;
      }
      return clean;
    });
  const resourceSections = allSections.filter((rs) => !localOnlySpaceIds.has(rs.spaceId));
  const exportedSectionIds = new Set(resourceSections.map((rs) => rs.id));
  const resourceItems = allItems.filter((ri) => exportedSectionIds.has(ri.sectionId));
  const notes = allNotes.filter((n) => !localOnlySpaceIds.has(n.spaceId));
  const tasks = allTasks.filter((t) => !localOnlySpaceIds.has(t.spaceId));

  const payload: DriveDataExport = {
    exportedAt: Date.now(),
    spaces,
    tabs,
    tabGroups,
    resourceSections,
    resourceItems,
    notes,
    tasks,
    deletedIds: [],
  };

  const dateStr = new Date().toISOString().split('T')[0];
  if (format === 'html') {
    const htmlStr = buildWorkspaceHtml(payload);
    downloadFile(htmlStr, `spacetabs-backup-${dateStr}.html`, 'text/html;charset=utf-8');
  } else {
    const jsonStr = JSON.stringify(payload, null, 2);
    downloadFile(jsonStr, `spacetabs-backup-${dateStr}.json`, 'application/json;charset=utf-8');
  }

  return payload;
}

/**
 * Imports and restores spaces and workspace data from a JSON or HTML backup file
 */
export async function importSpacesBackup(
  fileText: string,
  fileName?: string
): Promise<ImportResult> {
  return importSpacesFromFile(fileText, fileName);
}

/**
 * Purges stale unsaved tabs from Dexie that are no longer open in any Chrome window
 */
export async function purgeStaleUnsavedTabs(): Promise<number> {
  try {
    const openTabs = await chrome.tabs.query({});
    const openChromeTabIds = new Set(
      openTabs.map((t) => t.id).filter((id): id is number => typeof id === 'number')
    );

    const unsavedSpaces = await db.spaces
      .filter((s) => !!s.isUnsaved)
      .toArray();
    const unsavedSpaceIds = [UNSAVED_SPACE_ID, ...unsavedSpaces.map((s) => s.id)];

    const unsavedTabs = await db.tabs
      .where('spaceId')
      .anyOf(unsavedSpaceIds)
      .toArray();

    const staleIds = unsavedTabs
      .filter((t) => !t.chromeTabId || !openChromeTabIds.has(t.chromeTabId))
      .map((t) => t.id);

    if (staleIds.length > 0) {
      await db.tabs.bulkDelete(staleIds);
    }

    return staleIds.length;
  } catch (err) {
    console.error('Failed to purge stale unsaved tabs:', err);
    return 0;
  }
}

/**
 * Immediately triggers memory saver tab suspension across all browser windows
 */
export async function suspendAllInactiveNow(): Promise<number> {
  try {
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    let totalPurged = 0;
    for (const win of windows) {
      if (win.id) {
        await discardAllInactiveTabsInWindow(win.id);
        totalPurged++;
      }
    }
    return totalPurged;
  } catch (err) {
    console.error('Failed to suspend inactive tabs now:', err);
    return 0;
  }
}

/**
 * Restores all currently open /suspended.html placeholder tabs across all windows
 * back to their original clean URLs (e.g., before disabling or removing the extension).
 */
export async function restoreAllSuspendedTabsToCleanUrls(): Promise<number> {
  try {
    const allTabs = await chrome.tabs.query({});
    let restoredCount = 0;

    for (const tab of allTabs) {
      if (!tab.id) continue;
      const rawUrl = tab.url || tab.pendingUrl || '';
      if (!rawUrl.includes('/suspended.html')) continue;

      const cleanUrl = decodeRealUrl(rawUrl);
      if (!cleanUrl || cleanUrl === rawUrl) continue;

      try {
        await chrome.tabs.update(tab.id, { url: cleanUrl });
        restoredCount++;
      } catch {
        // Tab may have been closed
      }
    }

    return restoredCount;
  } catch (err) {
    console.error('Failed to restore suspended tabs to clean URLs:', err);
    return 0;
  }
}
