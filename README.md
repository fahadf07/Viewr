# Viewr

Two people, one YouTube video, perfectly in sync, with a collapsible side chat.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000  (Vite + server in one process)
```

Production: `npm run build && npm start` (set `PORT` to change the port).

Open the app, click **Create a private room**, then send the invite link (or the 6-letter code) to your partner.
To try it alone, open the invite link in a second browser window or a private window.

## Tests

`npm run build && npx playwright install chromium && npm test`
Also `node --test test/unit.mjs` for the server unit tests. The e2e run uses two real browsers against the server with a mocked YouTube player and checks sync, anti-loop, drift correction, queue, chat and reconnects.

## Features

- One-click private rooms, invite link or 6-letter code, presence and avatars
- Synced play, pause, seek, speed and video changes; shared "Up next" queue; Shorts / youtu.be links
- Latency-compensated sync (clock-offset estimate), live "In sync" indicator, **Sync now** button
- Collapsible chat with typing indicator, grouped messages, unread badge and floating emoji reactions
- **Voice chat** (peer-to-peer WebRTC audio; works best on https or localhost)
- **Ambient glow** behind the video (blurred thumbnail; YouTube's iframe pixels can't be sampled)
- **Timestamps in chat:** type `@12:34` (or use the clock button) and it becomes a pill that jumps *both* players there
- **Search YouTube inside the app**, rich queue cards (title, channel, thumbnail), **drag-and-drop** reordering synced live
- Link cards for YouTube links in chat, and a **GIF picker** (Giphy)
- **Themes** (Crimson, Obsidian Indigo, Midnight Rose, Emerald Cinema) and optional **sound effects**, saved in your browser
- Fullscreen, toasts, and keyboard shortcuts (press **?** for the list): **Space** play/pause, **J / L** ∓10s, **M** mute video (local), **V** mute mic, **C** chat, **F** fullscreen, **S** sync now, **/** search. None fire while you type.
- Responsive: on phones the chat sits under the video

## Optional API keys

Set as environment variables on your host (the app works without them):

- `YOUTUBE_API_KEY`: YouTube Data API v3 key for reliable in-app search. Without it, search falls back to reading YouTube's results page, which is unofficial and can break.
- `GIPHY_API_KEY`: enables the GIF picker. Without it the GIF button shows a "not configured" message.

Titles and thumbnails come from YouTube's public oEmbed endpoint and need no key.

## How sync works

- The server (Socket.io) holds the single source of truth: video, position, play/pause, speed.
- A client sends `sync:update` only when its player *differs* from the server state, so applying a partner's change never echoes back.
  Three guards: a 500ms lock after applying a remote command, dedupe against server state, and a "settle" window while a new video buffers.
- Seeks are detected by watching for position jumps (YouTube has no seek event).
- Every 4s the server broadcasts `sync:tick`; clients correct if off by more than 1.5s, or if play state or speed disagrees.
- Joining/refreshing pulls the live state (`sync:request`) once the player is ready, so there is no join race.
- If the browser blocks autoplay, a "Tap to join playback" button appears. Videos with embedding disabled show a message and a Skip button.

## Voice notes

Audio is peer-to-peer using public STUN servers. Most home networks connect fine; some strict corporate or mobile networks need a TURN server (add one to `ICE` in `src/hooks/useVoice.js`). Browsers only allow the microphone on https or localhost.

## Deploying

Any Node host that supports WebSockets (Render, Fly, Railway, a VPS). It is a single process with in-memory rooms, so run one instance.
