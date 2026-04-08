// background.js
// Doom Patrol Background Service
// -----------------------------
// Privacy Note: All storage and processing is handled 100% locally.
// No tracking data leaves the user's browser.

chrome.runtime.onInstalled.addListener(() => {
  // Set default settings
  chrome.storage.sync.get(["monitoredSites", "reminderTimeMins", "scrollDetectionEnabled", "overlayEnabled", "frictionEnabled", "siteBlockLimits"], (res) => {
    if (!res.monitoredSites) {
      chrome.storage.sync.set({
        monitoredSites: {
          instagram: true,
          youtubeShorts: true,
          youtubeVideos: false,
          twitter: false,
          reddit: false
        },
        siteBlockLimits: {
          instagram: null,
          youtubeShorts: null,
          youtubeVideos: null,
          twitter: null,
          reddit: null
        },
        reminderTimeMins: 7,
        scrollDetectionEnabled: true,
        overlayEnabled: true,
        frictionEnabled: false // The optional friction challenge
      });
    } else if (!res.siteBlockLimits) {
      chrome.storage.sync.set({
        siteBlockLimits: {
          instagram: null,
          youtubeShorts: null,
          youtubeVideos: null,
          twitter: null,
          reddit: null
        }
      });
    }
  });

  // Reset daily usage at start
  resetDailyUsage();
});

function resetDailyUsage() {
  const defaultUsage = {
    instagram: 0,
    youtubeShorts: 0,
    youtubeVideos: 0,
    twitter: 0,
    reddit: 0,
    snoozeCount: 0,
    snoozeMinutes: 0,
    total: 0
  };
  chrome.storage.local.set({ dailyUsage: defaultUsage, dateStamp: new Date().toDateString() });
}

// Alarm to check if usage needs a midnight reset
chrome.alarms.create("midnightResetCheck", { periodInMinutes: 60 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "midnightResetCheck") {
    chrome.storage.local.get(["dateStamp"], (res) => {
      if (res.dateStamp !== new Date().toDateString()) {
        resetDailyUsage();
      }
    });
  }
});
