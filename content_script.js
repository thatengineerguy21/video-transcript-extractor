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

  // ─── Iconsax Linear SVG icons (inline for content script isolation) ─
  const CTE_ICON = {
    document: '<svg style="display:inline-block;vertical-align:middle;margin-right:6px;position:relative;top:-1px" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v10c0 3-1.5 5-5 5H8c-3.5 0-5-2-5-5V7c0-3 1.5-5 5-5h8c3.5 0 5 2 5 5Z"/><path d="M14.5 4.5v2c0 1.1.9 2 2 2h2M8 13h4M8 17h8"/></svg>',
    tick: '<svg style="display:inline-block;vertical-align:middle;margin-right:6px;position:relative;top:-1px" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c5.5 0 10-4.5 10-10S17.5 2 12 2 2 6.5 2 12s4.5 10 10 10Z"/><path d="m7.75 12 2.83 2.83 5.67-5.66"/></svg>',
    refresh: '<svg style="display:inline-block;vertical-align:middle;margin-right:6px;position:relative;top:-1px;animation:cte-spin 1s linear infinite" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12c0 5.52-4.48 10-10 10s-8.89-5.56-8.89-5.56m0 0h4.52m-4.52 0v5M2 12C2 6.48 6.44 2 12 2c6.67 0 10 5.56 10 5.56m0 0v-5m0 5h-4.44"/></svg>',
    warning: '<svg style="display:inline-block;vertical-align:middle;margin-right:6px;position:relative;top:-1px" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v5M12 21.41H5.94c-3.47 0-4.92-2.48-3.24-5.51l3.12-5.62L8.76 5c1.78-3.21 4.7-3.21 6.48 0l2.94 5.29 3.12 5.62c1.68 3.03.22 5.51-3.24 5.51H12Z"/><path d="M11.995 17h.009"/></svg>',
  };

  // Inject spinner keyframe for the content script
  (function injectSpinnerCSS() {
    if (document.getElementById('cte-spinner-css')) return;
    const style = document.createElement('style');
    style.id = 'cte-spinner-css';
    style.textContent = '@keyframes cte-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }';
    document.head.appendChild(style);
  })();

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
      padding: "12px 22px",
      borderRadius: "14px",
      color: "#fff",
      fontSize: "13px",
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      fontWeight: "600",
      letterSpacing: "0.01em",
      boxShadow: isError
        ? "0 8px 32px rgba(211, 47, 47, 0.35), 0 0 20px rgba(211, 47, 47, 0.15)"
        : "0 8px 32px rgba(59, 130, 246, 0.35), 0 0 20px rgba(59, 130, 246, 0.15)",
      background: isError
        ? "linear-gradient(135deg, hsl(4, 71%, 50%) 0%, hsl(4, 71%, 38%) 100%)"
        : "linear-gradient(135deg, hsl(217, 92%, 55%) 0%, hsl(217, 85%, 42%) 100%)",
      backdropFilter: "blur(12px)",
      WebkitBackdropFilter: "blur(12px)",
      border: "1px solid " + (isError ? "rgba(211, 47, 47, 0.25)" : "rgba(59, 130, 246, 0.25)"),
      transition: "all 0.4s cubic-bezier(0.16, 1, 0.3, 1)",
      opacity: "0",
      transform: "translateY(12px)"
    });

    // Trigger entrance animation
    requestAnimationFrame(() => {
      toast.style.opacity = "1";
      toast.style.transform = "translateY(0)";
    });

    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(8px)";
      setTimeout(() => toast.remove(), 400);
    }, 2500);
  }

  // ─── UI: inject the floating extract button ─────────────────────────
  function injectButton() {
    const existing = document.getElementById(BUTTON_ID);
    if (existing) existing.remove();

    const btn = document.createElement("button");
    btn.id = BUTTON_ID;
    btn.innerHTML = CTE_ICON.document + 'Extract Transcript';
    Object.assign(btn.style, {
      position: "fixed",
      bottom: "32px",
      right: "24px",
      zIndex: "99999",
      padding: "14px 26px",
      border: "1px solid rgba(59, 130, 246, 0.2)",
      borderRadius: "28px",
      background: "linear-gradient(135deg, hsl(217, 92%, 55%) 0%, hsl(217, 85%, 42%) 100%)",
      color: "#fff",
      fontSize: "13px",
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      fontWeight: "600",
      letterSpacing: "0.01em",
      cursor: "pointer",
      boxShadow: "0 8px 32px rgba(59, 130, 246, 0.35), 0 0 20px rgba(59, 130, 246, 0.12)",
      transition: "all 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
      lineHeight: "1",
      backdropFilter: "blur(12px)",
      WebkitBackdropFilter: "blur(12px)"
    });

    btn.addEventListener("mouseenter", () => {
      btn.style.transform = "translateY(-3px) scale(1.02)";
      btn.style.boxShadow = "0 12px 40px rgba(59, 130, 246, 0.45), 0 0 30px rgba(59, 130, 246, 0.18)";
    });
    btn.addEventListener("mouseleave", () => {
      btn.style.transform = "translateY(0) scale(1)";
      btn.style.boxShadow = "0 8px 32px rgba(59, 130, 246, 0.35), 0 0 20px rgba(59, 130, 246, 0.12)";
    });

    btn.addEventListener("click", handleExtract);
    document.body.appendChild(btn);
  }

  // ─── Handler: extract and persist ───────────────────────────────────
  async function handleExtract() {
    const btn = document.getElementById(BUTTON_ID);
    if (btn) {
      btn.innerHTML = CTE_ICON.refresh + 'Extracting...';
      btn.style.pointerEvents = "none";
    }

    const result = await extractTranscript();

    if (!result) {
      showToast("Could not extract transcript. No subtitles or panel found.", true);
      if (btn) {
        btn.innerHTML = CTE_ICON.document + 'Extract Transcript';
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

      showToast("Transcript extracted! Click the extension icon to view.");
      if (btn) {
        btn.innerHTML = CTE_ICON.tick + 'Extracted!';
        btn.style.background = "linear-gradient(135deg, hsl(152, 69%, 42%) 0%, hsl(152, 69%, 30%) 100%)";
        btn.style.boxShadow = "0 8px 32px rgba(46, 125, 50, 0.35), 0 0 20px rgba(46, 125, 50, 0.15)";
        setTimeout(() => {
          btn.innerHTML = CTE_ICON.document + 'Extract Transcript';
          btn.style.background = "linear-gradient(135deg, hsl(217, 92%, 55%) 0%, hsl(217, 85%, 42%) 100%)";
          btn.style.boxShadow = "0 8px 32px rgba(59, 130, 246, 0.35), 0 0 20px rgba(59, 130, 246, 0.12)";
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
