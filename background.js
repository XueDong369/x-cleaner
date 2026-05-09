chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ xCleanerInstalledAt: Date.now() });
});
