# SpaceTabs: Tab Manager 🚀

<p align="center">
  <img src="public/icon-128.png" alt="SpaceTabs Logo" width="96" height="96" />
</p>

<p align="center">
  <strong>The local-first workspace & tab manager with built-in Google Drive sync and smart memory saving for Chromium browsers.</strong><br />
  Fast offline IndexedDB storage paired with optional automatic 2-way cross-device sync via your own Google Drive—an unlimited, privacy-respecting alternative to Workona and Tablerone with zero paywalls.
</p>

<p align="center">
  <a href="https://www.producthunt.com/products/spacetabs-tab-manager?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-spacetabs-tab-manager" target="_blank" rel="noopener noreferrer">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1327375&amp;theme=dark&amp;t=1795502083139" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1327375&amp;theme=light&amp;t=1795502045284" />
      <img alt="SpaceTabs: Tab Manager - Local-first Chrome tab &amp; workspace manager with Google Drive sync | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1327375&amp;theme=neutral&amp;t=1795502066333" />
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/aiajlcdplbpcfohgekcgafcpghgjojhh?utm_source=item-share-cb">
    <img src="https://img.shields.io/badge/Chrome%20Web%20Store-SpaceTabs-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome Web Store" />
  </a>
  <img src="https://img.shields.io/badge/Version-1.8.1-blue?style=for-the-badge" alt="Version 1.8.1" />
  <img src="https://img.shields.io/badge/Sync-Google%20Drive-34A853?style=for-the-badge&logo=googledrive&logoColor=white" alt="Google Drive Sync" />
  <img src="https://img.shields.io/badge/Manifest-V3-success?style=for-the-badge" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-blue?style=for-the-badge" alt="GPL-3.0 License" />
</p>

---

> [!IMPORTANT]
> **Development Discontinued (Final Release: v1.8.1)** — SpaceTabs remains live, tested, and stable for continued use.

## 📢 A Message from the Developer

Hi, everyone! I am facing severe health crisis. I have been diagnosed with high blood pressure, pre diabetics, fatty liver, low testosterone, hyperthyroidism, stomach acid reflux and ulcer like symptoms, heart issues, back pain and lower back pain and eye issues and fatigue. I am also in financial instability and overall in dispair. At 26 (yes. unfortunately I am 26 now. turned in this december), when you think you need to work but your body, environment and mind fails you is deeply troubling. What I hated the most caught me the hardest. (probable you should hate good health and time and money. lol). I wonder if I will be able to get married and get my dream duck farm at the countryside, all while taking care of parents who are also sick and their heavy expectation on my head and trying hard. I wished to be healthy, tall and strong. Strong enough to defend what or who I care about.....anyways my troubling realities and insecurities and wishful thinking aside, About this Spacetabs: Tab manager Project, I have no choice but to discontinue development of this project. However this extension has been tested and found stable. I will not be shutting it down. The last update will be v1.8.1. You will be able to keep using it. Later if I survive, I will delegate the development to AI. Gemini Argon was good but discontinued. Use Gemini Carbon High or Neon extra. No Claude. Do not use orchastrators. Things need to be done:

