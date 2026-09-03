// background.js
// Doom Patrol Background Service
// -----------------------------
// Privacy Note: All storage and processing is handled 100% locally.
// No tracking data leaves the user's browser.

chrome.runtime.onInstalled.addListener(() => {
  // Set default settings
  chrome.storage.sync.get(["monitoredSites", "reminderTimeMins", "scrollDetectionEnabled", "overlayEnabled", "frictionEnabled", "frictionType", "grayscaleEnabled", "voiceAssistEnabled", "siteBlockLimits"], (res) => {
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
        frictionEnabled: false,
        frictionType: "delay",
        grayscaleEnabled: false,
        voiceAssistEnabled: false
      });
    } else {
      const updates = {};
      if (res.frictionType === undefined) updates.frictionType = "delay";
      if (res.grayscaleEnabled === undefined) updates.grayscaleEnabled = false;
      if (res.voiceAssistEnabled === undefined) updates.voiceAssistEnabled = false;

      // Backfill keys added after the first release so older installs behave.
      if (res.monitoredSites && res.monitoredSites.youtubeVideos === undefined) {
        updates.monitoredSites = { ...res.monitoredSites, youtubeVideos: false };
      }
      if (res.siteBlockLimits && res.siteBlockLimits.youtubeVideos === undefined) {
        updates.siteBlockLimits = { ...res.siteBlockLimits, youtubeVideos: null };
      }

      if (Object.keys(updates).length > 0) {
        chrome.storage.sync.set(updates);
      }
    }
  });

  // Reset daily usage at start
  resetDailyUsage();
});

// Check on startup/initialization
checkAndResetDailyUsage();

function checkAndResetDailyUsage() {
  chrome.storage.local.get(["dateStamp"], (res) => {
    if (res.dateStamp !== new Date().toDateString()) {
      resetDailyUsage();
    }
  });
}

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

// Alarm to check if usage needs a midnight reset (checked every 15 minutes)
chrome.alarms.create("midnightResetCheck", { periodInMinutes: 15 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "midnightResetCheck") {
    checkAndResetDailyUsage();
  }
});
