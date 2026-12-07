import { beforeEach, describe, expect, it } from 'vitest';
import { installChromeMock } from '../driveSync/setupChromeMock';
import {
  addChatShortcut,
  cacheChatShortcutFavicon,
  closeChatTab,
  deleteChatShortcut,
  findMatchingWindowTab,
  getChatShortcuts,
  matchesChatShortcutUrl,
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

describe('Global Chat & AI Speed Dial Service & Idle Auto-Return Timer', () => {
  let env: ReturnType<typeof installChromeMock>;

  beforeEach(() => {
    env = installChromeMock();
  });

  it('seeds curated AI and Messaging shortcuts, caches live favicons, and supports CRUD + reorder + reset', async () => {
    const initial = await getChatShortcuts();
    expect(initial.length).toBe(13);
    expect(initial.some((s) => s.title === 'ChatGPT' && s.category === 'ai')).toBe(true);
    expect(initial.some((s) => s.title === 'WhatsApp' && s.category === 'messaging')).toBe(true);

    const added = await addChatShortcut({
      title: 'NotebookLM',
      url: 'notebooklm.google.com',
      category: 'ai',
    });
    expect(added.url).toBe('https://notebooklm.google.com/');

    await cacheChatShortcutFavicon(added.id, 'https://notebooklm.google.com/favicon.ico');
    expect((await getChatShortcuts()).find((s) => s.id === added.id)?.favIconUrl).toBe(
      'https://notebooklm.google.com/favicon.ico'
    );

    await updateChatShortcut(added.id, {
      title: 'Google NotebookLM',
      url: 'https://notebooklm.google.com',
      category: 'ai',
      emoji: '📓',
    });

    const afterUpdate = await getChatShortcuts();
    const updated = afterUpdate.find((s) => s.id === added.id)!;
    expect(updated.title).toBe('Google NotebookLM');
    expect(updated.emoji).toBe('📓');

    await reorderChatShortcuts(added.id, initial[0].id);
    expect((await getChatShortcuts())[0].id).toBe(added.id);

    await deleteChatShortcut(added.id);
    expect((await getChatShortcuts()).some((s) => s.id === added.id)).toBe(false);

    const restored = await resetDefaultChatShortcuts();
    expect(restored.length).toBe(13);
  });

  it('matches redirected chat & AI URLs accurately while isolating shared multi-product hosts', () => {
    expect(matchesChatShortcutUrl('https://chatgpt.com', 'https://chatgpt.com/c/674f8a-123')).toBe(
      true
    );
    expect(
      matchesChatShortcutUrl('https://chatgpt.com', 'https://chat.openai.com/c/legacy-id')
    ).toBe(true);
    expect(
      matchesChatShortcutUrl(
        'https://gemini.google.com/app',
        'https://gemini.google.com/u/1/app/9b12c'
      )
    ).toBe(true);
    expect(
      matchesChatShortcutUrl('https://discord.com/app', 'https://discord.com/channels/@me/12345')
    ).toBe(true);
    expect(
      matchesChatShortcutUrl('https://www.messenger.com', 'https://messenger.com/e2ee/t/99999')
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
    expect(
      matchesChatShortcutUrl(
        'https://mail.google.com/chat',
        'https://mail.google.com/chat/u/0/#chat/home'
      )
    ).toBe(true);
    expect(matchesChatShortcutUrl('https://x.com/i/grok', 'https://x.com/home')).toBe(false);
    expect(matchesChatShortcutUrl('https://x.com/i/grok', 'https://x.com/i/grok?conversation=1')).toBe(
      true
    );
  });

  it('executes quiet pin on closed click, toggles unpin/re-pin on existing tab without duplicating, and closes cleanly', async () => {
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
        const tab: chrome.tabs.Tab = {
          id: nextId++,
          windowId: props.windowId ?? 10,
          index: liveTabs.length,
          pinned: Boolean(props.pinned),
          active: Boolean(props.active),
          url: props.url || '',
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

    const shortcuts = await getChatShortcuts();
    const chatgpt = shortcuts.find((s) => s.id === 'preset-chatgpt')!;

    let match = findMatchingWindowTab(chatgpt.url, liveTabs);
    expect(match).toBeUndefined();
    expect(await toggleChatShortcutTab(chatgpt, match, 10)).toBe('pinned');
    expect(liveTabs).toHaveLength(2);
    expect(liveTabs[1].pinned).toBe(true);
    expect(liveTabs[1].active).toBe(false);

    match = findMatchingWindowTab(chatgpt.url, liveTabs);
    expect(await toggleChatShortcutTab(chatgpt, match, 10)).toBe('unpinned');
    expect(liveTabs[1].pinned).toBe(false);

    match = findMatchingWindowTab(chatgpt.url, liveTabs);
    expect(await toggleChatShortcutTab(chatgpt, match, 10)).toBe('pinned');
    expect(liveTabs).toHaveLength(2);
    expect(liveTabs[1].pinned).toBe(true);

    await closeChatTab(liveTabs[1].id!);
    expect(liveTabs).toHaveLength(1);
  });

  it('enforces 15s idle grace period before starting 15s/30s/1m/2m countdown and honors Never (0)', () => {
    // Never (0) disables countdown permanently
    expect(computeChatIdleCountdown(999_999, 0)).toEqual({
      phase: 'disabled',
      remainingSeconds: null,
    });

    // During first 15s of inactivity -> grace phase (no visible timer on button)
    expect(computeChatIdleCountdown(0, 30)).toEqual({
      phase: 'grace',
      remainingSeconds: null,
    });
    expect(computeChatIdleCountdown(CHAT_IDLE_GRACE_MS - 1, 30)).toEqual({
      phase: 'grace',
      remainingSeconds: null,
    });

    // At exactly 15s of inactivity -> 30s countdown begins!
    expect(computeChatIdleCountdown(CHAT_IDLE_GRACE_MS, 30)).toEqual({
      phase: 'countdown',
      remainingSeconds: 30,
    });
    expect(computeChatIdleCountdown(CHAT_IDLE_GRACE_MS + 10_200, 30)).toEqual({
      phase: 'countdown',
      remainingSeconds: 20,
    });

    // At 15s + 30s = 45s -> expires and returns to Tabs
    expect(computeChatIdleCountdown(CHAT_IDLE_GRACE_MS + 30_000, 30)).toEqual({
      phase: 'expired',
      remainingSeconds: 0,
    });

    // 2 min (120s) formatting check
    const twoMinStart = computeChatIdleCountdown(CHAT_IDLE_GRACE_MS + 1_000, 120);
    expect(twoMinStart).toEqual({ phase: 'countdown', remainingSeconds: 119 });
    expect(formatCountdownBadge(119)).toBe('1:59');
    expect(formatCountdownBadge(28)).toBe('28s');
  });
});
