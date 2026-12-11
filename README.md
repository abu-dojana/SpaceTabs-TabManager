# SpaceTabs: Tab Manager 🚀

<p align="center">
  <img src="public/icon-128.png" alt="SpaceTabs Logo" width="96" height="96" />
</p>

<p align="center">
  <strong>The local-first, memory-saving workspace & tab manager for Chromium browsers.</strong><br />
  A fast, unlimited, privacy-respecting alternative to Workona and Tablerone with zero paywalls.
</p>

<p align="center">
  <a href="https://www.producthunt.com/products/spacetabs-tab-manager?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-spacetabs-tab-manager" target="_blank" rel="noopener noreferrer">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1327375&amp;theme=dark&amp;t=1795502083139" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1327375&amp;theme=light&amp;t=1795502045284" />
      <img alt="SpaceTabs: Tab Manager - Local-first, unlimited Chrome tab &amp; workspace manager | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1327375&amp;theme=neutral&amp;t=1795502066333" />
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/aiajlcdplbpcfohgekcgafcpghgjojhh?utm_source=item-share-cb">
    <img src="https://img.shields.io/badge/Chrome%20Web%20Store-SpaceTabs-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome Web Store" />
  </a>
  <img src="https://img.shields.io/badge/Version-1.7.1-blue?style=for-the-badge" alt="Version 1.7.1" />
  <img src="https://img.shields.io/badge/Manifest-V3-success?style=for-the-badge" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-blue?style=for-the-badge" alt="GPL-3.0 License" />
  <img src="https://img.shields.io/badge/Sync-Google%20Drive-34A853?style=for-the-badge&logo=googledrive&logoColor=white" alt="Google Drive Sync" />
</p>

---

> [!IMPORTANT]
> **Development Discontinued (Final Release: v1.7.1)** — SpaceTabs remains live, tested, and stable for continued use.

## 📢 A Message from the Developer

Hi, everyone! I am facing severe health crisis. I have been diagnosed with high blood pressure, pre diabetics, fatty liver, low testosterone, hyperthyroidism, stomach acid reflux and ulcer like symptoms, heart issues, back pain and lower back pain and eye issues and fatigue. I am also in financial instability and overall in dispair. At 26 (yes. unfortunately I am 26 now. turned in this december), when you think you need to work but your body, environment and mind fails you is deeply troubling. What I hated the most caught me the hardest. (probable you should hate good health and time and money. lol). I wonder if I will be able to get married and get my dream duck farm at the countryside, all while taking care of parents who are also sick and their heavy expectation on my head and trying hard. I wished to be healthy, tall and strong. Strong enough to defend what or who I care about.....anyways my troubling realities and insecurities and wishful thinking aside, About this Spacetabs: Tab manager Project, I have no choice but to discontinue development of this project. However this extension has been tested and found stable. I will not be shutting it down. The last update will be v1.7.1. You will be able to keep using it. Later if I survive, I will delegate the development to AI. Gemini Argon was good but discontinued. Use Gemini Carbon High or Neon extra. No Claude. Do not use orchastrators. Things need to be done:

