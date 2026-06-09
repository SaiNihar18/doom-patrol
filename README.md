<div align="center">
  <img src="icons/Logo.png" alt="Doom Patrol" width="160" />
  <h1>Doom Patrol</h1>
  <p><b>Your browser's scroll police — interrupting doom-scrolling with memes, roasts, and mindfulness.</b></p>
  <br/>
  <img src="https://img.shields.io/badge/Platform-Chrome-4285F4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome" />
  <img src="https://img.shields.io/badge/Manifest-V3-34D399?style=flat-square" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Privacy-100%25_Local-a78bfa?style=flat-square&logo=shieldsdotio&logoColor=white" alt="Privacy" />
</div>

---

## Overview

**Doom Patrol** monitors your behavior on highly addictive platforms — Instagram Reels, YouTube Shorts, X (Twitter), Reddit — and intervenes when you spiral into mindless scrolling. It delivers a sleek, glassmorphism overlay packed with a random meme, a witty roast, and actionable buttons to break or continue your session.

Everything runs **100% locally**. Zero telemetry, zero external API calls, zero data leaving your browser.

---

## Core Features

| Feature | Description |
|---|---|
| **Smart Time Tracking** | Per-site usage timers that persist across tabs and survive browser restarts. Automatic daily reset at midnight. |
| **Scroll Velocity Detection** | Detects rapid swiping bursts (>20 rapid events) and intervenes *before* your time threshold is hit. |
| **Meme Interventions** | Full-screen glassmorphism overlay with a random meme and roast message. Uses a Shadow DOM for CSS isolation. |
| **Per-Site Daily Limits** | Set individual minute limits for each platform. Hard-block the feed when you hit the cap. |
| **Snooze / Continue** | Grant yourself a configurable 5-minute extension — but Doom Patrol keeps count. |
| **Privacy First** | Uses only `chrome.storage.sync` and `chrome.storage.local`. Nothing ever leaves your machine. |

---

## Optional Power-Ups

These features are **disabled by default** and can be toggled on in **Settings**:

### 🧱 Friction Protocol
Adds a mindfulness challenge before you can dismiss an overlay. Choose your style:
- **Countdown Delay** — 3-second impulse cooldown.
- **Mindful Typing** — Type an exact mindful phrase to proceed.
- **Guided Breathing** — 5-second breathing exercise with an animated visual guide.

### 🎨 Grayscale Feed Fading
Gradually desaturates the feed as you approach your daily limit, making the content less visually rewarding.

### 🔊 Voice Assist
Uses the browser's built-in speech synthesis to read the intervention roast aloud — instantly breaking the scroll trance.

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

✅ Done. Doom Patrol is now active.

---

## Configuration

1. Click the **Doom Patrol** icon in your Chrome toolbar to view your daily usage dashboard.
2. Click the **⚙ gear icon** to open **Settings**.
3. From Settings you can:
   - Toggle which platforms to monitor
   - Set per-site daily time limits
   - Choose your reminder threshold
   - Enable optional features (Friction, Grayscale, Voice)

---

## Project Structure

```text
doom-patrol/
├── manifest.json           Manifest V3 configuration
├── background.js           Service worker: alarms, timers, daily resets
├── content.js              Content script: scroll tracking, overlay injection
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
└── icons/                  Extension logos & companion assets
```

---

## Tech Stack

- **Manifest V3** — Modern Chrome extension architecture
- **Shadow DOM** — CSS-isolated overlays that won't break on any website
- **Web Speech API** — Optional voice synthesis for audio alerts
- **chrome.storage** — Persistent, cross-tab state management
- **Zero dependencies** — No npm, no build step, no frameworks

---

## Contributing

Got better memes? Want to add TikTok support? PRs welcome.

1. Fork the repo
2. Create a feature branch (`git checkout -b feature/amazing`)
3. Commit your changes
4. Push and open a Pull Request

---

## License

MIT — see [LICENSE](LICENSE) for details.
