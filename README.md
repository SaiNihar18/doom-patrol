<div align="center">
  <img src="icons/Logo.png" alt="Doom Patrol" width="160" />
  <h1>Doom Patrol</h1>
  <p><b>Your browser's scroll police. It interrupts doom-scrolling with memes, roasts, and mindfulness.</b></p>
  <br/>
  <img src="https://img.shields.io/badge/Platform-Chrome-4285F4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome" />
  <img src="https://img.shields.io/badge/Manifest-V3-34D399?style=flat-square" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Privacy-100%25_Local-a78bfa?style=flat-square&logo=shieldsdotio&logoColor=white" alt="Privacy" />
</div>

---

## Overview

**Doom Patrol** watches how you use highly addictive feeds, Instagram Reels, YouTube Shorts, and regular YouTube videos, and steps in when you spiral into mindless scrolling. It shows a sleek glassmorphism overlay with a random meme, a witty roast, and clear buttons to break or continue your session.

Everything runs **100% locally**. Zero telemetry, zero external API calls, zero data leaving your browser.

---

## Core Features

| Feature | Description |
|---|---|
| **Smart Time Tracking** | Per-feed usage timers that persist across tabs and survive browser restarts. Automatic daily reset. |
| **Feed-Aware Attribution** | Understands single-page navigation on YouTube, so time on a normal video is never counted as Shorts and vice versa. |
| **Scroll Velocity Detection** | Detects rapid swiping bursts (20+ rapid events) and steps in *before* your time threshold is hit. |
| **Meme Interventions** | Full-screen glassmorphism overlay with a random meme and roast message. Uses a Shadow DOM for CSS isolation. |
| **Per-Site Daily Limits** | Set individual minute limits for each feed. Hard-block the feed when you hit the cap. |
| **Snooze / Continue** | Grant yourself a configurable extension, but Doom Patrol keeps count. |
| **Privacy First** | Uses only `chrome.storage.sync` and `chrome.storage.local`. Nothing ever leaves your machine. |

---

## Optional Power-Ups

These features are **disabled by default** and can be toggled on in **Settings**:

### Friction Protocol
Adds a mindfulness challenge before you can dismiss an overlay. Choose your style:
- **Countdown Delay**: a 3-second impulse cooldown.
- **Mindful Typing**: type an exact mindful phrase to proceed.
- **Guided Breathing**: a 5-second breathing exercise with an animated visual guide.

### Grayscale Feed Fading
Gradually desaturates the feed as you pass 80% of your daily limit, making the content less visually rewarding.

### Voice Assist
Uses the browser's built-in speech synthesis to read the intervention roast aloud, breaking the scroll trance.

---

## Installation

> **Note:** Doom Patrol is not on the Chrome Web Store. Install it as an unpacked extension.

### 1. Get the Code
```bash
git clone https://github.com/your-username/doom-patrol.git
```
Or download and extract the ZIP from the repository.

### 2. Load into Chrome
1. Navigate to `chrome://extensions/`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select the `doom-patrol` folder (the one containing `manifest.json`)

Done. Doom Patrol is now active.

---

## Configuration

1. Click the **Doom Patrol** icon in your Chrome toolbar to view your daily usage dashboard.
2. Click the **gear icon** to open **Settings**.
3. From Settings you can:
   - Toggle which feeds to monitor (Instagram Reels, YouTube Shorts, YouTube Videos)
   - Set per-site daily time limits
   - Choose your reminder threshold
   - Enable optional features (Friction, Grayscale, Voice)

---

## How Tracking Works

- Time is only counted while the tab is **visible and focused**. Background tabs are frozen.
- A minute is tallied only if the feed was actively used for at least 30 seconds of it.
- YouTube never fully reloads when you move between Shorts, watch pages, and the home feed, so Doom Patrol re-checks the URL on every in-page navigation and re-attributes time to the correct feed.
- Usage resets for a new day on the next check after midnight (a background alarm runs every 15 minutes) or when a tracked page is opened.

---

## Project Structure

```text
doom-patrol/
├── manifest.json           Manifest V3 configuration
├── background.js           Service worker: alarms, daily resets, defaults
├── content.js              Content script: feed detection, tracking, overlay injection
├── popup/                  Extension popup (usage dashboard)
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── settings/               Options page (Sentinel HQ)
│   ├── settings.html
│   ├── settings.css
│   └── settings.js
├── ui/                     Shadow DOM intervention overlay
│   ├── overlay.html
│   └── overlay.css
├── memes/                  Local meme images
└── icons/                  Extension logos and companion assets
```

---

## Tech Stack

- **Manifest V3**: modern Chrome extension architecture
- **Shadow DOM**: CSS-isolated overlays that will not break on any website
- **Web Speech API**: optional voice synthesis for audio alerts
- **chrome.storage**: persistent, cross-tab state management
- **Zero dependencies**: no npm, no build step, no frameworks

---

## Contributing

Got better memes? Want to add TikTok or Reddit support? PRs welcome.

1. Fork the repo
2. Create a feature branch (`git checkout -b feature/amazing`)
3. Commit your changes
4. Push and open a Pull Request

---

## License

Released under the MIT License. See [LICENSE](LICENSE) for details.
