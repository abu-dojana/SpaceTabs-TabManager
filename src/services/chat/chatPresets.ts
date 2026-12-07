export type ChatCategory = 'custom' | 'ai' | 'messaging';

export interface ChatShortcut {
  id: string;
  title: string;
  url: string;
  category: ChatCategory;
  emoji?: string;
  favIconUrl?: string;
  order: number;
  createdAt: number;
  updatedAt: number;
}

interface SeedPreset {
  id: string;
  title: string;
  url: string;
  category: ChatCategory;
}

const SEED_PRESETS: SeedPreset[] = [
  // AI Assistants
  { id: 'preset-chatgpt', title: 'ChatGPT', url: 'https://chatgpt.com', category: 'ai' },
  {
    id: 'preset-gemini',
    title: 'Google Gemini',
    url: 'https://gemini.google.com/app',
    category: 'ai',
  },
  { id: 'preset-claude', title: 'Claude', url: 'https://claude.ai/new', category: 'ai' },
  {
    id: 'preset-perplexity',
    title: 'Perplexity',
    url: 'https://www.perplexity.ai',
    category: 'ai',
  },
  { id: 'preset-deepseek', title: 'DeepSeek', url: 'https://chat.deepseek.com', category: 'ai' },
  { id: 'preset-grok', title: 'Grok', url: 'https://grok.com', category: 'ai' },
  {
    id: 'preset-copilot',
    title: 'Microsoft Copilot',
    url: 'https://copilot.com',
    category: 'ai',
  },
  // Messaging & Social Chats
  {
    id: 'preset-whatsapp',
    title: 'WhatsApp',
    url: 'https://web.whatsapp.com',
    category: 'messaging',
  },
  {
    id: 'preset-messenger',
    title: 'Messenger',
    url: 'https://www.messenger.com',
    category: 'messaging',
  },
  {
    id: 'preset-telegram',
    title: 'Telegram',
    url: 'https://web.telegram.org',
    category: 'messaging',
  },
  { id: 'preset-discord', title: 'Discord', url: 'https://discord.com/app', category: 'messaging' },
  { id: 'preset-slack', title: 'Slack', url: 'https://app.slack.com/client', category: 'messaging' },
  {
    id: 'preset-gmessages',
    title: 'Google Messages',
    url: 'https://messages.google.com/web',
    category: 'messaging',
  },
];

export function buildDefaultChatShortcuts(now = Date.now()): ChatShortcut[] {
  return SEED_PRESETS.map((preset, index) => ({
    ...preset,
    order: index,
    createdAt: now,
    updatedAt: now,
  }));
}

export function inferPresetFromUrl(rawUrl: string): {
  suggestedTitle?: string;
  suggestedCategory?: ChatCategory;
} {
  try {
    const normalized = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    const host = new URL(normalized).hostname.toLowerCase().replace(/^www\./, '');
    const match = SEED_PRESETS.find((p) => {
      const pHost = new URL(p.url).hostname.toLowerCase().replace(/^www\./, '');
      return (
        host === pHost ||
        (host === 'chat.openai.com' && p.id === 'preset-chatgpt') ||
        ((host === 'copilot.microsoft.com' ||
          host === 'copilot.cloud.microsoft' ||
          host === 'm365.cloud.microsoft') &&
          p.id === 'preset-copilot') ||
        (host.endsWith('.slack.com') && p.id === 'preset-slack')
      );
    });
    if (match) {
      return {
        suggestedTitle: match.title,
        suggestedCategory: match.category,
      };
    }
  } catch {}
  return {};
}
