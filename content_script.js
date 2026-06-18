/**
 * Coursera Transcript Extractor — Content Script
 *
 * Injected into Coursera /learn/* pages. Waits for the transcript panel to
 * appear in the DOM, then injects a floating "Extract Transcript" button.
 * On click, scrapes the transcript, stores it via the background service
 * worker, and provides visual feedback.
 */

(function () {
  "use strict";

  // Guard against double-injection (SPA navigation can re-run content scripts)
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

  // ─── Utility: extract video title ───────────────────────────────────
  function getVideoTitle() {
    let title = document.title || "Untitled Video";
    // Strip common Coursera suffixes
    title = title.replace(/\s*\|\s*Coursera\s*$/i, "");
    title = title.replace(/\s*-\s*Coursera\s*$/i, "");
    return title.trim();
  }

  // ─── Core: scrape the transcript panel ──────────────────────────────
  function scrapeTranscript() {
    const root = document.querySelector(".rc-Transcript");
    if (!root) return null;

    const paragraphs = root.querySelectorAll(".rc-Paragraph");
    if (!paragraphs.length) return null;

    const plainLines = [];
    const timestampedLines = [];

    paragraphs.forEach((para) => {
      // ── Extract timestamp ──
      let timestamp = "";
      const btn = para.querySelector(".timestamp");
      if (btn) {
        // Get full button text then subtract the .sr-only child text
        const srOnly = btn.querySelector(".sr-only");
        const srText = srOnly ? srOnly.textContent : "";
        const fullText = btn.textContent || "";
        timestamp = fullText.replace(srText, "").trim();
      }

      // ── Extract phrases ──
      // Primary selector: .rc-Phrase .css-mlsl36
      let phraseSpans = para.querySelectorAll('.rc-Phrase .css-mlsl36');

      // Fallback if class names have changed
      if (!phraseSpans.length) {
        phraseSpans = para.querySelectorAll('.rc-Phrase span[aria-hidden="true"]');
      }

      // Second fallback: any span inside .phrases container
      if (!phraseSpans.length) {
        phraseSpans = para.querySelectorAll('.phrases span[aria-hidden="true"]');
      }

      const phrases = [];
      phraseSpans.forEach((span) => {
        const cleaned = cleanText(span.textContent);
        if (cleaned) phrases.push(cleaned);
      });

      const lineText = phrases.join(" ");
      if (!lineText) return; // skip empty paragraphs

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
    // Remove existing button if present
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
  function handleExtract() {
    const btn = document.getElementById(BUTTON_ID);
    if (btn) {
      btn.innerHTML = "⏳ Extracting...";
      btn.style.pointerEvents = "none";
    }

    const result = scrapeTranscript();

    if (!result) {
      showToast("⚠ Transcript panel not found. Make sure it's visible.", true);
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
        withTimestamps: result.withTimestamps
      }
    };

    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError) {
        // Fallback: save directly if background is unavailable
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

  // ─── Observer: wait for the transcript panel to appear ──────────────
  let retryCount = 0;
  let observer = null;

  function checkAndInject() {
    const transcriptRoot = document.querySelector(".rc-Transcript");
    if (transcriptRoot) {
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
    // Try immediately first
    if (checkAndInject()) return;

    // Set up MutationObserver
    observer = new MutationObserver((mutations) => {
      if (checkAndInject()) return;
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    // Fallback: interval-based retry in case observer misses it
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
  // Coursera is a SPA. When the user navigates between videos, the URL
  // changes via pushState/replaceState without a full page reload. We
  // must detect this and re-inject our button.

  function onNavigation() {
    // Reset state for the new page
    retryCount = 0;
    window.__courseraTranscriptExtractorLoaded = true; // keep guard

    // Small delay to let the new page content start rendering
    setTimeout(() => {
      startObserving();
    }, 500);
  }

  // Override pushState and replaceState to detect SPA navigation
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