1. Ship for firefox.
2. keep it stable.
3. Rename it. (because searching "tab manager" or "space tab" doesn't show up the extension. only when "spacetabs" is written it shows up. I am sorry. I did a terrible job naming this project.

However, Take care, drink water and exercise. You will not know when you die. prepare in advance that if you die tomorrow you have no regrets and you have resources for afterlife so you can be saved (well... this might come across silly to tell this here... but what if this is true? if you prepare and there is no afterlife, you don’t lose anything. but you don’t prepare and there is afterlife, you are cooked. 🤷‍♂️), Anyways, Thank you to who tested and adviced me, my friends and family. And don't ignore symptoms if you have means to checkup to doctor. I did not have the means. May god help me.

---

<p align="center">
  <img src="docs/screenshots/dashboard-hero.png" alt="SpaceTabs v1.8.1 Dashboard — Obsidian Charcoal & Warm Peach Default Theme" width="100%" />
</p>

---

## 💡 Why SpaceTabs?

Modern workflows involve dozens or hundreds of tabs across projects, research sessions, and work streams. Traditional browsers slow to a crawl, eat gigabytes of RAM, and cloud-based tab managers lock your data behind monthly subscriptions.

**SpaceTabs is designed differently:**
- **Local-First with Built-In Google Drive Cloud Sync (Unlimited):** Store unlimited spaces, tab groups, tabs, notes, tasks, and resources locally in your browser's IndexedDB for instant offline performance—and enable **automatic 2-way Google Drive sync** anytime to keep all your devices and Chromium browsers (Chrome, Brave, Edge, Vivaldi, Arc) seamlessly in sync via your own Google Drive. Local-first does **not** mean local-only.
- **Hybrid Tab Groups & Global Chat/AI Speed Dial:** Cluster tabs into collapsible color-coded groups with 1-click **Group by domain** and opt-in **2-way native Chrome Tab Groups sync**, and pin your favorite AI assistants, messengers, and custom sites across all Spaces from a unified Speed Dial.
- **Significantly Lower Memory Usage:** Suspends cold-restored tabs to lightweight placeholders showing each site's dimmed favicon & real title until clicked, and uses native Chromium `chrome.tabs.discard()` for idle open tabs—with a clear **Sleeping** badge and 1-click **Close from tab strip (keep saved in Space)**.
- **Automatic Cross-Device Google Drive Sync & Portable Backups:** Sign in with your personal Google account for automatic, bi-directional cross-device sync of Spaces, Tabs, Tab Groups, Notes, Tasks, and Resources (configurable `5m`–`60m` auto-sync, startup sync, conflict-free tombstone merging, and Google's minimal `drive.file` scope with zero third-party servers), plus 1-click JSON and clickable HTML export/import.

---

## 📸 Screenshots & Feature Showcase

### Workspaces, Tab Groups, Search & Speed Dial

| In-Canvas Tab Groups & Contextual Batch Bar | Global Chat, AI & Custom Speed Dial |
| :---: | :---: |
| ![In-Canvas Tab Groups & Batch Bar](docs/screenshots/tab-groups-batch-actions.png) | ![Global Chat, AI & Custom Speed Dial](docs/screenshots/chat-ai-speed-dial.png) |

| Smart Global Search (`Ctrl+K`) with First-Class Spaces | Expandable Quick Recall Panel (`Ctrl+K`) |
| :---: | :---: |
| ![Smart Global Search Results](docs/screenshots/global-search-results.png) | ![Expandable Quick Recall Panel](docs/screenshots/quick-recall-panel.png) |

| Right Floating Panel & Multi-Window Indicators | Resources Hub (Split Mode) |
| :---: | :---: |
| ![Right Floating Panel & Multi-Window Indicators](docs/screenshots/right-floating-panel.png) | ![Resources Hub](docs/screenshots/resources-hub.png) |

### Productivity Suite & Atmospheric Themes

| Built-in Markdown Notes Split Editor | Tasks & Live Progress Checklist |
| :---: | :---: |
| ![Markdown Notes Split Editor](docs/screenshots/notes-markdown-editor.png) | ![Tasks & Progress Checklist](docs/screenshots/tasks-checklist.png) |

| Sakura Blossom 🌸 Light Theme | Fresh Mint Light Theme |
| :---: | :---: |
| ![Sakura Blossom Light Theme](docs/screenshots/theme-sakura-blossom.png) | ![Fresh Mint Light Theme](docs/screenshots/theme-fresh-mint.png) |

### Customization, Memory Saver, Cloud Sync & Local Backups

| Appearance & Independent Layout Controls | 13 Atmospheric Palettes & 11 Accents |
| :---: | :---: |
| ![Appearance & Layout Settings](docs/screenshots/settings-appearance.png) | ![Palettes & Accent Colors](docs/screenshots/settings-palettes-accents.png) |

| Chromium Native Memory Saver | Google Drive Cloud Sync |
| :---: | :---: |
| ![Memory Saver Settings](docs/screenshots/settings-memory-saver.png) | ![Google Drive Cloud Sync](docs/screenshots/settings-google-drive-sync.png) |

| Local IndexedDB Stats & JSON/HTML Backup | General Behavior & Visual Preferences |
| :---: | :---: |
| ![Backup & Data Settings](docs/screenshots/settings-backup-data.png) | ![General Settings & Preferences](docs/screenshots/settings-general.png) |

---

## ✨ Features

### 📂 Workspaces, Sections & Multi-Window Intelligence
* **Unlimited Spaces & Collapsible Sections:** Create, rename, color-code, archive, and organize project Spaces into custom collapsible Sections with persistent collapsed state across restarts.
* **Emoji Customization & Drag-and-Drop Locking:** Assign custom emojis when creating or renaming Spaces, reorder Spaces and Sections via drag-and-drop, and lock sidebar ordering with 1 click.
* **Right Floating Panel:** Optional layout mode keeping Sections compact in the left sidebar while sliding out a dedicated Right Floating Panel (with independent 180px–360px width slider) for Space navigation, creation, and drag-and-drop tab movement.
* **Multi-Window Live Indicators:** Sidebar section headers display a blinking **green dot** for this window's active section and a glowing **purple dot** whenever a Space in that section is open in another browser window—paired with `This Window` and `Another Window` badges on tabs.
* **Dynamic Browser Window Titles:** Browser window titles automatically reflect the active saved Space's emoji & name (e.g., `🚀 Product Launch — SpaceTabs`) or Unsaved session domain summary for effortless `Alt+Tab` and taskbar switching.
* **Workona-Style Multiple Unsaved Sessions:** Bucket open tabs into clean scratchpad sessions with domain summaries, 1-click Quick-Save, persistent Notes/Tasks/Resources, **Open in New Window**, and a quick **Open a New Window** button in the sidebar header.
* **Non-Destructive Space Switching & Archive Drawer:** Switching Spaces cleanly stashes outgoing tabs and restores the target Space without losing work; Archive completed Spaces and restore them anytime from the bottom Archive drawer.

### 🗂️ Tab Groups, Native Browser Strip Sync & Batch Management
* **Collapsible Color-Coded Tab Groups:** Create groups (`+ Group`, batch **Group**, or per-tab menu) with 10 color swatches (including **Slate Grey** aligned with Chrome's 9 native group colors), full-bar click-to-collapse, double-click rename, drag-and-drop tab & group reordering, and 1-click **Open Group** / **Close from Strip**.
* **Hybrid 2-Way Chrome Tab Groups Sync (Opt-In):** Enable via **Settings → General** or the Tabs `⋮` menu (using `optional_permissions` so existing installs stay enabled on update) to mirror SpaceTabs groups as native colored, collapsible Chrome Tab Groups. Creating, renaming, recoloring, reordering, dragging tabs into/out of groups, middle-clicking links inside a group, and ungrouping sync both ways—while clicking native **Close group** safely keeps tabs dormant across both Saved Spaces and Unsaved sessions and re-links seamlessly when reopened.
* **Dual Collapse Modes:** Keep SpaceTabs card collapse independent by default (with a dedicated **Collapse / Expand in Tab Strip** button on each group card header and `⋮` menu), or enable **Sync Group Collapse with Browser Strip** in Settings → General for full 2-way collapse synchronization.
* **1-Click "Group by Domain":** Automatically clusters multi-tab domains into colored groups while keeping single-tab domains in the Ungrouped tray, with a **Keep Grouped Tabs on Top** preference synced to Chrome's live tab strip.
* **Per-Tab Domain Labels:** Crisp right-aligned website domain labels (`react.dev`, `figma.com`, `arxiv.org`) on every row that swap seamlessly to quick-action buttons on hover (toggleable in Settings).
* **Overflow-Proof Contextual Batch Bar & Tab Stashing:** Multi-select checkboxes swap the header cleanly into a contextual batch bar with **Group**, **Move to** (existing or on-the-fly new Space), **Open Here**, **New Window**, **Close Strip** (close from Chrome's tab bar to free RAM while keeping tabs saved in your Space), and **Close duplicate tabs**.

### 💬 Global Chat, AI & Custom Speed Dial
* **Space-Independent Speed Dial (`Global • All Spaces`):** Accessible from the `Chat` tab in any Space, featuring a compact one-line **Custom** bar above side-by-side **AI Assistants (6)** (ChatGPT, Google Gemini, Claude, DeepSeek, Grok, Microsoft Copilot) and **Chats & Messaging (6)** (WhatsApp, Messenger, Telegram, Discord, Slack, Google Messages).
* **Quiet Pin-to-Strip Workflow:** Click any tile to quietly open and pin it to your browser tab strip across all Spaces; click again to unpin, press `↗` to focus, or `×` to close. Supports drag-and-drop reordering, real website favicons, and cross-domain redirect & SSO awareness.
* **Back to Tabs & Configurable Idle Auto-Return:** Centered **Back to Tabs** button with an optional idle auto-return countdown (`15s`, `30s`, `1 min`, `2 min`, `5 min`, or `Never` in Settings → General).

### 🔍 Smart Global Search & Expandable Quick Recall (`Ctrl + K` / `/`)
* **First-Class Space Results & Fuzzy Recall:** Matching Spaces appear at the top with relevance ranking (exact > prefix > whole-word > substring > fuzzy typo match) and semantic site-type recall (search `"sheet"`, `"doc"`, `"colab"`, `"video"`, `"ai"`, `"pdf"` even when absent from titles).
* **Instant Category Filters & Group Badges:** Filter across `All`, `Spaces`, `Tabs`, `Notes`, `Tasks`, and `Resources`, view colored Tab Group pills inline, toggle **Include Archived Spaces in Search**, and navigate entirely by keyboard (`↑`, `↓`, `Enter`, `Esc`).
* **Expandable Quick Recall Panel:** Focusing the search bar with an empty query shows **Recent Searches** and progressively expandable **Recently Active** items (up to 36 items with **See more** / **Show less**, per-item dismiss, and clear history).

### 📋 Space Productivity Suite
* **Live Navigation Counts:** Workspace tabs show live non-zero counts (`Tabs(9)`, `Resources(6)`, `Notes(3)`, `Tasks(6)`) and stay uncluttered when empty.
* **"Back to Tabs" Idle Auto-Return & Inline Toggles:** Independent per-view idle timers for **Resources**, **Notes**, **Tasks**, and **Chat** (`15s`, `30s`, `1 min`, `2 min`, `5 min`, or `Never` in Settings → General; defaults: Chat `15s`, Resources `30s`, Notes `15s`, Tasks `15s` after a `15s` idle grace period) prevent getting lost away from your tabs. Flip the persistent inline ON/OFF toggle directly inside Resources, Notes, or Tasks while working (remembering your chosen duration when re-enabled), enjoy automatic Note save-flushing before switching, or hide the inline button and/or toggle in Settings for a clean canvas.
* **Resources Hub:** Organize recurring docs, sheets, links, and assets into collapsible sections with 1-click **Add from Open Tabs**, drag-and-drop reordering across sections, and 1-click sorting (A–Z, by domain).
* **Built-in Markdown Notes Editor:** Lossless auto-saving Markdown scratchpad per Space with **Edit / Split / Preview** modes, formatting toolbar, clickable checklists, drag-and-drop reordering, and sorting (A–Z, Z–A, Recently Updated, Date Created).
* **Tasks Checklist:** Space-specific checklists with real-time completion progress bar, **All / Active / Completed** filters, due dates, and priority ordering.

### ⚡ Smart Memory Saver & Tab Suspension
* **Lightweight Cold Restores & Website Favicons:** Restores dormant Space tabs as lightweight placeholders (`suspended.html`) displaying each site's own subtly dimmed (70% opacity) favicon from Chrome's local `_favicon` cache and real page title—automatically rehydrating unloaded suspended tabs on browser restart while keeping the underlying websites 100% sleeping—and unloads idle open tabs via Chromium's native `chrome.tabs.discard()` with a subtle **`Sleeping`** badge.
* **Configurable Controls & Clean URL Recovery:** Choose inactivity timeouts (`15m`, `30m`, `1h`, `2h`), trigger **Suspend All Inactive Tabs Now**, or use **Restore All Suspended Tabs to Clean URLs** in Settings → General.
* **Smart Exclusions:** Automatically protects active tabs, pinned tabs, audible tabs, and internal browser/extension pages.

### ☁️ Built-In Google Drive Cloud Sync & Local JSON/HTML Backups
* **Automatic Bi-Directional Multi-Device Sync (Not Just Local Storage):** SpaceTabs pairs local-first IndexedDB speed with full automatic cross-device cloud synchronization via your personal Google Drive. Spaces, Tabs, Tab Groups, Notes, Tasks, and Resources sync bi-directionally across all your computers on a configurable schedule (`5m`, `15m`, `30m`, or `60m`), on browser startup, and automatically after creating, saving, importing, or deleting Spaces.
* **Private by Design (Your Google Drive, Zero Middleman Servers):** Data syncs directly between your browser and a dedicated `SpaceTabs_Data` folder in your own Google Drive using Google's minimal `drive.file` OAuth scope—SpaceTabs can only access its own sync file and never sees your other Drive files, with no third-party servers or subscriptions.
* **Universal Chromium Support & Silent Token Renewal:** Works on Google Chrome, Brave, Microsoft Edge, Vivaldi, and Arc with silent background OAuth token renewal (`prompt=none`), 1-click reconnect, truthful live sync status in the sidebar, quota-aware `md5Checksum` change detection (zero wasted downloads), 100-revision Drive backup history, and self-healing reload recovery.
* **Conflict-Free Tombstone Merging & Manual Controls:** Record-level bi-directional merging with deletion tombstones ensures deleted items stay deleted across every synced machine, alongside 1-click **Sync Now**, **Force Push**, and **Force Pull** controls in Settings → Google Drive Sync.
* **Local JSON & Clickable HTML Export/Import:** Alongside Google Drive sync, export full workspaces or individual Spaces anytime as JSON or styled Netscape-compatible clickable HTML webpages, and import JSON/HTML backups or standard browser bookmark exports.

### 🎨 Themes & Customization
* **Default v1.8.1 Look & Independent Zones:** Ships with **All Dark • Obsidian Charcoal + Warm Peach (`#f5be86`)**, with 1-click presets (**All Dark**, **Split Mode**, **All Light**) and independent Sidebar & Canvas light/dark controls.
* **13 Curated Atmospheric Surface Palettes:**
  * **7 Dark Mode Palettes:**
    * **Obsidian Charcoal *(Default)*:** Minimalist 4-tier matte Carbon Graphite (`#0a0a0c` canvas / `#131316` cards / `#26262b` borders).
    * **Midnight OLED:** True `#000000` pitch black backdrop & sidebar with crisp 4-tier carbon card elevation (`#0a0a0c` / `#16161a`).
    * **Space Indigo 🌌:** Deep cosmos (`#04060e`) with non-repeating starfield across Canvas, Sidebar & Header and a diagonal Milky Way nebula behind `#0d1226` cards.
    * **Sakura Afterglow 🌙:** Twilight city under a pink-violet sky (`#171827` canvas / `#201c30` sidebar / `#252439` plum cards) with glowing evening moon & stars.
    * **Deep Slate:** Moonlit arctic horizon glow & coordinate dot-grid (`#080e1a` / `#111829`).
    * **Forest Dark:** Starry night sky, evergreen pine ridges & glowing firefly spores (`#060d0a` / `#0f1d16`).
    * **Purple Space:** Ultraviolet aurora curtains & ringed Saturn exoplanet over deep `#160c28` amethyst cards.
  * **6 Light Mode Palettes:**
    * **Pure Snow:** Minimalist crisp white (`#ffffff` cards on `#f1f5f9` snow).
    * **Sakura Blossom 🌸:** Multi-hue Japanese spring panorama under overarching sakura petals (`#f7e3ec` / `#fcf3f6`).
    * **Cool Zinc:** Precision Swiss studio micro-grid (`#e5e8ee`) with satin `#f2f4f8` cards.
    * **Soft Sky:** Summer cumulus horizon (`#dcebfa`) with soft azure `#ecf5fe` cards.
    * **Fresh Mint:** Morning sunlit botanical mist (`#dcf0e5`) with celadon `#ebf8f1` cards.
    * **Purple Serenity:** Pastel twilight dusk waves (`#e8e0f8`) with `#f2ecfc` cards.
* **11 Accent Color Presets + Custom Picker:** Warm Peach *(default)*, Sakura Rose, Ocean Blue, Royal Indigo, Violet Purple, Emerald Green, Sakura Blossom, Crimson Rose, Amber Gold, Ocean Cyan, and Sunset Orange, plus custom hex picker with automatic contrast-aware foreground text.
* **Adjustable Layout & Preferences:** Left sidebar width slider (`240px–400px` with `260px` / `320px` / `380px` presets), Right Floating Panel width slider (`180px–360px`), Distraction-Free favicon toggle, and expandable **What's New** release changelog in Settings → About.
* **Auto-Pinned Index Dashboard:** Always anchored at Tab 0 or reachable from anywhere via `Alt + Shift + W`.

---

## 🛠️ Tech Stack

* **Framework:** [WXT](https://wxt.dev/) (Vite + Web Extension Tools, Manifest V3)
* **UI:** React 18, TypeScript, Tailwind CSS, Lucide Icons
* **Local Database:** [Dexie.js](https://dexie.org/) (IndexedDB with live reactive hooks)
* **Cloud Storage:** Google Drive REST API v3 (OAuth2 via `chrome.identity`)
* **State Management:** Dexie Live Queries + Zustand (ephemeral UI state)
* **Drag & Drop:** Native HTML5 Drag and Drop API

---

## 🚀 Installation

### Option 1: Chrome Web Store (Recommended)
Install the official extension from the [Chrome Web Store](https://chromewebstore.google.com/detail/aiajlcdplbpcfohgekcgafcpghgjojhh?utm_source=item-share-cb).

### Option 2: Install from Source (Developer Mode)

```bash
# 1. Clone the repository
git clone https://github.com/abu-dojana/SpaceTabs-TabManager.git
cd SpaceTabs-TabManager

# 2. Install dependencies
npm install

# 3. Build the production package
npm run build
```

1. Open Chrome/Brave/Edge and navigate to `chrome://extensions/`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `dist` folder inside `SpaceTabs-TabManager`.

---

## ⌨️ Default Keyboard Shortcuts

| Shortcut | Action | Scope |
|---|---|---|
| `Alt + Shift + W` | Focus or open the pinned SpaceTabs Dashboard | Global Browser |
| `Ctrl + K` / `Cmd + K` or `/` | Open Global Search & Quick Recall Panel | Dashboard |
| `Ctrl + S` / `Cmd + S` | Force-save active Markdown note | Notes View |
| `Ctrl + B` / `Cmd + B` | Bold selected text | Notes View |
| `Ctrl + I` / `Cmd + I` | Italicize selected text | Notes View |
| `Tab` | Indent checklist item or line (2 spaces) | Notes View |
| `Enter` / `Escape` | Save or cancel inline Space & Tab Group rename | Dashboard |

---

## 💖 Support the Developer

SpaceTabs is free, open-source, and developed independently with zero paywalls. If it helps you stay organized and saves your RAM, consider supporting development:

- 🇧🇩 **SupportKori (Bangladesh):** [supportkori.com/abudojana](https://www.supportkori.com/abudojana) — Donate via bKash, Nagad, Rocket, or local debit/credit cards.
- ☕ **Patreon / Buy me a Coffee:** [patreon.com/abudojana](https://patreon.com/abudojana) — Support monthly or one-time via international credit/debit cards.
- ☕ **SociaBuzz:** [sociabuzz.com/abudojana/tribe](https://sociabuzz.com/abudojana/tribe) — Quick global tips and tribe support.
- ⭐ **GitHub:** Star this repo and follow [@abu-dojana](https://github.com/abu-dojana)

---

## 📄 License

Distributed under the [GNU General Public License v3.0 (GPL-3.0)](LICENSE). Local-first with built-in Google Drive cloud sync, open-source, and free forever.
