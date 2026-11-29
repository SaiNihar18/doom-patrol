<div align="center">
  <img src="icons/Logo.png" alt="Doom Patrol" width="160" />
  <h1>Doom Patrol</h1>
  <p><b>Your browser's scroll police. It interrupts doom-scrolling with memes, daily caps, and a little mindful friction.</b></p>
  <br/>
  <img src="https://img.shields.io/badge/Platform-Chrome-4285F4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome" />
  <img src="https://img.shields.io/badge/Manifest-V3-34D399?style=flat-square" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Privacy-100%25_Local-a78bfa?style=flat-square&logo=shieldsdotio&logoColor=white" alt="Privacy" />
</div>

---

## Overview

**Doom Patrol** watches how long you spend on Instagram Reels, YouTube Shorts and (optionally) regular YouTube videos, and steps in when scrolling turns mindless: a meme and a roast after a set time, an early warning when you binge-swipe, and a hard block once a feed hits its daily cap.

Everything runs **100% locally**. No analytics, no network requests, nothing leaves your browser.

---

## Features

| Feature | What it does |
|---|---|
| **Reminder overlay** | After a set number of minutes on a feed (default 7), a full-screen overlay with a meme and a roast. “Continue” grants the same amount again and is counted. |
| **Daily caps** | Per-feed minute caps. When a feed hits its cap it's blocked until midnight. Caps apply even if reminders are off or paused. |
| **Binge detection** | Steps in early when you swipe through about 20 videos within 3 minutes (mouse wheel, arrow keys, touch swipes and new-video URL changes all count). |
| **Friction challenge** | Optional: before “Continue” works you must wait out a countdown, type a mindful phrase (no pasting), or follow a breathing guide. |
| **Active hours** | Optional: only send reminders and binge alerts during chosen hours (overnight windows work). |
| **Pause reminders** | From the toolbar popup, pause reminders for 15 minutes or an hour. Caps still apply. |
| **Grayscale fade** | Optional: drains the colour from a feed between 80% and 100% of its cap. |
| **Voice callout** | Optional: reads the roast aloud with your system's text-to-speech. |
| **Today & history** | The popup and settings page show today's minutes per feed against each cap, a 7-day chart, and your streak of days under your caps. |

---

## Installation

> Doom Patrol isn't on the Chrome Web Store. Install it as an unpacked extension.

1. Get the code:
   ```bash
   git clone https://github.com/SaiNihar18/doom-patrol.git
   ```
2. Open `chrome://extensions/` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the folder that contains `manifest.json`.

---

## Using it

- Click the toolbar icon for today's dashboard and the pause control.
- Click the gear icon for **Settings**. Every change saves automatically and reaches open tabs immediately.

---

## How tracking works

- Only **active** time counts: the tab must be visible, and time while an overlay is showing doesn't count.
- Time is counted in seconds and shown in whole minutes, so 31 seconds is not rounded up to a minute.
- A gap of more than 15 seconds between checks (laptop asleep, page frozen) is ignored rather than counted.
- YouTube is a single-page app, so the URL is re-checked on every in-page navigation and time is attributed to the right feed (Shorts vs. watch pages; the home feed and search aren't tracked).
- Tabs send their time to the background worker, which is the only thing that writes usage. Several open tabs can't overwrite each other's minutes.
- The day rolls over at local midnight. The last 35 days of totals are kept for the chart and streak.
- If the overlay is removed from the page, a daily-cap block puts itself back within a second.

---

## Project structure

```text
doom-patrol/
├── manifest.json        Manifest V3 configuration
├── background.js        Service worker: the single writer of usage, day rollover, migrations
├── content.js           Feed detection, time tracking, binge detection, overlay
├── shared/core.js       Pure logic shared by everything (and unit tested)
├── popup/               Toolbar popup: today, streak, pause reminders
├── settings/            Settings page (Patrol HQ)
├── ui/                  Overlay markup and styles (rendered in a closed Shadow DOM)
├── memes/               Meme images used by reminders
├── icons/               Toolbar icons and mascot art
├── tests/               Unit tests for shared/core.js
└── scripts/check.js     Syntax + manifest sanity check
```

---

## Development

No build step and no runtime dependencies. With Node 18+:

```bash
npm test         # unit tests for shared/core.js
npm run check    # every script parses, every manifest path exists
```

After changing files, hit the reload icon on the extension in `chrome://extensions/` and refresh any open Instagram/YouTube tabs.

---

## Contributing

Better memes? Support for another feed? PRs welcome.

1. Fork the repo
2. Create a branch (`git checkout -b feature/amazing`)
3. Commit, push, and open a pull request

---

## License

Released under the MIT License. See [LICENSE](LICENSE).
