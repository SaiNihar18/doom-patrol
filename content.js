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
let frictionEnabled = false;
let frictionType = "delay";
let grayscaleEnabled = false;
let voiceAssistEnabled = false;
let overlayClosing = false;

// Cached settings + tracking state. These are re-evaluated on in-page (SPA)
// navigation, because YouTube never does a full page load when you move
// between Shorts, watch pages and the home feed.
let cachedSettings = null;
let trackingActive = false;
let timeReminderEnabled = false;
let scrollListenersAttached = false;
let intervalsStarted = false;
let visibilityListenerAttached = false;
let lastKnownUrl = location.href;
let activeOverlayRefs = null;

function applyGrayscaleFilter(totalForToday) {
    if (grayscaleEnabled && activeSiteLimitMins) {
        const progress = totalForToday / activeSiteLimitMins;
        if (progress >= 0.8) {
            const val = Math.min(100, Math.round((progress - 0.8) * 500));
            document.documentElement.style.filter = `grayscale(${val}%)`;
            return;
        }
    }
    document.documentElement.style.filter = '';
}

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

function checkAndResetDailyUsage(callback) {
    const today = new Date().toDateString();
    chrome.storage.local.get(["dateStamp", "dailyUsage"], (res) => {
        if (!res.dateStamp || res.dateStamp !== today) {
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
            chrome.storage.local.set({ dailyUsage: defaultUsage, dateStamp: today }, () => {
                if (callback) callback(defaultUsage);
            });
        } else {
            if (callback) callback(res.dailyUsage || {});
        }
    });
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

// Work out which tracked feed (if any) the current URL belongs to.
// Called on first load AND on every SPA navigation, so watching a normal
// YouTube video is never mistaken for YouTube Shorts.
function detectActiveSite() {
    const host = window.location.hostname;
    const path = window.location.pathname;

    if (host.includes("instagram.com")) return "instagram";

    if (host.includes("youtube.com")) {
        if (path.startsWith("/shorts")) return "youtubeShorts";
        if (path.startsWith("/watch")) return "youtubeVideos";
        return ""; // home feed, search, channel pages, etc. are not tracked
    }

    if (host.includes("twitter.com") || host.includes("x.com")) return "twitter";
    if (host.includes("reddit.com")) return "reddit";

    return "";
}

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

// Load settings, wire up tracking for the current page, then watch for
// in-page navigation so Shorts vs. Videos stay correctly attributed.
chrome.storage.sync.get(["monitoredSites", "siteBlockLimits", "reminderTimeMins", "scrollDetectionEnabled", "overlayEnabled", "frictionEnabled", "frictionType", "grayscaleEnabled", "voiceAssistEnabled"], (res) => {
    cachedSettings = res || {};
    checkAndResetDailyUsage(() => {
        setupTrackingForCurrentSite();
        startIntervals();
        startNavigationWatcher();
    });
});

function ensureVisibilityListener() {
    if (visibilityListenerAttached) return;
    visibilityListenerAttached = true;

    // Pause/resume counters when tab visibility changes
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            // Tab went to background, freeze both counters
            if (tabActiveStart !== null) {
                activeSessionMs += Date.now() - tabActiveStart;
                tabActiveStart = null;
            }
            if (dailyBucketStart !== null) {
                dailyActiveMs += Date.now() - dailyBucketStart;
                dailyBucketStart = null;
            }
        } else if (trackingActive) {
            // Tab came back to foreground, resume counters
            tabActiveStart = Date.now();
            dailyBucketStart = Date.now();
        }
    });
}

function detachScrollListeners() {
    if (!scrollListenersAttached) return;
    window.removeEventListener('scroll', handleScroll);
    window.removeEventListener('wheel', handleScroll);
    scrollListenersAttached = false;
}

