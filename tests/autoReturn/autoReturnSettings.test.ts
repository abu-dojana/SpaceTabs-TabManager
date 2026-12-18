import { beforeEach, describe, expect, it } from 'vitest';
import { installChromeMock } from '../driveSync/setupChromeMock';
import {
  DEFAULT_SETTINGS,
  formatAutoReturnDurationLabel,
  formatAutoReturnDurationSummary,
  getEffectiveAutoReturnSeconds,
  getUserSettings,
  normalizeUserSettings,
  setViewAutoReturn,
  updateAutoReturnUiSettings,
  updateUserSettings,
} from '@/services/settings';
import {
  IDLE_GRACE_MS,
  computeIdleCountdown,
  formatCountdownBadge,
} from '@/components/canvas/hooks/useViewIdleReturn';
import { hasFloatingGutterSpace } from '@/components/canvas/CanvasAutoReturnLayout';

const SETTINGS_STORAGE_KEY = 'spacetabs_user_settings';

describe('Per-View Auto-Return Settings, Migration & Countdown Helpers', () => {
  let env: ReturnType<typeof installChromeMock>;

  beforeEach(() => {
    env = installChromeMock();
  });

  it('uses the expected per-view defaults and UI visibility flags', async () => {
    expect(DEFAULT_SETTINGS.chatAutoReturnSeconds).toBe(15);
    expect(DEFAULT_SETTINGS.autoReturn).toEqual({
      views: {
        chat: { enabled: true, seconds: 15 },
        resources: { enabled: true, seconds: 30 },
        notes: { enabled: true, seconds: 15 },
        tasks: { enabled: true, seconds: 15 },
      },
      showBackToTabsButton: true,
      showInlineToggle: true,
    });

    const loaded = await getUserSettings();
    expect(loaded.autoReturn).toEqual(DEFAULT_SETTINGS.autoReturn);
    expect(loaded.chatAutoReturnSeconds).toBe(15);
  });

  it('seamlessly migrates legacy chatAutoReturnSeconds for upgrading users', async () => {
    // Legacy user had Chat set to 60s
    await env.chromeMock.storage.local.set({
      [SETTINGS_STORAGE_KEY]: { chatAutoReturnSeconds: 60 },
    });
    const migrated60 = await getUserSettings();
    expect(migrated60.chatAutoReturnSeconds).toBe(60);
    expect(migrated60.autoReturn.views.chat).toEqual({ enabled: true, seconds: 60 });
    expect(migrated60.autoReturn.views.resources).toEqual({ enabled: true, seconds: 30 });
    expect(migrated60.autoReturn.views.notes).toEqual({ enabled: true, seconds: 15 });
    expect(migrated60.autoReturn.views.tasks).toEqual({ enabled: true, seconds: 15 });

    // Legacy user had Chat set to Never (0)
    await env.chromeMock.storage.local.set({
      [SETTINGS_STORAGE_KEY]: { chatAutoReturnSeconds: 0 },
    });
    const migratedOff = await getUserSettings();
    expect(migratedOff.chatAutoReturnSeconds).toBe(0);
    expect(migratedOff.autoReturn.views.chat).toEqual({ enabled: false, seconds: 15 });

    // Corrupted / invalid value safely falls back
    const recovered = normalizeUserSettings({ chatAutoReturnSeconds: 999 as any });
    expect(recovered.chatAutoReturnSeconds).toBe(15);
    expect(recovered.autoReturn.views.chat).toEqual({ enabled: true, seconds: 15 });
  });

  it('preserves each view duration when toggled OFF and back ON, without affecting other views', async () => {
    await setViewAutoReturn('resources', { enabled: true, seconds: 120 });
    await setViewAutoReturn('notes', { enabled: true, seconds: 300 });
    await setViewAutoReturn('tasks', { enabled: true, seconds: 60 });

    // Turn Resources OFF -> effective seconds becomes 0, but remembered duration stays 120s
    const afterOff = await setViewAutoReturn('resources', { enabled: false });
    expect(afterOff.autoReturn.views.resources).toEqual({ enabled: false, seconds: 120 });
    expect(getEffectiveAutoReturnSeconds(afterOff.autoReturn.views.resources)).toBe(0);

    // Other views stay completely untouched
    expect(afterOff.autoReturn.views.notes).toEqual({ enabled: true, seconds: 300 });
    expect(afterOff.autoReturn.views.tasks).toEqual({ enabled: true, seconds: 60 });
    expect(afterOff.autoReturn.views.chat).toEqual({ enabled: true, seconds: 15 });

    // Turn Resources back ON -> automatically restores 120s
    const afterOn = await setViewAutoReturn('resources', { enabled: true });
    expect(afterOn.autoReturn.views.resources).toEqual({ enabled: true, seconds: 120 });
    expect(getEffectiveAutoReturnSeconds(afterOn.autoReturn.views.resources)).toBe(120);
  });

  it('keeps legacy chatAutoReturnSeconds bidirectionally synced with autoReturn.views.chat', async () => {
    const s1 = await setViewAutoReturn('chat', { enabled: true, seconds: 300 });
    expect(s1.chatAutoReturnSeconds).toBe(300);
    expect(s1.autoReturn.views.chat).toEqual({ enabled: true, seconds: 300 });

    const s2 = await setViewAutoReturn('chat', { enabled: false });
    expect(s2.chatAutoReturnSeconds).toBe(0);
    expect(s2.autoReturn.views.chat).toEqual({ enabled: false, seconds: 300 });

    const s3 = await updateUserSettings({ chatAutoReturnSeconds: 60 });
    expect(s3.chatAutoReturnSeconds).toBe(60);
    expect(s3.autoReturn.views.chat).toEqual({ enabled: true, seconds: 60 });
  });

  it('toggles inline UI visibility flags independently without altering view timers', async () => {
    await setViewAutoReturn('notes', { enabled: true, seconds: 60 });

    const hideToggleOnly = await updateAutoReturnUiSettings({ showInlineToggle: false });
    expect(hideToggleOnly.autoReturn.showBackToTabsButton).toBe(true);
    expect(hideToggleOnly.autoReturn.showInlineToggle).toBe(false);
    expect(hideToggleOnly.autoReturn.views.notes).toEqual({ enabled: true, seconds: 60 });

    const hideBoth = await updateAutoReturnUiSettings({ showBackToTabsButton: false });
    expect(hideBoth.autoReturn.showBackToTabsButton).toBe(false);
    expect(hideBoth.autoReturn.showInlineToggle).toBe(false);
    expect(hideBoth.autoReturn.views.notes).toEqual({ enabled: true, seconds: 60 });
  });

  it('computes two-stage countdown accurately for 15s through 5 min and checks floating gutter thresholds', () => {
    expect(computeIdleCountdown(IDLE_GRACE_MS - 1, 300)).toEqual({
      phase: 'grace',
      remainingSeconds: null,
    });
    expect(computeIdleCountdown(IDLE_GRACE_MS, 300)).toEqual({
      phase: 'countdown',
      remainingSeconds: 300,
    });
    expect(computeIdleCountdown(IDLE_GRACE_MS + 300_000, 300)).toEqual({
      phase: 'expired',
      remainingSeconds: 0,
    });

    expect(formatCountdownBadge(300)).toBe('5:00');
    expect(formatCountdownBadge(15)).toBe('15s');
    expect(formatAutoReturnDurationLabel(300)).toBe('5 min');
    expect(formatAutoReturnDurationSummary(60)).toBe('1 minute');
    expect(formatAutoReturnDurationSummary(300)).toBe('5 minutes');
    expect(formatAutoReturnDurationSummary(0)).toBe('Never');

    // Resources (832px inner) & Tasks (704px inner) gutter threshold checks
    expect(hasFloatingGutterSpace(1207, 832)).toBe(true);
    expect(hasFloatingGutterSpace(1050, 832)).toBe(false);
    expect(hasFloatingGutterSpace(1050, 704)).toBe(true);
    expect(hasFloatingGutterSpace(900, 704)).toBe(false);
  });
});
