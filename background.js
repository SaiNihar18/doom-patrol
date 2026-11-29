// background.js — Doom Patrol service worker.
// The single writer for usage data: content scripts send time increments here
// instead of read-modify-writing storage themselves, so several open tabs can
// never overwrite each other's minutes.
//
// Privacy: everything stays in chrome.storage. No network requests.

importScripts("shared/core.js");

const Core = self.DoomCore;

// ---------- Serialised storage updates ----------

let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn);
  queue = run.catch((err) => console.warn("Doom Patrol:", err));
  return run;
}

async function getSettings() {
  return Core.normalizeSettings(await chrome.storage.sync.get(Core.SETTINGS_KEYS));
}

// Make sure `today` is for the current local date, rolling the previous day
// into history and migrating the pre-1.2 minute-based format if present.
async function ensureToday() {
  const key = Core.dateKey();
  const res = await chrome.storage.local.get(["today", "history", "dailyUsage", "dateStamp", "installedAt"]);
  let history = res.history || {};
  let today = res.today;
  const updates = {};

  if (!today && res.dailyUsage) {
    const legacyDate = res.dateStamp ? Core.dateKey(new Date(res.dateStamp)) : key;
    today = Core.normalizeUsage(res.dailyUsage, legacyDate);
    updates.today = today;
  }

  if (!res.installedAt) updates.installedAt = key;

  if (!today || today.date !== key) {
    if (today) history = Core.archiveDay(history, Core.normalizeUsage(today, today.date));
    today = Core.emptyUsage(key);
    updates.today = today;
    updates.history = history;
  } else {
    today = Core.normalizeUsage(today, key);
  }

  if (Object.keys(updates).length) await chrome.storage.local.set(updates);
  if (res.dailyUsage) await chrome.storage.local.remove(["dailyUsage", "dateStamp"]);
  return { today, history, installedAt: res.installedAt || updates.installedAt };
}

async function addTime(feed, seconds) {
  const settings = await getSettings();
  const { today } = await ensureToday();
  const next = Core.addSeconds(today, feed, seconds, settings);
  await chrome.storage.local.set({ today: next });
  return next;
}

async function recordSnooze(minutes) {
  const { today } = await ensureToday();
  const m = Core.parseLimit(minutes) || 5;
  today.snoozeCount += 1;
  today.snoozeMinutes += m;
  await chrome.storage.local.set({ today });
  return today;
}

// ---------- Messages from content scripts / pages ----------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== "string") return false;

  if (msg.type === "openSettings") {
    chrome.runtime.openOptionsPage();
    return false;
  }

  let job;
  if (msg.type === "addTime") job = serial(() => addTime(msg.feed, msg.seconds));
  else if (msg.type === "snooze") job = serial(() => recordSnooze(msg.minutes));
  else if (msg.type === "getState") job = serial(async () => {
    const state = await ensureToday();
    const { pausedUntil } = await chrome.storage.local.get(["pausedUntil"]);
    return { ...state, pausedUntil: pausedUntil || 0 };
  });
  else return false;

  job.then((data) => sendResponse({ ok: true, data }))
     .catch((err) => sendResponse({ ok: false, error: String(err) }));
  return true; // async response
});

// ---------- Install / update ----------

chrome.runtime.onInstalled.addListener((details) => {
  serial(async () => {
    // Write a complete, normalised settings object. This fills defaults on a
    // fresh install and migrates/cleans older installs. It never touches usage.
    const raw = await chrome.storage.sync.get(null);
    const settings = Core.normalizeSettings(raw);
    await chrome.storage.sync.set(settings);
    const stale = Object.keys(raw).filter((k) => !Core.SETTINGS_KEYS.includes(k));
    if (stale.length) await chrome.storage.sync.remove(stale);

    if (details.reason === "install") {
      await chrome.storage.local.set({ installedAt: Core.dateKey() });
    }
    await ensureToday();
  });
});

// ---------- Midnight rollover ----------

chrome.alarms.get("midnightResetCheck", (alarm) => {
  if (!alarm) chrome.alarms.create("midnightResetCheck", { periodInMinutes: 15 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "midnightResetCheck") serial(ensureToday);
});

chrome.runtime.onStartup.addListener(() => serial(ensureToday));
