/**
 * Transcript Extractor for Video Lectures — Background Service Worker (v2)
 *
 * Handles:
 * 1. "transcriptExtracted" messages — saves to storage + history
 * 2. Badge indicator when transcript is ready (via chrome.alarms)
 * 3. Alt+T keyboard shortcut to trigger extraction on the active tab
 * 4. onInstalled initialization
 */

const MAX_HISTORY = 20;
const BADGE_ALARM_NAME = "clearBadge";

// ─── Extension lifecycle ──────────────────────────────────────────────
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    // Initialize default storage on first install
    chrome.storage.local.set({ transcriptHistory: [] });
  }
  // Future: handle "update" for data migrations between versions
});

// ─── Alarm listener (service-worker-safe badge clearing) ──────────────
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === BADGE_ALARM_NAME) {
    chrome.action.setBadgeText({ text: "" });
  }
});

// ─── Save transcript to storage + history ─────────────────────────────
function saveTranscript(data, sendResponse) {
  const { title, transcript, withTimestamps, url, courseSlug } = data;
  const extractedAt = new Date().toISOString();

  const historyEntry = {
    title: title || "Untitled Video",
    transcript,
    withTimestamps,
    url: url || "",
    courseSlug: courseSlug || "",
    extractedAt
  };

  chrome.storage.local.get(["transcriptHistory"], (result) => {
    let history = result.transcriptHistory || [];

    // Remove duplicate if same URL exists
    if (url) {
      history = history.filter((h) => h.url !== url);
    }

    // Add new entry at the front
    history.unshift(historyEntry);

    // Cap at MAX_HISTORY
    if (history.length > MAX_HISTORY) {
      history = history.slice(0, MAX_HISTORY);
    }

    const storagePayload = {
      lastTranscript: transcript,
      lastTranscriptWithTimestamps: withTimestamps,
      lastVideoTitle: title,
      lastExtractedAt: extractedAt,
      lastVideoUrl: url || "",
      transcriptHistory: history
    };

    chrome.storage.local.set(storagePayload, () => {
      // Show a ✓ badge, then clear it after ~5 seconds via chrome.alarms
      // (setTimeout is unreliable in service workers — they can terminate early)
      chrome.action.setBadgeText({ text: "✓" });
      chrome.action.setBadgeBackgroundColor({ color: "#0056D2" });
      chrome.alarms.create(BADGE_ALARM_NAME, { delayInMinutes: 5 / 60 });

      if (sendResponse) sendResponse({ success: true });
    });
  });
}

// ─── Message listener ─────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "transcriptExtracted") {
    saveTranscript(message.data, sendResponse);
    return true; // keep channel open for async
  }

  if (message.action === "clearBadge") {
    chrome.action.setBadgeText({ text: "" });
    sendResponse({ success: true });
  }

  if (message.action === "clearHistory") {
    chrome.storage.local.set({ transcriptHistory: [] }, () => {
      sendResponse({ success: true });
    });
    return true;
  }
});

// ─── Keyboard shortcut handler (Alt+T) ───────────────────────────────
chrome.commands.onCommand.addListener((command) => {
  if (command === "extract-transcript") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs || !tabs[0]) return;
      const tab = tabs[0];
      if (!tab.url || !tab.url.includes("coursera.org")) return;

      chrome.scripting.executeScript(
        {
          target: { tabId: tab.id },
          func: triggerExtractionFromShortcut
        },
        (results) => {
          if (chrome.runtime.lastError) return;
          if (!results || !results[0] || !results[0].result) return;

          const result = results[0].result;
          if (result.error) return;

          saveTranscript(result);
        }
      );
    });
  }
});

// ─── Extraction function injected by keyboard shortcut ────────────────
// Must be self-contained (runs in page context via executeScript)
function triggerExtractionFromShortcut() {
  // ── Helpers ──
  function cleanText(raw) {
    if (!raw) return "";
    return raw.replace(/\u200B/g, "").replace(/\u00A0/g, " ").trim();
  }

  function getVideoTitle() {
    const h1 = document.querySelector("h1.video-name");
    if (h1) return h1.textContent.trim();
    const titleDiv = document.querySelector('[data-testid="video-item-title-and-attribution"] h1');
    if (titleDiv) return titleDiv.textContent.trim();
    return document.title.replace(/\s*[|\-]\s*Coursera\s*$/i, "").trim();
  }

  function getCourseSlug() {
    const match = window.location.pathname.match(/\/learn\/([^/]+)/);
    return match ? match[1] : "";
  }

  // ── Try DOM scraping first ──
  const root = document.querySelector(".rc-Transcript");
  if (root) {
    const paragraphs = root.querySelectorAll(".rc-Paragraph");
    if (paragraphs.length) {
      const plainLines = [];
      const timestampedLines = [];

      paragraphs.forEach((para) => {
        let timestamp = "";
        const btn = para.querySelector(".timestamp");
        if (btn) {
          const srOnly = btn.querySelector(".sr-only");
          const srText = srOnly ? srOnly.textContent : "";
          timestamp = btn.textContent.replace(srText, "").trim();
        }

        let phraseSpans = para.querySelectorAll('.rc-Phrase .css-mlsl36');
        if (!phraseSpans.length) phraseSpans = para.querySelectorAll('.rc-Phrase span[aria-hidden="true"]');
        if (!phraseSpans.length) phraseSpans = para.querySelectorAll('.phrases span[aria-hidden="true"]');

        const phrases = [];
        phraseSpans.forEach((span) => {
          const cleaned = cleanText(span.textContent);
          if (cleaned) phrases.push(cleaned);
        });

        const lineText = phrases.join(" ");
        if (!lineText) return;

        plainLines.push(lineText);
        timestampedLines.push(timestamp ? "[" + timestamp + "] " + lineText : lineText);
      });

      if (plainLines.length) {
        return {
          title: getVideoTitle(),
          transcript: plainLines.join("\n"),
          withTimestamps: timestampedLines.join("\n"),
          url: window.location.href,
          courseSlug: getCourseSlug()
        };
      }
    }
  }

  // ── No transcript panel — return error (VTT fetch can't be done synchronously here) ──
  return { error: "Transcript panel not found. Open the Transcript tab or use the extension popup." };
}
