import { beforeEach, describe, expect, it } from 'vitest';
import { installChromeMock } from '../driveSync/setupChromeMock';
import {
  CHAT_SHORTCUTS_STORAGE_KEY,
  addChatShortcut,
  cacheChatShortcutFavicon,
  closeChatTab,
  deleteChatShortcut,
  findMatchingWindowTab,
  getChatShortcuts,
  getWindowChatTabBindings,
  matchShortcutsToWindowTabs,
  matchesChatShortcutUrl,
  moveChatShortcutToCategory,
  reorderChatShortcuts,
  resetDefaultChatShortcuts,
  toggleChatShortcutTab,
  updateChatShortcut,
} from '@/services/chat/chatShortcuts';
import {
  CHAT_IDLE_GRACE_MS,
  computeChatIdleCountdown,
  formatCountdownBadge,
} from '@/components/canvas/chat/useChatIdleReturn';
import { DEFAULT_ACCENT_COLOR, DEFAULT_SETTINGS } from '@/services/settings';
import { getContrastTextColor } from '@/utils/color';

describe('Global Chat, AI & Custom Speed Dial Service, Redirect Matching & Defaults', () => {
  let env: ReturnType<typeof installChromeMock>;

  beforeEach(() => {
    env = installChromeMock();
  });

  it('defaults theme to All Dark + Obsidian Charcoal + Warm Peach with crisp contrast text', () => {
    expect(DEFAULT_SETTINGS.sidebarTheme).toBe('dark');
    expect(DEFAULT_SETTINGS.dashboardTheme).toBe('dark');
    expect(DEFAULT_SETTINGS.darkPalette).toBe('obsidian');
    expect(DEFAULT_SETTINGS.accentColor).toBe('#f5be86');
    expect(DEFAULT_SETTINGS.accentColor).toBe(DEFAULT_ACCENT_COLOR);
    expect(getContrastTextColor('#f5be86')).toBe('#18130d');
    expect(getContrastTextColor('#2563eb')).toBe('#ffffff');
    expect(getContrastTextColor('#f43f5e')).toBe('#ffffff');
  });

  it('seeds curated presets (with copilot.com, without perplexity), preserves Custom sites on Reset, and migrates legacy stored presets', async () => {
    const initial = await getChatShortcuts();
    expect(initial.length).toBe(12);
    expect(initial.some((s) => s.id === 'preset-perplexity')).toBe(false);
    expect(initial.filter((s) => s.category === 'ai').length).toBe(6);
    expect(initial.filter((s) => s.category === 'messaging').length).toBe(6);
    expect(initial.find((s) => s.id === 'preset-copilot')?.url).toBe('https://copilot.com');
    expect(initial.some((s) => s.title === 'ChatGPT' && s.category === 'ai')).toBe(true);
    expect(initial.some((s) => s.title === 'WhatsApp' && s.category === 'messaging')).toBe(true);

    // Add a Custom site and verify Reset preserves Custom sites while restoring presets
    const customSite = await addChatShortcut({
      title: 'YouTube Music',
      url: 'music.youtube.com',
      category: 'custom',
    });
    expect(customSite.category).toBe('custom');
    expect(customSite.url).toBe('https://music.youtube.com/');

    await cacheChatShortcutFavicon(customSite.id, 'https://music.youtube.com/favicon.ico');
    expect((await getChatShortcuts()).find((s) => s.id === customSite.id)?.favIconUrl).toBe(
      'https://music.youtube.com/favicon.ico'
    );

    await updateChatShortcut(customSite.id, {
      title: 'YT Music',
      url: 'https://music.youtube.com',
      category: 'custom',
      emoji: '🎵',
    });

    const updated = (await getChatShortcuts()).find((s) => s.id === customSite.id)!;
    expect(updated.title).toBe('YT Music');
    expect(updated.emoji).toBe('🎵');

    // Delete one AI preset, then Reset -> 12 presets come back AND Custom site is preserved!
    await deleteChatShortcut('preset-grok');
    expect((await getChatShortcuts()).some((s) => s.id === 'preset-grok')).toBe(false);

    const restored = await resetDefaultChatShortcuts();
    expect(restored.length).toBe(13);
    expect(restored.some((s) => s.id === customSite.id && s.category === 'custom')).toBe(true);
    expect(restored.some((s) => s.id === 'preset-grok')).toBe(true);
    expect(restored.some((s) => s.id === 'preset-perplexity')).toBe(false);

    // Move custom site across categories and back
    await moveChatShortcutToCategory(customSite.id, 'ai');
    expect((await getChatShortcuts()).find((s) => s.id === customSite.id)?.category).toBe('ai');
    await moveChatShortcutToCategory(customSite.id, 'custom');
    expect((await getChatShortcuts()).find((s) => s.id === customSite.id)?.category).toBe('custom');

    await reorderChatShortcuts(customSite.id, restored[2].id);
    await deleteChatShortcut(customSite.id);
    expect((await getChatShortcuts()).length).toBe(12);

    // Verify seamless migration of legacy stored preset-copilot URL and removal of retired preset-perplexity
    const legacyList = [
      ...(await getChatShortcuts()).map((s) =>
        s.id === 'preset-copilot' ? { ...s, url: 'https://copilot.microsoft.com' } : s
      ),
      {
        id: 'preset-perplexity',
        title: 'Perplexity',
        url: 'https://www.perplexity.ai',
        category: 'ai' as const,
        order: 99,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    await env.chromeMock.storage.local.set({ [CHAT_SHORTCUTS_STORAGE_KEY]: legacyList });
    const afterMigration = await getChatShortcuts();
    expect(afterMigration.find((s) => s.id === 'preset-copilot')?.url).toBe('https://copilot.com');
    expect(afterMigration.some((s) => s.id === 'preset-perplexity')).toBe(false);
    expect(afterMigration.length).toBe(12);
  });

  it('matches Microsoft Copilot redirects (copilot.com, copilot.microsoft.com, cloud.microsoft, SSO) and Custom site aliases accurately', () => {
    // Microsoft Copilot ecosystem redirects
    for (const shortcutUrl of ['https://copilot.com', 'https://copilot.microsoft.com']) {
      expect(matchesChatShortcutUrl(shortcutUrl, 'https://copilot.com/chats/abc123')).toBe(true);
      expect(matchesChatShortcutUrl(shortcutUrl, 'https://copilot.microsoft.com/?showconv=1')).toBe(
        true
      );
      expect(matchesChatShortcutUrl(shortcutUrl, 'https://copilot.cloud.microsoft/')).toBe(true);
      expect(matchesChatShortcutUrl(shortcutUrl, 'https://m365.cloud.microsoft/chat')).toBe(true);
      expect(matchesChatShortcutUrl(shortcutUrl, 'https://www.bing.com/chat?q=hello')).toBe(true);
      expect(
        matchesChatShortcutUrl(
          shortcutUrl,
          'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?redirect_uri=https%3A%2F%2Fcopilot.microsoft.com%2F'
        )
      ).toBe(true);
      // Must NOT match unrelated Bing web search or non-chat M365 apps page
      expect(matchesChatShortcutUrl(shortcutUrl, 'https://www.bing.com/search?q=weather')).toBe(
        false
      );
      expect(matchesChatShortcutUrl(shortcutUrl, 'https://m365.cloud.microsoft/apps')).toBe(false);
    }

    // Standard presets & Custom site domain redirects (Gmail, Outlook, Teams, X)
    expect(matchesChatShortcutUrl('https://chatgpt.com', 'https://chat.openai.com/c/legacy-id')).toBe(
      true
    );
    expect(
      matchesChatShortcutUrl(
        'https://gemini.google.com/app',
        'https://gemini.google.com/u/1/app/9b12c'
      )
    ).toBe(true);
    expect(matchesChatShortcutUrl('https://gmail.com', 'https://mail.google.com/mail/u/0/#inbox')).toBe(
      true
    );
    expect(
      matchesChatShortcutUrl('https://outlook.com', 'https://outlook.office.com/mail/inbox')
    ).toBe(true);
    expect(
      matchesChatShortcutUrl('https://teams.microsoft.com', 'https://teams.cloud.microsoft/v2/')
    ).toBe(true);
    expect(
      matchesChatShortcutUrl(
        'https://claude.ai/new',
        'chrome-extension://testext/suspended.html?url=https%3A%2F%2Fclaude.ai%2Fchat%2Fabc'
      )
    ).toBe(true);

    // Shared multi-app hosts MUST isolate paths (e.g. Gmail must NOT match Google Chat!)
    expect(
      matchesChatShortcutUrl(
        'https://mail.google.com/chat',
        'https://mail.google.com/mail/u/0/#inbox'
      )
    ).toBe(false);
    expect(matchesChatShortcutUrl('https://x.com/i/grok', 'https://x.com/home')).toBe(false);
    expect(matchesChatShortcutUrl('https://x.com/i/grok', 'https://twitter.com/i/grok')).toBe(true);
  });

  it('tracks session tab-ID bindings across arbitrary cross-domain redirects and toggles pin/unpin/close cleanly', async () => {
    const liveTabs: chrome.tabs.Tab[] = [
      {
        id: 1,
        windowId: 10,
        index: 0,
        pinned: true,
        active: true,
        url: 'chrome-extension://testext/dashboard.html',
      } as chrome.tabs.Tab,
    ];
    let nextId = 50;

    env.chromeMock.tabs = {
      create: async (props: chrome.tabs.CreateProperties) => {
        // Simulate an immediate cross-domain SSO redirect onto an completely different domain!
        const redirectedUrl =
          props.url === 'https://portal.university.edu/'
            ? 'https://sso.campus-idp.org/saml/login'
            : props.url || '';
        const tab: chrome.tabs.Tab = {
          id: nextId++,
          windowId: props.windowId ?? 10,
          index: liveTabs.length,
          pinned: Boolean(props.pinned),
          active: Boolean(props.active),
          url: redirectedUrl,
        } as chrome.tabs.Tab;
        liveTabs.push(tab);
        return tab;
      },
      update: async (tabId: number, props: chrome.tabs.UpdateProperties) => {
        const found = liveTabs.find((t) => t.id === tabId)!;
        if (props.pinned !== undefined) found.pinned = props.pinned;
        if (props.active !== undefined) found.active = props.active;
        return found;
      },
      remove: async (tabId: number) => {
        const idx = liveTabs.findIndex((t) => t.id === tabId);
        if (idx !== -1) liveTabs.splice(idx, 1);
      },
    };

    const customPortal = await addChatShortcut({
      title: 'University Portal',
      url: 'https://portal.university.edu',
      category: 'custom',
    });
    const shortcuts = await getChatShortcuts();

    // Click Custom Portal -> spawns tab 50 which immediately redirects to sso.campus-idp.org
    let bindings = await getWindowChatTabBindings(10);
    let matchMap = matchShortcutsToWindowTabs(shortcuts, liveTabs, bindings);
    expect(matchMap.get(customPortal.id)).toBeUndefined();

    expect(await toggleChatShortcutTab(customPortal, undefined, 10)).toBe('pinned');
    expect(liveTabs).toHaveLength(2);
    expect(liveTabs[1].url).toBe('https://sso.campus-idp.org/saml/login');

    // Despite the cross-domain redirect, session tab-ID binding recognizes tab 50 as pinned!
    bindings = await getWindowChatTabBindings(10);
    matchMap = matchShortcutsToWindowTabs(shortcuts, liveTabs, bindings);
    const matchedPortalTab = matchMap.get(customPortal.id);
    expect(matchedPortalTab?.id).toBe(50);
    expect(matchedPortalTab?.pinned).toBe(true);

    // Clicking again unpins tab 50 instead of opening a duplicate tab!
    expect(await toggleChatShortcutTab(customPortal, matchedPortalTab, 10)).toBe('unpinned');
    expect(liveTabs).toHaveLength(2);
    expect(liveTabs[1].pinned).toBe(false);

    // Clicking again re-pins tab 50
    const unpinnedMatch = findMatchingWindowTab(customPortal.url, liveTabs, undefined, bindings[customPortal.id]);
    expect(await toggleChatShortcutTab(customPortal, unpinnedMatch, 10)).toBe('pinned');
    expect(liveTabs[1].pinned).toBe(true);

    await closeChatTab(liveTabs[1].id!);
    expect(liveTabs).toHaveLength(1);
  });

  it('enforces 15s idle grace period before starting 15s/30s/1m/2m countdown and honors Never (0)', () => {
    expect(computeChatIdleCountdown(999_999, 0)).toEqual({
      phase: 'disabled',
      remainingSeconds: null,
    });
    expect(computeChatIdleCountdown(0, 30)).toEqual({
      phase: 'grace',
      remainingSeconds: null,
    });
    expect(computeChatIdleCountdown(CHAT_IDLE_GRACE_MS - 1, 30)).toEqual({
      phase: 'grace',
      remainingSeconds: null,
    });
    expect(computeChatIdleCountdown(CHAT_IDLE_GRACE_MS, 30)).toEqual({
      phase: 'countdown',
      remainingSeconds: 30,
    });
    expect(computeChatIdleCountdown(CHAT_IDLE_GRACE_MS + 30_000, 30)).toEqual({
      phase: 'expired',
      remainingSeconds: 0,
    });
    expect(formatCountdownBadge(119)).toBe('1:59');
    expect(formatCountdownBadge(28)).toBe('28s');
  });
});
