/**
 * Coursera Transcript Extractor — Popup Script
 *
 * Drives the popup UI: loads stored transcripts, switches between
 * timestamped / plain modes, copies to clipboard, downloads .txt,
 * and triggers extraction on the active tab.
 */

(function () {
  "use strict";

  // ─── DOM refs ───────────────────────────────────────────────────────
  const elContent      = document.getElementById("content");
  const elEmpty        = document.getElementById("emptyState");
  const elVideoTitle   = document.getElementById("videoTitle");
  const elExtractTime  = document.getElementById("extractTime");
  const elBox          = document.getElementById("transcriptBox");
  const elStats        = document.getElementById("stats");
  const elFlash        = document.getElementById("flash");
  const btnTimestamps  = document.getElementById("btnTimestamps");
  const btnPlain       = document.getElementById("btnPlain");
  const btnCopy        = document.getElementById("btnCopy");
  const btnDownload    = document.getElementById("btnDownload");
  const btnExtract     = document.getElementById("btnExtract");
  const btnExtractEmpty = document.getElementById("btnExtractEmpty");

  // ─── State ──────────────────────────────────────────────────────────
  let currentMode = "timestamps"; // "timestamps" | "plain"
  let storedData  = {};

  // ─── Helpers ────────────────────────────────────────────────────────

  function timeAgo(isoString) {
    if (!isoString) return "";
    const diff = Date.now() - new Date(isoString).getTime();
    const secs = Math.floor(diff / 1000);
    if (secs < 60) return "just now";
    const mins = Math.floor(secs / 60);
    if (mins < 60) return mins + " min" + (mins > 1 ? "s" : "") + " ago";
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + " hr" + (hrs > 1 ? "s" : "") + " ago";
    const days = Math.floor(hrs / 24);
    return days + " day" + (days > 1 ? "s" : "") + " ago";
  }

  function formatNumber(n) {
    return n.toLocaleString("en-US");
  }

  function countWords(text) {
    if (!text) return 0;
    return text.split(/\s+/).filter(Boolean).length;
  }

  function updateStats(text) {
    if (!text) {
      elStats.textContent = "—";
      return;
    }
    const words = countWords(text);
    const chars = text.length;
    elStats.textContent = formatNumber(words) + " words · " + formatNumber(chars) + " chars";
  }

  function showFlash(msg) {
    elFlash.textContent = msg;
    elFlash.classList.remove("hidden");
    setTimeout(() => elFlash.classList.add("hidden"), 2000);
  }

  // ─── Render ─────────────────────────────────────────────────────────

  function render() {
    const hasTranscript = storedData.lastTranscript && storedData.lastTranscript.length > 0;

    if (hasTranscript) {
      elContent.style.display = "block";
      elEmpty.style.display   = "none";

      elVideoTitle.textContent  = storedData.lastVideoTitle || "Untitled Video";
      elExtractTime.textContent = "Last extracted: " + timeAgo(storedData.lastExtractedAt);

      switchMode(currentMode);
    } else {
      elContent.style.display = "none";
      elEmpty.style.display   = "block";
    }
  }

  function switchMode(mode) {
    currentMode = mode;

    // Update toggle UI
    btnTimestamps.classList.toggle("active", mode === "timestamps");
    btnPlain.classList.toggle("active", mode === "plain");

    // Update textarea
    const text = mode === "timestamps"
      ? (storedData.lastTranscriptWithTimestamps || "")
      : (storedData.lastTranscript || "");

    elBox.value = text;
    updateStats(text);
  }

  // ─── Load from storage ─────────────────────────────────────────────

  function loadStorage() {
    chrome.storage.local.get(
      ["lastTranscript", "lastTranscriptWithTimestamps", "lastVideoTitle", "lastExtractedAt"],
      (items) => {
        storedData = items;
        render();
      }
    );
  }

  // ─── Extraction script (injected into the active tab) ──────────────
  // This is the function that chrome.scripting.executeScript runs in the
  // page context. It must be entirely self-contained.

  function extractionScript() {
    function cleanText(raw) {
      if (!raw) return "";
      return raw
        .replace(/\u200B/g, "")
        .replace(/\u00A0/g, " ")
        .trim();
    }

    const root = document.querySelector(".rc-Transcript");
    if (!root) return { error: "Transcript panel not found. Make sure the transcript sidebar is visible on the video page." };

    const paragraphs = root.querySelectorAll(".rc-Paragraph");
    if (!paragraphs.length) return { error: "No transcript paragraphs found." };

    const plainLines = [];
    const timestampedLines = [];

    paragraphs.forEach((para) => {
      let timestamp = "";
      const btn = para.querySelector(".timestamp");
      if (btn) {
        const srOnly = btn.querySelector(".sr-only");
        const srText = srOnly ? srOnly.textContent : "";
        const fullText = btn.textContent || "";
        timestamp = fullText.replace(srText, "").trim();
      }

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

    if (!plainLines.length) return { error: "Transcript text was empty after extraction." };

    let title = document.title || "Untitled Video";
    title = title.replace(/\s*\|\s*Coursera\s*$/i, "").replace(/\s*-\s*Coursera\s*$/i, "").trim();

    return {
      title: title,
      transcript: plainLines.join("\n"),
      withTimestamps: timestampedLines.join("\n")
    };
  }

  // ─── Trigger extraction on the active tab ──────────────────────────

  function triggerExtraction(button) {
    const originalText = button.innerHTML;
    button.innerHTML = "⏳ Extracting...";
    button.disabled = true;

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs || !tabs[0]) {
        button.innerHTML = originalText;
        button.disabled = false;
        showFlash("⚠ No active tab found.");
        return;
      }

      const tab = tabs[0];

      // Check if this is a Coursera page
      if (!tab.url || !tab.url.includes("coursera.org")) {
        button.innerHTML = originalText;
        button.disabled = false;
        showFlash("⚠ Navigate to a Coursera video page first.");
        return;
      }

      chrome.scripting.executeScript(
        {
          target: { tabId: tab.id },
          func: extractionScript
        },
        (results) => {
          button.innerHTML = originalText;
          button.disabled = false;

          if (chrome.runtime.lastError) {
            showFlash("⚠ " + chrome.runtime.lastError.message);
            return;
          }

          if (!results || !results[0] || !results[0].result) {
            showFlash("⚠ Extraction failed — no results returned.");
            return;
          }

          const result = results[0].result;

          if (result.error) {
            showFlash("⚠ " + result.error);
            return;
          }

          // Save to storage
          const payload = {
            lastTranscript: result.transcript,
            lastTranscriptWithTimestamps: result.withTimestamps,
            lastVideoTitle: result.title,
            lastExtractedAt: new Date().toISOString()
          };

          chrome.storage.local.set(payload, () => {
            storedData = payload;
            render();
            showFlash("✓ Transcript extracted!");

            // Show badge
            chrome.action.setBadgeText({ text: "✓" });
            chrome.action.setBadgeBackgroundColor({ color: "#0056D2" });
            setTimeout(() => chrome.action.setBadgeText({ text: "" }), 5000);
          });
        }
      );
    });
  }

  // ─── Copy to clipboard ─────────────────────────────────────────────

  async function copyToClipboard() {
    const text = elBox.value;
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      showFlash("✓ Copied!");
    } catch (err) {
      // Fallback: select-and-copy
      elBox.select();
      document.execCommand("copy");
      showFlash("✓ Copied!");
    }
  }

  // ─── Download .txt ─────────────────────────────────────────────────

  function downloadTxt() {
    const text = elBox.value;
    if (!text) return;

    const title = storedData.lastVideoTitle || "transcript";
    // Sanitize filename
    const safeName = title.replace(/[^a-zA-Z0-9 _-]/g, "").replace(/\s+/g, "_").substring(0, 80);
    const filename = safeName + "-transcript.txt";

    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);

    chrome.downloads.download(
      {
        url: url,
        filename: filename,
        saveAs: true
      },
      () => {
        URL.revokeObjectURL(url);
        showFlash("✓ Download started!");
      }
    );
  }

  // ─── Event listeners ───────────────────────────────────────────────

  btnTimestamps.addEventListener("click", () => switchMode("timestamps"));
  btnPlain.addEventListener("click",     () => switchMode("plain"));
  btnCopy.addEventListener("click",      copyToClipboard);
  btnDownload.addEventListener("click",  downloadTxt);
  btnExtract.addEventListener("click",   () => triggerExtraction(btnExtract));
  btnExtractEmpty.addEventListener("click", () => triggerExtraction(btnExtractEmpty));

  // ─── Init ───────────────────────────────────────────────────────────
  loadStorage();
})();
