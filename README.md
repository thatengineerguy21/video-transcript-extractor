# Coursera Transcript Extractor

A Chrome Extension (Manifest V3) that extracts full transcripts from Coursera video lectures with one click. Get clean, timestamped text you can paste into an AI chatbot, save as notes, or download as a file — without manually copying from the sidebar.

## Features

- **VTT-Based Extraction** — Fetches subtitles directly from the video's `<track>` element. Works even when the transcript panel is closed.
- **Auto-Open Transcript Panel** — If VTT extraction isn't available, the extension automatically opens the transcript sidebar and scrapes the DOM.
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
   git clone https://github.com/thatengineerguy21/coursera-transcript-extractor.git
   ```
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the project directory.
5. The extension icon appears in your toolbar. Pin it for quick access.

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

The extension uses a three-stage extraction pipeline with automatic fallback:

```
┌─────────────────────────────────────────────────┐
│          Extraction Pipeline (Priority)          │
├─────────────────────────────────────────────────┤
│                                                  │
│  1. VTT Fetch (preferred)                        │
│     └─ Find <track> element in <video>           │
│     └─ Fetch the .vtt subtitle file (same-origin)│
│     └─ Parse WebVTT cues → merge into paragraphs │
│                                                  │
│  2. DOM Scraping (fallback)                      │
│     └─ Query .rc-Transcript → .rc-Paragraph      │
│     └─ Extract timestamps + phrase spans         │
│                                                  │
│  3. Auto-Open + Retry (last resort)              │
│     └─ Click transcript panel button             │
│        (data-testid="item-tool-panel-button-     │
│         transcript")                             │
│     └─ Wait up to 3s for panel to render         │
│     └─ Retry DOM scraping                        │
│                                                  │
└─────────────────────────────────────────────────┘
```

### VTT Parsing

Coursera videos include a `<track>` element with a signed URL pointing to a WebVTT subtitle file:

```html
<track id="en" kind="captions" label="English"
  src="/api/subtitleAssetProxy.v1/...?fileExtension=vtt"
  srclang="en">
```

The extension fetches this file using `fetch()` with `credentials: "include"` (same-origin, authenticated). The VTT is parsed into cues, then consecutive cues are merged into paragraphs when there's a gap greater than 2 seconds between them. This produces natural paragraph breaks rather than one-line-per-cue output.

### DOM Scraping

When VTT is unavailable, the extension falls back to reading the transcript panel DOM:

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
| `*://*.coursera.org/*` | Host permission — content script only runs on Coursera |

## Privacy

This extension is completely offline and private:

- **No external network requests.** The only fetch is to Coursera's own subtitle URL (`/api/subtitleAssetProxy.v1/...`), which is a same-origin request within your authenticated session.
- **No data leaves your browser.** Transcripts are stored locally in `chrome.storage.local` and never transmitted anywhere.
- **No analytics, telemetry, or tracking.** Zero third-party scripts.
- **No server component.** The extension runs entirely client-side.

## Known Limitations

| Limitation | Details |
|------------|---------|
| **Videos without subtitles** | If a Coursera video has no uploaded subtitles (no `<track>` element and no transcript panel), extraction will fail. This is rare but possible for some older or third-party content. |
| **Non-English transcripts** | The extension prioritizes English subtitles but falls back to whatever language is available. Multi-language selection is not yet supported. |
| **CSS class instability** | Coursera uses CSS Modules, so class names like `.css-mlsl36` can change between deployments. The extension uses multiple fallback selectors, but a Coursera redesign could break DOM scraping. VTT extraction is unaffected. |
| **History limit** | Only the 20 most recent transcripts are stored. Older entries are evicted automatically. |
| **Keyboard shortcut conflicts** | `Alt+T` may conflict with other extensions or browser features. Customize it at `chrome://extensions/shortcuts`. |
| **Auto-open timing** | The auto-open panel fallback waits up to 3 seconds for the transcript panel to render. On very slow connections, this may not be enough. |

## License

[MIT](LICENSE)
