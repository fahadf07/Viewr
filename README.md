# Viewr

> **Watch together without the "3... 2... 1... go."**  
> Real-time synchronized YouTube rooms for two people—complete with latency-compensated playback, peer-to-peer voice chat, live queue reordering, and a collapsible side chat.

[![Node.js](https://img.shields.io/badge/Node.js-WebSockets%20%2B%20HTTP-339933?style=flat-square)](#)
[![Socket.io](https://img.shields.io/badge/Realtime-Socket.io-010101?style=flat-square)](#)
[![WebRTC](https://img.shields.io/badge/Voice-WebRTC%20P2P-2563EB?style=flat-square)](#)
[![Playwright](https://img.shields.io/badge/Tested%20With-Playwright%20E2E-2EAD33?style=flat-square)](#)

---

## Why I Built It

Most "watch together" tools either drift out of sync over time, echo state updates into feedback loops, or bury simple hangouts under bloated social feeds. **Viewr** focuses on a tight, low-friction two-person experience: spin up a private room in one click, share a link or 6-letter code, and watch—or scrub—through a YouTube queue together while chatting or talking over voice.

---

## Engineering Highlights & Skills Showcased

| Area | What I Built | Technical Challenge & Approach |
| :--- | :--- | :--- |
| **Distributed State & Sync** | Authoritative room state over **Socket.io** with clock-offset estimation, periodic `sync:tick` reconciliation, and a manual **Sync now** action | Prevented echo/feedback loops using a **500ms remote-apply lock**, state deduplication, and a **buffering settle window**; detected seeks via position-jump polling since YouTube's iframe API lacks a native seek event |
| **Real-Time Collaboration** | Shared **Up next** queue with live drag-and-drop reordering, instant `@12:34` clickable timestamps that jump both players, typing indicators, unread badges, and floating reactions | Kept room mutations consistent across concurrent actions while keeping the UI responsive |
| **Peer-to-Peer Media** | Browser **WebRTC** voice chat with mute controls and STUN/TURN ICE configuration | Enabled low-latency audio without routing voice streams through the Node server, while handling network/HTTPS browser constraints cleanly |
| **Media & UX Engineering** | YouTube search (Data API v3 with fallback scraper), public oEmbed metadata/thumbnails, Giphy picker, blurred-thumbnail ambient glow, 4 persisted themes, sound effects, and non-typing keyboard shortcuts | Worked around cross-origin iframe pixel restrictions for ambient lighting and prevented autoplay blocks with a **"Tap to join playback"** fallback |
| **End-to-End & Unit Testing** | Automated **Playwright** multi-browser E2E suite + **Node test runner** (`node --test`) unit tests | Verified real multi-client sync, anti-loop behavior, drift correction, queue updates, chat, and reconnects against a live server with a mocked YouTube player |

---

## Quick Start

```bash
npm install
npm run dev          # http://localhost:3000 (Vite + server in one process)
```

For production:

```bash
npm run build && npm start
```

Set `PORT` in your environment to run on a custom port.

### Trying It Out
1. Open the app and click **Create a private room**.
2. Send your partner the **invite link** or **6-letter room code**.
3. Testing solo? Open the invite link in a second browser window or incognito/private window.

---

## Features at a Glance

- **Instant Private Rooms:** Invite link or 6-letter code, live presence, and avatars.
- **Full Playback Sync:** Play, pause, seek, playback speed, and video switches stay aligned—supports standard watch links, `youtu.be`, and Shorts.
- **Drift & Autoplay Resilience:** Clock-offset compensation, live **In sync** status, **Tap to join playback** when autoplay is blocked, and automatic skip/notice for embedding-restricted videos.
- **Interactive Side Chat:** Grouped messages, typing indicators, unread counter, floating emoji reactions, YouTube link cards, Giphy GIF search, and `@MM:SS` timestamp pills that seek *both* viewers.
- **Shared Queue:** Search YouTube directly in the app, inspect rich cards (title, channel, thumbnail), and drag-and-drop items in real time.
- **P2P Voice Chat:** Direct WebRTC audio with quick mic toggle (`V`) and local video mute (`M`).
- **Customization & Ergonomics:** Four saved themes (*Crimson*, *Obsidian Indigo*, *Midnight Rose*, *Emerald Cinema*), optional sound effects, responsive mobile layout (chat stacks below the video), and full keyboard shortcuts (`Space`, `J`/`L`, `M`, `V`, `C`, `F`, `S`, `/`, and `?` for help)—all ignored while typing in an input.

---

## How Sync Works Under the Hood

- **Single Source of Truth:** The Node/Socket.io server maintains authoritative room state (`video`, `position`, `play/pause`, `speed`).
- **Loop & Echo Prevention:** Clients emit `sync:update` only when local state diverges from server state, guarded by:
  1. A **500ms lock** right after applying a remote command
  2. **Deduplication** against known server state
  3. **Settle windows** while a newly loaded video buffers
- **Seek Detection:** Because YouTube's player does not emit a dedicated seek event, position jumps are detected and reconciled cleanly.
- **Heartbeat Reconciliation:** Every `4s`, the server emits `sync:tick`; clients resync if drift exceeds `1.5s` or if play state/speed mismatches.
- **Race-Free Joins & Refreshes:** Clients request live state (`sync:request`) once their player is ready rather than racing initial mount events.

---

## Running Tests

```bash
# End-to-end tests (spins up server + two real Chromium browsers with a mocked YouTube player)
npm run build && npx playwright install chromium && npm test

# Server unit tests
node --test test/unit.mjs
```

---

## Optional Environment Variables

Viewr runs out of the box without API keys—video titles and thumbnails use YouTube's public **oEmbed** endpoint. Add these keys on your host to unlock extra features:

| Variable | Purpose | Fallback Without Key |
| :--- | :--- | :--- |
| `YOUTUBE_API_KEY` | YouTube Data API v3 for reliable in-app search | Falls back to parsing YouTube search results (unofficial; may break if YouTube changes markup) |
| `GIPHY_API_KEY` | Powers the in-app GIF picker | GIF button displays a "not configured" message |

---

## Voice & Network Notes

- **STUN / TURN:** Audio uses peer-to-peer WebRTC with public STUN servers. Most home networks connect directly; strict corporate or mobile NATs may require a TURN server configured in `ICE` inside `src/hooks/useVoice.js`.
- **Secure Contexts:** Browsers restrict microphone access to `https://` origins and `localhost`.

---

## Deployment

Viewr runs as a **single Node.js process with in-memory room state**, making it a clean fit for any WebSocket-capable host—such as **Render**, **Fly.io**, **Railway**, or a **VPS**. Run a single instance per deployment so connected peers share the same in-memory room state.
