// popup.js — today's usage at a glance, plus a quick "pause reminders".

const Core = window.DoomCore;
const $ = (id) => document.getElementById(id);

const FEED_ICONS = {
    instagram: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/></svg>',
    youtubeShorts: '<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="m10.5 9.5 4 2.5-4 2.5z" fill="currentColor"/></svg>',
    youtubeVideos: '<svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z" fill="currentColor"/></svg>'
};

const MASCOTS = {
    ok: "../icons/Good_Progress.png",
    warn: "../icons/Settings_Section.png",
    over: "../icons/Stop_Additional.png"
};

let settings = Core.normalizeSettings({});
let pausedUntil = 0;
let pauseTimer = null;

function render(state) {
    const today = Core.normalizeUsage(state.today, state.today.date);
    let worst = "ok";

    $("stats-list").innerHTML = Core.FEEDS.map((feed) => {
        const secs = today.seconds[feed];
        const used = Core.toMinutes(secs);
        const limit = settings.siteBlockLimits[feed];
        const tracked = Core.isTracked(settings, feed);
        const level = Core.usageLevel(secs, limit);
        const pct = limit ? Math.min(100, (secs / (limit * 60)) * 100) : (tracked && secs > 0 ? 100 : 0);

        if (level === "over") worst = "over";
        else if (level === "warn" && worst !== "over") worst = "warn";

        const figure = limit
            ? `<strong>${used}</strong>/${limit}m`
            : tracked ? `<strong>${used}</strong>m` : "Off";

        return `
            <div class="feed-row"${tracked ? "" : " data-off"}>
                <div class="feed-top">
                    <span class="feed-name">${FEED_ICONS[feed]}${Core.FEED_NAMES[feed]}</span>
                    <span class="feed-figure">${figure}</span>
                </div>
                <div class="bar" data-level="${level}"><span style="width:${pct}%"></span></div>
            </div>`;
    }).join("");

    $("total-time").textContent = Core.toMinutes(Core.totalSeconds(today));
    $("snooze-count").textContent = today.snoozeCount;
    $("snooze-minutes").textContent = today.snoozeMinutes;

    const streak = Core.computeStreak(state.history, today, state.installedAt);
    $("streak").textContent = streak;
    $("streak-unit").textContent = streak === 1 ? "day" : "days";

    const chip = $("status-chip");
    chip.dataset.level = worst;
    chip.textContent = worst === "over" ? "Cap reached" : worst === "warn" ? "Nearing a cap" : "Within limits";
    $("hero-mascot").src = MASCOTS[worst];
}

function renderPause() {
    const now = Date.now();
    const paused = pausedUntil > now;
    $("pause").classList.toggle("is-paused", paused);
    $("pause-actions").hidden = paused;
    $("pause-resume").hidden = !paused;

    if (paused) {
        const until = new Date(pausedUntil).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        $("pause-title").textContent = `Reminders paused until ${until}`;
        $("pause-sub").textContent = "Daily caps still apply.";
        clearTimeout(pauseTimer);
        pauseTimer = setTimeout(renderPause, Math.min(pausedUntil - now + 50, 60000));
    } else {
        $("pause-title").textContent = "Reminders are on";
        $("pause-sub").textContent = "Pause them for a bit. Daily caps still apply.";
    }
}

function load() {
    chrome.storage.sync.get(Core.SETTINGS_KEYS, (res) => {
        settings = Core.normalizeSettings(res);
        chrome.runtime.sendMessage({ type: "getState" }, (resp) => {
            if (chrome.runtime.lastError || !resp || !resp.ok) return;
            pausedUntil = resp.data.pausedUntil || 0;
            render(resp.data);
            renderPause();
        });
    });
}

document.addEventListener("DOMContentLoaded", () => {
    $("today-date").textContent =
        new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

    $("btn-settings").addEventListener("click", () => chrome.runtime.openOptionsPage());

    $("pause-actions").addEventListener("click", (e) => {
        const btn = e.target.closest("[data-mins]");
        if (!btn) return;
        pausedUntil = Date.now() + Number(btn.dataset.mins) * 60000;
        chrome.storage.local.set({ pausedUntil }, renderPause);
    });

    $("pause-resume").addEventListener("click", () => {
        pausedUntil = 0;
        chrome.storage.local.set({ pausedUntil }, renderPause);
    });

    load();
});
