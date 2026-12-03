import React from 'react';
import { Sidebar } from '@/components/sidebar/Sidebar';
import { RightFloatingPanel } from '@/components/sidebar/RightFloatingPanel';
import { Header } from '@/components/header/Header';
import { TabsView } from '@/components/canvas/TabsView';
import { ResourcesView } from '@/components/canvas/ResourcesView';
import { NotesView } from '@/components/canvas/NotesView';
import { TasksView } from '@/components/canvas/TasksView';
import { CreateSpaceModal } from '@/components/modals/CreateSpaceModal';
import { MoveToSectionModal } from '@/components/modals/MoveToSectionModal';
import { SettingsModal } from '@/components/modals/SettingsModal';
import { useUIStore } from '@/store/uiStore';
import {
  getWindowActiveSpaceId,
  setWindowActiveSpaceId,
  ensureWindowUnsavedSpace,
  ensureSessionInitialized,
  getAllWindowSpaces,
  isTransitioning,
  migrateLegacyUnsavedTabs,
} from '@/services/tabManager';
import {
  hexToRgba,
  adjustBrightness,
  getContrastTextColor,
  getReadableAccentOnLight,
} from '@/utils/color';
import { getHostWindowId } from '@/utils/chromeWindow';
import { getAppVersion } from '@/utils/appVersion';
import { useHydrateUiFromSettings } from '@/hooks/useHydrateUiFromSettings';
import { PRODUCT_HUNT_URL } from '@/components/settings/ui/ProductHuntBadge';
import { AlertTriangle, Heart, MessageSquare } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('SpaceTabs ErrorBoundary caught:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-full p-8 text-center bg-slate-950 text-slate-200">
          <AlertTriangle className="w-12 h-12 text-amber-400 mb-4" />
          <h2 className="text-lg font-bold">Something went wrong</h2>
          <p className="text-xs text-slate-400 max-w-md mt-2 font-mono bg-slate-900 p-3 rounded-lg border border-slate-800">
            {this.state.error?.message || 'Unknown error'}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg text-xs font-semibold text-white transition"
          >
            Reload Dashboard
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const {
    activeView,
    setActiveSpaceId,
    sidebarTheme,
    dashboardTheme,
    accentColor,
    darkPalette,
    lightPalette,
    sidebarWidth,
    isSettingsOpen,
    settingsTab,
    setSettingsOpen,
  } = useUIStore();

  useHydrateUiFromSettings();

  React.useEffect(() => {
    let hostWinId: number | undefined;

    async function syncActiveSpaceFromWindow() {
      try {
        await ensureSessionInitialized();
        await migrateLegacyUnsavedTabs();
        const winId = await getHostWindowId();
        if (winId) {
          hostWinId = winId;
          let spaceId = await getWindowActiveSpaceId(winId);
          if (spaceId) {
            await setWindowActiveSpaceId(winId, spaceId);
          } else {
            if (await isTransitioning(winId)) {
              return;
            }
            const currentActiveSpaceId = useUIStore.getState().activeSpaceId;
            if (currentActiveSpaceId) {
              const allWinSpaces = await getAllWindowSpaces();
              const isOpenElsewhere = Array.from(allWinSpaces.entries()).some(
                ([wId, sId]) => wId !== winId && sId === currentActiveSpaceId
              );
              if (isOpenElsewhere) {
                return;
              }
            }
            spaceId = await ensureWindowUnsavedSpace(winId);
          }
          setActiveSpaceId(spaceId);
        }
      } catch (e) {
        console.error('Failed to sync active space from window:', e);
      }
    }

    syncActiveSpaceFromWindow();

    const handleFocus = () => {
      syncActiveSpaceFromWindow();
    };

    const handleSessionStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string
    ) => {
      if (area === 'session' && hostWinId) {
        const key = `window_${hostWinId}_space`;
        if (changes[key]) {
          syncActiveSpaceFromWindow();
        }
      }
    };

    window.addEventListener('focus', handleFocus);
    chrome.storage?.onChanged?.addListener(handleSessionStorageChange);
    return () => {
      window.removeEventListener('focus', handleFocus);
      chrome.storage?.onChanged?.removeListener(handleSessionStorageChange);
    };
  }, [setActiveSpaceId]);

  const dynamicStyles = React.useMemo(() => {
    const validAccent = accentColor || '#2563eb';
    const accentFg = getContrastTextColor(validAccent);
    const accentOnLight = getReadableAccentOnLight(validAccent);
    const encodedStroke = encodeURIComponent(accentFg);
    return {
      '--accent-color': validAccent,
      '--accent-fg': accentFg,
      '--accent-on-light': accentOnLight,
      '--accent-hover': adjustBrightness(validAccent, accentFg === '#18130d' ? -8 : -12),
      '--accent-light': hexToRgba(validAccent, 0.14),
      '--accent-border': hexToRgba(validAccent, 0.36),
      '--accent-check-svg': `url("data:image/svg+xml,%3csvg viewBox='0 0 16 16' fill='none' stroke='${encodedStroke}' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round' xmlns='http://www.w3.org/2000/svg'%3e%3cpolyline points='3.5 8.5 6.5 11.5 12.5 4.5'/%3e%3c/svg%3e")`,
      '--accent-indeterminate-svg': `url("data:image/svg+xml,%3csvg viewBox='0 0 16 16' fill='none' stroke='${encodedStroke}' stroke-width='2.5' stroke-linecap='round' xmlns='http://www.w3.org/2000/svg'%3e%3cline x1='4' y1='8' x2='12' y2='8'/%3e%3c/svg%3e")`,
    } as React.CSSProperties;
  }, [accentColor]);

  return (
    <ErrorBoundary>
      <div
        id="app-root"
        data-theme={dashboardTheme}
        data-dark-palette={darkPalette}
        data-light-palette={lightPalette}
        style={dynamicStyles}
        className={`flex h-screen w-screen overflow-hidden font-sans transition-colors duration-150 ${
          dashboardTheme === 'light' && sidebarTheme === 'light' ? 'bg-slate-50' : 'bg-slate-950'
        }`}
      >
        {/* Left Sidebar */}
        <div data-sidebar-theme={sidebarTheme} className="h-full flex flex-col flex-shrink-0">
          <Sidebar />
        </div>

        {/* Main Content Area */}
        <main
          data-dashboard-theme={dashboardTheme}
          className="flex-1 flex flex-col h-screen overflow-hidden bg-slate-900/40 transition-colors duration-150"
        >
          <Header />

          <div className="flex-1 flex overflow-hidden">
            <div
              className={`flex-1 min-w-0 ${
                activeView === 'notes' ? 'flex overflow-hidden' : 'overflow-y-auto'
              }`}
            >
              {activeView === 'tabs' && <TabsView />}

              {activeView === 'resources' && <ResourcesView />}

              {activeView === 'notes' && <NotesView />}

              {activeView === 'tasks' && <TasksView />}

              {activeView === 'chat' && (
                <div className="flex flex-col items-center justify-center h-full min-h-[400px] p-8 text-center animate-in fade-in zoom-in-95 duration-150 select-none">
                  <div
                    className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-4 shadow-xl border ${
                      dashboardTheme === 'light'
                        ? 'bg-blue-50 border-blue-200 text-blue-600'
                        : 'bg-blue-500/10 border-blue-500/25 text-blue-400'
                    }`}
                  >
                    <MessageSquare className="w-8 h-8" />
                  </div>
                  <h2
                    className={`text-xl font-bold tracking-tight ${
                      dashboardTheme === 'light' ? 'text-slate-900' : 'text-slate-100'
                    }`}
                  >
                    Workspace Chat — Coming Soon!
                  </h2>
                  <p
                    className={`text-xs max-w-md mt-2 leading-relaxed ${
                      dashboardTheme === 'light' ? 'text-slate-600' : 'text-slate-400'
                    }`}
                  >
                    We&apos;re developing built-in workspace communication and AI space assistants so you can summarize tabs, take notes, and collaborate without leaving SpaceTabs.
                  </p>
                  <div className="mt-6 flex items-center gap-3">
                    <button
                      onClick={() => useUIStore.getState().setActiveView('tabs')}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-md transition cursor-pointer"
                    >
                      Back to Tabs
                    </button>
                    <button
                      onClick={() => useUIStore.getState().setSettingsOpen(true, 'contact')}
                      className={`px-4 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        dashboardTheme === 'light'
                          ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                          : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
                      }`}
                    >
                      Suggest Features →
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right Floating Panel inside the canvas (below Header, above Footer) */}
            <RightFloatingPanel />
          </div>

          {/* Bottom Footer: Support Me! */}
          <footer
            className={`dashboard-footer py-2 px-6 border-t flex items-center justify-between text-xs select-none flex-shrink-0 transition-colors ${
              dashboardTheme === 'light'
                ? 'bg-white/80 border-slate-200 text-slate-500'
                : 'bg-slate-950/60 border-slate-800/80 text-slate-400'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] opacity-75">
                SpaceTabs — Tab Manager • Free, Unlimited & Local-First Workspace •
              </span>
              <button
                onClick={() => setSettingsOpen(true, 'about', 'whats-new')}
                className="text-[11px] font-semibold text-blue-500 hover:text-blue-400 hover:underline transition-colors cursor-pointer"
                title="View What's New in SpaceTabs"
              >
                v{getAppVersion()}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={PRODUCT_HUNT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold transition border group cursor-pointer ${
                  dashboardTheme === 'light'
                    ? 'border-[#ff6154]/40 text-[#da552f] hover:bg-[#ff6154]/10 hover:border-[#ff6154]'
                    : 'border-[#ff6154]/35 text-[#ff786c] hover:bg-[#ff6154]/10 hover:border-[#ff6154]/70'
                }`}
                title="Find & upvote SpaceTabs on Product Hunt"
              >
                <span className="w-3.5 h-3.5 rounded-full bg-[#ff6154] text-white text-[9px] font-extrabold inline-flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                  P
                </span>
                <span className="hidden sm:inline">Product Hunt</span>
                <span className="text-[10px] font-bold">▲</span>
              </a>

              <button
                onClick={() => setSettingsOpen(true, 'contact')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition border group cursor-pointer ${
                  dashboardTheme === 'light'
                    ? 'border-emerald-600/35 text-emerald-600 hover:bg-emerald-50 hover:border-emerald-600'
                    : 'border-emerald-500/35 text-emerald-400 hover:bg-emerald-500/10 hover:border-emerald-500/70'
                }`}
                title="Support Abu Dojana (SupportKori, bKash, Patreon, SociaBuzz)"
              >
                <Heart className="w-3.5 h-3.5 text-emerald-500 fill-emerald-500/15 group-hover:fill-emerald-500 transition-all group-hover:scale-110" />
                <span>Support Creator</span>
              </button>
            </div>
          </footer>
        </main>

        {/* Modals */}
        <CreateSpaceModal />
        <MoveToSectionModal />
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setSettingsOpen(false)}
          initialTab={settingsTab}
        />
      </div>
    </ErrorBoundary>
  );
}
