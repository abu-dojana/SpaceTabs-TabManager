import { create } from 'zustand';
import { DEFAULT_ACCENT_COLOR, type DarkPalette, type LightPalette } from '@/services/settings';

interface UIState {
  activeSpaceId: string | null;     // null = Unsaved view
  selectedTabIds: Set<string>;
  activeView: 'tabs' | 'resources' | 'notes' | 'tasks' | 'chat';
  pendingNoteId: string | null;
  searchQuery: string;
  isCreateSpaceOpen: boolean;
  createSpaceDefaultSection: string | null;
  moveSectionSpaceId: string | null;
  sidebarTheme: 'dark' | 'light';
  dashboardTheme: 'dark' | 'light';
  accentColor: string;
  darkPalette: DarkPalette;
  lightPalette: LightPalette;
  sidebarWidth: number;
  rightFloatingPanel: boolean;
  rightPanelWidth: number;
  showSectionActiveDot: boolean;
  selectedSection: string | null;
  patreonUrl: string;
  isOnboardingOpen: boolean;
  isSettingsOpen: boolean;
  settingsTab: 'general' | 'appearance' | 'suspension' | 'cloud' | 'backup' | 'shortcuts' | 'about' | 'contact';
  settingsScrollTarget: string | null;
  setActiveSpaceId: (id: string | null) => void;
  setActiveView: (view: 'tabs' | 'resources' | 'notes' | 'tasks' | 'chat') => void;
  setPendingNoteId: (id: string | null) => void;
  setSearchQuery: (query: string) => void;
  toggleSelectTab: (id: string) => void;
  selectAllTabs: (ids: string[]) => void;
  clearSelectedTabs: () => void;
  setCreateSpaceOpen: (open: boolean, defaultSection?: string | null) => void;
  setMoveSectionSpaceId: (id: string | null) => void;
  setSidebarTheme: (theme: 'dark' | 'light') => void;
  setDashboardTheme: (theme: 'dark' | 'light') => void;
  setAccentColor: (color: string) => void;
  setDarkPalette: (palette: DarkPalette) => void;
  setLightPalette: (palette: LightPalette) => void;
  setSidebarWidth: (width: number) => void;
  setRightFloatingPanel: (enabled: boolean) => void;
  setRightPanelWidth: (width: number) => void;
  setShowSectionActiveDot: (show: boolean) => void;
  setSelectedSection: (section: string | null) => void;
  setPatreonUrl: (url: string) => void;
  setOnboardingOpen: (open: boolean) => void;
  setSettingsOpen: (
    open: boolean,
    tab?: 'general' | 'appearance' | 'suspension' | 'cloud' | 'backup' | 'shortcuts' | 'about' | 'contact',
    scrollTarget?: string | null
  ) => void;
}

export const useUIStore = create<UIState>((set) => ({
  activeSpaceId: null, // default to Unsaved
  selectedTabIds: new Set<string>(),
  activeView: 'tabs',
  pendingNoteId: null,
  searchQuery: '',
  isCreateSpaceOpen: false,
  createSpaceDefaultSection: null,
  moveSectionSpaceId: null,
  sidebarTheme: 'dark',
  dashboardTheme: 'dark',
  accentColor: DEFAULT_ACCENT_COLOR,
  darkPalette: 'obsidian',
  lightPalette: 'snow',
  sidebarWidth: 260,
  rightFloatingPanel: false,
  rightPanelWidth: 240,
  showSectionActiveDot: true,
  selectedSection: null,
  patreonUrl: 'https://www.patreon.com/abudojana',
  isOnboardingOpen: false,
  isSettingsOpen: false,
  settingsTab: 'general',
  settingsScrollTarget: null,
  setPatreonUrl: (url) => set({ patreonUrl: url }),
  setOnboardingOpen: (open) => set({ isOnboardingOpen: open }),

  setActiveSpaceId: (id) =>
    set({ activeSpaceId: id, selectedTabIds: new Set(), searchQuery: '' }),
  setActiveView: (view) => set({ activeView: view }),
  setPendingNoteId: (id) => set({ pendingNoteId: id }),
  setSearchQuery: (query) => set({ searchQuery: query }),

  toggleSelectTab: (id) =>
    set((state) => {
      const next = new Set(state.selectedTabIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { selectedTabIds: next };
    }),

  selectAllTabs: (ids) => set({ selectedTabIds: new Set(ids) }),
  clearSelectedTabs: () => set({ selectedTabIds: new Set() }),
  setCreateSpaceOpen: (open, defaultSection = null) =>
    set({
      isCreateSpaceOpen: open,
      createSpaceDefaultSection: open ? (defaultSection ?? null) : null,
    }),
  setMoveSectionSpaceId: (id) => set({ moveSectionSpaceId: id }),
  setSidebarTheme: (theme) => set({ sidebarTheme: theme }),
  setDashboardTheme: (theme) => set({ dashboardTheme: theme }),
  setAccentColor: (color) => set({ accentColor: color }),
  setDarkPalette: (palette) => set({ darkPalette: palette }),
  setLightPalette: (palette) => set({ lightPalette: palette }),
  setSidebarWidth: (width) => set({ sidebarWidth: width }),
  setRightFloatingPanel: (enabled) => set({ rightFloatingPanel: enabled }),
  setRightPanelWidth: (width) => set({ rightPanelWidth: width }),
  setShowSectionActiveDot: (show) => set({ showSectionActiveDot: show }),
  setSelectedSection: (section) => set({ selectedSection: section }),
  setSettingsOpen: (open, tab, scrollTarget = null) =>
    set((state) => ({
      isSettingsOpen: open,
      settingsTab: tab ?? (open ? state.settingsTab : 'general'),
      settingsScrollTarget: open ? (scrollTarget ?? null) : null,
    })),
}));
