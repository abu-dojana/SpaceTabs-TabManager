import { decodeRealUrl, isSystemOrExtensionUrl, isValidWebFavicon } from '@/utils/urlFilter';
import {
  buildDefaultChatShortcuts,
  inferPresetFromUrl,
  type ChatCategory,
  type ChatShortcut,
} from './chatPresets';

export const CHAT_SHORTCUTS_STORAGE_KEY = 'spacetabs_chat_shortcuts';

const HOST_ALIASES: Record<string, string> = {
  'chat.openai.com': 'chatgpt.com',
};

const SHARED_MULTI_APP_HOSTS = new Set([
  'mail.google.com',
  'facebook.com',
  'm.facebook.com',
  'x.com',
  'twitter.com',
  'google.com',
  'microsoft.com',
]);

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

/**
 * Matches a Chat Speed Dial shortcut URL against a live browser tab URL, handling
 * conversation/channel redirects while isolating shared multi-product hosts (e.g. Gmail vs Google Chat).
 */
export function matchesChatShortcutUrl(shortcutUrl: string, candidateTabUrl: string): boolean {
  if (!shortcutUrl || !candidateTabUrl) return false;
  const realCandidate = decodeRealUrl(candidateTabUrl);
  if (!realCandidate || isSystemOrExtensionUrl(realCandidate)) return false;

  try {
    const target = new URL(normalizeShortcutUrl(shortcutUrl));
    const candidate = new URL(realCandidate);

    const targetHost = canonicalHost(target.hostname);
    const candidateHost = canonicalHost(candidate.hostname);

    if (targetHost !== candidateHost) {
      const bothSlack =
        (targetHost === 'app.slack.com' || targetHost.endsWith('.slack.com')) &&
        (candidateHost === 'app.slack.com' || candidateHost.endsWith('.slack.com'));
      if (!bothSlack) return false;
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
 * Finds the best matching tab in `windowTabs` for a shortcut, preferring a pinned tab first.
 */
export function findMatchingWindowTab(
  shortcutUrl: string,
  windowTabs: chrome.tabs.Tab[],
  dashboardUrl?: string
): chrome.tabs.Tab | undefined {
  const matches = windowTabs.filter((bt) => {
    const raw = bt.url || bt.pendingUrl || '';
    if (!raw) return false;
    if (dashboardUrl && raw.startsWith(dashboardUrl)) return false;
    return matchesChatShortcutUrl(shortcutUrl, raw);
  });
  return matches.find((bt) => bt.pinned) || matches[0];
}

export async function getChatShortcuts(): Promise<ChatShortcut[]> {
  try {
    const res = await chrome.storage.local.get(CHAT_SHORTCUTS_STORAGE_KEY);
    const stored = res?.[CHAT_SHORTCUTS_STORAGE_KEY];
    if (Array.isArray(stored)) {
      return [...stored].sort((a, b) => a.order - b.order);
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

/**
 * Caches a verified HTTPS `favIconUrl` observed on a live browser tab onto the shortcut record
 * so the real website icon remains cached locally across offline sessions.
 */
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

export async function resetDefaultChatShortcuts(): Promise<ChatShortcut[]> {
  const defaults = buildDefaultChatShortcuts();
  await chrome.storage.local.set({ [CHAT_SHORTCUTS_STORAGE_KEY]: defaults });
  return defaults;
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
    return nextPinned ? 'pinned' : 'unpinned';
  }
  await chrome.tabs.create({
    windowId,
    url: shortcut.url,
    pinned: true,
    active: false,
  });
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
