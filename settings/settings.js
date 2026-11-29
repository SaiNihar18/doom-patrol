// settings.js — Doom Patrol settings (Patrol HQ)
// Changes are validated and auto-saved to chrome.storage.sync. Content scripts
// listen for storage changes, so open tabs pick them up immediately.

const Core = window.DoomCore;

const FEED_ICONS = {
  instagram: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/></svg>',
  youtubeShorts: '<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="m10.5 9.5 4 2.5-4 2.5z" fill="currentColor"/></svg>',
  youtubeVideos: '<svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z" fill="currentColor"/></svg>'
};

const TOGGLES = {
  instagram: "site-instagram",
  youtubeShorts: "site-youtube-shorts",
  youtubeVideos: "site-youtube-videos"
};

const MINUTE_GROUPS = ["limit-instagram", "limit-youtubeShorts", "limit-youtubeVideos", "reminder"];

const $ = (id) => document.getElementById(id);

let stored = Core.normalizeSettings({});
let today = Core.emptyUsage(Core.dateKey());
let history = {};
let installedAt = null;
let saveTimer = null;
let toastTimer = null;
let ready = false;

// ---------- Segmented controls ----------

function optionLabel(group, value) {
  if (value === "none") return "Off";
  if (value === "custom") return "Custom";
  return group === "reminder" ? `${value} min` : `${value}m`;
}

function buildSegmented(el) {
  const group = el.dataset.group;
  el.innerHTML = el.dataset.options.split(",").map((value) => `
    <label>
      <input type="radio" name="${group}" value="${value}">
      <span>${optionLabel(group, value)}</span>
    </label>`).join("");
}

function customParts(group) {
  return { wrap: $(`${group}-custom-wrap`), input: $(`${group}-custom`) };
}

function getSegmentValue(group) {
  const checked = document.querySelector(`input[name="${group}"]:checked`);
  return checked ? checked.value : null;
}

function setSegmentValue(group, minutes) {
  const { wrap, input } = customParts(group);
  let choice = "none";
  if (minutes) {
    choice = document.querySelector(`input[name="${group}"][value="${minutes}"]`) ? String(minutes) : "custom";
    if (choice === "custom") input.value = String(minutes);
  }
  const radio = document.querySelector(`input[name="${group}"][value="${choice}"]`);
  if (radio) radio.checked = true;
  wrap.classList.toggle("hidden", choice !== "custom");
}

// { ok, value } where value is minutes or null (no limit).
function readMinutes(group, mark) {
  const choice = getSegmentValue(group);
  const { wrap, input } = customParts(group);
  if (mark) wrap.classList.remove("invalid");

  if (choice === "none" || choice === null) return { ok: true, value: null };
  if (choice !== "custom") return { ok: true, value: parseInt(choice, 10) };

  const n = parseInt(input.value, 10);
  if (isNaN(n) || n < 1 || n > Core.MAX_MINUTES) {
    if (mark) wrap.classList.add("invalid");
    return { ok: false, value: null };
  }
  return { ok: true, value: n };
}

// ---------- Load ----------

function populate(settings) {
  stored = settings;

  Core.FEEDS.forEach((f) => {
    $(TOGGLES[f]).checked = settings.monitoredSites[f];
    setSegmentValue(`limit-${f}`, settings.siteBlockLimits[f]);
  });
  setSegmentValue("reminder", settings.reminderTimeMins);

  $("toggle-overlay").checked = settings.overlayEnabled;
  $("toggle-scroll-detect").checked = settings.scrollDetectionEnabled;
  $("toggle-friction").checked = settings.frictionEnabled;
  $("toggle-grayscale").checked = settings.grayscaleEnabled;
  $("toggle-voice-assist").checked = settings.voiceAssistEnabled;
  $("toggle-active-hours").checked = settings.activeHoursEnabled;
  $("active-hours-start").value = settings.activeHoursStart;
  $("active-hours-end").value = settings.activeHoursEnd;
  $("leave-url").value = settings.leaveUrl;

  const fRadio = document.querySelector(`input[name="friction-type"][value="${settings.frictionType}"]`);
  if (fRadio) fRadio.checked = true;

  syncDependentUi();
}

// ---------- Collect + save ----------

