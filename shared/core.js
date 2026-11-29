// shared/core.js — pure helpers shared by every part of Doom Patrol.
// Loaded by the service worker (importScripts), the content script (manifest),
// the popup and settings pages (<script>), and the Node tests (require).
// Nothing in here touches chrome.* so it can be unit tested.

(function (root) {
  "use strict";

  const FEEDS = ["instagram", "youtubeShorts", "youtubeVideos"];

  const FEED_NAMES = {
    instagram: "Instagram Reels",
    youtubeShorts: "YouTube Shorts",
    youtubeVideos: "YouTube Videos"
  };

  // Feeds where "swiping to the next item" is the core loop, so binge
  // detection makes sense. Long-form watch pages are excluded.
  const SWIPE_FEEDS = ["instagram", "youtubeShorts"];

  const DEFAULT_LEAVE_URL = "https://www.google.com";
  const HISTORY_DAYS = 35;
  const MAX_MINUTES = 1440;

  const DEFAULT_SETTINGS = Object.freeze({
    monitoredSites: { instagram: true, youtubeShorts: true, youtubeVideos: false },
    siteBlockLimits: { instagram: null, youtubeShorts: null, youtubeVideos: null },
    reminderTimeMins: 7,
    scrollDetectionEnabled: true,
    overlayEnabled: true,
    frictionEnabled: false,
    frictionType: "delay",
    grayscaleEnabled: false,
    voiceAssistEnabled: false,
    leaveUrl: DEFAULT_LEAVE_URL,
    activeHoursEnabled: false,
    activeHoursStart: "09:00",
    activeHoursEnd: "23:00"
  });

  const SETTINGS_KEYS = Object.keys(DEFAULT_SETTINGS);
  const FRICTION_TYPES = ["delay", "typing", "breathing"];

  // ---------- Dates ----------

  // Local calendar day as YYYY-MM-DD (never UTC, so "today" matches the user's clock).
  function dateKey(d) {
    const date = d || new Date();
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function addDays(key, delta) {
    const [y, m, d] = key.split("-").map(Number);
    return dateKey(new Date(y, m - 1, d + delta));
  }

  // ---------- Settings ----------

  function parseLimit(raw) {
    const n = parseInt(raw, 10);
    return !isNaN(n) && n > 0 ? Math.min(n, MAX_MINUTES) : null;
  }

  function isValidTime(t) {
    return typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  }

  function isSafeLeaveUrl(url) {
    if (typeof url !== "string" || !url.trim()) return false;
    try {
      const u = new URL(url.trim());
      return u.protocol === "https:" || u.protocol === "http:";
    } catch (e) {
      return false;
    }
  }

  // Fill in defaults and fold legacy keys (pre-1.1 "youtube" meant Shorts).
  function normalizeSettings(raw) {
    const r = raw || {};
    const sites = r.monitoredSites || {};
    const limits = r.siteBlockLimits || {};

    const monitoredSites = {};
    const siteBlockLimits = {};
    FEEDS.forEach((f) => {
      let on = sites[f];
      let lim = limits[f];
      if (f === "youtubeShorts") {
        if (on === undefined) on = sites.youtube;
        if (lim === undefined) lim = limits.youtube;
      }
      monitoredSites[f] = on === undefined ? DEFAULT_SETTINGS.monitoredSites[f] : !!on;
      siteBlockLimits[f] = parseLimit(lim);
    });

    const reminder = parseLimit(r.reminderTimeMins);

    return {
      monitoredSites,
      siteBlockLimits,
      reminderTimeMins: reminder || DEFAULT_SETTINGS.reminderTimeMins,
      scrollDetectionEnabled: r.scrollDetectionEnabled !== false,
      overlayEnabled: r.overlayEnabled !== false,
      frictionEnabled: !!r.frictionEnabled,
      frictionType: FRICTION_TYPES.includes(r.frictionType) ? r.frictionType : "delay",
      grayscaleEnabled: !!r.grayscaleEnabled,
      voiceAssistEnabled: !!r.voiceAssistEnabled,
      leaveUrl: isSafeLeaveUrl(r.leaveUrl) ? r.leaveUrl.trim() : DEFAULT_LEAVE_URL,
      activeHoursEnabled: !!r.activeHoursEnabled,
      activeHoursStart: isValidTime(r.activeHoursStart) ? r.activeHoursStart : DEFAULT_SETTINGS.activeHoursStart,
      activeHoursEnd: isValidTime(r.activeHoursEnd) ? r.activeHoursEnd : DEFAULT_SETTINGS.activeHoursEnd
    };
  }

  function isTracked(settings, feed) {
    return !!feed && (!!settings.monitoredSites[feed] || settings.siteBlockLimits[feed] !== null);
  }

  // Are reminders allowed right now? (Daily caps ignore this and always apply.)
  function withinActiveHours(settings, now) {
    if (!settings.activeHoursEnabled) return true;
    const d = now || new Date();
    const mins = d.getHours() * 60 + d.getMinutes();
    const toMins = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
    const start = toMins(settings.activeHoursStart);
    const end = toMins(settings.activeHoursEnd);
    if (start === end) return true;                 // same time = all day
    if (start < end) return mins >= start && mins < end;
    return mins >= start || mins < end;             // overnight window, e.g. 22:00–02:00
  }

  // ---------- Feed detection ----------

  function detectFeed(hostname, pathname) {
    const host = (hostname || "").toLowerCase();
    const path = pathname || "/";
    if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
    if (host === "youtube.com" || host.endsWith(".youtube.com")) {
      if (path.startsWith("/shorts")) return "youtubeShorts";
      if (path.startsWith("/watch")) return "youtubeVideos";
    }
    return "";
  }

  // ---------- Usage ----------
  // Usage is stored in seconds. Minutes are only derived for display/limits.

  function emptyUsage(key) {
    const seconds = {};
    FEEDS.forEach((f) => { seconds[f] = 0; });
    return { v: 2, date: key, seconds, snoozeCount: 0, snoozeMinutes: 0, capHit: false };
  }

  // Accepts current (v2) usage, or the legacy minute-based dailyUsage object.
  function normalizeUsage(raw, key) {
    const u = emptyUsage(key);
    if (!raw || typeof raw !== "object") return u;

    if (raw.v === 2) {
      FEEDS.forEach((f) => { u.seconds[f] = Math.max(0, Number((raw.seconds || {})[f]) || 0); });
    } else {
      // Legacy: whole minutes per feed, "youtube" meant Shorts.
      FEEDS.forEach((f) => { u.seconds[f] = Math.max(0, Number(raw[f]) || 0) * 60; });
      if (raw.youtube && !raw.youtubeShorts) u.seconds.youtubeShorts = Math.max(0, Number(raw.youtube) || 0) * 60;
    }
    u.snoozeCount = Math.max(0, Number(raw.snoozeCount) || 0);
    u.snoozeMinutes = Math.max(0, Number(raw.snoozeMinutes) || 0);
    u.capHit = !!raw.capHit;
    return u;
  }

  function totalSeconds(usage) {
    return FEEDS.reduce((sum, f) => sum + ((usage && usage.seconds && usage.seconds[f]) || 0), 0);
  }

  function toMinutes(seconds) {
    return Math.floor((seconds || 0) / 60);
  }

  // "nolimit" | "ok" | "warn" (>= 80%) | "over" (>= cap)
  function usageLevel(usedSeconds, limitMins) {
    if (!limitMins) return "nolimit";
    const ratio = usedSeconds / (limitMins * 60);
    if (ratio >= 1) return "over";
    if (ratio >= 0.8) return "warn";
    return "ok";
  }

  function anyCapHit(usage, settings) {
    return FEEDS.some((f) => {
      const lim = settings.siteBlockLimits[f];
      return lim !== null && usage.seconds[f] >= lim * 60;
    });
  }

  // Add active seconds to a feed. Returns a new usage object.
  function addSeconds(usage, feed, seconds, settings) {
    const next = normalizeUsage(usage, usage.date);
    if (!FEEDS.includes(feed)) return next;
    const s = Math.max(0, Math.min(Number(seconds) || 0, 300)); // sanity clamp per message
    next.seconds[feed] += s;
    if (settings && anyCapHit(next, settings)) next.capHit = true;
    return next;
  }

  // Move a finished day into history and keep the last HISTORY_DAYS days.
  function archiveDay(history, usage) {
    const h = Object.assign({}, history || {});
    if (usage && usage.date && totalSeconds(usage) + usage.snoozeCount > 0) {
      h[usage.date] = {
        seconds: Object.assign({}, usage.seconds),
        snoozeCount: usage.snoozeCount,
        snoozeMinutes: usage.snoozeMinutes,
        capHit: !!usage.capHit
      };
    }
    const keys = Object.keys(h).sort();
    while (keys.length > HISTORY_DAYS) delete h[keys.shift()];
    return h;
  }

  // Days in a row without hitting a daily cap, counting today if it's still clean.
  // Days with no record (browser closed, nothing watched) count as clean, but the
  // streak never reaches back past the install date.
  function computeStreak(history, today, installedKey) {
    const h = history || {};
    let key = today.date;
    let streak = 0;
    const floor = installedKey || today.date;

    if (!today.capHit) streak = 1;
    else return 0;

    for (let i = 0; i < 366; i++) {
      key = addDays(key, -1);
      if (key < floor) break;
      if (h[key] && h[key].capHit) break;
      streak++;
    }
    return streak;
  }

  // Last n days (oldest first) as [{ key, seconds }], filling gaps with zero.
  function lastDays(history, today, n) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const key = addDays(today.date, -i);
      const src = i === 0 ? today : (history || {})[key];
      out.push({ key, seconds: src ? totalSeconds(src) : 0, capHit: !!(src && src.capHit) });
    }
    return out;
  }

  const api = {
    FEEDS, FEED_NAMES, SWIPE_FEEDS, DEFAULT_SETTINGS, SETTINGS_KEYS, FRICTION_TYPES,
    DEFAULT_LEAVE_URL, HISTORY_DAYS, MAX_MINUTES,
    dateKey, addDays, parseLimit, isValidTime, isSafeLeaveUrl, normalizeSettings,
    isTracked, withinActiveHours, detectFeed,
    emptyUsage, normalizeUsage, totalSeconds, toMinutes, usageLevel, anyCapHit,
    addSeconds, archiveDay, computeStreak, lastDays
  };

  root.DoomCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
