// content.js
// Injectable Scroll & Time Tracker for Doom Patrol

let scrollCount = 0;
let lastScrollTime = Date.now();
let activeSite = "";
let scrollTimer = null;
let pausedVideos = [];
let activeSiteLimitMins = null;
let hardBlockTriggered = false;
let snoozeDurationMins = 5;

// Active-time tracking (only counts while tab is visible and focused)
let activeSessionMs = 0;    // accumulated active ms for the reminder timer
let tabActiveStart = null;  // timestamp when the current active window started
let dailyActiveMs = 0;      // accumulated active ms for the current 1-min tally bucket
let dailyBucketStart = null;

function getActiveSessionMins() {
    const live = (tabActiveStart !== null) ? (Date.now() - tabActiveStart) : 0;
    return (activeSessionMs + live) / 60000;
}

function getDailyBucketMins() {
    const live = (dailyBucketStart !== null) ? (Date.now() - dailyBucketStart) : 0;
    return (dailyActiveMs + live) / 60000;
}

const memes = ["memes/stop1.jpg", "memes/stop2.jpg", "memes/stop3.jpg"];
const roasts = [
    "bro... that was the 63rd reel.",
    "you opened this app for 1 minute... 8 minutes ago.",
    "even shaq says stop.",
    "that reel wasn't even funny.",
    "your attention span is screaming for help.",
    "go touch grass.",
    "just put the fries in the bag bro.",
    "are we really doing this again?",
    "you said 'just one reel'."
];

// Determine active site
if (window.location.hostname.includes("instagram.com")) activeSite = "instagram";
if (window.location.hostname.includes("youtube.com")) {
    if (window.location.pathname.startsWith("/shorts")) {
        activeSite = "youtubeShorts";
    } else if (window.location.pathname.startsWith("/watch")) {
        activeSite = "youtubeVideos";
    }
}
if (window.location.hostname.includes("twitter.com") || window.location.hostname.includes("x.com")) activeSite = "twitter";
if (window.location.hostname.includes("reddit.com")) activeSite = "reddit";

function isSiteMonitored(monitoredSites, siteKey) {
    if (!monitoredSites || !siteKey) return false;

    if (siteKey === "youtubeShorts") {
        return monitoredSites.youtubeShorts !== undefined
            ? !!monitoredSites.youtubeShorts
            : !!monitoredSites.youtube;
    }

    if (siteKey === "youtubeVideos") {
        return !!monitoredSites.youtubeVideos;
    }

    return !!monitoredSites[siteKey];
}

function getSiteBlockLimit(siteBlockLimits, siteKey) {
    if (!siteBlockLimits || !siteKey) return null;

    let rawLimit = siteBlockLimits[siteKey];
    if (siteKey === "youtubeShorts" && rawLimit === undefined) {
        rawLimit = siteBlockLimits.youtube;
    }

    const parsed = parseInt(rawLimit, 10);
    return (!isNaN(parsed) && parsed > 0) ? parsed : null;
}

function shouldTrackSite(monitoredSites, siteKey, siteBlockLimits) {
    const monitored = isSiteMonitored(monitoredSites, siteKey);
    const hasLimit = getSiteBlockLimit(siteBlockLimits, siteKey) !== null;
    return monitored || hasLimit;
}

// Load settings
chrome.storage.sync.get(["monitoredSites", "siteBlockLimits", "reminderTimeMins", "scrollDetectionEnabled", "overlayEnabled"], (res) => {
    if (shouldTrackSite(res.monitoredSites, activeSite, res.siteBlockLimits)) {
        const siteMonitored = isSiteMonitored(res.monitoredSites, activeSite);
        activeSiteLimitMins = getSiteBlockLimit(res.siteBlockLimits, activeSite);
        const reminderMins = parseInt(res.reminderTimeMins, 10);
        snoozeDurationMins = (!isNaN(reminderMins) && reminderMins > 0) ? reminderMins : 7;

        // Start counters only if the tab is already visible
        if (!document.hidden) {
            tabActiveStart = Date.now();
            dailyBucketStart = Date.now();
        }

        // Pause/resume counters when tab visibility changes
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                // Tab went to background — freeze both counters
                if (tabActiveStart !== null) {
                    activeSessionMs += Date.now() - tabActiveStart;
                    tabActiveStart = null;
                }
                if (dailyBucketStart !== null) {
                    dailyActiveMs += Date.now() - dailyBucketStart;
                    dailyBucketStart = null;
                }
            } else {
                // Tab came back to foreground — resume counters
                tabActiveStart = Date.now();
                dailyBucketStart = Date.now();
            }
        });

        setInterval(updateDailyUsage, 60000); // 1-minute tally

        if (siteMonitored && res.scrollDetectionEnabled) {
            window.addEventListener('scroll', handleScroll, { passive: true });
            window.addEventListener('wheel', handleScroll, { passive: true });
        }

        if (siteMonitored && res.overlayEnabled) {
            setInterval(() => checkTimeLimit(snoozeDurationMins), 30000);
        }

        checkSiteBlockLimit();
        setInterval(checkSiteBlockLimit, 20000);
    }
});