// (Re)configure tracking for whatever feed the tab is currently showing.
function setupTrackingForCurrentSite() {
    const res = cachedSettings || {};
    activeSite = detectActiveSite();

    if (!activeSite || !shouldTrackSite(res.monitoredSites, activeSite, res.siteBlockLimits)) {
        stopTracking();
        return;
    }

    trackingActive = true;

    const siteMonitored = isSiteMonitored(res.monitoredSites, activeSite);
    activeSiteLimitMins = getSiteBlockLimit(res.siteBlockLimits, activeSite);

    const reminderMins = parseInt(res.reminderTimeMins, 10);
    snoozeDurationMins = (!isNaN(reminderMins) && reminderMins > 0) ? reminderMins : 7;
    frictionEnabled = !!res.frictionEnabled;
    frictionType = res.frictionType || "delay";
    grayscaleEnabled = !!res.grayscaleEnabled;
    voiceAssistEnabled = !!res.voiceAssistEnabled;
    timeReminderEnabled = !!(siteMonitored && res.overlayEnabled);

    // Fresh counters for the new context
    activeSessionMs = 0;
    dailyActiveMs = 0;
    scrollCount = 0;
    hardBlockTriggered = false;
    tabActiveStart = document.hidden ? null : Date.now();
    dailyBucketStart = document.hidden ? null : Date.now();

    ensureVisibilityListener();

    if (siteMonitored && res.scrollDetectionEnabled) {
        if (!scrollListenersAttached) {
            window.addEventListener('scroll', handleScroll, { passive: true });
            window.addEventListener('wheel', handleScroll, { passive: true });
            scrollListenersAttached = true;
        }
    } else {
        detachScrollListeners();
    }

    checkSiteBlockLimit();
}

// Tear down all tracking for the current tab (e.g. navigated to an untracked page).
function stopTracking() {
    trackingActive = false;
    timeReminderEnabled = false;
    activeSiteLimitMins = null;
    hardBlockTriggered = false;
    activeSessionMs = 0;
    dailyActiveMs = 0;
    tabActiveStart = null;
    dailyBucketStart = null;
    scrollCount = 0;
    document.documentElement.style.filter = '';
    detachScrollListeners();
    dismissOverlay();
}

function startIntervals() {
    if (intervalsStarted) return;
    intervalsStarted = true;

    setInterval(updateDailyUsage, 60000); // 1-minute tally
    setInterval(() => {
        if (timeReminderEnabled) checkTimeLimit(snoozeDurationMins);
    }, 30000);
    setInterval(checkSiteBlockLimit, 20000);
}

// Commit the current feed's partial minute before switching feeds, so time
// isn't silently dropped when moving between e.g. a Short and a watch page.
function flushDailyBucket() {
    const activeMins = getDailyBucketMins();
    const siteAtFlush = activeSite;
    dailyActiveMs = 0;
    dailyBucketStart = null;

    if (!trackingActive || !siteAtFlush || activeMins < 0.5) return;

    checkAndResetDailyUsage((usage) => {
        if (!usage[siteAtFlush]) usage[siteAtFlush] = 0;
        usage[siteAtFlush] += 1;
        usage.total = (usage.total || 0) + 1;
        chrome.storage.local.set({ dailyUsage: usage });
    });
}

function maybeHandleNavigation() {
    if (location.href === lastKnownUrl) return;
    lastKnownUrl = location.href;

    const newSite = detectActiveSite();

    // Still on the same feed (e.g. swiping to the next Short), keep counting.
    if (newSite === activeSite && trackingActive) return;
    if (!newSite && !trackingActive) return;

    // The feed genuinely changed. Bank the old feed's time, then re-evaluate.
    flushDailyBucket();

    dismissOverlay();
    overlayClosing = false;
    document.documentElement.style.filter = '';

    setupTrackingForCurrentSite();
}

function startNavigationWatcher() {
    // Poll covers every SPA; the event fires immediately on YouTube.
    setInterval(maybeHandleNavigation, 1000);
    window.addEventListener('yt-navigate-finish', maybeHandleNavigation);
    window.addEventListener('popstate', maybeHandleNavigation);
}

