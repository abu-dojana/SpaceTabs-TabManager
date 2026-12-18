import React from 'react';
import { ArrowLeft, Clock } from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import {
  formatAutoReturnDurationLabel,
  type AutoReturnDurationSeconds,
} from '@/services/settings';
import { formatCountdownBadge } from './hooks/useViewIdleReturn';

export interface BackToTabsControlProps {
  variant: 'floating' | 'inline-banner' | 'sidebar-bar';
  viewLabel: string;
  enabled: boolean;
  configuredDurationSeconds: AutoReturnDurationSeconds;
  remainingSeconds: number | null;
  showButton: boolean;
  showToggle: boolean;
  onBackToTabs: () => void;
  onToggleAutoReturn: () => void;
}

export const BackToTabsControl: React.FC<BackToTabsControlProps> = ({
  variant,
  viewLabel,
  enabled,
  configuredDurationSeconds,
  remainingSeconds,
  showButton,
  showToggle,
  onBackToTabs,
  onToggleAutoReturn,
}) => {
  const isLight = useUIStore((s) => s.dashboardTheme === 'light');

  if (!showButton && !showToggle) {
    return null;
  }

  const isCountingDown = enabled && remainingSeconds !== null && remainingSeconds > 0;
  const durationLabel = formatAutoReturnDurationLabel(configuredDurationSeconds);

  const buttonTooltip = isCountingDown
    ? `Idle auto-return active — returning to Tabs in ${formatCountdownBadge(remainingSeconds!)}`
    : 'Return to Tabs view';

  const toggleTooltip = enabled
    ? `Auto-return from ${viewLabel} to Tabs is ON (${durationLabel} after 15s idle) — click to turn off`
    : `Auto-return from ${viewLabel} to Tabs is OFF — click to turn on (${durationLabel})`;

  const renderSwitch = () => (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={`Toggle auto-return to Tabs for ${viewLabel}`}
      title={toggleTooltip}
      onClick={onToggleAutoReturn}
      className={`w-7 h-4 flex-shrink-0 flex items-center rounded-full p-0.5 transition duration-200 ease-in-out cursor-pointer ${
        enabled ? 'bg-blue-600' : isLight ? 'bg-slate-300' : 'bg-slate-700'
      }`}
    >
      <span
        className={`bg-white w-3 h-3 rounded-full shadow-sm transform transition duration-200 ease-in-out ${
          enabled ? 'translate-x-3' : 'translate-x-0'
        }`}
      />
    </button>
  );

  const renderCountdownBadge = (compact = false) =>
    isCountingDown ? (
      <span
        className={`chat-pinned-badge inline-flex items-center rounded font-mono font-bold bg-blue-500/15 text-blue-400 border border-blue-500/30 flex-shrink-0 ${
          compact ? 'gap-0.5 px-1.5 py-0.5 text-[10px]' : 'gap-1 px-1.5 py-0.5 text-[11px]'
        }`}
      >
        <Clock className="w-2.5 h-2.5 flex-shrink-0" />
        <span>{formatCountdownBadge(remainingSeconds!)}</span>
      </span>
    ) : null;

  // 1. Floating top-left gutter card (Resources & Tasks on wide viewports)
  if (variant === 'floating') {
    if (showButton && showToggle) {
      return (
        <div className="tab-manager-card w-[140px] bg-slate-900 border border-slate-800 rounded-xl shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={onBackToTabs}
            title={buttonTooltip}
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
            <span className="truncate">Back to Tabs</span>
          </button>

          <div className="px-2.5 py-1.5 border-t border-slate-800/80 bg-slate-950/50 flex items-center justify-between gap-1.5">
            {isCountingDown ? (
              renderCountdownBadge(true)
            ) : enabled ? (
              <span
                className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 truncate"
                title={`Auto-return armed (${durationLabel} countdown after 15s idle)`}
              >
                <Clock className="w-2.5 h-2.5 text-blue-400 flex-shrink-0" />
                <span>{durationLabel}</span>
              </span>
            ) : (
              <span className="text-[10px] font-medium text-slate-500 truncate">
                Timer off
              </span>
            )}
            {renderSwitch()}
          </div>
        </div>
      );
    }

    if (showButton) {
      return (
        <button
          type="button"
          onClick={onBackToTabs}
          title={buttonTooltip}
          className="tab-manager-card w-[140px] flex flex-col items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-800 shadow-sm transition cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <ArrowLeft className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
            <span>Back to Tabs</span>
          </span>
          {renderCountdownBadge(true)}
        </button>
      );
    }

    // Only inline toggle visible
    return (
      <div className="tab-manager-card w-[140px] px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-800 shadow-sm flex items-center justify-between gap-1.5">
        {isCountingDown ? (
          renderCountdownBadge(true)
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 truncate">
            <Clock className={`w-3 h-3 flex-shrink-0 ${enabled ? 'text-blue-400' : 'text-slate-500'}`} />
            <span>{enabled ? durationLabel : 'Off'}</span>
          </span>
        )}
        {renderSwitch()}
      </div>
    );
  }

  // 2. Responsive narrow-viewport banner (Resources & Tasks when gutter is too tight)
  if (variant === 'inline-banner') {
    return (
      <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
        {showButton ? (
          <button
            type="button"
            onClick={onBackToTabs}
            title={buttonTooltip}
            className="tab-manager-card inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-800 shadow-sm transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
            <span>Back to Tabs</span>
            {renderCountdownBadge(true)}
          </button>
        ) : (
          <div />
        )}

        {showToggle && (
          <div className="tab-manager-card inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 shadow-sm">
            {!showButton && isCountingDown ? (
              renderCountdownBadge(true)
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400">
                <Clock className={`w-3 h-3 ${enabled ? 'text-blue-400' : 'text-slate-500'}`} />
                <span>{enabled ? `Auto (${durationLabel})` : 'Auto off'}</span>
              </span>
            )}
            {renderSwitch()}
          </div>
        )}
      </div>
    );
  }

  // 3. Full-width horizontal bar inside Notes sidebar directly beneath the NOTES header
  return (
    <div className="px-3 py-2 border-b border-slate-800 bg-slate-900/40 flex items-center justify-between gap-2">
      {showButton ? (
        <button
          type="button"
          onClick={onBackToTabs}
          title={buttonTooltip}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-800/80 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-700/70 transition cursor-pointer min-w-0"
        >
          <ArrowLeft className="w-3 h-3 text-blue-400 flex-shrink-0" />
          <span className="truncate">Back to Tabs</span>
          {renderCountdownBadge(true)}
        </button>
      ) : (
        <div className="flex items-center gap-1.5 min-w-0">
          {isCountingDown ? (
            renderCountdownBadge(true)
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 truncate">
              <Clock className={`w-3 h-3 flex-shrink-0 ${enabled ? 'text-blue-400' : 'text-slate-500'}`} />
              <span>{enabled ? `Auto-return (${durationLabel})` : 'Auto-return off'}</span>
            </span>
          )}
        </div>
      )}

      {showToggle && (
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {showButton && !isCountingDown && (
            <span className="text-[10px] font-medium text-slate-400">
              {enabled ? durationLabel : 'Off'}
            </span>
          )}
          {renderSwitch()}
        </div>
      )}
    </div>
  );
};
