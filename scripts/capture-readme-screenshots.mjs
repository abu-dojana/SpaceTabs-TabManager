/**
 * Programmatically captures fresh, high-resolution feature screenshots of SpaceTabs v1.7.1
 * directly from the built Chrome MV3 extension in `dist/` and saves them to `docs/screenshots/`.
 *
 * Usage:
 *   node scripts/capture-readme-screenshots.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EXT_PATH = path.resolve(ROOT, 'dist');
const SHOTS_DIR = path.resolve(ROOT, 'docs/screenshots');

async function loadPlaywright() {
  const localPromoPw = path.resolve(ROOT, 'promo-video/node_modules/playwright/index.mjs');
  if (fs.existsSync(localPromoPw)) {
    return await import(pathToFileURL(localPromoPw).href);
  }
  return await import('playwright');
}

function favicon(domain) {
  return `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
}

function buildSeedData() {
  const now = Date.now();
  const min = 60_000;
  const hour = 3_600_000;
  const day = 86_400_000;

  const spaces = [
    {
      id: 'space-ai',
      name: 'AI Research',
      icon: '🔥',
      color: '#10b981',
      section: 'RESEARCH',
      sectionOrder: 0,
      description: 'Transformer papers, model benchmarks & inference optimization',
      order: 0,
      createdAt: now - 5 * day,
      updatedAt: now - 10 * min,
      isArchived: false,
    },
    {
      id: 'space-sys',
      name: 'System Design',
      icon: '📚',
      color: '#06b6d4',
      section: 'RESEARCH',
      sectionOrder: 0,
      description: 'Distributed consensus, caching layers & storage engines',
      order: 1,
      createdAt: now - 4 * day,
      updatedAt: now - 35 * min,
      isArchived: false,
    },
    {
      id: 'space-launch',
      name: 'Product Launch',
      icon: '🚀',
      color: '#8b5cf6',
      section: 'DEVELOPMENT',
      sectionOrder: 1,
      description: 'SpaceTabs v1.7.1 release roadmap, PR reviews & launch assets',
      order: 2,
      createdAt: now - 6 * day,
      updatedAt: now - 2 * min,
      isArchived: false,
    },
    {
      id: 'space-api',
      name: 'API Architecture',
      icon: '⚙️',
      color: '#3b82f6',
      section: 'DEVELOPMENT',
      sectionOrder: 1,
      description: 'Edge workers, telemetry & schema migrations',
      order: 3,
      createdAt: now - 3 * day,
      updatedAt: now - 2 * hour,
      isArchived: false,
    },
    {
      id: 'space-design',
      name: 'Brand & UI Kit',
      icon: '🎨',
      color: '#ec4899',
      section: 'DESIGN',
      sectionOrder: 2,
      description: '13 surface palettes, color tokens & Chrome Web Store graphics',
      order: 4,
      createdAt: now - 2 * day,
      updatedAt: now - 4 * hour,
      isArchived: false,
    },
    {
      id: 'space-focus',
      name: 'Deep Work',
      icon: '⚡',
      color: '#f59e0b',
      section: 'PERSONAL',
      sectionOrder: 3,
      description: 'Daily planning, ambient focus playlists & reading list',
      order: 5,
      createdAt: now - day,
      updatedAt: now - 6 * hour,
      isArchived: false,
    },
    {
      id: 'space-archived-1',
      name: 'Legacy Sprint v1',
      icon: '🧪',
      color: '#64748b',
      section: 'DEVELOPMENT',
      sectionOrder: 1,
      description: 'Earlier prototype kept safely in Archive',
      order: 6,
      createdAt: now - 20 * day,
      updatedAt: now - 10 * day,
      isArchived: true,
    },
    {
      id: 'unsaved-session-1',
      name: 'Unsaved Session',
      isUnsaved: true,
      order: 0,
      createdAt: now - 25 * min,
      updatedAt: now - 5 * min,
      isArchived: false,
    },
  ];

  const tabGroups = [
    {
      id: 'grp-core-docs',
      spaceId: 'space-launch',
      title: 'Core Framework & Docs',
      color: '#2563eb',
      order: 0,
      createdAt: now - day,
      updatedAt: now - 5 * min,
    },
    {
      id: 'grp-design-launch',
      spaceId: 'space-launch',
      title: 'Design & Store Launch',
      color: '#8b5cf6',
      order: 1,
      createdAt: now - day,
      updatedAt: now - 10 * min,
    },
    {
      id: 'grp-ai-papers',
      spaceId: 'space-ai',
      title: 'Papers & Benchmarks',
      color: '#10b981',
      order: 0,
      createdAt: now - 2 * day,
      updatedAt: now - 15 * min,
    },
    {
      id: 'grp-design-tokens',
      spaceId: 'space-design',
      title: 'UI System & Icons',
      color: '#ec4899',
      order: 0,
      createdAt: now - day,
      updatedAt: now - 30 * min,
    },
  ];

  const tabs = [
    // Product Launch — Group 1: Core Framework & Docs
    {
      id: 'tab-launch-1',
      spaceId: 'space-launch',
      groupId: 'grp-core-docs',
      title: 'React 18 — Concurrent Rendering & Hooks Reference',
      url: 'https://react.dev/reference/react',
      favIconUrl: favicon('react.dev'),
      order: 0,
      createdAt: now - 3 * hour,
      updatedAt: now - 1 * min,
    },
    {
      id: 'tab-launch-2',
      spaceId: 'space-launch',
      groupId: 'grp-core-docs',
      title: 'WXT — Next-Gen Manifest V3 Extension Framework',
      url: 'https://wxt.dev/guide/essentials/entrypoints.html',
      favIconUrl: favicon('wxt.dev'),
      order: 1,
      createdAt: now - 3 * hour,
      updatedAt: now - 4 * min,
    },
    {
      id: 'tab-launch-3',
      spaceId: 'space-launch',
      groupId: 'grp-core-docs',
      title: 'TypeScript 5.7 — Strict Types & Compiler Reference',
      url: 'https://www.typescriptlang.org/docs/handbook/intro.html',
      favIconUrl: favicon('typescriptlang.org'),
      order: 2,
      createdAt: now - 2 * hour,
      updatedAt: now - 8 * min,
    },

    // Product Launch — Group 2: Design & Store Launch
    {
      id: 'tab-launch-4',
      spaceId: 'space-launch',
      groupId: 'grp-design-launch',
      title: 'Figma — SpaceTabs v1.7 Theme Tokens & Launch Kit',
      url: 'https://www.figma.com/file/spacetabs-ui-kit',
      favIconUrl: favicon('figma.com'),
      order: 3,
      createdAt: now - 2 * hour,
      updatedAt: now - 12 * min,
    },
    {
      id: 'tab-launch-5',
      spaceId: 'space-launch',
      groupId: 'grp-design-launch',
      title: 'Chrome Web Store — SpaceTabs Developer Dashboard',
      url: 'https://chromewebstore.google.com/detail/spacetabs',
      favIconUrl: favicon('chromewebstore.google.com'),
      order: 4,
      createdAt: now - 2 * hour,
      updatedAt: now - 18 * min,
    },
    {
      id: 'tab-launch-6',
      spaceId: 'space-launch',
      groupId: 'grp-design-launch',
      title: 'Product Hunt — SpaceTabs: Local-First Tab Manager Launch',
      url: 'https://www.producthunt.com/products/spacetabs-tab-manager',
      favIconUrl: favicon('producthunt.com'),
      order: 5,
      createdAt: now - 2 * hour,
      updatedAt: now - 22 * min,
    },

    // Product Launch — Ungrouped
    {
      id: 'tab-launch-7',
      spaceId: 'space-launch',
      title: 'Linear — SpaceTabs v1.7.1 Release Sprint & QA Board',
      url: 'https://linear.app/spacetabs/cycle/active',
      favIconUrl: favicon('linear.app'),
      order: 6,
      createdAt: now - hour,
      updatedAt: now - 3 * min,
    },
    {
      id: 'tab-launch-8',
      spaceId: 'space-launch',
      title: 'GitHub — abu-dojana/tab-manager Pull Requests & Releases',
      url: 'https://github.com/abu-dojana/tab-manager/releases',
      favIconUrl: favicon('github.com'),
      order: 7,
      createdAt: now - hour,
      updatedAt: now - 9 * min,
    },
    {
      id: 'tab-launch-9',
      spaceId: 'space-launch',
      title: 'Tailwind CSS — Surface Palettes & Responsive Layout Utilities',
      url: 'https://tailwindcss.com/docs/customizing-colors',
      favIconUrl: favicon('tailwindcss.com'),
      order: 8,
      createdAt: now - hour,
      updatedAt: now - 14 * min,
    },

    // AI Research
    {
      id: 'tab-ai-1',
      spaceId: 'space-ai',
      groupId: 'grp-ai-papers',
      title: 'Attention Is All You Need — arXiv:1706.03762',
      url: 'https://arxiv.org/abs/1706.03762',
      favIconUrl: favicon('arxiv.org'),
      order: 0,
      createdAt: now - 4 * hour,
      updatedAt: now - 6 * min,
    },
    {
      id: 'tab-ai-2',
      spaceId: 'space-ai',
      groupId: 'grp-ai-papers',
      title: 'Hugging Face — Open Models & Evaluation Leaderboards',
      url: 'https://huggingface.co/models',
      favIconUrl: favicon('huggingface.co'),
      order: 1,
      createdAt: now - 4 * hour,
      updatedAt: now - 16 * min,
    },
    {
      id: 'tab-ai-3',
      spaceId: 'space-ai',
      groupId: 'grp-ai-papers',
      title: 'PyTorch 2.6 — torch.compile Performance Guide',
      url: 'https://pytorch.org/docs/stable/index.html',
      favIconUrl: favicon('pytorch.org'),
      order: 2,
      createdAt: now - 3 * hour,
      updatedAt: now - 28 * min,
    },
    {
      id: 'tab-ai-4',
      spaceId: 'space-ai',
      title: 'Weights & Biases — Training Loss & Throughput Dashboard',
      url: 'https://wandb.ai/site',
      favIconUrl: favicon('wandb.ai'),
      order: 3,
      createdAt: now - 3 * hour,
      updatedAt: now - 40 * min,
    },
    {
      id: 'tab-ai-5',
      spaceId: 'space-ai',
      title: 'Google Colab — Quantized Inference Benchmark Notebook',
      url: 'https://colab.research.google.com/drive/inference-bench',
      favIconUrl: favicon('colab.research.google.com'),
      order: 4,
      createdAt: now - 3 * hour,
      updatedAt: now - 50 * min,
    },

    // System Design
    {
      id: 'tab-sys-1',
      spaceId: 'space-sys',
      title: 'Redis — In-Memory Data Structure Internals',
      url: 'https://redis.io/docs/latest/',
      favIconUrl: favicon('redis.io'),
      order: 0,
      createdAt: now - 5 * hour,
      updatedAt: now - hour,
    },
    {
      id: 'tab-sys-2',
      spaceId: 'space-sys',
      title: 'Cloudflare Engineering Blog — Global Edge Architecture',
      url: 'https://blog.cloudflare.com/',
      favIconUrl: favicon('cloudflare.com'),
      order: 1,
      createdAt: now - 5 * hour,
      updatedAt: now - 2 * hour,
    },

    // API Architecture
    {
      id: 'tab-api-1',
      spaceId: 'space-api',
      title: 'PostgreSQL 17 Documentation — Query Planner & Indexes',
      url: 'https://www.postgresql.org/docs/',
      favIconUrl: favicon('postgresql.org'),
      order: 0,
      createdAt: now - 6 * hour,
      updatedAt: now - 2 * hour,
    },
    {
      id: 'tab-api-2',
      spaceId: 'space-api',
      title: 'OpenAPI 3.1 Specification Reference',
      url: 'https://swagger.io/specification/',
      favIconUrl: favicon('swagger.io'),
      order: 1,
      createdAt: now - 6 * hour,
      updatedAt: now - 3 * hour,
    },

    // Brand & UI Kit
    {
      id: 'tab-des-1',
      spaceId: 'space-design',
      groupId: 'grp-design-tokens',
      title: 'Lucide Icons — Crisp Open-Source Vector Library',
      url: 'https://lucide.dev/icons/',
      favIconUrl: favicon('lucide.dev'),
      order: 0,
      createdAt: now - 2 * hour,
      updatedAt: now - 20 * min,
    },
    {
      id: 'tab-des-2',
      spaceId: 'space-design',
      groupId: 'grp-design-tokens',
      title: 'Radix Colors — Perceptual Contrast Scales & Palettes',
      url: 'https://www.radix-ui.com/colors',
      favIconUrl: favicon('radix-ui.com'),
      order: 1,
      createdAt: now - 2 * hour,
      updatedAt: now - 26 * min,
    },
    {
      id: 'tab-des-3',
      spaceId: 'space-design',
      groupId: 'grp-design-tokens',
      title: 'Figma — Sakura Blossom & Space Indigo Atmospheric Layers',
      url: 'https://www.figma.com/file/atmospheric-themes',
      favIconUrl: favicon('figma.com'),
      order: 2,
      createdAt: now - 2 * hour,
      updatedAt: now - 32 * min,
    },
    {
      id: 'tab-des-4',
      spaceId: 'space-design',
      title: 'Dribbble — Minimalist Productivity Dashboard Showcase',
      url: 'https://dribbble.com/shots/popular/web-design',
      favIconUrl: favicon('dribbble.com'),
      order: 3,
      createdAt: now - 3 * hour,
      updatedAt: now - 45 * min,
    },
    {
      id: 'tab-des-5',
      spaceId: 'space-design',
      title: 'WebAIM — WCAG AA/AAA Color Contrast Checker',
      url: 'https://webaim.org/resources/contrastchecker/',
      favIconUrl: favicon('webaim.org'),
      order: 4,
      createdAt: now - 3 * hour,
      updatedAt: now - 55 * min,
    },

    // Deep Work
    {
      id: 'tab-focus-1',
      spaceId: 'space-focus',
      title: 'Notion — Weekly Focus Plan & Deep Work Log',
      url: 'https://www.notion.so/',
      favIconUrl: favicon('notion.so'),
      order: 0,
      createdAt: now - day,
      updatedAt: now - 4 * hour,
    },
    {
      id: 'tab-focus-2',
      spaceId: 'space-focus',
      title: 'Spotify — Ambient Coding & Lo-Fi Instrumental',
      url: 'https://open.spotify.com/',
      favIconUrl: favicon('spotify.com'),
      order: 1,
      createdAt: now - day,
      updatedAt: now - 5 * hour,
    },

    // Unsaved Session tabs
    {
      id: 'tab-unsaved-1',
      spaceId: 'unsaved-session-1',
      title: 'Hacker News — Local-First Software & Web Extensions',
      url: 'https://news.ycombinator.com/',
      favIconUrl: favicon('news.ycombinator.com'),
      order: 0,
      createdAt: now - 20 * min,
      updatedAt: now - 7 * min,
    },
    {
      id: 'tab-unsaved-2',
      spaceId: 'unsaved-session-1',
      title: 'MDN Web Docs — IndexedDB API & Web Locks',
      url: 'https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API',
      favIconUrl: favicon('developer.mozilla.org'),
      order: 1,
      createdAt: now - 18 * min,
      updatedAt: now - 11 * min,
    },
    {
      id: 'tab-unsaved-3',
      spaceId: 'unsaved-session-1',
      title: 'YouTube — Building Performant Chrome MV3 Extensions',
      url: 'https://www.youtube.com/watch?v=spacetabs-demo',
      favIconUrl: favicon('youtube.com'),
      order: 2,
      createdAt: now - 15 * min,
      updatedAt: now - 13 * min,
    },
  ];

  const resourceSections = [
    {
      id: 'res-sec-1',
      spaceId: 'space-launch',
      title: 'Core Launch Docs & Specs',
      order: 0,
      updatedAt: now - 10 * min,
    },
    {
      id: 'res-sec-2',
      spaceId: 'space-launch',
      title: 'Design System & Distribution',
      order: 1,
      updatedAt: now - 20 * min,
    },
    {
      id: 'res-sec-3',
      spaceId: 'space-launch',
      title: 'API & Cloud Sync References',
      order: 2,
      updatedAt: now - 30 * min,
    },
    {
      id: 'res-sec-ai',
      spaceId: 'space-ai',
      title: 'Reference Papers & Datasets',
      order: 0,
      updatedAt: now - hour,
    },
  ];

  const resourceItems = [
    {
      id: 'res-item-1',
      sectionId: 'res-sec-1',
      title: 'SpaceTabs v1.7.1 Launch Spec & Architecture PRD',
      url: 'https://docs.google.com/document/d/spacetabs-prd',
      favIconUrl: favicon('docs.google.com'),
      type: 'doc',
      order: 0,
      createdAt: now - 2 * day,
      updatedAt: now - 5 * min,
    },
    {
      id: 'res-item-2',
      sectionId: 'res-sec-1',
      title: 'Launch Metrics, Installs & Retention Tracker Sheet',
      url: 'https://docs.google.com/spreadsheets/d/launch-metrics',
      favIconUrl: favicon('sheets.google.com'),
      type: 'sheet',
      order: 1,
      createdAt: now - 2 * day,
      updatedAt: now - 15 * min,
    },
    {
      id: 'res-item-3',
      sectionId: 'res-sec-1',
      title: 'Chrome Web Store Submission & Manifest V3 Checklist',
      url: 'https://developer.chrome.com/docs/webstore',
      favIconUrl: favicon('developer.chrome.com'),
      type: 'link',
      order: 2,
      createdAt: now - 2 * day,
      updatedAt: now - 25 * min,
    },
    {
      id: 'res-item-4',
      sectionId: 'res-sec-2',
      title: '13 Atmospheric Palettes & Accent Tokens (Figma)',
      url: 'https://www.figma.com/file/spacetabs-palettes',
      favIconUrl: favicon('figma.com'),
      type: 'link',
      order: 0,
      createdAt: now - day,
      updatedAt: now - 35 * min,
    },
    {
      id: 'res-item-5',
      sectionId: 'res-sec-2',
      title: 'GitHub Releases — v1.7.1 Changelog & Source Archive',
      url: 'https://github.com/abu-dojana/tab-manager/releases',
      favIconUrl: favicon('github.com'),
      type: 'link',
      order: 1,
      createdAt: now - day,
      updatedAt: now - 45 * min,
    },
    {
      id: 'res-item-6',
      sectionId: 'res-sec-3',
      title: 'Google Drive REST API v3 — drive.file Scope Guide',
      url: 'https://developers.google.com/drive/api/guides/about-sdk',
      favIconUrl: favicon('developers.google.com'),
      type: 'doc',
      order: 0,
      createdAt: now - day,
      updatedAt: now - 55 * min,
    },
    {
      id: 'res-item-ai-1',
      sectionId: 'res-sec-ai',
      title: 'FlashAttention-3 Implementation Benchmarks',
      url: 'https://arxiv.org/abs/2407.08608',
      favIconUrl: favicon('arxiv.org'),
      type: 'link',
      order: 0,
      createdAt: now - day,
      updatedAt: now - hour,
    },
  ];

  const notes = [
    {
      id: 'note-launch-1',
      spaceId: 'space-launch',
      title: '🚀 v1.7.1 Launch Playbook & Architecture',
      order: 0,
      content: `# SpaceTabs v1.7.1 Release Highlights

Local-first workspace & tab manager with **zero paywalls** and native Chromium memory savings.

## Key Shipped Capabilities
- **In-Canvas Tab Groups:** Collapsible colored groups & 1-click \`Group by domain\`
- **Global Chat & AI Speed Dial:** Pin AI assistants & chats across all Spaces
- **Smart Global Search:** Typo-tolerant \`Ctrl+K\` search + Expandable Quick Recall
- **13 Curated Themes:** 7 Dark atmospheric worlds + 6 Light palettes + 11 Accents
- **Private Google Drive Sync:** Direct \`drive.file\` REST API — zero middleman servers

> All workspaces, tab groups, notes, tasks, and resources stay 100% local in IndexedDB.

## Release Checklist
- [x] Finalize Manifest V3 bundle & audit permissions
- [x] Verify tombstone-aware Google Drive merge & silent OAuth renewal
- [x] Add multi-window purple section indicator & Warm Peach default
- [ ] Export final JSON + clickable HTML archive`,
      createdAt: now - day,
      updatedAt: now - 2 * min,
    },
    {
      id: 'note-launch-2',
      spaceId: 'space-launch',
      title: 'Keyboard Shortcuts & Navigation Tips',
      order: 1,
      content: `## Fast Keyboard Flow

- Press \`Alt + Shift + W\` anywhere to jump to the pinned SpaceTabs Dashboard
- Press \`Ctrl + K\` (or \`/\`) to launch Global Search & Quick Recall
- Use \`Ctrl + B\` / \`Ctrl + I\` / \`Ctrl + S\` inside the Markdown Notes editor`,
      createdAt: now - 2 * day,
      updatedAt: now - 40 * min,
    },
    {
      id: 'note-launch-3',
      spaceId: 'space-launch',
      title: 'Sync Conflict & Tombstone Notes',
      order: 2,
      content: `## Bi-Directional Merge Strategy

1. Per-record \`updatedAt\` timestamps win conflicts cleanly.
2. Deletion tombstones prevent deleted Spaces, Tab Groups, Notes, Tasks, or Resources from reappearing.`,
      createdAt: now - 3 * day,
      updatedAt: now - 2 * hour,
    },
    {
      id: 'note-ai-1',
      spaceId: 'space-ai',
      title: 'Sparse Attention & KV Cache Notes',
      order: 0,
      content: `# KV Cache Compression\n\n- Sliding window attention reduces memory from O(N^2) to O(N * W).\n- Grouped-query attention cuts KV bandwidth by 4x.`,
      createdAt: now - day,
      updatedAt: now - 30 * min,
    },
  ];

  const tasks = [
    {
      id: 'task-launch-1',
      spaceId: 'space-launch',
      text: 'Ship collapsible In-Canvas Tab Groups & 1-click Group by Domain',
      completed: true,
      order: 0,
      dueDate: now - 2 * day,
      createdAt: now - 4 * day,
      updatedAt: now - day,
    },
    {
      id: 'task-launch-2',
      spaceId: 'space-launch',
      text: 'Verify zero-loss Chromium native tab discarding & Sleeping badge',
      completed: true,
      order: 1,
      dueDate: now - day,
      createdAt: now - 3 * day,
      updatedAt: now - 3 * hour,
    },
    {
      id: 'task-launch-3',
      spaceId: 'space-launch',
      text: 'Harden Google Drive background sync & silent Brave/Edge token renewal',
      completed: true,
      order: 2,
      dueDate: now,
      createdAt: now - 2 * day,
      updatedAt: now - 30 * min,
    },
    {
      id: 'task-launch-4',
      spaceId: 'space-launch',
      text: 'Publish updated v1.7.1 launch README with full feature showcase',
      completed: false,
      order: 3,
      dueDate: now + day,
      createdAt: now - day,
      updatedAt: now - 10 * min,
    },
    {
      id: 'task-launch-5',
      spaceId: 'space-launch',
      text: 'Test clickable HTML & JSON workspace backup export/import',
      completed: false,
      order: 4,
      dueDate: now + 2 * day,
      createdAt: now - day,
      updatedAt: now - 15 * min,
    },
    {
      id: 'task-launch-6',
      spaceId: 'space-launch',
      text: 'Tag final stable v1.7.1 release & verify Chrome Web Store listing',
      completed: false,
      order: 5,
      dueDate: now + 3 * day,
      createdAt: now - day,
      updatedAt: now - 20 * min,
    },
  ];

  const chatShortcuts = [
    // Custom one-line Speed Dial row
    {
      id: 'custom-github',
      title: 'GitHub',
      url: 'https://github.com',
      category: 'custom',
      favIconUrl: favicon('github.com'),
      order: 0,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'custom-gmail',
      title: 'Gmail',
      url: 'https://mail.google.com/mail',
      category: 'custom',
      favIconUrl: favicon('mail.google.com'),
      order: 1,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'custom-notion',
      title: 'Notion',
      url: 'https://www.notion.so',
      category: 'custom',
      favIconUrl: favicon('notion.so'),
      order: 2,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'custom-linear',
      title: 'Linear',
      url: 'https://linear.app',
      category: 'custom',
      favIconUrl: favicon('linear.app'),
      order: 3,
      createdAt: now - day,
      updatedAt: now,
    },
    // AI Assistants (6 built-in v1.7.1 presets)
    {
      id: 'preset-chatgpt',
      title: 'ChatGPT',
      url: 'https://chatgpt.com',
      category: 'ai',
      favIconUrl: favicon('chatgpt.com'),
      order: 4,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'preset-gemini',
      title: 'Google Gemini',
      url: 'https://gemini.google.com/app',
      category: 'ai',
      favIconUrl: favicon('gemini.google.com'),
      order: 5,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'preset-claude',
      title: 'Claude',
      url: 'https://claude.ai/new',
      category: 'ai',
      favIconUrl: favicon('claude.ai'),
      order: 6,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'preset-deepseek',
      title: 'DeepSeek',
      url: 'https://chat.deepseek.com',
      category: 'ai',
      favIconUrl: favicon('chat.deepseek.com'),
      order: 7,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'preset-grok',
      title: 'Grok',
      url: 'https://grok.com',
      category: 'ai',
      favIconUrl: favicon('grok.com'),
      order: 8,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'preset-copilot',
      title: 'Microsoft Copilot',
      url: 'https://copilot.com',
      category: 'ai',
      favIconUrl: favicon('copilot.com'),
      order: 9,
      createdAt: now - day,
      updatedAt: now,
    },
    // Chats & Messaging (6 built-in v1.7.1 presets)
    {
      id: 'preset-whatsapp',
      title: 'WhatsApp',
      url: 'https://web.whatsapp.com',
      category: 'messaging',
      favIconUrl: favicon('web.whatsapp.com'),
      order: 10,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'preset-messenger',
      title: 'Messenger',
      url: 'https://www.messenger.com',
      category: 'messaging',
      favIconUrl: favicon('messenger.com'),
      order: 11,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'preset-telegram',
      title: 'Telegram',
      url: 'https://web.telegram.org',
      category: 'messaging',
      favIconUrl: favicon('web.telegram.org'),
      order: 12,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'preset-discord',
      title: 'Discord',
      url: 'https://discord.com/app',
      category: 'messaging',
      favIconUrl: favicon('discord.com'),
      order: 13,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'preset-slack',
      title: 'Slack',
      url: 'https://app.slack.com/client',
      category: 'messaging',
      favIconUrl: favicon('slack.com'),
      order: 14,
      createdAt: now - day,
      updatedAt: now,
    },
    {
      id: 'preset-gmessages',
      title: 'Google Messages',
      url: 'https://messages.google.com/web',
      category: 'messaging',
      favIconUrl: favicon('messages.google.com'),
      order: 15,
      createdAt: now - day,
      updatedAt: now,
    },
  ];

  // Authentic v1.7.1 default look: All Dark + Obsidian Charcoal + Warm Peach
  const defaultSettings = {
    autoSuspendEnabled: true,
    idleThresholdMinutes: 15,
    chatAutoReturnSeconds: 30,
    defaultOpenInNewWindow: false,
    discardOnSpaceSwitch: true,
    showTabFavicons: true,
    showTabDomain: true,
    groupedTabsOnTop: true,
    sidebarTheme: 'dark',
    dashboardTheme: 'dark',
    accentColor: '#f5be86',
    darkPalette: 'obsidian',
    lightPalette: 'snow',
    sidebarWidth: 268,
    rightFloatingPanel: false,
    rightPanelWidth: 260,
    showSectionActiveDot: true,
    searchInArchive: false,
    patreonUrl: 'https://www.patreon.com/abudojana',
  };

  const mockDriveProfile = {
    id: 'demo-user-01',
    email: 'alex.chen@gmail.com',
    name: 'Alex Chen',
    connectedAt: now - 7 * day,
  };

  const mockDriveSettings = {
    enabled: true,
    autoSync: true,
    syncIntervalMinutes: 15,
    syncOnStartup: true,
  };

  const mockDriveMeta = {
    lastSyncTime: now - 38_000,
    folderId: '1SpaceTabsDemoFolderId',
    fileId: '1SpaceTabsDemoDataJsonId',
    folderUrl: 'https://drive.google.com/drive/folders/1SpaceTabsDemoFolderId',
    lastError: null,
  };

  const recentSearches = ['launch', 'figma', 'sheet', 'arxiv', 'sync'];

  return {
    spaces,
    tabGroups,
    tabs,
    resourceSections,
    resourceItems,
    notes,
    tasks,
    chatShortcuts,
    defaultSettings,
    mockDriveProfile,
    mockDriveSettings,
    mockDriveMeta,
    recentSearches,
  };
}

async function getExtensionId(context) {
  let sw = context.serviceWorkers()[0];
  if (!sw) {
    sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  }
  const url = sw.url();
  const match = url.match(/chrome-extension:\/\/([^/]+)/);
  if (!match) throw new Error(`Could not extract extension ID from ${url}`);
  return match[1];
}

async function waitForImages(page, timeoutMs = 4500) {
  await page
    .evaluate(async (maxWait) => {
      const imgs = Array.from(document.querySelectorAll('img'));
      await Promise.race([
        Promise.all(
          imgs.map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise((resolve) => {
                  img.addEventListener('load', resolve, { once: true });
                  img.addEventListener('error', resolve, { once: true });
                })
          )
        ),
        new Promise((resolve) => setTimeout(resolve, maxWait)),
      ]);
    }, timeoutMs)
    .catch(() => {});
}

async function seedAll(page, seed, { win1Id, win2Id, liveTabBindings, pinnedChatBindings }) {
  // Attach real browser tab IDs to select tabs so "This Window", "Sleeping", and "Another Window" badges render natively
  const tabsWithLiveIds = seed.tabs.map((tab) => {
    const binding = liveTabBindings[tab.id];
    if (!binding) return tab;
    return {
      ...tab,
      chromeTabId: binding.chromeTabId,
      windowId: binding.windowId,
    };
  });

  const payload = {
    ...seed,
    tabs: tabsWithLiveIds,
    win1Id,
    win2Id,
    pinnedChatBindings,
  };

  await page.evaluate(async (data) => {
    await chrome.storage.local.set({
      spacetabs_user_settings: data.defaultSettings,
      spacetabs_google_profile: data.mockDriveProfile,
      spacetabs_sync_settings: data.mockDriveSettings,
      spacetabs_sync_meta: data.mockDriveMeta,
      spacetabs_chat_shortcuts: data.chatShortcuts,
      spacetabs_sync_status: {
        status: 'idle',
        lastSyncTime: data.mockDriveMeta.lastSyncTime,
        lastError: null,
        updatedAt: Date.now(),
      },
    });

    await chrome.storage.session.set({
      [`window_${data.win1Id}_space`]: 'space-launch',
      [`window_${data.win2Id}_space`]: 'space-ai',
      spacetabs_chat_tab_bindings: {
        [String(data.win1Id)]: data.pinnedChatBindings,
      },
    });

    localStorage.setItem('spacetabs_recent_searches', JSON.stringify(data.recentSearches));
    localStorage.removeItem('spacetabs_quick_recall_cleared_at');
    localStorage.removeItem('spacetabs_quick_recall_dismissed_ids');

    await new Promise((resolve, reject) => {
      const req = indexedDB.open('TabManagerDB');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const storeNames = [
          'spaces',
          'tabGroups',
          'tabs',
          'resourceSections',
          'resourceItems',
          'notes',
          'tasks',
        ];
        const tx = db.transaction(storeNames, 'readwrite');
        tx.onerror = () => reject(tx.error);
        tx.oncomplete = () => {
          db.close();
          resolve(true);
        };
        for (const name of storeNames) {
          const store = tx.objectStore(name);
          store.clear();
          for (const item of data[name]) {
            store.put(item);
          }
        }
      };
    });
  }, payload);
}

async function applySettingsAndSpace(page, partialSettings, activeSpaceId = 'space-launch') {
  await page.evaluate(
    async ({ partial, spaceId }) => {
      const res = await chrome.storage.local.get('spacetabs_user_settings');
      const merged = { ...(res.spacetabs_user_settings || {}), ...partial };
      await chrome.storage.local.set({ spacetabs_user_settings: merged });
      const win = await chrome.windows.getCurrent();
      if (win?.id && spaceId) {
        await chrome.storage.session.set({ [`window_${win.id}_space`]: spaceId });
      }
    },
    { partial: partialSettings, spaceId: activeSpaceId }
  );
  await page.reload({ waitUntil: 'networkidle' });
  await waitForImages(page);
  await page.waitForTimeout(450);
}

async function snap(page, filename) {
  await waitForImages(page);
  await page.waitForTimeout(300);
  const outPath = path.join(SHOTS_DIR, filename);
  await page.screenshot({ path: outPath });
  const kb = Math.round(fs.statSync(outPath).size / 1024);
  console.log(`  [OK] ${filename} (${kb} KB)`);
}

async function main() {
  if (!fs.existsSync(path.join(EXT_PATH, 'manifest.json'))) {
    throw new Error('dist/manifest.json not found. Run `npm run build` first.');
  }

  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const { chromium } = await loadPlaywright();

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spacetabs-readme-shots-'));
  console.log('Launching Chromium with SpaceTabs MV3 extension...');

  const ctx = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1440, height: 860 },
    deviceScaleFactor: 1,
    args: [
      `--disable-extensions-except=${EXT_PATH}`,
      `--load-extension=${EXT_PATH}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  try {
    const extId = await getExtensionId(ctx);
    const dashboardUrl = `chrome-extension://${extId}/dashboard.html`;
    console.log(`Extension loaded (ID: ${extId})`);

    const page = await ctx.newPage();
    await page.goto(dashboardUrl, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);

    // Create real background tabs + real second Chromium window BEFORE seeding IndexedDB
    // so live badges ("This Window", "Sleeping", "Another Window", purple multi-window dot,
    // and pinned Chat Speed Dial tiles) render 100% natively!
    const liveInfo = await page.evaluate(async (dashUrl) => {
      const win1 = await chrome.windows.getCurrent();

      // Remove Playwright's default stray about:blank tab so it doesn't pollute the Space
      const initialTabs = await chrome.tabs.query({ windowId: win1.id });
      for (const t of initialTabs) {
        const u = t.url || t.pendingUrl || '';
        if (t.id && !u.startsWith(dashUrl) && (u === 'about:blank' || u === '' || u.startsWith('chrome://newtab'))) {
          try {
            await chrome.tabs.remove(t.id);
          } catch {}
        }
      }

      const win2 = await chrome.windows.create({
        url: dashUrl,
        type: 'normal',
        width: 1440,
        height: 860,
        focused: false,
      });

      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const createDiscarded = async (createProps) => {
        const created = await chrome.tabs.create({ ...createProps, active: false });
        await sleep(120);
        try {
          const discarded = await chrome.tabs.discard(created.id);
          return discarded?.id ?? created.id;
        } catch {
          return created.id;
        }
      };

      // Live active-in-strip tab in Window 1 (using clean data: URL so it loads instantly offline and never overwrites)
      const tLive1 = await chrome.tabs.create({
        windowId: win1.id,
        url: 'https://react.dev/reference/react',
        active: false,
      });

      // Discarded ("Sleeping") tabs in Window 1 -> Chrome native tab.discarded === true!
      const tSusp1Id = await createDiscarded({
        windowId: win1.id,
        url: 'https://wxt.dev/guide/essentials/entrypoints.html',
      });
      const tSusp2Id = await createDiscarded({
        windowId: win1.id,
        url: 'https://linear.app/spacetabs/cycle/active',
      });

      // Discarded tab in Window 2 -> "Another Window" badge (and never hits external CloudFront errors)
      const tOtherWinId = await createDiscarded({
        windowId: win2.id,
        url: 'https://www.figma.com/file/spacetabs-ui-kit',
      });

      // Pinned Speed Dial tabs in Window 1 (discarded immediately so zero external redirects)
      const pChatGPTId = await createDiscarded({
        windowId: win1.id,
        url: 'https://chatgpt.com',
        pinned: true,
      });
      const pGeminiId = await createDiscarded({
        windowId: win1.id,
        url: 'https://gemini.google.com/app',
        pinned: true,
      });
      const pWhatsAppId = await createDiscarded({
        windowId: win1.id,
        url: 'https://web.whatsapp.com',
        pinned: true,
      });
      const pGithubId = await createDiscarded({
        windowId: win1.id,
        url: 'https://github.com',
        pinned: true,
      });

      // Wait briefly for tLive1 to settle before we write clean seeded titles into IndexedDB
      await sleep(1500);

      return {
        win1Id: win1.id,
        win2Id: win2.id,
        liveTabBindings: {
          'tab-launch-1': { chromeTabId: tLive1.id, windowId: win1.id },
          'tab-launch-2': { chromeTabId: tSusp1Id, windowId: win1.id },
          'tab-launch-4': { chromeTabId: tOtherWinId, windowId: win2.id },
          'tab-launch-7': { chromeTabId: tSusp2Id, windowId: win1.id },
        },
        pinnedChatBindings: {
          'preset-chatgpt': pChatGPTId,
          'preset-gemini': pGeminiId,
          'preset-whatsapp': pWhatsAppId,
          'custom-github': pGithubId,
        },
      };
    }, dashboardUrl);

    await page.waitForTimeout(700);
    const seed = buildSeedData();
    await seedAll(page, seed, liveInfo);
    await page.reload({ waitUntil: 'networkidle' });
    await waitForImages(page);
    await page.waitForTimeout(650);

    console.log('\nCapturing all 17 v1.7.1 README screenshots...');

    // -------------------------------------------------------------------------
    // 1. HERO: Default v1.7.1 Obsidian Charcoal + Warm Peach + Tab Groups + Live Badges
    // -------------------------------------------------------------------------
    await snap(page, 'dashboard-hero.png');

    // -------------------------------------------------------------------------
    // 2. TAB GROUPS + CONTEXTUAL BATCH SELECTION BAR (Space Indigo Milky Way + Ocean Cyan)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'dark',
        dashboardTheme: 'dark',
        darkPalette: 'indigo',
        accentColor: '#06b6d4',
        rightFloatingPanel: false,
      },
      'space-launch'
    );
    // Select 3 tabs to reveal the contextual Batch Selection Bar
    const checkboxes = page.locator('.tab-manager-card input[type="checkbox"]');
    // Skip master checkbox (0) and group checkboxes; click individual tab rows directly
    const tabRows = page.locator('.tab-manager-card [draggable="true"] input[type="checkbox"]');
    await tabRows.nth(0).check();
    await tabRows.nth(1).check();
    await tabRows.nth(3).check();
    await page.waitForTimeout(250);
    await snap(page, 'tab-groups-batch-actions.png');

    // -------------------------------------------------------------------------
    // 3. GLOBAL CHAT, AI & CUSTOM SPEED DIAL (Obsidian Charcoal + Warm Peach)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'dark',
        dashboardTheme: 'dark',
        darkPalette: 'obsidian',
        accentColor: '#f5be86',
      },
      'space-launch'
    );
    await page.locator('header nav').getByRole('button', { name: /Chat/i }).click();
    await page.waitForTimeout(450);
    await snap(page, 'chat-ai-speed-dial.png');

    // -------------------------------------------------------------------------
    // 4. SMART GLOBAL SEARCH WITH FIRST-CLASS SPACES & FILTERS (Forest Dark + Emerald)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'dark',
        dashboardTheme: 'dark',
        darkPalette: 'forest',
        accentColor: '#10b981',
      },
      'space-launch'
    );
    const searchInput = page.getByPlaceholder('Search spaces, tabs, notes, tasks...');
    await searchInput.click();
    await searchInput.fill('launch');
    await page.waitForTimeout(450);
    await snap(page, 'global-search-results.png');

    // -------------------------------------------------------------------------
    // 5. EXPANDABLE QUICK RECALL PANEL (Midnight OLED + Ocean Cyan)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'dark',
        dashboardTheme: 'dark',
        darkPalette: 'midnight',
        accentColor: '#06b6d4',
      },
      'space-launch'
    );
    const searchInputRecall = page.getByPlaceholder('Search spaces, tabs, notes, tasks...');
    await searchInputRecall.click();
    await page.waitForTimeout(400);
    await snap(page, 'quick-recall-panel.png');

    // -------------------------------------------------------------------------
    // 6. RIGHT FLOATING PANEL & MULTI-WINDOW SECTION DOTS (Space Indigo + Violet Purple)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'dark',
        dashboardTheme: 'dark',
        darkPalette: 'indigo',
        accentColor: '#8b5cf6',
        rightFloatingPanel: true,
        rightPanelWidth: 272,
      },
      'space-launch'
    );
    // Open the RESEARCH section in the Right Floating Panel so both green & purple dots + right panel shine
    await page.locator('aside').first().getByText('RESEARCH', { exact: true }).first().click();
    await page.waitForTimeout(450);
    await snap(page, 'right-floating-panel.png');

    // -------------------------------------------------------------------------
    // 7. RESOURCES HUB (Split Mode: Dark Obsidian Sidebar + Pure Snow Light Canvas + Ocean Blue)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'dark',
        dashboardTheme: 'light',
        darkPalette: 'obsidian',
        lightPalette: 'snow',
        accentColor: '#2563eb',
        rightFloatingPanel: false,
      },
      'space-launch'
    );
    await page.locator('header nav').getByRole('button', { name: /Resources/i }).click();
    await page.waitForTimeout(450);
    await snap(page, 'resources-hub.png');

    // -------------------------------------------------------------------------
    // 8. BUILT-IN MARKDOWN NOTES EDITOR IN SPLIT VIEW (Sakura Afterglow + Sakura Rose)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'dark',
        dashboardTheme: 'dark',
        darkPalette: 'afterglow',
        accentColor: '#d76d9b',
      },
      'space-launch'
    );
    await page.locator('header nav').getByRole('button', { name: /Notes/i }).click();
    await page.waitForTimeout(400);
    const splitBtn = page.getByRole('button', { name: 'Split', exact: true });
    if (await splitBtn.isVisible().catch(() => false)) {
      await splitBtn.click();
      await page.waitForTimeout(350);
    }
    await snap(page, 'notes-markdown-editor.png');

    // -------------------------------------------------------------------------
    // 9. TASKS & PROGRESS CHECKLIST (Purple Space + Violet Purple)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'dark',
        dashboardTheme: 'dark',
        darkPalette: 'purplespace',
        accentColor: '#8b5cf6',
      },
      'space-launch'
    );
    await page.locator('header nav').getByRole('button', { name: /Tasks/i }).click();
    await page.waitForTimeout(400);
    await snap(page, 'tasks-checklist.png');

    // -------------------------------------------------------------------------
    // 10. SAKURA BLOSSOM LIGHT THEME (All Light + Sakura Blossom + Sakura Rose)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'light',
        dashboardTheme: 'light',
        lightPalette: 'sakura',
        accentColor: '#d76d9b',
      },
      'space-design'
    );
    await snap(page, 'theme-sakura-blossom.png');

    // -------------------------------------------------------------------------
    // 11. FRESH MINT LIGHT THEME (All Light + Fresh Mint + Emerald Green)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'light',
        dashboardTheme: 'light',
        lightPalette: 'mint',
        accentColor: '#10b981',
      },
      'space-launch'
    );
    await snap(page, 'theme-fresh-mint.png');

    // -------------------------------------------------------------------------
    // 12. SETTINGS -> APPEARANCE (Top: Presets, Sidebar & Layout Controls)
    // -------------------------------------------------------------------------
    await applySettingsAndSpace(
      page,
      {
        sidebarTheme: 'dark',
        dashboardTheme: 'dark',
        darkPalette: 'obsidian',
        accentColor: '#f5be86',
      },
      'space-launch'
    );
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Appearance' }).click();
    await page.waitForTimeout(350);
    await snap(page, 'settings-appearance.png');

    // -------------------------------------------------------------------------
    // 13. SETTINGS -> APPEARANCE (Scrolled: 11 Accents + 7 Dark & 6 Light Palettes)
    // -------------------------------------------------------------------------
    await page.evaluate(() => {
      const pane = document.querySelector('.fixed.inset-0 .overflow-y-auto');
      const h4 = Array.from(document.querySelectorAll('h4')).find(
        (el) => el.textContent?.trim() === 'Accent Color'
      );
      if (pane && h4) {
        const paneRect = pane.getBoundingClientRect();
        const h4Rect = h4.getBoundingClientRect();
        pane.scrollTop = pane.scrollTop + (h4Rect.top - paneRect.top) - 24;
      }
    });
    await page.waitForTimeout(350);
    await snap(page, 'settings-palettes-accents.png');

    // -------------------------------------------------------------------------
    // 14. SETTINGS -> MEMORY SAVER
    // -------------------------------------------------------------------------
    await page.getByRole('button', { name: 'Memory Saver' }).click();
    await page.waitForTimeout(350);
    await snap(page, 'settings-memory-saver.png');

    // -------------------------------------------------------------------------
    // 15. SETTINGS -> GOOGLE DRIVE SYNC
    // -------------------------------------------------------------------------
    await page.getByRole('button', { name: 'Google Drive Sync' }).click();
    await page.waitForTimeout(350);
    await snap(page, 'settings-google-drive-sync.png');

    // -------------------------------------------------------------------------
    // 16. SETTINGS -> BACKUP & DATA (IndexedDB Stats + JSON/HTML Export)
    // -------------------------------------------------------------------------
    await page.getByRole('button', { name: 'Backup & Data' }).click();
    await page.waitForTimeout(350);
    await snap(page, 'settings-backup-data.png');

    // -------------------------------------------------------------------------
    // 17. SETTINGS -> GENERAL (Behavior, Chat Auto-Return Timer & Visual Prefs)
    // -------------------------------------------------------------------------
    await page.getByRole('button', { name: 'General' }).click();
    await page.waitForTimeout(350);
    await snap(page, 'settings-general.png');

    console.log('\nDone! All 17 v1.7.1 README screenshots saved to docs/screenshots/.');
  } finally {
    await ctx.close().catch(() => {});
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error('Screenshot capture failed:', err);
  process.exit(1);
});
