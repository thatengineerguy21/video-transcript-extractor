/**
 * Transcript Extractor for Video Lectures — Popup Script (v2)
 *
 * Design principle: DOM-parsing only. This extension NEVER makes API calls
 * to Coursera's servers. It only reads text already rendered in the DOM.
 *
 * Features:
 * 1. Transcript history (last 20 videos)
 * 2. Search within transcript with highlighting
 * 3. DOM-only extraction with auto-open panel fallback
 * 4. First-run consent gate (user must agree before using)
 */

(function () {
  "use strict";

  // ─── Consent Gate ────────────────────────────────────────────────────
  // Check if user has accepted the disclaimer. If not, show the consent
  // overlay and block all functionality until they agree.

  const elConsentOverlay = document.getElementById("consentOverlay");
  const elMainApp        = document.getElementById("mainApp");
  const elConsentCheck   = document.getElementById("consentCheck");
  const btnConsent       = document.getElementById("btnConsent");

  // Checkbox enables/disables the agree button
  elConsentCheck.addEventListener("change", () => {
    btnConsent.disabled = !elConsentCheck.checked;
  });

  // Agree button: save consent and show main app
  btnConsent.addEventListener("click", () => {
    if (!elConsentCheck.checked) return;
    chrome.storage.local.set({ consentAccepted: true }, () => {
      elConsentOverlay.style.display = "none";
      elMainApp.style.display = "block";
      initMainApp();
    });
  });

  // On popup open: check consent status
  chrome.storage.local.get("consentAccepted", (result) => {
    if (result.consentAccepted) {
      elConsentOverlay.style.display = "none";
      elMainApp.style.display = "block";
      initMainApp();
    } else {
      elConsentOverlay.style.display = "block";
      elMainApp.style.display = "none";
    }
  });

  // ─── Main App (only runs after consent) ─────────────────────────────

  function initMainApp() {

  // ─── DOM refs ───────────────────────────────────────────────────────
  const elContent        = document.getElementById("content");
  const elEmpty          = document.getElementById("emptyState");
  const elVideoTitle     = document.getElementById("videoTitle");
  const elExtractTime    = document.getElementById("extractTime");
  const elBox            = document.getElementById("transcriptBox");
  const elStats          = document.getElementById("stats");
  const elFlash          = document.getElementById("flash");
  const elSearchInput    = document.getElementById("searchInput");
  const elSearchCount    = document.getElementById("searchCount");
  const elHistorySection = document.getElementById("historySection");
  const elHistoryList    = document.getElementById("historyList");
  const btnTimestamps    = document.getElementById("btnTimestamps");
  const btnPlain         = document.getElementById("btnPlain");
  const btnCopy          = document.getElementById("btnCopy");
  const btnDownload      = document.getElementById("btnDownload");
  const btnExtract       = document.getElementById("btnExtract");
  const btnExtractEmpty  = document.getElementById("btnExtractEmpty");
  const btnClearHistory  = document.getElementById("btnClearHistory");

  // ─── State ──────────────────────────────────────────────────────────
  let currentMode = "timestamps"; // "timestamps" | "plain"
  let currentData = {};           // currently displayed transcript
  let historyData = [];           // all history entries
  let searchQuery = "";
  let currentMatchIndex = 0;
  let totalMatches = 0;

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

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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

  // ─── Get current displayed text ─────────────────────────────────────

  function getCurrentText() {
    return currentMode === "timestamps"
      ? (currentData.withTimestamps || currentData.lastTranscriptWithTimestamps || "")
      : (currentData.transcript || currentData.lastTranscript || "");
  }

  // ─── Render transcript with search highlighting ─────────────────────

  function renderTranscript() {
    const text = getCurrentText();
    if (!text) {
      elBox.innerHTML = '<span class="no-content">No transcript content</span>';
      updateStats("");
      return;
    }

    updateStats(text);

    if (!searchQuery) {
      elBox.textContent = text;
      elSearchCount.textContent = "";
      totalMatches = 0;
      return;
    }

    // Highlight search matches
    const escaped = escapeHtml(text);
    const queryEscaped = searchQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp("(" + queryEscaped + ")", "gi");

    let matchIndex = 0;
    const highlighted = escapeHtml(text).replace(regex, (match) => {
      const cls = matchIndex === currentMatchIndex ? "current" : "";
      matchIndex++;
      return '<mark class="' + cls + '">' + match + "</mark>";
    });

    totalMatches = matchIndex;
    elBox.innerHTML = highlighted;
    elSearchCount.textContent = totalMatches > 0
      ? (currentMatchIndex + 1) + "/" + totalMatches
      : "0 found";

    // Scroll to current match
    if (totalMatches > 0) {
      const currentMark = elBox.querySelector("mark.current");
      if (currentMark) {
        currentMark.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    }
  }

  // ─── Render ─────────────────────────────────────────────────────────

  function render() {
    const hasTranscript = getCurrentText().length > 0;

    if (hasTranscript) {
      elContent.style.display = "block";
      elEmpty.style.display   = "none";

      const title = currentData.title || currentData.lastVideoTitle || "Untitled Video";
      const extractedAt = currentData.extractedAt || currentData.lastExtractedAt;

      elVideoTitle.textContent  = title;
      elExtractTime.textContent = "Last extracted: " + timeAgo(extractedAt);

      switchMode(currentMode);
    } else {
      elContent.style.display = "none";
      elEmpty.style.display   = "block";
    }

    renderHistory();
  }

  function switchMode(mode) {
    currentMode = mode;
    btnTimestamps.classList.toggle("active", mode === "timestamps");
    btnPlain.classList.toggle("active", mode === "plain");
    renderTranscript();
  }

  // ─── History rendering ─────────────────────────────────────────────

  function renderHistory() {
    if (!historyData || historyData.length <= 1) {
      elHistorySection.style.display = "none";
      return;
    }

    elHistorySection.style.display = "block";
    elHistoryList.innerHTML = "";

    historyData.forEach((entry, index) => {
      const item = document.createElement("div");
      item.className = "history-item";

      // Highlight if this is the currently displayed transcript
      const isCurrent =
        (currentData.title || currentData.lastVideoTitle) === entry.title &&
        (currentData.extractedAt || currentData.lastExtractedAt) === entry.extractedAt;
      if (isCurrent) item.classList.add("active");

      const titleSpan = document.createElement("span");
      titleSpan.className = "history-item-title";
      titleSpan.textContent = entry.title || "Untitled";
      titleSpan.title = entry.title || "Untitled";

      const timeSpan = document.createElement("span");
      timeSpan.className = "history-item-time";
      timeSpan.textContent = timeAgo(entry.extractedAt);

      item.appendChild(titleSpan);
      item.appendChild(timeSpan);

      item.addEventListener("click", () => {
        currentData = {
          title: entry.title,
          transcript: entry.transcript,
          withTimestamps: entry.withTimestamps,
          extractedAt: entry.extractedAt
        };
        searchQuery = "";
        elSearchInput.value = "";
        currentMatchIndex = 0;
        render();
      });

      elHistoryList.appendChild(item);
    });
  }

  // ─── Load from storage ─────────────────────────────────────────────

  function loadStorage() {
    chrome.storage.local.get(
      [
        "lastTranscript",
        "lastTranscriptWithTimestamps",
        "lastVideoTitle",
        "lastExtractedAt",
        "transcriptHistory"
      ],
      (items) => {
        currentData = {
          transcript: items.lastTranscript || "",
          withTimestamps: items.lastTranscriptWithTimestamps || "",
          title: items.lastVideoTitle || "",
          extractedAt: items.lastExtractedAt || ""
        };
        historyData = items.transcriptHistory || [];
        render();
      }
    );
  }

  // ─── Extraction function (injected into page via executeScript) ────
  // Must be entirely self-contained. DOM-only — no fetch() calls.

  function extractionScript() {
    function cleanText(raw) {
      if (!raw) return "";
      return raw.replace(/\u200B/g, "").replace(/\u00A0/g, " ").trim();
    }

    function getVideoTitle() {
      const h1 = document.querySelector("h1.video-name");
      if (h1 && h1.textContent.trim()) return h1.textContent.trim();
      const titleDiv = document.querySelector('[data-testid="video-item-title-and-attribution"] h1');
      if (titleDiv && titleDiv.textContent.trim()) return titleDiv.textContent.trim();
      return document.title.replace(/\s*[|\-]\s*Coursera\s*$/i, "").trim();
    }

    function getCourseSlug() {
      const match = window.location.pathname.match(/\/learn\/([^/]+)/);
      return match ? match[1] : "";
    }

    // ── DOM scraping (only method — no API calls) ──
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

    // ── Auto-open transcript panel if closed ──
    const panelBtn = document.querySelector('button[data-testid="item-tool-panel-button-transcript"]');
    if (panelBtn && panelBtn.getAttribute("aria-pressed") === "false") {
      panelBtn.click();
      return { retryNeeded: true };
    }

    return { error: "No transcript found. Open the Transcript tab on the Coursera video page and try again." };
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
      if (!tab.url || !tab.url.includes("coursera.org")) {
        button.innerHTML = originalText;
        button.disabled = false;
        showFlash("⚠ Navigate to a supported video page first.");
        return;
      }

      chrome.scripting.executeScript(
        { target: { tabId: tab.id }, func: extractionScript },
        (results) => {
          if (chrome.runtime.lastError) {
            button.innerHTML = originalText;
            button.disabled = false;
            showFlash("⚠ " + chrome.runtime.lastError.message);
            return;
          }

          if (!results || !results[0] || !results[0].result) {
            button.innerHTML = originalText;
            button.disabled = false;
            showFlash("⚠ Extraction failed — no results returned.");
            return;
          }

          const result = results[0].result;

          if (result.error) {
            button.innerHTML = originalText;
            button.disabled = false;
            showFlash("⚠ " + result.error);
            return;
          }

          // If we got a direct transcript (DOM scraping worked)
          if (result.transcript) {
            button.innerHTML = originalText;
            button.disabled = false;
            saveAndDisplay(result);
            return;
          }

          // If panel was just opened, retry after a delay
          if (result.retryNeeded) {
            button.innerHTML = "⏳ Opening panel...";
            setTimeout(() => {
              chrome.scripting.executeScript(
                { target: { tabId: tab.id }, func: extractionScript },
                (retryResults) => {
                  button.innerHTML = originalText;
                  button.disabled = false;

                  if (!retryResults || !retryResults[0] || !retryResults[0].result) {
                    showFlash("⚠ Panel opened but transcript not ready. Try again.");
                    return;
                  }

                  const retryResult = retryResults[0].result;
                  if (retryResult.transcript) {
                    saveAndDisplay(retryResult);
                  } else {
                    showFlash("⚠ Panel opened but transcript not loaded yet. Try again.");
                  }
                }
              );
            }, 2000);
            return;
          }

          button.innerHTML = originalText;
          button.disabled = false;
          showFlash("⚠ Could not extract transcript.");
        }
      );
    });
  }

  // ─── Save result and update UI ──────────────────────────────────────

  function saveAndDisplay(result) {
    const payload = {
      lastTranscript: result.transcript,
      lastTranscriptWithTimestamps: result.withTimestamps,
      lastVideoTitle: result.title,
      lastExtractedAt: new Date().toISOString()
    };

    // Send to background for history management
    chrome.runtime.sendMessage({
      action: "transcriptExtracted",
      data: {
        title: result.title,
        transcript: result.transcript,
        withTimestamps: result.withTimestamps,
        url: result.url || "",
        courseSlug: result.courseSlug || ""
      }
    }, () => {
      // Reload from storage to get updated history
      loadStorage();
      showFlash("✓ Transcript extracted!");
    });
  }

  // ─── Copy to clipboard ─────────────────────────────────────────────

  async function copyToClipboard() {
    const text = getCurrentText();
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      showFlash("✓ Copied!");
    } catch (err) {
      // Fallback: create temporary textarea
      const temp = document.createElement("textarea");
      temp.value = text;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand("copy");
      document.body.removeChild(temp);
      showFlash("✓ Copied!");
    }
  }

  // ─── Download .txt ─────────────────────────────────────────────────

  function downloadTxt() {
    const text = getCurrentText();
    if (!text) return;

    const title = currentData.title || currentData.lastVideoTitle || "transcript";
    const safeName = title.replace(/[^a-zA-Z0-9 _-]/g, "").replace(/\s+/g, "_").substring(0, 80);
    const filename = safeName + "-transcript.txt";

    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);

    chrome.downloads.download({ url: url, filename: filename, saveAs: true }, () => {
      URL.revokeObjectURL(url);
      showFlash("✓ Download started!");
    });
  }

  // ─── Search handling ────────────────────────────────────────────────

  function handleSearch() {
    searchQuery = elSearchInput.value.trim();
    currentMatchIndex = 0;
    renderTranscript();
  }

  function handleSearchKeydown(e) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (totalMatches > 0) {
        if (e.shiftKey) {
          currentMatchIndex = (currentMatchIndex - 1 + totalMatches) % totalMatches;
        } else {
          currentMatchIndex = (currentMatchIndex + 1) % totalMatches;
        }
        renderTranscript();
      }
    }

    if (e.key === "Escape") {
      elSearchInput.value = "";
      searchQuery = "";
      currentMatchIndex = 0;
      renderTranscript();
      elSearchInput.blur();
    }
  }

  // ─── Clear history ──────────────────────────────────────────────────

  function clearHistory() {
    chrome.runtime.sendMessage({ action: "clearHistory" }, () => {
      historyData = [];
      renderHistory();
      showFlash("✓ History cleared!");
    });
  }

  // ─── Event listeners ───────────────────────────────────────────────

  btnTimestamps.addEventListener("click", () => switchMode("timestamps"));
  btnPlain.addEventListener("click",     () => switchMode("plain"));
  btnCopy.addEventListener("click",      copyToClipboard);
  btnDownload.addEventListener("click",  downloadTxt);
  btnExtract.addEventListener("click",   () => triggerExtraction(btnExtract));
  btnExtractEmpty.addEventListener("click", () => triggerExtraction(btnExtractEmpty));
  btnClearHistory.addEventListener("click", clearHistory);

  elSearchInput.addEventListener("input", handleSearch);
  elSearchInput.addEventListener("keydown", handleSearchKeydown);

  // ─── Init ───────────────────────────────────────────────────────────
  loadStorage();

  } // end initMainApp

})();
