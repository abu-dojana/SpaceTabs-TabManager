import { decodeRealUrl, isSystemOrExtensionUrl, isValidWebFavicon } from '@/utils/urlFilter';
import {
  buildDefaultChatShortcuts,
  inferPresetFromUrl,
  type ChatCategory,
  type ChatShortcut,
} from './chatPresets';

export const CHAT_SHORTCUTS_STORAGE_KEY = 'spacetabs_chat_shortcuts';
export const CHAT_TAB_BINDINGS_SESSION_KEY = 'spacetabs_chat_tab_bindings';

export type WindowChatTabBindings = Record<string, number>;

const HOST_ALIASES: Record<string, string> = {
  'chat.openai.com': 'chatgpt.com',
  'copilot.microsoft.com': 'copilot.com',
  'copilot.cloud.microsoft': 'copilot.com',
  'ptb.discord.com': 'discord.com',
  'canary.discord.com': 'discord.com',
  'webk.telegram.org': 'web.telegram.org',
  'webz.telegram.org': 'web.telegram.org',
  'outlook.live.com': 'outlook.com',
  'outlook.office.com': 'outlook.com',
  'outlook.office365.com': 'outlook.com',
  'outlook.cloud.microsoft': 'outlook.com',
  'teams.live.com': 'teams.microsoft.com',
  'teams.cloud.microsoft': 'teams.microsoft.com',
  'twitter.com': 'x.com',
};

const SHARED_MULTI_APP_HOSTS = new Set([
  'mail.google.com',
  'facebook.com',
  'm.facebook.com',
  'x.com',
  'google.com',
  'microsoft.com',
  'm365.cloud.microsoft',
  'bing.com',
]);

const AUTH_REDIRECT_HOSTS = new Set([
  'login.microsoftonline.com',
  'login.live.com',
  'account.live.com',
  'accounts.google.com',
]);

const AUTH_REDIRECT_PARAMS = ['ru', 'wreply', 'redirect_uri', 'continue', 'return_to', 'RelayState'];

let writeQueue: Promise<void> = Promise.resolve();

export function normalizeShortcutUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) throw new Error('URL is required.');
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withProtocol);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  return parsed.toString();
}

function canonicalHost(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  return HOST_ALIASES[clean] || clean;
}

function extractPathSegments(pathname: string): string[] {
  return pathname
    .toLowerCase()
    .split('/')
    .filter((seg) => Boolean(seg) && !/^u$|^\d+$/.test(seg));
}

function isCopilotM365Url(u: URL): boolean {
  const path = u.pathname.toLowerCase();
  return path === '/' || path.startsWith('/chat') || u.search.toLowerCase().includes('copilot');
}

function isCopilotBingUrl(u: URL): boolean {
  return /^\/(chat|copilot)/i.test(u.pathname);
}

function isGmailMailUrl(u: URL): boolean {
  const path = u.pathname.toLowerCase();
  return path === '/' || path.startsWith('/mail');
}

function areCrossHostEquivalentProducts(
  target: URL,
  candidate: URL,
  targetHost: string,
  candidateHost: string
): boolean {
  const bothSlack =
    (targetHost === 'app.slack.com' || targetHost.endsWith('.slack.com')) &&
    (candidateHost === 'app.slack.com' || candidateHost.endsWith('.slack.com'));
  if (bothSlack) return true;

  // Microsoft Copilot <-> m365.cloud.microsoft/chat or bing.com/chat
  if (
    targetHost === 'copilot.com' &&
    ((candidateHost === 'm365.cloud.microsoft' && isCopilotM365Url(candidate)) ||
      (candidateHost === 'bing.com' && isCopilotBingUrl(candidate)))
  ) {
    return true;
  }
  if (
    candidateHost === 'copilot.com' &&
    ((targetHost === 'm365.cloud.microsoft' && isCopilotM365Url(target)) ||
      (targetHost === 'bing.com' && isCopilotBingUrl(target)))
  ) {
    return true;
  }

  // gmail.com <-> mail.google.com/mail/*
  if (targetHost === 'gmail.com' && candidateHost === 'mail.google.com' && isGmailMailUrl(candidate)) {
    return true;
  }
  if (candidateHost === 'gmail.com' && targetHost === 'mail.google.com' && isGmailMailUrl(target)) {
    return true;
  }

  return false;
}