1. Ship for firefox.
2. keep it stable.
3. Rename it. (because searching "tab manager" or "space tab" doesn't show up the extension. only when "spacetabs" is written it shows up. I am sorry. I did a terrible job naming this project.

However, Take care, drink water and exercise. You will not know when you die. prepare in advance that if you die tomorrow you have no regrets and you have resources for afterlife so you can be saved (well... this might come across silly to tell this here... but what if this is true? if you prepare and there is no afterlife, you don’t lose anything. but you don’t prepare and there is afterlife, you are cooked. 🤷‍♂️), Anyways, Thank you to who tested and adviced me, my friends and family. And don't ignore symptoms if you have means to checkup to doctor. I did not have the means. May god help me.

---

<p align="center">
  <img src="docs/screenshots/dashboard-dark-emerald.png" alt="SpaceTabs Dashboard - Dark Emerald Theme" width="100%" />
</p>

---

## 💡 Why SpaceTabs?

Modern workflows involve dozens or hundreds of tabs across projects, research sessions, and work streams. Traditional browsers slow to a crawl, eat gigabytes of RAM, and cloud-based tab managers lock your data behind monthly subscriptions.

**SpaceTabs is designed differently:**
- **Local-First & Unlimited:** Store as many spaces, tabs, notes, and tasks as you need. All data lives in your browser's IndexedDB.
- **Significantly Lower Memory Usage:** Suspends cold-restored tabs to lightweight placeholders until clicked, with native Chrome `discard()` for idle open tabs.
- **Private Cloud Backup:** Sync directly with your personal Google Drive account using Google's secure `drive.file` scope across Chrome, Brave, and Chromium browsers. No third-party servers, no middleman databases.

---

## 📸 Screenshots & Showcase

| Workspace Dashboard (Dark Emerald) | Workspace Dashboard (Split Purple) |
| :---: | :---: |
| ![Dark Emerald Theme](docs/screenshots/dashboard-dark-emerald.png) | ![Split Purple Theme](docs/screenshots/dashboard-split-purple.png) |

| Built-in Markdown Notes Editor | Batch Tab Management |
| :---: | :---: |
| ![Notes Markdown Editor](docs/screenshots/notes-markdown-editor.png) | ![Batch Actions](docs/screenshots/batch-actions.png) |

| Appearance & Custom Themes | Google Drive Cloud Sync |
| :---: | :---: |
| ![Themes](docs/screenshots/settings-appearance.png) | ![Google Drive Sync](docs/screenshots/google-drive-sync.png) |

| Crimson Rose Light Theme | Accent Colors & Surface Palettes |
| :---: | :---: |
| ![Crimson Rose Theme](docs/screenshots/dashboard-light-rose.png) | ![Palettes & Accents](docs/screenshots/settings-palettes-accents.png) |

---

## ✨ Features

### 📂 Workspaces & Spaces
* **Unlimited Spaces:** Create, rename, color-code, and organize project spaces without limits.
* **Emoji Customization:** Choose custom emojis when creating or renaming spaces to visually identify workspaces at a glance.
* **Drag-and-Drop Sorting & Locking:** Easily reorder spaces via drag-and-drop, and lock their order with a single click to prevent accidental moves.
* **Workona-Style Multiple Unsaved Sessions:** Rapidly bucket open tabs into clean local scratchpad sessions with auto-generated domain badges and 1-click Quick-Save to permanent spaces.
* **Non-Destructive Space Switching:** Switching spaces cleanly stashes current tabs and restores the target space without losing work.
* **Multi-Window Support & Tab Controls:** Open individual tabs or batches of selected tabs in separate clean windows with 1 click.
* **Drag-and-Drop Organization:** Drag tabs from the canvas directly onto any Space or the Unsaved bucket in the sidebar.

### ⚡ Smart Memory Saver
* **Lightweight Cold Restores:** Restoring a space with many tabs loads lightweight dormant placeholders (`suspended.html`) that significantly reduce RAM usage and use zero network bandwidth until focused or clicked.
* **Native Chrome Memory Discarding:** Automatically unloads memory from idle tabs using `chrome.tabs.discard()`, keeping tabs in place with full titles and favicons.
* **Configurable Auto-Suspend:** Choose inactivity timeouts (15m, 30m, 1h, 2h) or disable auto-suspension.
* **Pinned, Active & Audible Tab Protection:** Automatically skips active tabs, pinned tabs, tabs playing audio, and internal browser/extension pages when suspending inactive tabs.

### ☁️ Google Drive Cloud Backup & Sync
* **Direct Cloud Sync:** Bi-directionally sync your spaces, tabs, notes, tasks, and resource bookmarks directly to a dedicated `SpaceTabs_Data` folder in your personal Google Drive.
* **Universal Browser Support:** Fully compatible with official Google Chrome, Brave, Edge, and other Chromium browsers.
* **Zero Middleman Servers:** Direct REST API calls from your browser to Google Drive — your data is never sent to third-party tracking servers.
* **Tombstone-Aware Merge:** Intelligent conflict resolution keeps track of deleted items so spaces deleted on one machine stay deleted across devices.
* **Manual & Auto-Sync:** Automated background sync plus one-click **Force Push** (overwrite cloud) and **Force Pull** (restore from cloud).
* **Local JSON Export/Import:** Instant offline backup and restore of your complete workspace.

### 📋 Space Canvas Tools
* **Tabs View & In-Canvas Tab Groups:** Search, filter, collapsible color-coded tab groups, 1-click **Group by domain**, multi-select checkboxes, and bulk move/delete/copy URLs.
* **Distraction-Free Mode:** Toggle web favicons on or off in Settings for a clean, minimalist reading layout.
* **Resources Hub:** Organize recurring documentation, links, and assets into categorized sections.
* **Notes:** Built-in markdown notes scratchpad per space with auto-saving, live split-pane preview, and formatting toolbar.
* **Tasks:** Space checklists with completion states and ordering.
* **Global Search:** Fast multi-keyword search across all spaces, open tabs, notes, tasks, and resource items.

### 🎨 Themes & Customization
* **Independent Sidebar & Canvas Modes:** Choose between **Split Mode** (Dark sidebar + Light canvas), **All Dark**, or **All Light**.
* **13 Curated Surface Palettes:**
  * **7 Dark Mode Palettes:**
    * **Midnight OLED:** True `#000000` pitch black backdrop & sidebar with crisp 4-tier carbon card elevation (`#0a0a0c` / `#16161a`).
    * **Obsidian Charcoal:** Minimalist 4-tier matte Carbon Graphite (`#0a0a0c` canvas / `#131316` cards / `#26262b` borders).
    * **Space Indigo 🌌:** Deep cosmos (`#04060e`) with stars across Canvas, Sidebar & Header and a diagonal Milky Way nebula behind `#0d1226` cards.
    * **Sakura Afterglow 🌙:** Twilight city under a pink-violet sky (`#171827` canvas / `#201c30` sidebar / `#252439` plum cards) with glowing evening moon & stars.
    * **Purple Space:** Ultraviolet aurora curtains & ringed Saturn exoplanet over deep `#160c28` amethyst cards.
    * **Deep Slate:** Moonlit arctic horizon glow & coordinate dot-grid (`#080e1a` / `#111829`).
    * **Forest Dark:** Starry night sky, evergreen pine ridges & glowing firefly spores (`#060d0a` / `#0f1d16`).
  * **6 Light Mode Palettes:**
    * **Pure Snow:** Minimalist crisp white (`#ffffff` cards on `#f8fafc` snow).
    * **Sakura Blossom 🌸:** Multi-hue Japanese spring panorama under overarching sakura branches—blending spring sky blue, wisteria lavender, leaf-bud sage, warm sunlight, and sakura blush across every panel.
    * **Cool Zinc:** Precision Swiss studio micro-grid (`#e8ebf0`) with satin `#f3f5f8` cards.
    * **Soft Sky:** Summer cumulus sky (`#e3f0fc`) with soft azure `#f0f7ff` cards.
    * **Fresh Mint:** Morning sunlit botanical mist (`#e2f4eb`) with celadon `#effaf4` cards.
    * **Purple Serenity:** Pastel twilight dusk waves (`#ece4fa`) with `#f5f0fe` cards.
* **Full-Frame 4-Tier Theme Consistency:** Synchronized elevation across Sidebar, Header, Canvas, Tabs cards, nested Tab Groups, Modals, and Footer.
* **11 Accent Color Presets + Custom Picker:** Warm Peach, Sakura Rose, Ocean Blue, Royal Indigo, Violet Purple, Emerald Green, Sakura Blossom, Crimson Rose, Amber Gold, Ocean Cyan, and Sunset Orange, plus custom hex color picker with automatic contrast-aware foreground text.
* **Adjustable Sidebar Width:** Default (260px), Medium (320px), and Wide (380px) for long space titles.
* **Direct Changelog Access:** Clickable dynamic version badge in the footer linking directly to release notes and what's new.
* **Auto-Pinned Index Dashboard:** Always accessible at Tab 0 or via shortcut `Alt + Shift + W`.

---

## 🛠️ Tech Stack

* **Framework:** [WXT](https://wxt.dev/) (Vite + Web Extension Tools)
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
git clone https://github.com/abu-dojana/tab-manager.git
cd tab-manager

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

| Shortcut | Action |
|---|---|
| `Alt + Shift + W` | Focus or open the pinned SpaceTabs Dashboard |

---

## 💖 Support the Developer

SpaceTabs is free, open-source, and developed independently with zero paywalls. If it helps you stay organized and saves your RAM, consider supporting development:

- 🇧🇩 **SupportKori (Bangladesh):** [supportkori.com/abudojana](https://www.supportkori.com/abudojana) — Donate via bKash, Nagad, Rocket, or local debit/credit cards.
- ☕ **Patreon / Buy me a Coffee:** [patreon.com/abudojana](https://patreon.com/abudojana) — Support monthly or one-time via international credit/debit cards.
- ☕ **SociaBuzz:** [sociabuzz.com/abudojana/tribe](https://sociabuzz.com/abudojana/tribe) — Quick global tips and tribe support.
- ⭐ **GitHub:** Star this repo and follow [@abu-dojana](https://github.com/abu-dojana)

---

## 📄 License

Distributed under the [GNU General Public License v3.0 (GPL-3.0)](LICENSE). Local-first, open-source, and free forever.