function handleScroll() {
    if (document.hidden || !trackingActive) return; // ignore scroll events while backgrounded / untracked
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
    if (!trackingActive || !activeSite) return;

    // Only tally a minute if the tab was actively used for at least 30s of the last minute
    const activeMins = getDailyBucketMins();
    if (activeMins < 0.5) {
        // Not enough active time, reset bucket without counting
        dailyActiveMs = 0;
        dailyBucketStart = document.hidden ? null : Date.now();
        return;
    }

    // Reset bucket
    dailyActiveMs = 0;
    dailyBucketStart = document.hidden ? null : Date.now();

    checkAndResetDailyUsage((usage) => {
        if (!usage[activeSite]) usage[activeSite] = 0;

        usage[activeSite] += 1;
        usage.total = (usage.total || 0) + 1;

        chrome.storage.local.set({ dailyUsage: usage }, () => {
            // Re-check immediately after storing, so hard limits trigger right away.
            checkSiteBlockLimit();
        });
    });
}

function checkSiteBlockLimit() {
    if (!trackingActive || !activeSite) return;
    if (activeSiteLimitMins === null || document.hidden) return;

    checkAndResetDailyUsage((usage) => {
        const usedMins = usage[activeSite] || 0;
        const inProgressMins = getDailyBucketMins();
        const totalForToday = usedMins + inProgressMins;

        applyGrayscaleFilter(totalForToday);

        if (totalForToday >= activeSiteLimitMins) {
            if (!hardBlockTriggered) {
                hardBlockTriggered = true;
                triggerIntervention(
                    `Daily limit reached.`,
                    { hardBlock: true }
                );
            }
        } else if (hardBlockTriggered) {
            hardBlockTriggered = false;
            dismissOverlay();
            pausedVideos.forEach(v => v.play().catch(e => console.warn(e)));
            pausedVideos = [];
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
    checkAndResetDailyUsage((usage) => {
        usage.snoozeCount = (usage.snoozeCount || 0) + 1;
        usage.snoozeMinutes = (usage.snoozeMinutes || 0) + minutesToAdd;
        chrome.storage.local.set({ dailyUsage: usage });
    });
}

async function triggerIntervention(reasonText, options = {}) {
    if (document.getElementById("doom-patrol-root")) return; // Already showing
    const hardBlock = !!options.hardBlock;

    // Aggressively pause all videos and keep them paused while overlay is active
    pausedVideos = [];
    const pauseAllPlaying = () => {
        if (overlayClosing) return;
        document.querySelectorAll('video').forEach(v => {
            if (!v.paused) {
                if (!pausedVideos.includes(v)) pausedVideos.push(v);
                v.pause();
            }
        });
    };
    pauseAllPlaying();

    // Intercept any video that tries to auto-play while overlay is showing
    const videoPauseHandler = (e) => {
        if (document.getElementById("doom-patrol-root") && !overlayClosing) {
            e.target.pause();
        }
    };
    document.addEventListener('play', videoPauseHandler, true);

    // Polling fallback: re-pause every 500ms while overlay is visible
    const videoPauseInterval = setInterval(() => {
        if (!document.getElementById("doom-patrol-root") || overlayClosing) {
            clearInterval(videoPauseInterval);
            document.removeEventListener('play', videoPauseHandler, true);
            return;
        }
        pauseAllPlaying();
    }, 500);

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

        // Keep a handle on the overlay nodes. The shadow root is 'closed', so
        // container.shadowRoot is null elsewhere; this is how cleanup code
        // reaches the fade-out node.
        activeOverlayRefs = { container, mainContainer };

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

        // Voice speech synthesis
        if (voiceAssistEnabled && typeof window.speechSynthesis !== 'undefined') {
            window.speechSynthesis.cancel();
            let speakText = reasonText;
            if (hardBlock) {
                const hardBlockCopy2 = getHardBlockCopy(activeSite, activeSiteLimitMins);
                speakText = hardBlockCopy2.title + ". " + hardBlockCopy2.message;
            } else {
                speakText = reasonText + ". " + randomRoast;
            }
            const utterance = new SpeechSynthesisUtterance(speakText);
            utterance.rate = 1.05;
            utterance.pitch = 0.95;
            window.speechSynthesis.speak(utterance);
        }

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

                pausedVideos.forEach(v => v.play().catch(e => console.warn(e)));
                pausedVideos = [];
            });

            btnIgnore.addEventListener("click", () => {
                if (frictionEnabled) {
                    const buttonsLayout = shadow.getElementById("dp-buttons-layout");
                    if (buttonsLayout) buttonsLayout.classList.add("hidden");

                    const challengeContainer = shadow.getElementById("dp-challenge-container");
                    const challengeBody = shadow.getElementById("dp-challenge-body");
                    challengeContainer.classList.remove("hidden");

                    if (frictionType === "breathing") {
                        challengeBody.innerHTML = `
                            <div class="dp-challenge-instructions">Let's take a mindful breath to center ourselves.</div>
                            <div class="dp-breathing-circle-wrapper">
                                <div class="dp-breathing-circle"></div>
                            </div>
                            <div class="dp-challenge-text-indicator" id="dp-breathing-timer">Breathe with the circle... 5s</div>
                        `;
                        let secondsLeft = 5;
                        const interval = setInterval(() => {
                            secondsLeft--;
                            const timerText = shadow.getElementById("dp-breathing-timer");
                            if (timerText) timerText.innerText = `Breathe with the circle... ${secondsLeft}s`;
                            if (secondsLeft <= 0) {
                                clearInterval(interval);
                                completeFrictionUnlock(container, mainContainer);
                            }
                        }, 1000);
                    } else if (frictionType === "typing") {
                        const phrases = [
                            "I am in control of my scrolling.",
                            "Doom scrolling is a trap.",
                            "Mind over reels.",
                            "Attention is my property.",
                            "I will put down my phone now."
                        ];
                        const phrase = phrases[Math.floor(Math.random() * phrases.length)];
                        challengeBody.innerHTML = `
                            <div class="dp-challenge-instructions">Type the exact phrase below to unlock:</div>
                            <div class="dp-challenge-phrase">${phrase}</div>
                            <input type="text" id="dp-challenge-input" class="dp-challenge-input" placeholder="Type here..." />
                        `;
                        requestAnimationFrame(() => {
                            const inputField = shadow.getElementById("dp-challenge-input");
                            if (inputField) {
                                inputField.focus();
                                inputField.addEventListener("input", (e) => {
                                    if (e.target.value.trim() === phrase) {
                                        inputField.classList.add("correct");
                                        setTimeout(() => {
                                            completeFrictionUnlock(container, mainContainer);
                                        }, 400);
                                    }
                                });
                            }
                        });
                    } else {
                        // delay countdown
                        challengeBody.innerHTML = `
                            <div class="dp-challenge-instructions">Slowing down your impulse. Waiting...</div>
                            <div class="dp-challenge-text-indicator" id="dp-delay-timer">3s</div>
                        `;
                        let secondsLeft = 3;
                        const interval = setInterval(() => {
                            secondsLeft--;
                            const timerText = shadow.getElementById("dp-delay-timer");
                            if (timerText) timerText.innerText = `${secondsLeft}s`;
                            if (secondsLeft <= 0) {
                                clearInterval(interval);
                                completeFrictionUnlock(container, mainContainer);
                            }
                        }, 1000);
                    }
                } else {
                    completeFrictionUnlock(container, mainContainer);
                }
            });
        }

    } catch (err) {
        console.error("Doom Patrol Overlay Injection Failed", err);
    }
}

