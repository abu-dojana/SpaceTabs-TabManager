import React from 'react';
import {
  AppWindow,
  CheckCircle2,
  Cloud,
  Layers,
  Pin,
  X,
  Zap,
} from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import {
  DEFAULT_ACCENT_COLOR,
  getUserSettings,
  updateUserSettings,
} from '@/services/settings';
import {
  ONBOARDING_STORAGE_KEY,
  clearOnboardingActionBadge,
  completeOnboarding,
  getOnboardingState,
  normalizeOnboardingState,
} from '@/services/onboarding';
import { getContrastTextColor } from '@/utils/color';

interface FirstRunOnboardingModalProps {
  isPopup?: boolean;
}

const FEATURE_PILLS = [
  {
    icon: Layers,
    title: 'Spaces & Unsaved',
    desc: 'Organize browser windows into clean workspaces with notes, tasks & resources.',
  },
  {
    icon: Zap,
    title: 'Clean-URL Memory Saver',
    desc: 'Auto-suspend idle & background-space tabs with clean #https:// URLs.',
  },
  {
    icon: Cloud,
    title: 'Local-First + Drive Sync',
    desc: '100% private IndexedDB storage by default, with optional Google Drive sync.',
  },
];

export const FirstRunOnboardingModal: React.FC<FirstRunOnboardingModalProps> = ({
  isPopup = false,
}) => {
  const {
    isOnboardingOpen,
    setOnboardingOpen,
    dashboardTheme,
    accentColor,
  } = useUIStore();

  const [selectedPinTab0, setSelectedPinTab0] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);

  const isLight = dashboardTheme === 'light';
  const brandAccent = accentColor || DEFAULT_ACCENT_COLOR;

  // Automatically open on first run when onboarding has not been completed yet
  React.useEffect(() => {
    let mounted = true;
    Promise.all([getOnboardingState(), getUserSettings()]).then(([obState, settings]) => {
      if (!mounted) return;
      setSelectedPinTab0(Boolean(settings.pinDashboardTab));
      if (!obState.completed) {
        void clearOnboardingActionBadge();
        setOnboardingOpen(true);
      }
    });

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string
    ) => {
      if (areaName === 'local' && changes[ONBOARDING_STORAGE_KEY]) {
        const next = normalizeOnboardingState(changes[ONBOARDING_STORAGE_KEY].newValue);
        if (next.completed) {
          setOnboardingOpen(false);
        }
      }
    };

    chrome.storage?.onChanged?.addListener(handleStorageChange);
    return () => {
      mounted = false;
      chrome.storage?.onChanged?.removeListener(handleStorageChange);
    };
  }, [setOnboardingOpen]);

  // Refresh selected launch mode whenever re-opened manually from Settings
  React.useEffect(() => {
    if (!isOnboardingOpen) return;
    let mounted = true;
    getUserSettings().then((loaded) => {
      if (mounted) {
        setSelectedPinTab0(Boolean(loaded.pinDashboardTab));
      }
    });
    return () => {
      mounted = false;
    };
  }, [isOnboardingOpen]);

  const handleFinish = React.useCallback(async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await updateUserSettings({ pinDashboardTab: selectedPinTab0 });
      await completeOnboarding();
      setOnboardingOpen(false);

      if (isPopup && selectedPinTab0) {
        try {
          chrome.runtime.sendMessage({ type: 'FOCUS_DASHBOARD' }, () => {
            window.close();
          });
        } catch {
          window.close();
        }
      }
    } finally {
      setIsSaving(false);
    }
  }, [isPopup, isSaving, selectedPinTab0, setOnboardingOpen]);

  React.useEffect(() => {
    if (!isOnboardingOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void handleFinish();
      } else if (e.key === 'Enter') {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        if (tag !== 'button') {
          e.preventDefault();
          void handleFinish();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOnboardingOpen, handleFinish]);

  if (!isOnboardingOpen) return null;

  return (
    <div
      className={`fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center animate-in fade-in duration-150 ${
        isPopup ? 'p-2.5' : 'p-5'
      }`}
    >
      <div
        className={`w-full max-w-xl max-h-[96vh] overflow-y-auto rounded-2xl border shadow-2xl select-none animate-in zoom-in-95 duration-150 ${
          isPopup ? 'p-4 space-y-3.5' : 'p-6 space-y-5'
        } ${
          isLight
            ? 'bg-white border-slate-300 text-slate-900 shadow-slate-900/15'
            : 'bg-slate-900 border-slate-700 text-slate-100 shadow-black/80'
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shadow-lg flex-shrink-0"
              style={{
                backgroundColor: brandAccent,
                color: getContrastTextColor(brandAccent),
              }}
            >
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className={`text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  Welcome to SpaceTabs
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                  Free & Local-First
                </span>
              </div>
              <p className={`text-xs mt-0.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
                Unlimited tab & workspace manager — zero paywalls, zero tracking.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleFinish}
            className={`p-1.5 rounded-xl transition cursor-pointer ${
              isLight
                ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-200'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
            title="Save choice and continue"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compact 3-Feature Snapshot */}
        <div className="grid grid-cols-3 gap-2.5">
          {FEATURE_PILLS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className={`p-2.5 rounded-xl border ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold text-[11px] mb-1">
                  <Icon className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
                  <span className="truncate">{item.title}</span>
                </div>
                <p
                  className={`text-[10.5px] leading-snug ${
                    isLight ? 'text-slate-600' : 'text-slate-400'
                  }`}
                >
                  {item.desc}
                </p>
              </div>
            );
          })}
        </div>

        {/* Launch Mode Choice */}
        <div className="space-y-2">
          <div>
            <h3 className={`text-xs font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              How would you like to open SpaceTabs?
            </h3>
            <p className={`text-[11px] ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
              Choose your preferred workflow — you can toggle this anytime in Settings → General.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {/* Option 1: Toolbar Popup (Default) */}
            <button
              type="button"
              onClick={() => setSelectedPinTab0(false)}
              className={`text-left p-3.5 rounded-xl border-2 transition cursor-pointer flex flex-col justify-between gap-2 ${
                !selectedPinTab0
                  ? isLight
                    ? 'border-blue-500 bg-blue-50/70 shadow-sm'
                    : 'border-blue-500 bg-slate-950 shadow-md'
                  : isLight
                  ? 'border-slate-200 bg-slate-50 hover:border-slate-300'
                  : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1.5 mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <AppWindow className="w-4 h-4 text-blue-400 flex-shrink-0" />
                    <span className={`font-bold text-xs ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      Toolbar Popup
                    </span>
                  </div>
                  <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-blue-500/15 text-blue-400 border border-blue-500/30">
                    Default
                  </span>
                </div>
                <p className={`text-[11px] leading-snug ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
                  Opens in a dropdown panel from the SpaceTabs toolbar icon or{' '}
                  <kbd className="font-mono font-semibold">Alt+Shift+W</kbd>. Adds zero tabs to your tab strip.
                </p>
              </div>
              <div className="flex items-center gap-1 text-[10.5px] font-semibold text-blue-400">
                <CheckCircle2 className={`w-3.5 h-3.5 ${!selectedPinTab0 ? 'opacity-100' : 'opacity-25'}`} />
                <span>{!selectedPinTab0 ? 'Selected' : 'Select Popup Mode'}</span>
              </div>
            </button>

            {/* Option 2: Always Pin at Tab 0 */}
            <button
              type="button"
              onClick={() => setSelectedPinTab0(true)}
              className={`text-left p-3.5 rounded-xl border-2 transition cursor-pointer flex flex-col justify-between gap-2 ${
                selectedPinTab0
                  ? isLight
                    ? 'border-blue-500 bg-blue-50/70 shadow-sm'
                    : 'border-blue-500 bg-slate-950 shadow-md'
                  : isLight
                  ? 'border-slate-200 bg-slate-50 hover:border-slate-300'
                  : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1.5 mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <Pin className="w-4 h-4 text-blue-400 flex-shrink-0" />
                    <span className={`font-bold text-xs ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      Always Pin at Tab 0
                    </span>
                  </div>
                </div>
                <p className={`text-[11px] leading-snug ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
                  Keeps SpaceTabs permanently pinned as the compact first tab (tab 0) in every browser window for instant 1-click access.
                </p>
              </div>
              <div className="flex items-center gap-1 text-[10.5px] font-semibold text-blue-400">
                <CheckCircle2 className={`w-3.5 h-3.5 ${selectedPinTab0 ? 'opacity-100' : 'opacity-25'}`} />
                <span>{selectedPinTab0 ? 'Selected' : 'Select Pinned Tab 0'}</span>
              </div>
            </button>
          </div>
        </div>

        {/* Footer */}
        <div
          className={`pt-3 border-t flex items-center justify-between gap-3 ${
            isLight ? 'border-slate-200' : 'border-slate-800'
          }`}
        >
          <span className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
            Tip: Press <kbd className="font-mono font-semibold">Alt + Shift + W</kbd> anytime to open SpaceTabs.
          </span>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleFinish}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-600/20 transition cursor-pointer disabled:opacity-60 flex-shrink-0"
          >
            Get Started
          </button>
        </div>
      </div>
    </div>
  );
};
