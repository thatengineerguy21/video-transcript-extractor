/**
 * Coursera Transcript Extractor — Background Service Worker
 *
 * Minimal service worker that:
 * 1. Listens for "transcriptExtracted" messages and persists data to chrome.storage.local
 * 2. Shows a badge on the extension icon when a transcript is ready
 */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "transcriptExtracted") {
    const { title, transcript, withTimestamps } = message.data;

    const storagePayload = {
      lastTranscript: transcript,
      lastTranscriptWithTimestamps: withTimestamps,
      lastVideoTitle: title,
      lastExtractedAt: new Date().toISOString()
    };

    chrome.storage.local.set(storagePayload, () => {
      // Show a ✓ badge for 5 seconds
      chrome.action.setBadgeText({ text: "✓" });
      chrome.action.setBadgeBackgroundColor({ color: "#0056D2" });

      setTimeout(() => {
        chrome.action.setBadgeText({ text: "" });
      }, 5000);

      sendResponse({ success: true });
    });

    // Return true to keep the message channel open for the async sendResponse
    return true;
  }

  if (message.action === "clearBadge") {
    chrome.action.setBadgeText({ text: "" });
    sendResponse({ success: true });
  }
});