function closeOverlay(container, mainContainer) {
    overlayClosing = true;
    if (mainContainer) mainContainer.classList.remove("visible");
    setTimeout(() => {
        container.remove();
        overlayClosing = false;
    }, 500);
    activeOverlayRefs = null;
}

// Remove whatever overlay is on screen, fading it out when possible.
function dismissOverlay() {
    const container = document.getElementById("doom-patrol-root");
    if (!container) {
        activeOverlayRefs = null;
        return;
    }
    if (activeOverlayRefs && activeOverlayRefs.container === container && activeOverlayRefs.mainContainer) {
        closeOverlay(container, activeOverlayRefs.mainContainer);
    } else {
        container.remove();
        activeOverlayRefs = null;
    }
}

function completeFrictionUnlock(container, mainContainer) {
    closeOverlay(container, mainContainer);
    pausedVideos.forEach(v => v.play().catch(e => console.warn(e)));
    pausedVideos = [];
}

// Keep all open tabs in sync when limits or usage changes (e.g. settings updates or daily resets)
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === "local") {
        if (changes.dailyUsage) {
            if (!trackingActive || !activeSite) return;

            const newUsage = changes.dailyUsage.newValue || {};
            const usedMins = newUsage[activeSite] || 0;
            const inProgressMins = getDailyBucketMins();
            const totalForToday = usedMins + inProgressMins;

            if (activeSiteLimitMins !== null && totalForToday >= activeSiteLimitMins) {
                applyGrayscaleFilter(totalForToday);
                if (!hardBlockTriggered) {
                    hardBlockTriggered = true;
                    triggerIntervention(
                        `Daily limit reached.`,
                        { hardBlock: true }
                    );
                }
            } else {
                applyGrayscaleFilter(totalForToday);
                if (hardBlockTriggered) {
                    hardBlockTriggered = false;
                    dismissOverlay();
                    pausedVideos.forEach(v => v.play().catch(e => console.warn(e)));
                    pausedVideos = [];
                }
            }
        }
    }

    if (namespace === "sync") {
        if (!cachedSettings) cachedSettings = {};
        Object.keys(changes).forEach((key) => {
            cachedSettings[key] = changes[key].newValue;
        });

        if (changes.monitoredSites) {
            // Structural change: re-decide whether this page should be tracked at all.
            setupTrackingForCurrentSite();
        }
        if (changes.siteBlockLimits) {
            activeSiteLimitMins = getSiteBlockLimit(changes.siteBlockLimits.newValue, activeSite);
            checkSiteBlockLimit();
        }
        if (changes.reminderTimeMins) {
            const reminderMins = parseInt(changes.reminderTimeMins.newValue, 10);
            snoozeDurationMins = (!isNaN(reminderMins) && reminderMins > 0) ? reminderMins : 7;
        }
        if (changes.overlayEnabled) {
            const siteMonitored = isSiteMonitored(cachedSettings.monitoredSites, activeSite);
            timeReminderEnabled = !!(siteMonitored && changes.overlayEnabled.newValue);
        }
        if (changes.scrollDetectionEnabled) {
            const siteMonitored = isSiteMonitored(cachedSettings.monitoredSites, activeSite);
            if (trackingActive && siteMonitored && changes.scrollDetectionEnabled.newValue) {
                if (!scrollListenersAttached) {
                    window.addEventListener('scroll', handleScroll, { passive: true });
                    window.addEventListener('wheel', handleScroll, { passive: true });
                    scrollListenersAttached = true;
                }
            } else {
                detachScrollListeners();
            }
        }
        if (changes.frictionEnabled) {
            frictionEnabled = !!changes.frictionEnabled.newValue;
        }
        if (changes.frictionType) {
            frictionType = changes.frictionType.newValue || "delay";
        }
        if (changes.grayscaleEnabled) {
            grayscaleEnabled = !!changes.grayscaleEnabled.newValue;
            checkSiteBlockLimit();
        }
        if (changes.voiceAssistEnabled) {
            voiceAssistEnabled = !!changes.voiceAssistEnabled.newValue;
        }
    }
});
