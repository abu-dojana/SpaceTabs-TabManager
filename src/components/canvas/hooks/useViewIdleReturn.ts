import React from 'react';
import { type ChatAutoReturnSeconds } from '@/services/settings';
import { useUIStore } from '@/store/uiStore';

export const IDLE_GRACE_MS = 15_000;

export interface ViewIdleState {
  phase: 'disabled' | 'grace' | 'countdown' | 'expired';
  remainingSeconds: number | null;
}

/**
 * Pure two-stage idle countdown calculator:
 * 1. First `idleGraceMs` (15s) of inactivity -> `'grace'` (no countdown displayed yet)
 * 2. Next `configuredSeconds` (15s / 30s / 60s / 120s / 300s) -> `'countdown'` (`remainingSeconds` shown)
 * 3. `elapsedMs >= idleGraceMs + configuredSeconds * 1000` -> `'expired'` (navigate back to Tabs)
 */
export function computeIdleCountdown(
  elapsedMs: number,
  configuredSeconds: ChatAutoReturnSeconds,
  idleGraceMs = IDLE_GRACE_MS
): ViewIdleState {
  if (!configuredSeconds || configuredSeconds <= 0) {
    return { phase: 'disabled', remainingSeconds: null };
  }

  if (elapsedMs < idleGraceMs) {
    return { phase: 'grace', remainingSeconds: null };
  }

  const countdownDurationMs = configuredSeconds * 1000;
  const totalDeadlineMs = idleGraceMs + countdownDurationMs;

  if (elapsedMs >= totalDeadlineMs) {
    return { phase: 'expired', remainingSeconds: 0 };
  }

  const remainingMs = totalDeadlineMs - elapsedMs;
  const remainingSeconds = Math.min(
    configuredSeconds,
    Math.max(1, Math.ceil(remainingMs / 1000))
  );
  return { phase: 'countdown', remainingSeconds };
}

export function formatCountdownBadge(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function useViewIdleReturn(options: {
  configuredSeconds: ChatAutoReturnSeconds;
  isPaused: boolean;
  onExpire: () => void;
}) {
  const { configuredSeconds, isPaused, onExpire } = options;
  const hasGlobalModalOpen = useUIStore(
    (s) => s.isSettingsOpen || s.isCreateSpaceOpen || s.moveSectionSpaceId !== null
  );
  const effectivePaused = isPaused || hasGlobalModalOpen;

  const lastActivityRef = React.useRef<number>(Date.now());
  const expiredRef = React.useRef<boolean>(false);
  const onExpireRef = React.useRef(onExpire);
  onExpireRef.current = onExpire;

  const [remainingSeconds, setRemainingSeconds] = React.useState<number | null>(null);

  const recordActivity = React.useCallback(() => {
    lastActivityRef.current = Date.now();
    expiredRef.current = false;
    setRemainingSeconds((prev) => (prev === null ? null : null));
  }, []);

  React.useEffect(() => {
    recordActivity();
  }, [configuredSeconds, effectivePaused, recordActivity]);

  React.useEffect(() => {
    if (!configuredSeconds || configuredSeconds <= 0 || effectivePaused) {
      setRemainingSeconds(null);
      return;
    }

    const evaluate = () => {
      if (expiredRef.current) return;
      const elapsed = Date.now() - lastActivityRef.current;
      const state = computeIdleCountdown(elapsed, configuredSeconds);

      if (state.phase === 'expired') {
        expiredRef.current = true;
        setRemainingSeconds(0);
        onExpireRef.current();
      } else if (state.phase === 'countdown') {
        setRemainingSeconds(state.remainingSeconds);
      } else {
        setRemainingSeconds(null);
      }
    };

    evaluate();
    const interval = setInterval(evaluate, 250);
    window.addEventListener('focus', evaluate);
    document.addEventListener('visibilitychange', evaluate);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', evaluate);
      document.removeEventListener('visibilitychange', evaluate);
    };
  }, [configuredSeconds, effectivePaused]);

  return { remainingSeconds, recordActivity };
}
