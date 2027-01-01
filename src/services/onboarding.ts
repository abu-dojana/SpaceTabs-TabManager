export const ONBOARDING_STORAGE_KEY = 'spacetabs_onboarding_state';

export interface OnboardingState {
  completed: boolean;
  completedAt?: number;
}

export function normalizeOnboardingState(raw: unknown): OnboardingState {
  if (!raw || typeof raw !== 'object') {
    return { completed: false };
  }
  const obj = raw as Record<string, unknown>;
  const completed = obj.completed === true;
  const completedAt =
    typeof obj.completedAt === 'number' && Number.isFinite(obj.completedAt)
      ? obj.completedAt
      : undefined;
  return completedAt !== undefined ? { completed, completedAt } : { completed };
}

export async function clearOnboardingActionBadge(): Promise<void> {
  try {
    await chrome.action?.setBadgeText?.({ text: '' });
  } catch {
    // Ignore if action API is unavailable in current context
  }
}

export async function getOnboardingState(): Promise<OnboardingState> {
  try {
    const data = await chrome.storage.local.get(ONBOARDING_STORAGE_KEY);
    return normalizeOnboardingState(data?.[ONBOARDING_STORAGE_KEY]);
  } catch {
    return { completed: false };
  }
}

export async function resetOnboardingState(): Promise<OnboardingState> {
  const next: OnboardingState = { completed: false };
  try {
    await chrome.storage.local.set({ [ONBOARDING_STORAGE_KEY]: next });
  } catch (err) {
    console.warn('Failed to reset onboarding state:', err);
  }
  return next;
}

export async function completeOnboarding(): Promise<OnboardingState> {
  const next: OnboardingState = {
    completed: true,
    completedAt: Date.now(),
  };
  try {
    await chrome.storage.local.set({ [ONBOARDING_STORAGE_KEY]: next });
  } catch (err) {
    console.warn('Failed to save onboarding completion:', err);
  }
  await clearOnboardingActionBadge();
  return next;
}
