import React from 'react';
import { RotateCcw } from 'lucide-react';
import { type ChatAutoReturnSeconds, type UserSettings } from '@/services/settings';
import { ToggleRow } from '../ui/ToggleRow';

interface GeneralTabProps {
  settings: UserSettings;
  isLight: boolean;
  chromeTabGroupsSupported?: boolean;
  onToggle: (key: keyof UserSettings) => void;
  onToggleChromeTabGroups?: () => void;
  onSelectChatAutoReturn: (seconds: ChatAutoReturnSeconds) => void;
  onRestoreAllSuspended?: () => void;
}

const CHAT_AUTO_RETURN_OPTIONS: { value: ChatAutoReturnSeconds; label: string; summary: string }[] = [
  { value: 15, label: '15s', summary: '15 seconds' },
  { value: 30, label: '30s', summary: '30 seconds' },
  { value: 60, label: '1 min', summary: '1 minute' },
  { value: 120, label: '2 min', summary: '2 minutes' },
  { value: 0, label: 'Never', summary: 'Never' },
];

export const GeneralTab: React.FC<GeneralTabProps> = ({
  settings,
  isLight,
  chromeTabGroupsSupported = true,
  onToggle,
  onToggleChromeTabGroups,
  onSelectChatAutoReturn,
  onRestoreAllSuspended,
}) => {
  const activeChatReturn =
    CHAT_AUTO_RETURN_OPTIONS.find((o) => o.value === settings.chatAutoReturnSeconds) ??
    CHAT_AUTO_RETURN_OPTIONS[1];
  return (
    <div className="space-y-6 animate-in fade-in duration-100">
      <div>
        <h3 className={`text-sm font-bold mb-1 ${isLight ? 'text-slate-900' : 'text-white'}`}>
          Window & Space Behavior
        </h3>
        <p className={`text-xs mb-5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
          Control how spaces interact with your browser windows.
        </p>

        <div className="space-y-3.5">
          <ToggleRow
            title="Open in New Window by Default"
            description="When clicking a space, open it in a dedicated new window instead of the current window."
            checked={settings.defaultOpenInNewWindow}
            onToggle={() => onToggle('defaultOpenInNewWindow')}
            isLight={isLight}
          />

          <ToggleRow
            title="Suspend Tabs on Space Switch"
            description="Automatically suspend tabs when switching to another space to save RAM (keeps clean #https://... URLs at the end)."
            checked={settings.discardOnSpaceSwitch}
            onToggle={() => onToggle('discardOnSpaceSwitch')}
            isLight={isLight}
          />

          {chromeTabGroupsSupported && onToggleChromeTabGroups && (
            <div className="space-y-2.5">
              <ToggleRow
                title="Sync Tab Groups with Browser Tab Strip"
                description="Mirror SpaceTabs groups as native colored, collapsible Chrome Tab Groups (2-way sync). Requests the optional Tab Groups permission when turned on."
                checked={Boolean(settings.syncChromeTabGroups)}
                onToggle={onToggleChromeTabGroups}
                isLight={isLight}
              />

              <div className="pl-4 border-l-2 border-blue-500/30 ml-2">
                <ToggleRow
                  title="Sync Group Collapse with Browser Strip"
                  description="Keep collapse/expand state synced 2-way between SpaceTabs cards and Chrome's tab strip. Turn off to collapse them independently (use each group card's strip-collapse button instead)."
                  checked={Boolean(settings.syncTabGroupCollapseWithStrip)}
                  onToggle={() => onToggle('syncTabGroupCollapseWithStrip')}
                  isLight={isLight}
                  disabled={!settings.syncChromeTabGroups}
                />
              </div>
            </div>
          )}

          <ToggleRow
            title="Include Archived Spaces in Search"
            description="Allow global search to also search inside archived spaces and their tabs, notes, tasks, and resources (off by default to keep search results focused)."
            checked={Boolean(settings.searchInArchive)}
            onToggle={() => onToggle('searchInArchive')}
            isLight={isLight}
          />

          <div
            className={`p-4 rounded-xl border ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className={`font-semibold text-xs ${isLight ? 'text-slate-900' : 'text-white'}`}>
                Auto-Return from Chat to Tabs
              </span>
              <span className="font-mono text-blue-500 text-xs font-bold">
                {activeChatReturn.summary}
              </span>
            </div>
            <p className={`text-[11px] mb-3 ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
              When the Chat tab remains idle for 15s with no clicks, start a countdown on the Back to Tabs button to switch back automatically.
            </p>
            <div className="grid grid-cols-5 gap-2">
              {CHAT_AUTO_RETURN_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onSelectChatAutoReturn(opt.value)}
                  className={`py-2 px-2.5 rounded-lg text-xs font-bold transition border cursor-pointer ${
                    settings.chatAutoReturnSeconds === opt.value
                      ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                      : isLight
                      ? 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 shadow-sm'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {onRestoreAllSuspended && (
            <div
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-4 ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
              }`}
            >
              <div>
                <div className={`font-semibold text-xs ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  Restore All Suspended Tabs to Clean URLs
                </div>
                <div className={`text-[11px] mt-0.5 ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                  Unsuspend all open placeholder tabs back to their clean website URLs (useful before disabling or removing the extension).
                </div>
              </div>
              <button
                type="button"
                onClick={onRestoreAllSuspended}
                className="px-3.5 py-2 rounded-lg text-xs font-bold bg-blue-600/15 hover:bg-blue-600/25 text-blue-400 border border-blue-500/30 transition flex items-center gap-1.5 flex-shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore URLs</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div>
        <h3 className={`text-sm font-bold mb-1 ${isLight ? 'text-slate-900' : 'text-white'}`}>
          Visual Preferences
        </h3>
        <div className="space-y-3.5">
          <ToggleRow
            title="Live Status Dots on Active Sections"
            description="Display a blinking green dot on this window's active section and a purple dot on sections with spaces open in other windows."
            checked={settings.showSectionActiveDot !== false}
            onToggle={() => onToggle('showSectionActiveDot')}
            isLight={isLight}
          />

          <ToggleRow
            title="Right Floating Panel"
            description="Keep sections compact in the left sidebar and open a floating panel on the right (pushing the canvas) to display spaces when a section is clicked."
            checked={Boolean(settings.rightFloatingPanel)}
            onToggle={() => onToggle('rightFloatingPanel')}
            isLight={isLight}
          />

          <ToggleRow
            title="Show Web Favicons"
            description="Display site favicons next to tabs and resources."
            checked={settings.showTabFavicons}
            onToggle={() => onToggle('showTabFavicons')}
            isLight={isLight}
          />

          <ToggleRow
            title="Show Tab Domain Names"
            description="Display each tab's website domain (e.g. arxiv.org, drive.google.com) on the right side of tab rows."
            checked={settings.showTabDomain !== false}
            onToggle={() => onToggle('showTabDomain')}
            isLight={isLight}
          />

          <ToggleRow
            title="Keep Grouped Tabs on Top"
            description="Display colored tab groups above ungrouped tabs inside spaces (turn off to show ungrouped tabs at the top)."
            checked={settings.groupedTabsOnTop !== false}
            onToggle={() => onToggle('groupedTabsOnTop')}
            isLight={isLight}
          />
        </div>
      </div>
    </div>
  );
};
