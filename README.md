> **📚 EDUCATIONAL PURPOSE ONLY**
>
> This extension is created **purely for educational and demonstration purposes**. It serves as a practical
> example of how a Chrome extension (Manifest V3) can be built to interact with web pages — covering concepts
> such as DOM parsing, content scripts, background service workers, browser storage, and popup UI design.
> It is intended as a learning resource for developers exploring browser extension development and should
> **not** be used to violate any platform's Terms of Service. Use responsibly and at your own discretion.

---

> **⚠️ IMPORTANT LEGAL NOTICE**
>
> This extension may conflict with Coursera's Terms of Use. Specifically, Coursera's Acceptable Use Policy
> (Section 3) prohibits "any form of content, data, or text scraping (including but not limited to screen scraping,
> web harvesting, or web data extracting) through manual, mechanical, or automated means." While this tool only
> reads text already rendered on your screen (mimicking manual copy-paste), it technically qualifies as automated
> extraction under Coursera's broad definition. **By downloading, installing, or using this extension, you
> acknowledge this risk and accept full legal responsibility for your use.** This tool is provided "as-is" with
> no warranty. The developer(s) assume no liability for any consequences including account suspension or
> legal action. See the full [Disclaimer](#disclaimer) below.

---

# Transcript Extractor for Video Lectures

A Chrome Extension (Manifest V3) that extracts full transcripts from video lectures with one click. Get clean, timestamped text you can save as notes or download as a file — without manually copying from the sidebar.

## Features

- **DOM-Only Extraction** — Reads transcript text directly from the rendered page. Zero API calls to Coursera's servers.
- **Auto-Open Transcript Panel** — If the sidebar is closed, the extension automatically opens it, waits for it to render, then scrapes.
- **Transcript History** — Stores the last 20 extracted transcripts. Click any entry in the popup to revisit it.
- **Search Within Transcript** — Full-text search with match highlighting, match counter, and `Enter`/`Shift+Enter` to cycle through results.
- **Keyboard Shortcut** — Press `Alt+T` on any Coursera video page to extract without opening the popup.
- **Timestamps Toggle** — Switch between timestamped and plain-text views in the popup.
- **Copy / Download** — One-click copy to clipboard or download as a `.txt` file.
- **SPA-Aware** — Handles Coursera's single-page app navigation. The floating button re-injects when you navigate between lectures.
- **Zero Network Requests** — All data stays in your browser. No external servers, no APIs, no telemetry.

## Installation

1. Clone or download this repository:
   ```bash
   git clone https://github.com/your-username/transcript-extractor-for-lectures.git
   ```
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the project directory.
5. The extension icon appears in your toolbar. Pin it for quick access.

> **⚠️ Why not the Chrome Web Store?** Publishing an extension that references a trademarked name ("Coursera") to the public Web Store may trigger automated brand-protection takedowns. Distributing via GitHub + "Load unpacked" keeps the project accessible while staying under the radar.

## Usage

There are three ways to extract a transcript:

### 1. Floating Button (On-Page)

Navigate to any Coursera video lecture page. A blue **"📋 Extract Transcript"** button appears in the bottom-right corner. Click it — the transcript is extracted, stored, and ready in the popup.

### 2. Extension Popup

Click the extension icon in the toolbar. If a transcript has been extracted, you'll see:
- The video title and extraction timestamp
- Toggle between **timestamped** and **plain text** views
- A **search bar** to find specific content
- **Copy** and **Download** buttons
- A **history list** of previously extracted transcripts

If no transcript exists yet, click **"🔄 Extract from current tab"** to trigger extraction from the popup.

### 3. Keyboard Shortcut

Press **`Alt+T`** on any Coursera video page. The transcript is extracted in the background — no popup needed. Open the popup afterwards to copy or download.

> To customize the shortcut, go to `chrome://extensions/shortcuts`.

## How It Works

The extension uses a two-stage extraction pipeline with automatic fallback:

```
┌─────────────────────────────────────────────────┐
│     Extraction Pipeline (DOM-Only)             │
├─────────────────────────────────────────────────┤
│                                                 │
│  1. DOM Scraping (primary)                       │
│     └─ Query .rc-Transcript → .rc-Paragraph      │
│     └─ Extract timestamps + phrase spans         │
│     └─ Clean text, join, return                 │
│                                                 │
│  2. Auto-Open + Retry (fallback)                 │
│     └─ Click transcript panel button             │
│        (data-testid="item-tool-panel-button-     │
│         transcript")                             │
│     └─ Wait up to 3s for panel to render         │
│     └─ Retry DOM scraping                        │
│                                                 │
│  ✘ No API calls. No fetch(). No VTT downloads.   │
│    Reads ONLY what's rendered on screen.          │
│                                                 │
└─────────────────────────────────────────────────┘
```

### Why DOM-Only?

This design deliberately avoids making any `fetch()` calls to Coursera's servers (e.g., subtitle API endpoints). Instead, it reads only text that is already rendered on the user's screen — mimicking a human highlighting and copying text. This approach:

- **Won't trigger automated bot detection** or account bans
- **Requires no network permissions** beyond the host match
- **Respects the user's authenticated session** without making background requests

```
.rc-Transcript
  └─ .rc-Paragraph (one per transcript segment)
       ├─ .timestamp button → "[0:42]"
       └─ .rc-Phrase span[aria-hidden="true"] → "phrase text"
```

Multiple CSS selector fallbacks are used (`.css-mlsl36`, `span[aria-hidden="true"]`, `.phrases span`) to handle Coursera's CSS-module class name changes across deployments.

### Title Extraction

Video titles are resolved with a three-tier fallback:

| Priority | Selector | Example |
|----------|----------|---------|
| 1 | `h1.video-name` | `"First steps in RStudio"` |
| 2 | `[data-testid="video-item-title-and-attribution"] h1` | Same |
| 3 | `document.title` (stripped of `"| Coursera"` suffix) | Fallback |

## Project Structure

```
coursera-transcript-extractor/
├── manifest.json          # Extension manifest (MV3), permissions, commands
├── content_script.js      # Injected into Coursera pages — extraction + floating button
├── background.js          # Service worker — storage, history, keyboard shortcut handler
├── popup.html             # Popup UI markup
├── popup.js               # Popup logic — history, search, VTT parsing, copy/download
├── popup.css              # Popup styles
└── icons/
    └── icon128.png        # Extension icon
```

## Architecture

### Message Flow

```
┌──────────────────┐    transcriptExtracted     ┌──────────────────┐
│  content_script  │ ─────────────────────────→  │   background.js  │
│                  │                             │  (service worker) │
│  - VTT fetch     │                             │  - Save to store │
│  - DOM scrape    │    chrome.storage.local     │  - Update history│
│  - Auto-open     │ ←───────────────────────→   │  - Badge "✓"     │
│  - Toast UI      │                             │  - Alt+T handler │
└──────────────────┘                             └──────────────────┘
        ↑                                                ↑
        │              chrome.storage.local              │
        └──────────────────────┬─────────────────────────┘
                               │
                      ┌────────┴────────┐
                      │    popup.js     │
                      │  - Read/display │
                      │  - History list │
                      │  - Search       │
                      │  - Copy/DL      │
                      └─────────────────┘
```

### Storage Schema

All data is stored in `chrome.storage.local`:

| Key | Type | Description |
|-----|------|-------------|
| `lastTranscript` | `string` | Plain text of the most recent transcript |
| `lastTranscriptWithTimestamps` | `string` | Timestamped version of the most recent transcript |
| `lastVideoTitle` | `string` | Title of the most recently extracted video |
| `lastExtractedAt` | `string` (ISO 8601) | When the last extraction occurred |
| `lastVideoUrl` | `string` | URL of the most recently extracted video |
| `transcriptHistory` | `Array<HistoryEntry>` | Last 20 transcripts (deduped by URL, newest first) |

**`HistoryEntry` shape:**

```jsonc
{
  "title": "First steps in RStudio",
  "transcript": "Hello everyone. Welcome to...",
  "withTimestamps": "[0:07] Hello everyone. Welcome to...",
  "url": "https://www.coursera.org/learn/da-112.../lecture/...",
  "courseSlug": "da-112-introduction-to-r",
  "extractedAt": "2026-06-18T06:20:00.000Z"
}
```

### SPA Navigation

Coursera is a React single-page application — navigating between lectures doesn't trigger a full page reload. The content script handles this by monkey-patching `history.pushState` and `history.replaceState`, and listening for `popstate` events. On each navigation, the observer restarts to detect the new video's `<video>` element and re-inject the floating button.

## Permissions

| Permission | Why |
|------------|-----|
| `activeTab` | Access the current tab to inject extraction scripts |
| `scripting` | Execute extraction functions via `chrome.scripting.executeScript` |
| `clipboardWrite` | Copy transcript to clipboard from the popup |
| `downloads` | Download transcript as a `.txt` file |
| `storage` | Persist transcripts and history in `chrome.storage.local` |
| `alarms` | Service-worker-safe badge clearing (replaces unreliable `setTimeout`) |
| `*://*.coursera.org/*` | Host permission — content script only runs on Coursera |

## Privacy

This extension is completely offline and private:

- **No external network requests.** The only fetch is to Coursera's own subtitle URL (`/api/subtitleAssetProxy.v1/...`), which is a same-origin request within your authenticated session.
- **No data leaves your browser.** Transcripts are stored locally in `chrome.storage.local` and never transmitted anywhere.
- **No analytics, telemetry, or tracking.** Zero third-party scripts.
- **No server component.** The extension runs entirely client-side.

## Disclaimer

> **⚠️ LEGAL DISCLAIMER — READ CAREFULLY**
>
> **Terms of Service Conflict:** Coursera's Terms of Use (effective January 1, 2026), specifically the
> Acceptable Use Policy Section 3, state: *"Without prior written consent from us, you also aren't allowed
> to visit or use our Services for any form of content, data, or text scraping (including but not limited
> to screen scraping, web harvesting, or web data extracting) through manual, mechanical, or automated
> means including by the use of bots or other similar software."* This extension programmatically reads
> DOM elements rendered on your screen, which may constitute "screen scraping through automated means"
> under this clause.
>
> **Your Responsibility:** By using this extension, you accept full legal responsibility for ensuring
> your use complies with all applicable terms of service, laws, and regulations. The developer(s) of this
> extension provide it solely as an educational and accessibility aid for personal, non-commercial use.
>
> **No Warranty:** This extension is provided "AS IS" without warranty of any kind, express or implied.
> In no event shall the developer(s) be held liable for any claim, damages, account suspension,
> termination, or other consequence arising from the use of this software.
>
> **Prohibited Uses:** You must NOT use this tool for:
> - Bulk or systematic content extraction
> - Content redistribution, republishing, or reselling
> - Training, fine-tuning, or developing AI/ML models
> - Any commercial purpose whatsoever
> - Any activity that violates Coursera's Terms of Use
>
> **Not Affiliated:** This project is not affiliated with, endorsed by, sponsored by, or approved by
> Coursera, Inc. "Coursera" is a registered trademark of Coursera, Inc.

By downloading, installing, or using this extension, you represent that you have read, understood, and
agreed to the above terms. If you do not agree, do not use this extension.

## License

[MIT](LICENSE)
