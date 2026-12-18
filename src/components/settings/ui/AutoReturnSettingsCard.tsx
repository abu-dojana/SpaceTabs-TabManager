import React from 'react';
import { Bookmark, CheckSquare, FileText, MessageSquare } from 'lucide-react';
import {
  formatAutoReturnDurationSummary,
  getEffectiveAutoReturnSeconds,
  type AutoReturnSettings,
  type AutoReturnView,
  type ChatAutoReturnSeconds,
} from '@/services/settings';
import { ToggleRow } from './ToggleRow';

interface AutoReturnSettingsCardProps {
  autoReturn: AutoReturnSettings;
  isLight: boolean;
  onSelectViewAutoReturn: (view: AutoReturnView, seconds: ChatAutoReturnSeconds) => void;
  onToggleAutoReturnUi: (field: 'showBackToTabsButton' | 'showInlineToggle') => void;
}

const PRESET_OPTIONS: { value: ChatAutoReturnSeconds; label: string }[] = [
  { value: 15, label: '15s' },
  { value: 30, label: '30s' },
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
  { value: 300, label: '5 min' },
  { value: 0, label: 'Never' },
];

const VIEW_ROWS: {
  id: AutoReturnView;
  label: string;
  icon: React.ReactNode;
}[] = [
  { id: 'chat', label: 'Chat', icon: <MessageSquare className="w-3.5 h-3.5 text-blue-400" /> },
  { id: 'resources', label: 'Resources', icon: <Bookmark className="w-3.5 h-3.5 text-blue-400" /> },
  { id: 'notes', label: 'Notes', icon: <FileText className="w-3.5 h-3.5 text-blue-400" /> },
  { id: 'tasks', label: 'Tasks', icon: <CheckSquare className="w-3.5 h-3.5 text-blue-400" /> },
];

export const AutoReturnSettingsCard: React.FC<AutoReturnSettingsCardProps> = ({
  autoReturn,
  isLight,
  onSelectViewAutoReturn,
  onToggleAutoReturnUi,
}) => {
  return (
    <div
      className={`p-4 rounded-xl border space-y-4 ${
        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
      }`}
    >
      <div>
        <span className={`font-semibold text-xs ${isLight ? 'text-slate-900' : 'text-white'}`}>
          Auto-Return to Tabs (Idle Timer)
        </span>
        <p className={`text-[11px] mt-0.5 ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
          When a view remains idle for 15s with no clicks or typing, start a countdown on its
          &quot;Back to Tabs&quot; button and switch back to Tabs automatically.
        </p>
      </div>

      {/* Per-View Independent Timer Presets */}
      <div className="space-y-3">
        {VIEW_ROWS.map((row) => {
          const config = autoReturn.views[row.id];
          const effectiveSeconds = getEffectiveAutoReturnSeconds(config);
          return (
            <div
              key={row.id}
              className={`p-3 rounded-lg border ${
                isLight
                  ? 'bg-white border-slate-200/90'
                  : 'bg-slate-900/60 border-slate-800/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5">
                  {row.icon}
                  <span
                    className={`font-semibold text-xs ${
                      isLight ? 'text-slate-900' : 'text-slate-100'
                    }`}
                  >
                    {row.label}
                  </span>
                </div>
                <span
                  className={`font-mono text-[11px] font-bold ${
                    effectiveSeconds === 0
                      ? isLight
                        ? 'text-slate-400'
                        : 'text-slate-500'
                      : 'text-blue-500'
                  }`}
                >
                  {formatAutoReturnDurationSummary(effectiveSeconds)}
                </span>
              </div>

              <div className="grid grid-cols-6 gap-1.5">
                {PRESET_OPTIONS.map((opt) => {
                  const isActive = effectiveSeconds === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onSelectViewAutoReturn(row.id, opt.value)}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition border cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                          : isLight
                          ? 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-300'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Inline UI Visibility Controls (Resources, Notes, Tasks) */}
      <div
        className={`pt-3 border-t space-y-2.5 ${
          isLight ? 'border-slate-200' : 'border-slate-800/80'
        }`}
      >
        <div
          className={`text-[11px] font-semibold uppercase tracking-wider ${
            isLight ? 'text-slate-500' : 'text-slate-400'
          }`}
        >
          Inline View Controls (Resources, Notes &amp; Tasks)
        </div>

        <ToggleRow
          title='Show "Back to Tabs" Button & Timer'
          description="Display the quick Back to Tabs button and live idle countdown inside Resources, Notes, and Tasks. Turn off to keep your workspace clean (enabled timers still run in the background)."
          checked={autoReturn.showBackToTabsButton}
          onToggle={() => onToggleAutoReturnUi('showBackToTabsButton')}
          isLight={isLight}
        />

        <ToggleRow
          title="Show Inline Auto-Return Toggle"
          description="Display a compact ON/OFF switch inside Resources, Notes, and Tasks so you can pause or re-enable each view's timer directly without opening Settings."
          checked={autoReturn.showInlineToggle}
          onToggle={() => onToggleAutoReturnUi('showInlineToggle')}
          isLight={isLight}
        />
      </div>
    </div>
  );
};