function matchesChatShortcutUrlInternal(
  shortcutUrl: string,
  candidateTabUrl: string,
  allowAuthRedirect: boolean
): boolean {
  if (!shortcutUrl || !candidateTabUrl) return false;
  const realCandidate = decodeRealUrl(candidateTabUrl);
  if (!realCandidate || isSystemOrExtensionUrl(realCandidate)) return false;

  try {
    const target = new URL(normalizeShortcutUrl(shortcutUrl));
    const candidate = new URL(realCandidate);

    const targetHost = canonicalHost(target.hostname);
    const candidateHost = canonicalHost(candidate.hostname);

    if (targetHost !== candidateHost) {
      if (areCrossHostEquivalentProducts(target, candidate, targetHost, candidateHost)) {
        return true;
      }
      if (allowAuthRedirect && AUTH_REDIRECT_HOSTS.has(candidateHost)) {
        for (const key of AUTH_REDIRECT_PARAMS) {
          const val = candidate.searchParams.get(key);
          if (val && /^https?:\/\//i.test(val)) {
            if (matchesChatShortcutUrlInternal(shortcutUrl, val, false)) return true;
          }
        }
      }
      return false;
    }

    if (SHARED_MULTI_APP_HOSTS.has(targetHost)) {
      const targetSegs = extractPathSegments(target.pathname);
      const candidateSegs = extractPathSegments(candidate.pathname);
      if (targetSegs.length === 0) return candidateSegs.length === 0;
      return targetSegs.every((seg, idx) => candidateSegs[idx] === seg);
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Matches a Chat Speed Dial shortcut URL against a live browser tab URL, handling
 * cross-domain product redirects (e.g. copilot.microsoft.com -> copilot.com / m365.cloud.microsoft)
 * and SSO sign-in redirects while isolating shared multi-product hosts.
 */
export function matchesChatShortcutUrl(shortcutUrl: string, candidateTabUrl: string): boolean {
  return matchesChatShortcutUrlInternal(shortcutUrl, candidateTabUrl, true);
}

export function findMatchingWindowTab(
  shortcutUrl: string,
  windowTabs: chrome.tabs.Tab[],
  dashboardUrl?: string,
  boundTabId?: number
): chrome.tabs.Tab | undefined {
  if (typeof boundTabId === 'number') {
    const bound = windowTabs.find((bt) => {
      if (bt.id !== boundTabId) return false;
      const raw = bt.url || bt.pendingUrl || '';
      if (dashboardUrl && raw.startsWith(dashboardUrl)) return false;
      return true;
    });
    if (bound) return bound;
  }
  const matches = windowTabs.filter((bt) => {
    const raw = bt.url || bt.pendingUrl || '';
    if (!raw) return false;
    if (dashboardUrl && raw.startsWith(dashboardUrl)) return false;
    return matchesChatShortcutUrl(shortcutUrl, raw);
  });
  return matches.find((bt) => bt.pinned) || matches[0];
}

/**
 * Matches all shortcuts against `windowTabs`, honoring explicit per-window session tab-ID
 * bindings first (for arbitrary cross-domain redirects) and preventing duplicate tab claims.
 */
export function matchShortcutsToWindowTabs(
  shortcuts: ChatShortcut[],
  windowTabs: chrome.tabs.Tab[],
  bindings: WindowChatTabBindings = {},
  dashboardUrl?: string
): Map<string, chrome.tabs.Tab | undefined> {
  const result = new Map<string, chrome.tabs.Tab | undefined>();
  const claimedTabIds = new Set<number>();

  // Pass 1: Explicit session tab-ID bindings created when clicking a Speed Dial tile
  for (const sc of shortcuts) {
    const boundId = bindings[sc.id];
    if (typeof boundId !== 'number' || claimedTabIds.has(boundId)) continue;
    const boundTab = windowTabs.find((bt) => {
      if (bt.id !== boundId) return false;
      const raw = bt.url || bt.pendingUrl || '';
      if (dashboardUrl && raw.startsWith(dashboardUrl)) return false;
      return true;
    });
    if (boundTab && typeof boundTab.id === 'number') {
      claimedTabIds.add(boundTab.id);
      result.set(sc.id, boundTab);
    }
  }

  // Pass 2: URL & redirect matching across unclaimed tabs (preferring pinned tabs)
  for (const sc of shortcuts) {
    if (result.has(sc.id)) continue;
    const candidates = windowTabs.filter((bt) => {
      if (typeof bt.id === 'number' && claimedTabIds.has(bt.id)) return false;
      const raw = bt.url || bt.pendingUrl || '';
      if (!raw) return false;
      if (dashboardUrl && raw.startsWith(dashboardUrl)) return false;
      return matchesChatShortcutUrl(sc.url, raw);
    });
    const best = candidates.find((bt) => bt.pinned) || candidates[0];
    if (best && typeof best.id === 'number') {
      claimedTabIds.add(best.id);
    }
    result.set(sc.id, best);
  }

  return result;
}

export async function getWindowChatTabBindings(windowId: number): Promise<WindowChatTabBindings> {
  try {
    const res = await chrome.storage?.session?.get(CHAT_TAB_BINDINGS_SESSION_KEY);
    const all = res?.[CHAT_TAB_BINDINGS_SESSION_KEY];
    if (all && typeof all === 'object' && all[String(windowId)]) {
      return { ...all[String(windowId)] };
    }
  } catch {}
  return {};
}

export async function bindWindowChatShortcutTab(
  windowId: number,
  shortcutId: string,
  tabId: number | null
): Promise<void> {
  try {
    const res = await chrome.storage?.session?.get(CHAT_TAB_BINDINGS_SESSION_KEY);
    const all: Record<string, WindowChatTabBindings> = {
      ...(res?.[CHAT_TAB_BINDINGS_SESSION_KEY] || {}),
    };
    const winKey = String(windowId);
    const winMap: WindowChatTabBindings = { ...(all[winKey] || {}) };
    if (tabId === null) {
      delete winMap[shortcutId];
    } else {
      winMap[shortcutId] = tabId;
    }
    all[winKey] = winMap;
    await chrome.storage?.session?.set({ [CHAT_TAB_BINDINGS_SESSION_KEY]: all });
  } catch {}
}

export function subscribeWindowChatTabBindings(
  windowId: number,
  cb: (bindings: WindowChatTabBindings) => void
): () => void {
  getWindowChatTabBindings(windowId).then(cb);
  const handler = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string
  ) => {
    if (areaName === 'session' && changes[CHAT_TAB_BINDINGS_SESSION_KEY]) {
      getWindowChatTabBindings(windowId).then(cb);
    }
  };
  chrome.storage?.onChanged?.addListener(handler);
  return () => {
    chrome.storage?.onChanged?.removeListener(handler);
  };
}

export async function getChatShortcuts(): Promise<ChatShortcut[]> {
  try {
    const res = await chrome.storage.local.get(CHAT_SHORTCUTS_STORAGE_KEY);
    const stored = res?.[CHAT_SHORTCUTS_STORAGE_KEY];
    if (Array.isArray(stored)) {
      let migrated = false;
      const list = stored
        .filter((item: ChatShortcut) => {
          if (item.id === 'preset-perplexity') {
            migrated = true;
            return false;
          }
          return true;
        })
        .map((item: ChatShortcut) => {
          if (
            item.id === 'preset-copilot' &&
            (item.url === 'https://copilot.microsoft.com' ||
              item.url === 'https://copilot.microsoft.com/')
          ) {
            migrated = true;
            return { ...item, url: 'https://copilot.com' };
          }
          return item;
        });
      if (migrated) {
        await chrome.storage.local.set({ [CHAT_SHORTCUTS_STORAGE_KEY]: list });
      }
      return [...list].sort((a, b) => a.order - b.order);
    }
    const defaults = buildDefaultChatShortcuts();
    await chrome.storage.local.set({ [CHAT_SHORTCUTS_STORAGE_KEY]: defaults });
    return defaults;
  } catch {
    return buildDefaultChatShortcuts();
  }
}

function enqueueShortcutMutation<T>(
  fn: (current: ChatShortcut[]) => Promise<[ChatShortcut[], T]>
): Promise<T> {
  const task = writeQueue.then(async () => {
    const current = await getChatShortcuts();
    const [next, result] = await fn(current);
    const normalized = next.map((item, idx) => ({ ...item, order: idx }));
    await chrome.storage.local.set({ [CHAT_SHORTCUTS_STORAGE_KEY]: normalized });
    return result;
  });
  writeQueue = task.then(
    () => {},
    () => {}
  );
  return task;
}

export async function addChatShortcut(input: {
  title: string;
  url: string;
  category: ChatCategory;
  emoji?: string;
}): Promise<ChatShortcut> {
  const cleanUrl = normalizeShortcutUrl(input.url);
  const inferred = inferPresetFromUrl(cleanUrl);
  const now = Date.now();
  const cleanEmoji = input.emoji?.trim() || undefined;

  return enqueueShortcutMutation(async (current) => {
    const created: ChatShortcut = {
      id: crypto.randomUUID(),
      title: input.title.trim() || inferred.suggestedTitle || new URL(cleanUrl).hostname,
      url: cleanUrl,
      category: input.category,
      emoji: cleanEmoji,
      order: current.length,
      createdAt: now,
      updatedAt: now,
    };
    return [[...current, created], created];
  });
}

export async function updateChatShortcut(
  id: string,
  patch: {
    title: string;
    url: string;
    category: ChatCategory;
    emoji?: string;
  }
): Promise<void> {
  const cleanUrl = normalizeShortcutUrl(patch.url);
  const cleanEmoji = patch.emoji?.trim() || undefined;
  const now = Date.now();

  return enqueueShortcutMutation(async (current) => {
    const next = current.map((item) =>
      item.id === id
        ? {
            ...item,
            title: patch.title.trim() || item.title,
            url: cleanUrl,
            category: patch.category,
            emoji: cleanEmoji,
            favIconUrl: item.url === cleanUrl ? item.favIconUrl : undefined,
            updatedAt: now,
          }
        : item
    );
    return [next, undefined];
  });
}

export async function cacheChatShortcutFavicon(
  id: string,
  favIconUrl: string | undefined
): Promise<void> {
  if (!favIconUrl || !isValidWebFavicon(favIconUrl)) return;
  return enqueueShortcutMutation(async (current) => {
    const target = current.find((s) => s.id === id);
    if (!target || target.favIconUrl === favIconUrl) {
      return [current, undefined];
    }
    const next = current.map((s) => (s.id === id ? { ...s, favIconUrl } : s));
    return [next, undefined];
  });
}

export async function deleteChatShortcut(id: string): Promise<void> {
  return enqueueShortcutMutation(async (current) => {
    return [current.filter((item) => item.id !== id), undefined];
  });
}

export async function reorderChatShortcuts(
  draggedId: string,
  targetId: string
): Promise<void> {
  if (draggedId === targetId) return;
  return enqueueShortcutMutation(async (current) => {
    const list = [...current];
    const fromIdx = list.findIndex((i) => i.id === draggedId);
    const toIdx = list.findIndex((i) => i.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return [list, undefined];
    const [moved] = list.splice(fromIdx, 1);
    const targetCategory = list[toIdx >= list.length ? list.length - 1 : toIdx]?.category;
    const updatedMoved =
      targetCategory && targetCategory !== moved.category
        ? { ...moved, category: targetCategory, updatedAt: Date.now() }
        : moved;
    list.splice(toIdx, 0, updatedMoved);
    return [list, undefined];
  });
}

export async function moveChatShortcutToCategory(
  shortcutId: string,
  category: ChatCategory
): Promise<void> {
  return enqueueShortcutMutation(async (current) => {
    const next = current.map((item) =>
      item.id === shortcutId && item.category !== category
        ? { ...item, category, updatedAt: Date.now() }
        : item
    );
    return [next, undefined];
  });
}

/**
 * Restores the 12 curated AI & Messaging presets while keeping any user-created Custom shortcuts.
 */
export async function resetDefaultChatShortcuts(): Promise<ChatShortcut[]> {
  return enqueueShortcutMutation(async (current) => {
    const customShortcuts = current.filter((item) => item.category === 'custom');
    const defaults = buildDefaultChatShortcuts();
    const merged = [...customShortcuts, ...defaults];
    return [merged, merged.map((item, idx) => ({ ...item, order: idx }))];
  });
}

export function subscribeChatShortcuts(cb: (shortcuts: ChatShortcut[]) => void): () => void {
  getChatShortcuts().then(cb);
  const handler = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string
  ) => {
    if (areaName === 'local' && changes[CHAT_SHORTCUTS_STORAGE_KEY]) {
      getChatShortcuts().then(cb);
    }
  };
  chrome.storage?.onChanged?.addListener(handler);
  return () => {
    chrome.storage?.onChanged?.removeListener(handler);
  };
}

export async function toggleChatShortcutTab(
  shortcut: ChatShortcut,
  matchedTab: chrome.tabs.Tab | undefined,
  windowId: number
): Promise<'pinned' | 'unpinned'> {
  if (matchedTab?.id) {
    const nextPinned = !matchedTab.pinned;
    await chrome.tabs.update(matchedTab.id, { pinned: nextPinned });
    await bindWindowChatShortcutTab(windowId, shortcut.id, matchedTab.id);
    return nextPinned ? 'pinned' : 'unpinned';
  }
  const created = await chrome.tabs.create({
    windowId,
    url: shortcut.url,
    pinned: true,
    active: false,
  });
  if (typeof created?.id === 'number') {
    await bindWindowChatShortcutTab(windowId, shortcut.id, created.id);
  }
  return 'pinned';
}

export async function focusChatTab(tabId: number, windowId?: number): Promise<void> {
  await chrome.tabs.update(tabId, { active: true });
  if (typeof windowId === 'number') {
    await chrome.windows.update(windowId, { focused: true });
  }
}

export async function closeChatTab(tabId: number): Promise<void> {
  await chrome.tabs.remove(tabId);
}