function collect() {
  const minutes = {};
  let ok = true;
  MINUTE_GROUPS.forEach((g) => {
    const r = readMinutes(g, true);
    minutes[g] = r.value;
    if (!r.ok) ok = false;
  });

  const urlWrap = $("leave-url-wrap");
  const urlRaw = $("leave-url").value.trim();
  const urlOk = urlRaw === "" || Core.isSafeLeaveUrl(urlRaw);
  urlWrap.classList.toggle("invalid", !urlOk);

  const start = $("active-hours-start").value;
  const end = $("active-hours-end").value;
  const timesOk = Core.isValidTime(start) && Core.isValidTime(end);

  if (!ok) return { error: "Enter 1–1440 minutes" };
  if (!urlOk) return { error: "Enter a full http(s) link" };
  if (!timesOk) return { error: "Pick both active-hours times" };

  const monitoredSites = {};
  const siteBlockLimits = {};
  Core.FEEDS.forEach((f) => {
    monitoredSites[f] = $(TOGGLES[f]).checked;
    siteBlockLimits[f] = minutes[`limit-${f}`];
  });

  return {
    config: Core.normalizeSettings({
      monitoredSites,
      siteBlockLimits,
      reminderTimeMins: minutes.reminder,
      scrollDetectionEnabled: $("toggle-scroll-detect").checked,
      overlayEnabled: $("toggle-overlay").checked,
      frictionEnabled: $("toggle-friction").checked,
      frictionType: (document.querySelector('input[name="friction-type"]:checked') || {}).value,
      grayscaleEnabled: $("toggle-grayscale").checked,
      voiceAssistEnabled: $("toggle-voice-assist").checked,
      leaveUrl: urlRaw || Core.DEFAULT_LEAVE_URL,
      activeHoursEnabled: $("toggle-active-hours").checked,
      activeHoursStart: start,
      activeHoursEnd: end
    })
  };
}

function setSaveState(state, text) {
  $("save-state").dataset.state = state;
  $("save-state-text").textContent = text;
}

function scheduleSave(delay) {
  if (!ready) return;
  clearTimeout(saveTimer);

  const { config, error } = collect();
  if (error) {
    setSaveState("error", error);
    return;
  }

  setSaveState("saving", "Saving…");
  saveTimer = setTimeout(() => {
    chrome.storage.sync.set(config, () => {
      if (chrome.runtime.lastError) {
        setSaveState("error", "Couldn't save, try again");
        return;
      }
      stored = config;
      setSaveState("saved", "All changes saved");
      showToast("Saved");
      renderAll();
    });
  }, delay);
}

function showToast(text) {
  $("toast-text").textContent = text;
  const toast = $("toast");
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 1600);
}

// ---------- Dependent UI ----------

function setDisabled(el, disabled) {
  if (disabled) el.setAttribute("data-disabled", "");
  else el.removeAttribute("data-disabled");
  el.querySelectorAll("input").forEach((i) => { i.disabled = disabled; });
}