function handleScroll() {
    if (document.hidden) return; // ignore scroll events while backgrounded
    const now = Date.now();
    if (now - lastScrollTime > 1500) {
        scrollCount++;
    }
    lastScrollTime = now;

    // 20 distinct scroll bursts triggers it early
    if (scrollCount >= 20) {
        triggerIntervention("Too many reels too fast. Chill.");
        scrollCount = 0;
    }

    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
        scrollCount = Math.max(0, scrollCount - 3);
    }, 10000);
}

function checkTimeLimit(limitMins) {
    if (document.hidden || tabActiveStart === null) return; // only fire when tab is active
    const elapsedMins = getActiveSessionMins();
    if (elapsedMins >= limitMins) {
        triggerIntervention(`You've been here for ${Math.round(elapsedMins)} minutes.`);
        // Reset the active-session counter
        activeSessionMs = 0;
        tabActiveStart = Date.now();
    }
}

function updateDailyUsage() {
    // Only tally a minute if the tab was actively used for at least 30s of the last minute
    const activeMins = getDailyBucketMins();
    if (activeMins < 0.5) {
        // Not enough active time — reset bucket without counting
        dailyActiveMs = 0;
        dailyBucketStart = document.hidden ? null : Date.now();
        return;
    }

    // Reset bucket
    dailyActiveMs = 0;
    dailyBucketStart = document.hidden ? null : Date.now();

    chrome.storage.local.get(["dailyUsage"], (res) => {
        let usage = res.dailyUsage || { total: 0 };
        if (!usage[activeSite]) usage[activeSite] = 0;

        usage[activeSite] += 1;
        usage.total += 1;

        chrome.storage.local.set({ dailyUsage: usage }, () => {
            // Re-check immediately after storing, so hard limits trigger right away.
            checkSiteBlockLimit();
        });
    });
}

function checkSiteBlockLimit() {
    if (!activeSite || hardBlockTriggered) return;
    if (activeSiteLimitMins === null || document.hidden) return;

    chrome.storage.local.get(["dailyUsage"], (res) => {
        const usage = res.dailyUsage || {};
        const usedMins = usage[activeSite] || 0;
        const inProgressMins = getDailyBucketMins();
        const totalForToday = usedMins + inProgressMins;

        if (totalForToday >= activeSiteLimitMins) {
            hardBlockTriggered = true;
            triggerIntervention(
                `Daily limit reached.`,
                { hardBlock: true }
            );
        }
    });
}

function getHardBlockCopy(siteKey, limitMins) {
    const siteNameMap = {
        instagram: "Instagram",
        youtubeShorts: "YouTube Shorts",
        youtubeVideos: "YouTube Videos",
        twitter: "X",
        reddit: "Reddit"
    };

    const siteName = siteNameMap[siteKey] || "this site";
    return {
        title: "LIMIT REACHED",
        message: `${siteName} has hit today\'s cap. The door is closed for now.`,
        footnote: limitMins ? `Daily limit: ${limitMins} minutes. Come back tomorrow or lower the limit in settings.` : `Come back tomorrow or lower the limit in settings.`,
        breakLabel: "Leave Site"
    };
}

