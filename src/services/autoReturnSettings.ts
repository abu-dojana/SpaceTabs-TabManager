export type AutoReturnView = 'chat' | 'resources' | 'notes' | 'tasks';
export type AutoReturnDurationSeconds = 15 | 30 | 60 | 120 | 300;
export type ChatAutoReturnSeconds = 0 | AutoReturnDurationSeconds;

export const AUTO_RETURN_VIEWS: readonly AutoReturnView[] = [
  'chat',
  'resources',
  'notes',
  'tasks',
];

export const VALID_AUTO_RETURN_DURATIONS: readonly AutoReturnDurationSeconds[] = [
  15,
  30,
  60,
  120,
  300,
];

export const VALID_CHAT_AUTO_RETURN_SECONDS: readonly ChatAutoReturnSeconds[] = [
  15,
  30,
  60,
  120,
  300,
  0,
];

export interface ViewAutoReturnConfig {
  enabled: boolean;
  seconds: AutoReturnDurationSeconds;
}

export interface AutoReturnSettings {
  views: Record<AutoReturnView, ViewAutoReturnConfig>;
  showBackToTabsButton: boolean;
  showInlineToggle: boolean;
}

export const DEFAULT_AUTO_RETURN_SETTINGS: AutoReturnSettings = {
  views: {
    chat: { enabled: true, seconds: 15 },
    resources: { enabled: true, seconds: 30 },
    notes: { enabled: true, seconds: 15 },
    tasks: { enabled: true, seconds: 15 },
  },
  showBackToTabsButton: true,
  showInlineToggle: true,
};

export function isValidAutoReturnDuration(value: unknown): value is AutoReturnDurationSeconds {
  return (
    typeof value === 'number' &&
    (VALID_AUTO_RETURN_DURATIONS as readonly number[]).includes(value)
  );
}

export function isValidChatAutoReturnSeconds(value: unknown): value is ChatAutoReturnSeconds {
  return (
    typeof value === 'number' &&
    (VALID_CHAT_AUTO_RETURN_SECONDS as readonly number[]).includes(value)
  );
}

export function getEffectiveAutoReturnSeconds(
  config: ViewAutoReturnConfig | undefined
): ChatAutoReturnSeconds {
  if (!config || !config.enabled) return 0;
  return isValidAutoReturnDuration(config.seconds) ? config.seconds : 15;
}

export function formatAutoReturnDurationLabel(seconds: ChatAutoReturnSeconds): string {
  if (seconds === 0) return 'Never';
  if (seconds < 60) return `${seconds}s`;
  const mins = seconds / 60;
  return `${mins} min`;
}

export function formatAutoReturnDurationSummary(seconds: ChatAutoReturnSeconds): string {
  if (seconds === 0) return 'Never';
  if (seconds < 60) return `${seconds} seconds`;
  const mins = seconds / 60;
  return mins === 1 ? '1 minute' : `${mins} minutes`;
}

function normalizeViewConfig(
  raw: unknown,
  fallback: ViewAutoReturnConfig
): ViewAutoReturnConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }
  const obj = raw as Partial<ViewAutoReturnConfig>;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : fallback.enabled,
    seconds: isValidAutoReturnDuration(obj.seconds) ? obj.seconds : fallback.seconds,
  };
}

/**
 * Normalizes persisted auto-return settings and migrates legacy `chatAutoReturnSeconds`
 * seamlessly for existing users upgrading from v1.8.0.
 */
export function normalizeAutoReturnSettings(
  rawAutoReturn: unknown,
  legacyChatSeconds?: unknown
): AutoReturnSettings {
  const rawObj =
    rawAutoReturn && typeof rawAutoReturn === 'object'
      ? (rawAutoReturn as Partial<AutoReturnSettings>)
      : undefined;
  const rawViews =
    rawObj?.views && typeof rawObj.views === 'object'
      ? (rawObj.views as Partial<Record<AutoReturnView, unknown>>)
      : undefined;

  let chatConfig: ViewAutoReturnConfig;
  if (rawViews && rawViews.chat !== undefined) {
    chatConfig = normalizeViewConfig(rawViews.chat, DEFAULT_AUTO_RETURN_SETTINGS.views.chat);
  } else if (isValidChatAutoReturnSeconds(legacyChatSeconds)) {
    chatConfig =
      legacyChatSeconds === 0
        ? { enabled: false, seconds: DEFAULT_AUTO_RETURN_SETTINGS.views.chat.seconds }
        : { enabled: true, seconds: legacyChatSeconds };
  } else {
    chatConfig = { ...DEFAULT_AUTO_RETURN_SETTINGS.views.chat };
  }

  return {
    views: {
      chat: chatConfig,
      resources: normalizeViewConfig(
        rawViews?.resources,
        DEFAULT_AUTO_RETURN_SETTINGS.views.resources
      ),
      notes: normalizeViewConfig(
        rawViews?.notes,
        DEFAULT_AUTO_RETURN_SETTINGS.views.notes
      ),
      tasks: normalizeViewConfig(
        rawViews?.tasks,
        DEFAULT_AUTO_RETURN_SETTINGS.views.tasks
      ),
    },
    showBackToTabsButton:
      typeof rawObj?.showBackToTabsButton === 'boolean'
        ? rawObj.showBackToTabsButton
        : DEFAULT_AUTO_RETURN_SETTINGS.showBackToTabsButton,
    showInlineToggle:
      typeof rawObj?.showInlineToggle === 'boolean'
        ? rawObj.showInlineToggle
        : DEFAULT_AUTO_RETURN_SETTINGS.showInlineToggle,
  };
}