function formatTime(t) {
  const [h, m] = t.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function syncDependentUi() {
  setDisabled($("friction-choices"), !$("toggle-friction").checked);
  setDisabled($("active-hours-range"), !$("toggle-active-hours").checked);

  MINUTE_GROUPS.forEach((g) => {
    customParts(g).wrap.classList.toggle("hidden", getSegmentValue(g) !== "custom");
  });

  const start = $("active-hours-start").value;
  const end = $("active-hours-end").value;
  let hint = "";
  if (Core.isValidTime(start) && Core.isValidTime(end)) {
    if (start === end) hint = "Same start and end means all day.";
    else if (start > end) hint = `Runs overnight, ${formatTime(start)} to ${formatTime(end)}.`;
  }
  $("active-hours-hint").textContent = hint;
}

// ---------- Rendering ----------

function liveLimit(feed) {
  const r = readMinutes(`limit-${feed}`, false);
  return r.ok ? r.value : stored.siteBlockLimits[feed];
}

function renderPatrolStatus() {
  const count = Core.FEEDS.filter((f) => Core.isTracked(stored, f)).length;
  const el = document.querySelector(".patrol-status");
  if (count === 0) {
    el.setAttribute("data-off", "");
    $("patrol-status-text").textContent = "Off duty";
  } else {
    el.removeAttribute("data-off");
    $("patrol-status-text").textContent = `Patrolling ${count} feed${count === 1 ? "" : "s"}`;
  }
}

function renderToday() {
  $("today-total").textContent = Core.toMinutes(Core.totalSeconds(today));
  $("today-continues").textContent = today.snoozeCount;
  $("today-extra").textContent = today.snoozeMinutes;

  $("today-feeds").innerHTML = Core.FEEDS.map((feed) => {
    const secs = today.seconds[feed];
    const used = Core.toMinutes(secs);
    const limit = liveLimit(feed);
    const tracked = $(TOGGLES[feed]).checked || limit !== null;
    const level = Core.usageLevel(secs, limit);
    const pct = limit ? Math.min(100, (secs / (limit * 60)) * 100) : (tracked && secs > 0 ? 100 : 0);

    const figure = limit
      ? `<strong>${used}</strong> / ${limit} min`
      : tracked ? `<strong>${used}</strong> min` : "Not tracked";

    return `
      <div class="usage-row"${tracked ? "" : " data-off"}>
        <div class="usage-name">${FEED_ICONS[feed]}${Core.FEED_NAMES[feed]}</div>
        <div class="bar" data-level="${level}"><span style="width:${pct}%"></span></div>
        <div class="usage-figure">${figure}</div>
      </div>`;
  }).join("");
}

function renderWeek() {
  const days = Core.lastDays(history, today, 7);
  const mins = days.map((d) => Core.toMinutes(d.seconds));
  const max = Math.max(...mins, 0);
  const scaleMax = Math.max(10, Math.ceil(max / 10) * 10);  // round axis to a tidy 10

  const dayName = (key, i) => {
    if (i === days.length - 1) return "Today";
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short" });
  };
  const longDate = (key) => {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  };

  const cols = days.map((d, i) => {
    const m = mins[i];
    const h = m === 0 ? 2 : Math.max(4, (m / scaleMax) * 130);
    const isToday = i === days.length - 1;
    const cls = ["chart-col", isToday ? "is-today" : "", m === 0 ? "is-empty" : ""].join(" ");
    const tip = `<strong>${m} min</strong> · ${longDate(d.key)}${d.capHit ? " · cap reached" : ""}`;
    return `
      <div class="${cls}" style="--h:${h}px" tabindex="0" aria-label="${longDate(d.key)}: ${m} minutes${d.capHit ? ", cap reached" : ""}">
        ${isToday && m > 0 ? `<span class="chart-value">${m}</span>` : ""}
        <span class="chart-tip">${tip}</span>
        <span class="chart-bar" style="height:${h}px"></span>
      </div>`;
  }).join("");

  $("week-chart").innerHTML =
    `<span class="chart-max">${scaleMax} min</span><span class="chart-grid"></span>${cols}`;

  let labels = $("week-days");
  if (!labels) {
    labels = document.createElement("div");
    labels.id = "week-days";
    labels.className = "chart-days";
    $("week-chart").after(labels);
  }
  labels.innerHTML = days.map((d, i) =>
    `<span class="${i === days.length - 1 ? "is-today" : ""}">${dayName(d.key, i)}${d.capHit ? '<span class="cap-mark">Cap hit</span>' : ""}</span>`
  ).join("");

  $("week-table").querySelector("tbody").innerHTML = days.map((d, i) =>
    `<tr><td>${longDate(d.key)}</td><td>${mins[i]}</td><td>${d.capHit ? "Yes" : "No"}</td></tr>`
  ).join("");

  const streak = Core.computeStreak(history, today, installedAt);
  $("streak-days").textContent = streak;
  $("streak-unit").textContent = streak === 1 ? "day" : "days";
}

function renderAll() {
  renderPatrolStatus();
  renderToday();
  renderWeek();
}

function loadUsage() {
  chrome.runtime.sendMessage({ type: "getState" }, (res) => {
    if (chrome.runtime.lastError || !res || !res.ok) return;
    today = Core.normalizeUsage(res.data.today, res.data.today.date);
    history = res.data.history || {};
    installedAt = res.data.installedAt || null;
    renderToday();
    renderWeek();
  });
}

// ---------- Scroll spy ----------

function setupScrollSpy() {
  const links = Array.from(document.querySelectorAll(".nav-link"));
  const sections = links.map((l) => $(l.dataset.section)).filter(Boolean);
  const activate = (id) => links.forEach((l) => l.classList.toggle("active", l.dataset.section === id));
  const observer = new IntersectionObserver((entries) => {
    if (window.scrollY < 40) return activate(sections[0].id);
    entries.forEach((entry) => { if (entry.isIntersecting) activate(entry.target.id); });
  }, { rootMargin: "-30% 0px -60% 0px" });
  sections.forEach((s) => observer.observe(s));
  window.addEventListener("scroll", () => { if (window.scrollY < 40) activate(sections[0].id); }, { passive: true });
}

// ---------- Init ----------

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".segmented").forEach(buildSegmented);

  const manifest = chrome.runtime.getManifest();
  if (manifest && manifest.version) $("version").textContent = `v${manifest.version}`;

  document.querySelector(".main").addEventListener("change", (e) => {
    syncDependentUi();
    const t = e.target;
    if (t.type === "radio" && t.value === "custom") {
      const { input } = customParts(t.name);
      input.focus();
      if (!input.value) {
        setSaveState("error", "Enter 1–1440 minutes");
        return;
      }
    }
    renderToday();
    scheduleSave(t.type === "number" || t.type === "url" || t.type === "time" ? 0 : 150);
  });

  // Text-like fields: save once the user pauses typing.
  document.querySelectorAll('.custom-input input, #leave-url').forEach((input) => {
    input.addEventListener("input", () => {
      renderToday();
      scheduleSave(700);
    });
  });

  chrome.storage.sync.get(Core.SETTINGS_KEYS, (res) => {
    populate(Core.normalizeSettings(res));
    renderAll();
    loadUsage();
    ready = true;
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove("preload")));
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.today || changes.history)) loadUsage();
    if (area === "sync") {
      chrome.storage.sync.get(Core.SETTINGS_KEYS, (res) => {
        stored = Core.normalizeSettings(res);
        renderPatrolStatus();
      });
    }
  });

  setupScrollSpy();
});