function getRandomItem(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

function recordSnoozeContinue(extraMins) {
    const minutesToAdd = (!isNaN(extraMins) && extraMins > 0) ? extraMins : 5;
    chrome.storage.local.get(["dailyUsage"], (res) => {
        const usage = res.dailyUsage || {};
        usage.snoozeCount = (usage.snoozeCount || 0) + 1;
        usage.snoozeMinutes = (usage.snoozeMinutes || 0) + minutesToAdd;
        chrome.storage.local.set({ dailyUsage: usage });
    });
}

async function triggerIntervention(reasonText, options = {}) {
    if (document.getElementById("doom-patrol-root")) return; // Already showing
    const hardBlock = !!options.hardBlock;

    // Pause only currently playing videos and save them
    pausedVideos = [];
    document.querySelectorAll('video').forEach(v => {
        if (!v.paused) {
            pausedVideos.push(v);
            v.pause();
        }
    });

    const container = document.createElement('div');
    container.id = "doom-patrol-root";
    container.style.position = "fixed";
    container.style.zIndex = "2147483647";
    container.style.top = "0";
    container.style.left = "0";
    container.style.width = "100%";
    container.style.height = "100%";
    container.style.pointerEvents = "auto";
    document.body.appendChild(container);

    const shadow = container.attachShadow({ mode: 'closed' });

    try {
        // Load CSS
        const cssUrl = chrome.runtime.getURL('ui/overlay.css');
        const style = document.createElement('link');
        style.rel = "stylesheet";
        style.href = cssUrl;

        // Load HTML
        const htmlUrl = chrome.runtime.getURL('ui/overlay.html');
        const htmlRes = await fetch(htmlUrl);
        const htmlText = await htmlRes.text();

        const wrapper = document.createElement('div');
        wrapper.style.width = "100%";
        wrapper.style.height = "100%";
        wrapper.innerHTML = htmlText;

        shadow.appendChild(style);
        shadow.appendChild(wrapper);

        // Setup contents
        const mainContainer = shadow.getElementById("doom-patrol-container");
        const cardEl = shadow.getElementById("dp-card");
        const titleEl = shadow.getElementById("dp-title");
        const roastEl = shadow.getElementById("dp-roast-text");
        const footnoteEl = shadow.getElementById("dp-footnote");
        const imgEl = shadow.getElementById("dp-meme-img");

        const randomRoast = getRandomItem(roasts);
        const randomMeme = getRandomItem(memes);

        if (hardBlock) {
            const hardBlockCopy = getHardBlockCopy(activeSite, activeSiteLimitMins);
            cardEl.classList.add("hard-block");
            titleEl.innerText = hardBlockCopy.title;
            roastEl.innerText = hardBlockCopy.message;
            footnoteEl.innerText = hardBlockCopy.footnote;
            footnoteEl.classList.remove("hidden");
        } else {
            titleEl.innerText = "DOOM PATROL";
            footnoteEl.classList.add("hidden");
            roastEl.innerText = `${reasonText}\n\n${randomRoast}`;
        }
        imgEl.src = chrome.runtime.getURL(randomMeme);

        // Fade in
        requestAnimationFrame(() => {
            mainContainer.classList.add("visible");
        });

        // Button Bindings
        const btnBreak = shadow.getElementById("dp-btn-break");
        const btnSnooze = shadow.getElementById("dp-btn-snooze");
        const btnIgnore = shadow.getElementById("dp-btn-ignore");

        if (hardBlock) {
            btnBreak.innerText = "Leave Site";
            btnSnooze.style.display = "none";
            btnIgnore.style.display = "none";
        } else {
            btnSnooze.innerText = `Continue for ${snoozeDurationMins}m`;
        }

        btnBreak.addEventListener("click", () => {
            window.top.location.href = "https://www.google.com"; // Redirect away
        });

        if (!hardBlock) {
            btnSnooze.addEventListener("click", () => {
                recordSnoozeContinue(snoozeDurationMins);
                closeOverlay(container, mainContainer);
                // Reset active-session counter so the snooze gives a fresh window
                activeSessionMs = 0;
                tabActiveStart = document.hidden ? null : Date.now();
                scrollCount = 0; // reset scrolls

                // Resume only the videos that were playing
                pausedVideos.forEach(v => v.play().catch(e => console.warn(e)));
                pausedVideos = [];
            });

            btnIgnore.addEventListener("click", () => {
                chrome.storage.sync.get(["frictionEnabled"], (res) => {
                    if (res.frictionEnabled) {
                        btnIgnore.innerText = "Wait 3s...";
                        btnIgnore.style.pointerEvents = "none";
                        setTimeout(() => {
                            closeOverlay(container, mainContainer);
                            pausedVideos.forEach(v => v.play().catch(e => console.warn(e)));
                            pausedVideos = [];
                        }, 3000);
                    } else {
                        closeOverlay(container, mainContainer);
                        pausedVideos.forEach(v => v.play().catch(e => console.warn(e)));
                        pausedVideos = [];
                    }
                });
            });
        }

    } catch (err) {
        console.error("Doom Patrol Overlay Injection Failed", err);
    }
}

function closeOverlay(container, mainContainer) {
    mainContainer.classList.remove("visible");
    setTimeout(() => container.remove(), 500);
}
