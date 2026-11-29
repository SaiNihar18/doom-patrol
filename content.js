// content.js — Doom Patrol feed tracker and intervention overlay.
// Runs on instagram.com and youtube.com. shared/core.js is injected first.
//
// Time accounting: active time (tab visible, no overlay showing) on a tracked
// feed accumulates locally and is sent to the background worker every few
// seconds, which is the only writer of usage. Caps are checked every second
// against the last known total plus unsent time, so blocks land promptly.

(() => {
  "use strict";

  const Core = self.DoomCore;
  if (!Core || window.__doomPatrolLoaded) return;
  window.__doomPatrolLoaded = true;

  // ---------- Content ----------

  const MEMES = [
    { img: "memes/grass.jpg", roast: "Go touch grass. The real kind, outside." },
    { img: "memes/shaq.jpg",  roast: "Even the ref is calling a timeout on this one." },
    { img: "memes/cat.jpg",   roast: "This cat has been judging you for the last ten videos." },
    { img: "memes/stop1.jpg", roast: "You said “just one more.” That was a while ago." },
    { img: "memes/stop2.jpg", roast: "Timeout. Your thumb needs a break even if you don't." },
    { img: "memes/stop3.jpg", roast: "That last one wasn't even funny, and you know it." }
  ];

  const MINDFUL_PHRASES = [
    "I am in control of my scrolling.",
    "Doom scrolling is a trap.",
    "Mind over reels.",
    "My attention is mine.",
    "I will put the phone down now."
  ];

  const BINGE_COUNT = 20;          // swipes...
  const BINGE_WINDOW_MS = 180000;  // ...within 3 minutes
  const SWIPE_DEBOUNCE_MS = 700;   // one swipe can fire wheel + URL change
  const FLUSH_EVERY_MS = 10000;

  // ---------- State ----------

  let settings = Core.normalizeSettings({});
  let today = Core.emptyUsage(Core.dateKey());
  let pausedUntil = 0;
  let alive = true;                // false once the extension is reloaded/removed

  let feed = "";                   // tracked feed for this page, or ""
  let lastUrl = location.href;

  let pendingMs = 0;               // active time not yet sent to the background
  let sessionMs = 0;               // active time since the last reminder
  let activeSince = null;
  let lastFlush = Date.now();

  let advances = [];
  let lastAdvance = 0;
  let touchStartY = null;

  let overlay = null;              // { kind: "soft"|"block", host, root, ... }
  let grayscaleApplied = false;

  // ---------- Messaging ----------

  function send(msg) {
    if (!alive) return Promise.resolve(null);
    try {
      return chrome.runtime.sendMessage(msg)
        .then((res) => (res && res.ok ? res.data : null))
        .catch((err) => { checkAlive(err); return null; });
    } catch (err) {
      checkAlive(err);
      return Promise.resolve(null);
    }
  }

  function checkAlive(err) {
    if (String(err && err.message).includes("Extension context invalidated")) shutdown();
  }

  // The extension was reloaded or removed: stop cleanly instead of throwing.
  function shutdown() {
    alive = false;
    feed = "";
    closeOverlay({ resume: true });
    setGrayscale(0);
  }

  // ---------- Time accounting ----------

  function countingNow() {
    return alive && !!feed && !document.hidden && !overlay;
  }

  // The tick runs every second while a tracked tab is visible, so a much
  // longer gap means the machine slept or the page was frozen. Don't count it.
  const MAX_GAP_MS = 15000;

  function sample() {
    if (activeSince === null) return;
    const now = Date.now();
    const d = now - activeSince;
    activeSince = now;
    if (d <= 0 || d > MAX_GAP_MS) return;
    pendingMs += d;
    sessionMs += d;
  }

  function syncCounting() {
    sample();
    if (countingNow()) {
      if (activeSince === null) activeSince = Date.now();
    } else {
      activeSince = null;
    }
  }

  function flush(forFeed) {
    sample();
    lastFlush = Date.now();
    const target = forFeed || feed;
    const secs = Math.floor(pendingMs / 1000);
    if (!target || secs <= 0) return;
    pendingMs -= secs * 1000;
    today = Core.addSeconds(today, target, secs, settings); // optimistic; storage event corrects it
    send({ type: "addTime", feed: target, seconds: secs });
  }

  function usedSeconds() {
    sample();
    return (today.seconds[feed] || 0) + pendingMs / 1000;
  }

  // ---------- Rules ----------

  function remindersAllowed() {
    return !!feed
      && settings.monitoredSites[feed]
      && settings.overlayEnabled
      && Date.now() >= pausedUntil
      && Core.withinActiveHours(settings);
  }

  function bingeAllowed() {
    return remindersAllowed() && settings.scrollDetectionEnabled && Core.SWIPE_FEEDS.includes(feed);
  }

  function capFor(f) {
    return settings.siteBlockLimits[f] || null;
  }

  function setGrayscale(pct) {
    const el = document.documentElement;
    if (pct > 0) {
      el.style.setProperty("filter", `grayscale(${pct}%)`, "important");
      grayscaleApplied = true;
    } else if (grayscaleApplied) {
      el.style.removeProperty("filter");
      grayscaleApplied = false;
    }
  }

  function enforceCap() {
    const cap = feed ? capFor(feed) : null;
    if (!cap) {
      setGrayscale(0);
      if (overlay && overlay.kind === "block") closeOverlay({ resume: true });
      return;
    }

    const used = usedSeconds();
    const ratio = used / (cap * 60);

    if (ratio >= 1) {
      if (!overlay || overlay.kind !== "block" || !overlay.host.isConnected) showBlock(cap);
      return;
    }
    if (overlay && overlay.kind === "block") closeOverlay({ resume: true });

    // Fade from full colour at 80% of the cap to full grey at 100%.
    const gray = settings.grayscaleEnabled && ratio >= 0.8 && !overlay
      ? Math.min(100, Math.round((ratio - 0.8) * 500))
      : 0;
    setGrayscale(gray);
  }

  function checkReminder() {
    if (!remindersAllowed() || overlay) return;
    const limitMs = settings.reminderTimeMins * 60000;
    if (sessionMs >= limitMs) {
      const mins = Math.round(sessionMs / 60000);
      sessionMs = 0;
      showReminder(`You've been on ${Core.FEED_NAMES[feed]} for ${mins} minute${mins === 1 ? "" : "s"}.`);
    }
  }

  // ---------- Binge detection ----------

  function registerAdvance() {
    if (!bingeAllowed() || overlay || document.hidden) return;
    const now = Date.now();
    if (now - lastAdvance < SWIPE_DEBOUNCE_MS) return;
    lastAdvance = now;
    advances = advances.filter((t) => now - t < BINGE_WINDOW_MS);
    advances.push(now);
    if (advances.length >= BINGE_COUNT) {
      advances = [];
      sessionMs = 0;
      showReminder(`That's ${BINGE_COUNT} videos in under 3 minutes.`);
    }
  }

  function isTypingTarget(t) {
    return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  }

  window.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) >= 30) registerAdvance();
  }, { passive: true });

  window.addEventListener("keydown", (e) => {
    if (isTypingTarget(e.target)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "PageDown") registerAdvance();
  }, { passive: true });

  window.addEventListener("touchstart", (e) => {
    touchStartY = e.touches.length === 1 ? e.touches[0].clientY : null;
  }, { passive: true });

  window.addEventListener("touchend", (e) => {
    if (touchStartY === null || !e.changedTouches.length) return;
    if (Math.abs(e.changedTouches[0].clientY - touchStartY) > 60) registerAdvance();
    touchStartY = null;
  }, { passive: true });

  // ---------- Navigation (SPA aware) ----------

  function resolveFeed() {
    const f = Core.detectFeed(location.hostname, location.pathname);
    return Core.isTracked(settings, f) ? f : "";
  }

  function applyFeed(newFeed) {
    if (newFeed === feed) return;
    flush(feed);                       // bank the old feed's time first
    feed = newFeed;
    sessionMs = 0;
    advances = [];
    if (overlay && overlay.kind === "soft") closeOverlay({ resume: false });
    setGrayscale(0);
    syncCounting();
    enforceCap();
  }

  function onUrlMaybeChanged() {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    const newFeed = resolveFeed();
    if (newFeed && newFeed === feed) {
      registerAdvance();               // next Short / next Reel
      return;
    }
    applyFeed(newFeed);
  }

  window.addEventListener("yt-navigate-finish", onUrlMaybeChanged);
  window.addEventListener("popstate", onUrlMaybeChanged);

  // ---------- Lifecycle ----------

  document.addEventListener("visibilitychange", () => {
    syncCounting();
    if (document.hidden) flush();
    else enforceCap();
  });

  window.addEventListener("pagehide", () => flush());

  function tick() {
    if (!alive) return;
    onUrlMaybeChanged();
    if (overlay && overlay.kind === "soft" && overlay.ready && !overlay.host.isConnected) {
      closeOverlay({ resume: true, instant: true });   // page tore out a reminder
    }
    if (!feed) return;
    syncCounting();
    enforceCap();
    checkReminder();
    if (Date.now() - lastFlush >= FLUSH_EVERY_MS) flush();
  }

  // ---------- Storage sync ----------

  chrome.storage.onChanged.addListener((changes, area) => {
    if (!alive) return;

    if (area === "local") {
      if (changes.today && changes.today.newValue) {
        const fresh = Core.normalizeUsage(changes.today.newValue, changes.today.newValue.date);
        if (fresh.date === Core.dateKey()) today = fresh;
        if (feed) enforceCap();
      }
      if (changes.pausedUntil) pausedUntil = changes.pausedUntil.newValue || 0;
    }

    if (area === "sync") {
      chrome.storage.sync.get(Core.SETTINGS_KEYS, (res) => {
        settings = Core.normalizeSettings(res);
        applyFeed(resolveFeed());
        enforceCap();
      });
    }
  });

  // ---------- Overlay ----------

  // While an overlay is up, keyboard events must not reach the page: YouTube
  // would otherwise treat letters typed into the challenge as shortcuts
  // (k = play, f = fullscreen, m = mute...). Registered in the capture phase
  // on window, so it runs before any page listener. Default actions are kept
  // for our own text input so typing still works.
  function swallowKeys(e) {
    if (!overlay) return;
    e.stopImmediatePropagation();
    const active = overlay.root.activeElement;
    const typingInOverlay = active && active.tagName === "INPUT";
    if (!typingInOverlay && e.key !== "Tab" && e.key !== "Enter" && e.key !== " ") e.preventDefault();
  }
  ["keydown", "keyup", "keypress"].forEach((t) => window.addEventListener(t, swallowKeys, true));

  function stopScroll(e) {
    if (overlay) e.preventDefault();
  }

  function pauseVideos(list) {
    document.querySelectorAll("video").forEach((v) => {
      if (!v.paused) {
        if (!list.includes(v)) list.push(v);
        v.pause();
      }
    });
  }

  let overlayTemplate = null;
  async function getTemplate() {
    if (!overlayTemplate) {
      const res = await fetch(chrome.runtime.getURL("ui/overlay.html"));
      overlayTemplate = await res.text();
    }
    return overlayTemplate;
  }

  async function openOverlay(kind, fill) {
    // An overlay whose node was removed from the page (by the site or by hand)
    // no longer protects anything: drop it and show a fresh one.
    if (overlay && overlay.ready && !overlay.host.isConnected) {
      closeOverlay({ resume: false, instant: true });
    }
    if (overlay) {
      if (overlay.kind === "block" || kind === "soft") return;  // block outranks reminder
      closeOverlay({ resume: false, instant: true });
    }

    const host = document.createElement("div");
    host.setAttribute("data-doom-patrol", kind);
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });

    const state = { kind, host, root, paused: [], timers: [] };
    overlay = state;
    syncCounting();
    setGrayscale(0);

    // Keep videos paused while the overlay is up, including ones that autoplay.
    pauseVideos(state.paused);
    state.onPlay = (e) => { if (overlay === state && e.target.tagName === "VIDEO") e.target.pause(); };
    document.addEventListener("play", state.onPlay, true);
    state.timers.push(setInterval(() => { if (overlay === state) pauseVideos(state.paused); }, 500));

    host.addEventListener("wheel", stopScroll, { passive: false });
    host.addEventListener("touchmove", stopScroll, { passive: false });

    try {
      const style = document.createElement("link");
      style.rel = "stylesheet";
      style.href = chrome.runtime.getURL("ui/overlay.css");
      const wrap = document.createElement("div");
      wrap.innerHTML = await getTemplate();   // our own packaged file
      root.append(style, wrap);
    } catch (err) {
      checkAlive(err);
      if (overlay === state) closeOverlay({ resume: true, instant: true });
      return;
    }
    if (overlay !== state) return;           // replaced while loading

    (document.body || document.documentElement).appendChild(host);
    state.ready = true;
    fill(root, state);
    requestAnimationFrame(() => {
      const backdrop = root.getElementById("dp-backdrop");
      if (backdrop) backdrop.classList.add("visible");
      const first = root.querySelector(".dp-btn");
      if (first) first.focus({ preventScroll: true });
    });
  }

  function closeOverlay({ resume, instant } = {}) {
    const state = overlay;
    if (!state) return;
    overlay = null;

    state.timers.forEach((t) => { clearInterval(t); clearTimeout(t); });
    document.removeEventListener("play", state.onPlay, true);
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    if (resume) state.paused.forEach((v) => v.play().catch(() => {}));

    const backdrop = state.root.getElementById && state.root.getElementById("dp-backdrop");
    if (instant || !backdrop) state.host.remove();
    else {
      backdrop.classList.remove("visible");
      setTimeout(() => state.host.remove(), 350);
    }
    syncCounting();
  }

  function speak(text) {
    if (!settings.voiceAssistEnabled || typeof speechSynthesis === "undefined") return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    u.pitch = 0.95;
    speechSynthesis.speak(u);
  }

  function leave() {
    flush();
    window.top.location.href = settings.leaveUrl;
  }

  function showReminder(reason) {
    const meme = MEMES[Math.floor(Math.random() * MEMES.length)];
    const extra = settings.reminderTimeMins;

    openOverlay("soft", (root, state) => {
      const $ = (id) => root.getElementById(id);
      $("dp-eyebrow").textContent = "Doom Patrol";
      $("dp-title").textContent = reason;
      $("dp-roast").textContent = meme.roast;
      $("dp-img").src = chrome.runtime.getURL(meme.img);
      $("dp-leave").textContent = "Take a break";
      $("dp-continue").textContent = `Continue for ${extra} min`;

      $("dp-leave").addEventListener("click", leave);
      $("dp-continue").addEventListener("click", () => {
        const grant = () => {
          send({ type: "snooze", minutes: extra });
          sessionMs = 0;
          advances = [];
          closeOverlay({ resume: true });
        };
        if (settings.frictionEnabled) runChallenge(root, state, grant);
        else grant();
      });

      speak(`${reason} ${meme.roast}`);
    });
  }

  function showBlock(cap) {
    const name = Core.FEED_NAMES[feed] || "This feed";

    openOverlay("block", (root) => {
      const $ = (id) => root.getElementById(id);
      $("dp-card").classList.add("is-block");
      $("dp-eyebrow").textContent = "Daily cap reached";
      $("dp-title").textContent = `That's all the ${name} for today.`;
      $("dp-roast").textContent = `You've used your ${cap} minutes. The feed reopens at midnight.`;
      $("dp-img").src = chrome.runtime.getURL("icons/Stop_Additional.png");
      $("dp-img").classList.add("is-mascot");
      $("dp-leave").textContent = `Leave ${name}`;
      $("dp-continue").remove();

      const foot = $("dp-foot");
      foot.hidden = false;
      const link = document.createElement("button");
      link.type = "button";
      link.className = "dp-link";
      link.textContent = "Adjust caps in settings";
      link.addEventListener("click", () => send({ type: "openSettings" }));
      foot.append("Caps apply even when reminders are paused. ", link);

      $("dp-leave").addEventListener("click", leave);
      speak(`Daily cap reached. That's all the ${name} for today.`);
    });
  }

  // ---------- Friction challenge ----------

  function runChallenge(root, state, onDone) {
    const $ = (id) => root.getElementById(id);
    const actions = $("dp-actions");
    const box = $("dp-challenge");
    const label = $("dp-challenge-label");
    const body = $("dp-challenge-body");

    actions.hidden = true;
    box.hidden = false;
    body.replaceChildren();

    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text) n.textContent = text;
      return n;
    };

    const countdown = (secs, render) => {
      let left = secs;
      render(left);
      const t = setInterval(() => {
        left -= 1;
        render(left);
        if (left <= 0) { clearInterval(t); onDone(); }
      }, 1000);
      state.timers.push(t);
    };

    $("dp-cancel").onclick = () => {
      state.timers.forEach((t) => { clearInterval(t); clearTimeout(t); });
      state.timers = [setInterval(() => { if (overlay === state) pauseVideos(state.paused); }, 500)];
      box.hidden = true;
      actions.hidden = false;
      root.getElementById("dp-continue").focus();
    };

    if (settings.frictionType === "typing") {
      const phrase = MINDFUL_PHRASES[Math.floor(Math.random() * MINDFUL_PHRASES.length)];
      label.textContent = "Type this exactly to continue";
      const quote = el("div", "dp-phrase", phrase);
      const input = el("input", "dp-input");
      input.type = "text";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.placeholder = "Start typing…";
      input.setAttribute("aria-label", "Type the phrase");
      // Block paste so the phrase has to actually be typed.
      input.addEventListener("paste", (e) => e.preventDefault());
      input.addEventListener("input", () => {
        if (input.value.trim() === phrase) {
          input.classList.add("is-correct");
          input.disabled = true;
          state.timers.push(setTimeout(onDone, 400));
        }
      });
      body.append(quote, input);
      requestAnimationFrame(() => input.focus());
    } else if (settings.frictionType === "breathing") {
      label.textContent = "Breathe with the circle";
      const ring = el("div", "dp-breath");
      const count = el("div", "dp-count");
      body.append(ring, count);
      countdown(5, (s) => { count.textContent = s > 0 ? `${s}s` : ""; });
    } else {
      label.textContent = "Hold on. Let the impulse pass.";
      const count = el("div", "dp-count dp-count--big");
      body.append(count);
      countdown(3, (s) => { count.textContent = s > 0 ? String(s) : ""; });
    }
  }

  // ---------- Boot ----------

  chrome.storage.sync.get(Core.SETTINGS_KEYS, async (res) => {
    settings = Core.normalizeSettings(res);
    const state = await send({ type: "getState" });
    if (state) {
      today = Core.normalizeUsage(state.today, state.today.date);
      pausedUntil = state.pausedUntil || 0;
    }
    applyFeed(resolveFeed());
    enforceCap();
    setInterval(tick, 1000);
  });
})();
