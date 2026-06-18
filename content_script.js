/**
 * Transcript Extractor for Video Lectures — Content Script (v2)
 *
 * Design principle: DOM-parsing only. This extension NEVER makes API calls
 * to Coursera's servers. It only reads text already rendered on the user's
 * screen, mimicking a human highlighting and copying text.
 *
 * Features:
 * 1. DOM scraping from the transcript sidebar panel
 * 2. Auto-opens transcript panel if closed (using data-testid selector)
 * 3. Better video title extraction from h1.video-name
 * 4. Course slug extraction for history grouping
 * 5. SPA navigation handling
 */

(function () {
  "use strict";

  // Guard against double-injection
  if (window.__courseraTranscriptExtractorLoaded) return;
  window.__courseraTranscriptExtractorLoaded = true;

  // ─── Constants ──────────────────────────────────────────────────────
  const BUTTON_ID = "cte-extract-btn";
  const TOAST_ID = "cte-toast";
  const MAX_RETRIES = 30;
  const RETRY_INTERVAL_MS = 500;

  // ─── Utility: clean text ────────────────────────────────────────────
  function cleanText(raw) {
    if (!raw) return "";
    return raw
      .replace(/\u200B/g, "")   // zero-width spaces
      .replace(/\u00A0/g, " ")  // non-breaking spaces → regular spaces
      .trim();
  }

  // ─── Utility: extract video title (improved) ───────────────────────
  function getVideoTitle() {
    // Primary: h1.video-name (always present on video pages)
    const h1 = document.querySelector("h1.video-name");
    if (h1 && h1.textContent.trim()) return h1.textContent.trim();

    // Secondary: data-testid attribute
    const titleDiv = document.querySelector('[data-testid="video-item-title-and-attribution"] h1');
    if (titleDiv && titleDiv.textContent.trim()) return titleDiv.textContent.trim();

    // Fallback: document.title
    let title = document.title || "Untitled Video";
    title = title.replace(/\s*[|\-]\s*Coursera\s*$/i, "");
    return title.trim();
  }

  // ─── Utility: extract course slug from URL ──────────────────────────
  function getCourseSlug() {
    const match = window.location.pathname.match(/\/learn\/([^/]+)/);
    return match ? match[1] : "";
  }

  // ─── DOM scraping from transcript panel ─────────────────────────────
  // This is the ONLY extraction method. We never fetch from Coursera's
  // API — we only read what's already rendered in the DOM.
  function extractFromDOM() {
    const root = document.querySelector(".rc-Transcript");
    if (!root) return null;

    const paragraphs = root.querySelectorAll(".rc-Paragraph");
    if (!paragraphs.length) return null;

    const plainLines = [];
    const timestampedLines = [];

    paragraphs.forEach((para) => {
      // Extract timestamp
      let timestamp = "";
      const btn = para.querySelector(".timestamp");
      if (btn) {
        const srOnly = btn.querySelector(".sr-only");
        const srText = srOnly ? srOnly.textContent : "";
        const fullText = btn.textContent || "";
        timestamp = fullText.replace(srText, "").trim();
      }

      // Extract phrases — multiple fallback selectors
      let phraseSpans = para.querySelectorAll('.rc-Phrase .css-mlsl36');
      if (!phraseSpans.length) {
        phraseSpans = para.querySelectorAll('.rc-Phrase span[aria-hidden="true"]');
      }
      if (!phraseSpans.length) {
        phraseSpans = para.querySelectorAll('.phrases span[aria-hidden="true"]');
      }

      const phrases = [];
      phraseSpans.forEach((span) => {
        const cleaned = cleanText(span.textContent);
        if (cleaned) phrases.push(cleaned);
      });

      const lineText = phrases.join(" ");
      if (!lineText) return;

      plainLines.push(lineText);
      if (timestamp) {
        timestampedLines.push("[" + timestamp + "] " + lineText);
      } else {
        timestampedLines.push(lineText);
      }
    });

    if (!plainLines.length) return null;

    return {
      plain: plainLines.join("\n"),
      withTimestamps: timestampedLines.join("\n")
    };
  }

  // ─── Auto-open transcript panel ─────────────────────────────────────
  function autoOpenTranscriptPanel() {
    const btn = document.querySelector(
      'button[data-testid="item-tool-panel-button-transcript"]'
    );
    if (btn && btn.getAttribute("aria-pressed") === "false") {
      btn.click();
      return true;
    }
    return false;
  }

  // ─── Combined extraction (DOM-only) ─────────────────────────────────
  async function extractTranscript() {
    // Method 1: DOM scraping — try existing panel
    const domResult = extractFromDOM();
    if (domResult) return domResult;

    // Method 2: Auto-open panel, wait, then DOM scrape
    const opened = autoOpenTranscriptPanel();
    if (opened) {
      // Wait for panel to render (up to 3 seconds)
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const retryResult = extractFromDOM();
        if (retryResult) return retryResult;
      }
    }

    return null;
  }

  // ─── UI: show a toast notification ──────────────────────────────────
  function showToast(text, isError) {
    let toast = document.getElementById(TOAST_ID);
    if (toast) toast.remove();

    toast = document.createElement("div");
    toast.id = TOAST_ID;
    toast.textContent = text;
    Object.assign(toast.style, {
      position: "fixed",
      bottom: "90px",
      right: "24px",
      zIndex: "100000",
      padding: "10px 20px",
      borderRadius: "8px",
      color: "#fff",
      fontSize: "14px",
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      fontWeight: "500",
      boxShadow: "0 4px 16px rgba(0,0,0,0.25)",
      background: isError ? "#D32F2F" : "#0056D2",
      transition: "opacity 0.3s ease",
      opacity: "1"
    });

    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 300);
    }, 2500);
  }

  // ─── UI: inject the floating extract button ─────────────────────────
  function injectButton() {
    const existing = document.getElementById(BUTTON_ID);
    if (existing) existing.remove();

    const btn = document.createElement("button");
    btn.id = BUTTON_ID;
    btn.innerHTML = "📋 Extract Transcript";
    Object.assign(btn.style, {
      position: "fixed",
      bottom: "32px",
      right: "24px",
      zIndex: "99999",
      padding: "12px 22px",
      border: "none",
      borderRadius: "28px",
      background: "linear-gradient(135deg, #0056D2 0%, #003FA3 100%)",
      color: "#fff",
      fontSize: "14px",
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      fontWeight: "600",
      cursor: "pointer",
      boxShadow: "0 4px 20px rgba(0, 86, 210, 0.4)",
      transition: "all 0.2s ease",
      lineHeight: "1"
    });

    btn.addEventListener("mouseenter", () => {
      btn.style.transform = "translateY(-2px)";
      btn.style.boxShadow = "0 6px 24px rgba(0, 86, 210, 0.55)";
    });
    btn.addEventListener("mouseleave", () => {
      btn.style.transform = "translateY(0)";
      btn.style.boxShadow = "0 4px 20px rgba(0, 86, 210, 0.4)";
    });

    btn.addEventListener("click", handleExtract);
    document.body.appendChild(btn);
  }

  // ─── Handler: extract and persist ───────────────────────────────────
  async function handleExtract() {
    const btn = document.getElementById(BUTTON_ID);
    if (btn) {
      btn.innerHTML = "⏳ Extracting...";
      btn.style.pointerEvents = "none";
    }

    const result = await extractTranscript();

    if (!result) {
      showToast("⚠ Could not extract transcript. No subtitles or panel found.", true);
      if (btn) {
        btn.innerHTML = "📋 Extract Transcript";
        btn.style.pointerEvents = "auto";
      }
      return;
    }

    const title = getVideoTitle();

    const payload = {
      action: "transcriptExtracted",
      data: {
        title: title,
        transcript: result.plain,
        withTimestamps: result.withTimestamps,
        url: window.location.href,
        courseSlug: getCourseSlug()
      }
    };

    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError) {
        // Fallback: save directly
        chrome.storage.local.set({
          lastTranscript: result.plain,
          lastTranscriptWithTimestamps: result.withTimestamps,
          lastVideoTitle: title,
          lastExtractedAt: new Date().toISOString()
        });
      }

      showToast("✓ Transcript extracted! Click the extension icon to view.");
      if (btn) {
        btn.innerHTML = "✓ Extracted!";
        btn.style.background = "linear-gradient(135deg, #2E7D32 0%, #1B5E20 100%)";
        setTimeout(() => {
          btn.innerHTML = "📋 Extract Transcript";
          btn.style.background = "linear-gradient(135deg, #0056D2 0%, #003FA3 100%)";
          btn.style.pointerEvents = "auto";
        }, 2000);
      }
    });
  }

  // ─── Observer: detect video page and inject button ──────────────────
  // With VTT extraction, we no longer need to wait for .rc-Transcript.
  // We inject the button as soon as a <video> element is present.
  let retryCount = 0;
  let observer = null;

  function isVideoPage() {
    return (
      document.querySelector("video") !== null ||
      document.querySelector(".rc-Transcript") !== null ||
      document.querySelector('button[data-testid="item-tool-panel-button-transcript"]') !== null
    );
  }

  function checkAndInject() {
    if (isVideoPage()) {
      injectButton();
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      return true;
    }
    return false;
  }

  function startObserving() {
    if (checkAndInject()) return;

    observer = new MutationObserver(() => {
      checkAndInject();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    // Fallback: interval-based retry
    const fallbackInterval = setInterval(() => {
      retryCount++;
      if (checkAndInject() || retryCount >= MAX_RETRIES) {
        clearInterval(fallbackInterval);
        if (observer) {
          observer.disconnect();
          observer = null;
        }
      }
    }, RETRY_INTERVAL_MS);
  }

  // ─── SPA Navigation Handling ────────────────────────────────────────
  function onNavigation() {
    retryCount = 0;
    window.__courseraTranscriptExtractorLoaded = true;
    setTimeout(() => startObserving(), 500);
  }

  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;

  history.pushState = function () {
    originalPushState.apply(this, arguments);
    window.dispatchEvent(new Event("cte-navigation"));
  };

  history.replaceState = function () {
    originalReplaceState.apply(this, arguments);
    window.dispatchEvent(new Event("cte-navigation"));
  };

  window.addEventListener("popstate", onNavigation);
  window.addEventListener("cte-navigation", onNavigation);

  // ─── Kick off ───────────────────────────────────────────────────────
  startObserving();
})();
