import React from 'react';
import { type AutoReturnDurationSeconds } from '@/services/settings';
import { BackToTabsControl } from './BackToTabsControl';

interface CanvasAutoReturnLayoutProps {
  /** Inner visual width (in px) of the centered column (excluding horizontal padding). */
  innerContentWidthPx: number;
  /** Tailwind max-width class for the centered column (e.g. 'max-w-4xl', 'max-w-3xl'). */
  maxWidthClass: string;
  viewLabel: string;
  enabled: boolean;
  configuredDurationSeconds: AutoReturnDurationSeconds;
  remainingSeconds: number | null;
  showButton: boolean;
  showToggle: boolean;
  onBackToTabs: () => void;
  onToggleAutoReturn: () => void;
  onActivity: () => void;
  children: React.ReactNode;
}

/** Minimum gutter width required on each side of the centered column for the 140px floating card. */
const MIN_SIDE_GUTTER_PX = 164;

export function hasFloatingGutterSpace(
  containerWidthPx: number,
  innerContentWidthPx: number
): boolean {
  return containerWidthPx >= innerContentWidthPx + MIN_SIDE_GUTTER_PX * 2;
}

/**
 * Full-canvas activity wrapper for centered views (Resources, Tasks) that places the
 * BackToTabsControl in the top-left gutter on wide viewports and seamlessly falls back
 * to an inline bar above the header when the canvas is narrower (e.g. resized window
 * or open Right Floating Panel).
 */
export const CanvasAutoReturnLayout: React.FC<CanvasAutoReturnLayoutProps> = ({
  innerContentWidthPx,
  maxWidthClass,
  viewLabel,
  enabled,
  configuredDurationSeconds,
  remainingSeconds,
  showButton,
  showToggle,
  onBackToTabs,
  onToggleAutoReturn,
  onActivity,
  children,
}) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [useFloatingGutter, setUseFloatingGutter] = React.useState(false);

  const hasVisibleControl = showButton || showToggle;

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || !hasVisibleControl) {
      setUseFloatingGutter(false);
      return;
    }

    const update = (width: number) => {
      setUseFloatingGutter(hasFloatingGutterSpace(width, innerContentWidthPx));
    };

    update(el.clientWidth);

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? el.clientWidth;
      update(width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [innerContentWidthPx, hasVisibleControl]);

  return (
    <div
      ref={containerRef}
      onPointerDown={onActivity}
      onKeyDown={onActivity}
      onWheel={onActivity}
      onDragStart={onActivity}
      onInput={onActivity}
      className="relative w-full min-h-full select-none overflow-visible"
    >
      {hasVisibleControl && useFloatingGutter && (
        <div className="absolute inset-y-0 left-3.5 pt-6 pb-6 pointer-events-none z-20">
          <div className="sticky top-6 pointer-events-auto">
            <BackToTabsControl
              variant="floating"
              viewLabel={viewLabel}
              enabled={enabled}
              configuredDurationSeconds={configuredDurationSeconds}
              remainingSeconds={remainingSeconds}
              showButton={showButton}
              showToggle={showToggle}
              onBackToTabs={onBackToTabs}
              onToggleAutoReturn={onToggleAutoReturn}
            />
          </div>
        </div>
      )}

      <div className={`px-8 py-6 ${maxWidthClass} mx-auto w-full pb-32 relative overflow-visible`}>
        {hasVisibleControl && !useFloatingGutter && (
          <BackToTabsControl
            variant="inline-banner"
            viewLabel={viewLabel}
            enabled={enabled}
            configuredDurationSeconds={configuredDurationSeconds}
            remainingSeconds={remainingSeconds}
            showButton={showButton}
            showToggle={showToggle}
            onBackToTabs={onBackToTabs}
            onToggleAutoReturn={onToggleAutoReturn}
          />
        )}
        {children}
      </div>
    </div>
  );
};
