const SETTINGS_KEY = "xCleanerSettings";

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ xCleanerInstalledAt: Date.now() });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "X_CLEANER_PAGE_RELOADED") {
    return false;
  }

  chrome.storage.local.remove(SETTINGS_KEY, () => {
    sendResponse({ accepted: true });
  });
  return true;
});
