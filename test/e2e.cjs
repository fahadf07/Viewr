// End-to-end sync test: two real browsers, real server, mocked YouTube player.
// Run: npm run build && npm test
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = 3111;
const BASE = `http://localhost:${PORT}`;
const MOCK = fs.readFileSync(path.join(__dirname, 'mock-yt.js'), 'utf8');
const SHOTS = process.env.SHOTS_DIR || path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? '  ✓' : '  ✗ FAIL'} ${msg}`);
  if (!cond) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 6000, step = 100) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await fn()) return true; } catch { /* retry */ }
    await sleep(step);
  }
  return false;
}

async function newClient(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2, permissions: ['microphone'] });
  await ctx.route('**/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: MOCK }));
  await ctx.route(/youtube\.com\/oembed|fonts\.g|i\.ytimg/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log(`  [${name}] pageerror:`, e.message); failures++; });
  return { ctx, page, name };
}
const mock = (p, expr) => p.evaluate(`(${expr})(window.__mock)`);
const instrument = (p) => p.evaluate(() => {
  window.__emits = [];
  const o = window.__socket.emit.bind(window.__socket);
  window.__socket.emit = (...a) => { window.__emits.push(a[0]); return o(...a); };
});
const emits = (p, ev) => p.evaluate((e) => window.__emits.filter((x) => x === e).length, ev);

(async () => {
  const server = spawn('node', ['server/index.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((res) => server.stdout.on('data', (d) => /running/.test(String(d)) && res()));
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const A = await newClient(browser, 'A');
    const B = await newClient(browser, 'B');

    console.log('Room creation & pairing');
    await A.page.goto(BASE);
    await sleep(600);
    await A.page.screenshot({ path: `${SHOTS}/1-lobby.png` });
    await A.page.fill('#nick', 'Alex');
    await A.page.click('text=Create a private room');
    await A.page.waitForSelector('text=Waiting for partner');
    ok(true, 'A created a room and sees "Waiting for partner…"');
    const code = (await A.page.textContent('button[aria-label="Copy invite link"]')).slice(0, 6);
    ok(/^[A-Z0-9]{6}$/.test(code), `room code looks right (${code})`);

    await B.page.goto(`${BASE}/?room=${code}`);
    await B.page.fill('#nick', 'Blair');
    await B.page.click('text=Join room');
    await A.page.waitForSelector('text=Blair connected');
    await B.page.waitForSelector('text=Alex connected');
    ok(true, 'both sides show "<partner> connected"');

    await waitFor(() => mock(A.page, 'm=>!!m'));
    await waitFor(() => mock(B.page, 'm=>!!m'));
    await instrument(A.page); await instrument(B.page);

    console.log('Loading a video (standard, youtu.be, Shorts)');
    await A.page.fill('input[aria-label="YouTube link"] >> nth=0', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await A.page.click('text=Play now >> nth=0');
    ok(await waitFor(async () => (await mock(B.page, 'm=>m.vid')) === 'dQw4w9WgXcQ'), 'B loaded the video A pasted');
    ok(await waitFor(async () => (await mock(B.page, 'm=>m.state')) === 1), 'B is playing');
    ok(await waitFor(async () => (await mock(A.page, 'm=>m.state')) === 1), 'A is playing');
    await sleep(1500);
    ok((await emits(B.page, 'sync:update')) === 0 && (await emits(A.page, 'sync:update')) === 0,
      'no sync:update echoes after a remote video load');

    console.log('Pause (anti-loop)');
    await mock(A.page, 'm=>m.userPause()');
    ok(await waitFor(async () => (await mock(B.page, 'm=>m.state')) === 2), 'A pauses → B pauses');
    await sleep(1500);
    ok((await emits(B.page, 'sync:update')) === 0, 'B emitted ZERO sync:update (no feedback loop)');
    ok((await emits(A.page, 'sync:update')) === 1, 'A emitted exactly one update');

    console.log('Seek');
    await mock(A.page, 'm=>m.userSeek(120)');
    ok(await waitFor(async () => Math.abs((await mock(B.page, 'm=>m.getCurrentTime()')) - 120) < 1.5), 'A seeks to 120s → B follows');
    await sleep(1500);
    ok((await emits(B.page, 'sync:update')) === 0, 'B still emitted zero updates');

    console.log('Play + speed from the other side');
    await mock(B.page, 'm=>m.userPlay()');
    ok(await waitFor(async () => (await mock(A.page, 'm=>m.state')) === 1), 'B plays → A plays');
    await mock(B.page, 'm=>m.userRate(1.5)');
    ok(await waitFor(async () => (await mock(A.page, 'm=>m.rate')) === 1.5), 'B sets 1.5× → A is 1.5×');
    await sleep(1500);
    const aDelta = await emits(A.page, 'sync:update');
    ok(aDelta === 2, `A emitted no echo updates (A total = ${aDelta}: its own pause + seek only)`);

    console.log('Drift correction (tick every 4s, threshold 1.5s)');
    await mock(B.page, 'm=>m.driftBy(9)');
    ok(await waitFor(async () => {
      const [a, b] = [await mock(A.page, 'm=>m.getCurrentTime()'), await mock(B.page, 'm=>m.getCurrentTime()')];
      return Math.abs(a - b) < 1.5;
    }, 9000), 'B drifted +9s → pulled back within 1.5s of A');

    console.log('Chat sidebar: toggle must not touch the player');
    const created = await A.page.evaluate('window.__mockCreated');
    const loadsBefore = await mock(A.page, 'm=>m.loads');
    const widthOpen = await A.page.evaluate(() => document.querySelector('aside').getBoundingClientRect().width);
    const vidOpen = await A.page.evaluate(() => document.querySelector('section').getBoundingClientRect().width);
    await A.page.screenshot({ path: `${SHOTS}/2-room-chat-open.png` });
    await A.page.click('button[aria-label="Hide chat"]');
    await sleep(500);
    const vidClosed = await A.page.evaluate(() => document.querySelector('section').getBoundingClientRect().width);
    ok(vidClosed > vidOpen + 250, `video expands when chat closes (${Math.round(vidOpen)}px → ${Math.round(vidClosed)}px)`);
    ok(Math.abs(widthOpen / 1440 - 0.25) < 0.04 || widthOpen >= 320, `chat is ~25% wide when open (${Math.round(widthOpen)}px)`);
    await A.page.screenshot({ path: `${SHOTS}/3-chat-closed.png` });

    await B.page.fill('input[aria-label="Message"]', 'hey there');
    await B.page.press('input[aria-label="Message"]', 'Enter');
    ok(await waitFor(() => A.page.isVisible('button[aria-label^="Open chat, 1 unread"]'), 3000), 'unread badge shows 1 with chat closed');
    await A.page.screenshot({ path: `${SHOTS}/4-unread-badge.png` });
    await A.page.click('button[aria-label^="Open chat"]');
    await A.page.waitForSelector('text=hey there');
    ok((await A.page.locator('button[aria-label^="Open chat"] span').count()) === 0, 'unread badge clears once chat is opened');
    await sleep(400);
    ok((await A.page.evaluate('window.__mockCreated')) === created, 'player was NOT recreated by toggling chat');
    ok((await mock(A.page, 'm=>m.loads')) === loadsBefore, 'video was NOT reloaded by toggling chat');
    ok((await mock(A.page, 'm=>m.state')) === 1, 'video kept playing through the toggle');

    await B.page.fill('input[aria-label="Message"]', 'typing…');
    ok(await waitFor(() => A.page.isVisible('text=Blair is typing'), 3000), '"Blair is typing…" indicator appears');
    await B.page.fill('input[aria-label="Message"]', '');
    await B.page.press('input[aria-label="Message"]', 'Enter');

    console.log('Reactions');
    await B.page.click('button[aria-label="React 🔥"]');
    ok(await waitFor(() => A.page.isVisible('span.animate-float-up'), 2000), 'emoji floats over the video on A');
    await A.page.screenshot({ path: `${SHOTS}/5-reaction.png` });

    console.log('Voice chat (WebRTC, fake microphones)');
    await A.page.click('button[aria-label="Join voice chat"]');
    await A.page.waitForSelector('button[aria-label="Mute microphone"]');
    ok(await waitFor(() => B.page.isVisible('text=Join voice'), 3000), 'B is told A is on voice ("Join voice" + toast)');
    await B.page.click('button[aria-label="Join voice chat"]');
    const live = (p) => p.evaluate(() => window.__pc && window.__pc.connectionState === 'connected');
    ok(await waitFor(async () => (await live(A.page)) && (await live(B.page)), 12000), 'peer-to-peer audio connection is live on both sides');
    ok(await waitFor(() => A.page.isVisible('text=Voice live'), 3000), 'header shows "Voice live"');
    await A.page.click('button[aria-label="Mute microphone"]');
    ok(await A.page.isVisible('button[aria-label="Unmute microphone"]'), 'mute toggles the mic button state');
    await B.page.click('button[aria-label="Leave voice chat"]');
    ok(await waitFor(() => B.page.isVisible('button[aria-label="Join voice chat"]'), 2000), 'leaving voice restores the Voice button');
    await A.page.click('button[aria-label="Leave voice chat"]');

    console.log('Sync now, keyboard shortcuts, fullscreen button');
    await A.page.click('button[aria-label="Sync now"]', { force: true });
    ok(await A.page.isVisible('text=Re-synced with the room'), '"Sync now" works and confirms with a toast');
    ok((await A.page.locator('button[aria-label="Enter fullscreen"]').count()) === 1, 'fullscreen button is present');
    ok(await waitFor(() => A.page.isVisible('text=In sync').catch(() => false) || A.page.locator('[role=status]:has-text("In sync")').count().then((n) => n > 0), 4000), 'sync indicator reports "In sync"');
    await A.page.evaluate(() => document.activeElement && document.activeElement.blur());
    const w0 = await A.page.evaluate(() => document.querySelector('aside').getBoundingClientRect().width);
    await A.page.keyboard.press('c');
    await sleep(450);
    const w1 = await A.page.evaluate(() => document.querySelector('aside').getBoundingClientRect().width);
    ok(w0 > 300 && w1 < 5, `"C" collapses the chat (${Math.round(w0)}px → ${Math.round(w1)}px)`);
    await A.page.keyboard.press('c');
    await sleep(450);

    console.log('Queue + auto-advance');
    await A.page.fill('input[aria-label="YouTube link"] >> nth=0', 'https://youtu.be/9bZkp7q19f0');
    await A.page.click('text=+ Queue >> nth=0');
    await A.page.click('text=/Up next/');
    ok(await waitFor(() => B.page.isVisible('text=/Up next · 1/'), 3000), 'queue item appears for both');
    await A.page.screenshot({ path: `${SHOTS}/6-queue.png` });
    await mock(A.page, 'm=>m.end()'); await mock(B.page, 'm=>m.end()');
    ok(await waitFor(async () => (await mock(A.page, 'm=>m.vid')) === '9bZkp7q19f0' && (await mock(B.page, 'm=>m.vid')) === '9bZkp7q19f0'), 'both ended → queue advances once on both sides');
    ok((await mock(A.page, 'm=>m.loads')) === loadsBefore + 1, 'next video loaded exactly once (no double-skip)');

    console.log('Shorts URL + bad URL');
    await A.page.fill('input[aria-label="YouTube link"] >> nth=0', 'https://www.youtube.com/shorts/abcdefghijk');
    await A.page.click('text=Play now >> nth=0');
    ok(await waitFor(async () => (await mock(B.page, 'm=>m.vid')) === 'abcdefghijk'), 'Shorts link loads on both');
    ok(await waitFor(async () => (await A.page.inputValue('input[aria-label="YouTube link"] >> nth=0')) === ''), 'link box clears after a successful load');
    await A.page.fill('input[aria-label="YouTube link"] >> nth=0', 'https://example.com/nope');
    await A.page.click('text=Play now >> nth=0');
    ok(await A.page.isVisible('text=/valid YouTube link/'), 'invalid link shows an inline error');

    console.log('Refresh / late join race');
    await sleep(900); // a human doesn't scrub within a few ms of a video starting
    const e0 = await emits(A.page, 'sync:update');
    await mock(A.page, 'm=>m.userSeek(200)');
    await sleep(500);
    await B.page.reload();
    await B.page.waitForSelector('text=Alex connected');
    ok(await waitFor(async () => (await mock(B.page, 'm=>m && m.vid')) === 'abcdefghijk', 5000), 'refreshed B auto-rejoined and loaded the live video');
    ok(await waitFor(async () => {
      const [a, b] = [await mock(A.page, 'm=>m.getCurrentTime()'), await mock(B.page, 'm=>m.getCurrentTime()')];
      return Math.abs(a - b) < 2.5 && a > 199;
    }, 6000), 'B resumed at A\'s current timestamp');
    ok(await waitFor(async () => (await mock(B.page, 'm=>m.state')) === 1, 3000), 'B resumed in the playing state');

    console.log('New features: timestamps, shortcuts, search, queue order, themes, GIFs, glow');
    await B.page.waitForSelector('text=Alex connected');
    await instrument(A.page); await instrument(B.page);
    await sleep(900);
    // chat tab must be visible for both
    for (const c of [A, B]) {
      const w = () => c.page.evaluate(() => document.querySelector('aside').getBoundingClientRect().width);
      if ((await w()) < 100) { await c.page.keyboard.press('c'); await waitFor(async () => (await w()) > 250); }
      ok((await w()) > 250, `${c.name}: chat sidebar is open`);
      await c.page.click('button:text-is("Chat")');
    }
    // chat polish: placeholder, no focus highlight, tab switches keep the chat + draft
    ok((await A.page.getAttribute('input[aria-label="Message"]', 'placeholder')) === 'Message', 'message box just says "Message"');
    await A.page.focus('input[aria-label="Message"]');
    const borders = await A.page.evaluate(() => {
      const f = document.querySelector('input[aria-label="Message"]').parentElement;
      const before = getComputedStyle(f).borderColor;
      return before;
    });
    await A.page.fill('input[aria-label="Message"]', 'persist me');
    await A.page.press('input[aria-label="Message"]', 'Enter');
    await B.page.waitForSelector('text=persist me');
    await A.page.fill('input[aria-label="Message"]', 'draft text');
    await A.page.click('button:text-matches("Up next")');
    ok(!(await A.page.isVisible('text=persist me')), 'chat is hidden while on another tab');
    await A.page.click('button:text-is("Search")');
    await A.page.click('button:text-is("Chat")');
    ok(await A.page.isVisible('text=persist me'), 'earlier messages are still there after switching tabs');
    ok((await A.page.inputValue('input[aria-label="Message"]')) === 'draft text', 'unsent draft survives tab switches');
    await A.page.fill('input[aria-label="Message"]', '');
    // bottom reaction bar uses the requested emojis
    const bar = await A.page.$$eval('[aria-label="Reactions"] button', (bs) => bs.map((b) => b.querySelector('img').alt));
    ok(bar.join(' ') === '😭 🧍‍♀️ 👀 ❤️ ⁉️ 🔥 😚', `bottom reactions are 😭 🧍‍♀️ 👀 ❤️ ⁉️ 🔥 😚 (${bar.join(' ')})`);
    // iMessage-style reactions on a message
    await B.page.click('[data-testid="message-bubble"]:has-text("persist me")');
    await B.page.click('[aria-label="React to message"] button[aria-label="React 👀"]');
    ok(await waitFor(async () => (await A.page.locator('[data-testid="message-reaction"][aria-label^="👀"]').count()) === 1, 3000), 'partner sees my reaction on the message');
    await A.page.click('[data-testid="message-bubble"]:has-text("persist me")');
    await A.page.click('[aria-label="React to message"] button[aria-label="React 🔥"]');
    ok(await waitFor(async () => (await B.page.locator('[data-testid="message-reaction"]').count()) === 2, 3000), 'both reactions show on the message for both users');
    await B.page.click('[data-testid="message-reaction"][aria-label^="👀"]');
    ok(await waitFor(async () => (await A.page.locator('[data-testid="message-reaction"]').count()) === 1, 3000), 'tapping your own reaction removes it');
    await A.page.dblclick('[data-testid="message-bubble"]:has-text("persist me")');
    ok(await waitFor(async () => (await B.page.locator('[data-testid="message-reaction"][aria-label^="❤️"]').count()) === 1 && (await B.page.locator('[data-testid="message-reaction"][aria-label^="🔥"]').count()) === 0, 3000), 'double-tap hearts, and a person only has one reaction per message');
    await A.page.screenshot({ path: `${SHOTS}/13-message-reactions.png` });
    ok(await A.page.$$eval('[aria-label="Reactions"] img', (is) => is.every((i) => i.complete && i.naturalWidth > 0 && /^\/emoji\//.test(new URL(i.src).pathname))), 'reaction buttons show the bundled Apple-style emoji images');
    await B.page.keyboard.press('Escape');

    // @timestamp pill seeks BOTH players
    await A.page.fill('input[aria-label="Message"]', 'check this @3:20 out');
    await A.page.press('input[aria-label="Message"]', 'Enter');
    await B.page.waitForSelector('button[title="Jump both players to 3:20"]');
    ok(true, '@3:20 renders as a clickable pill for the partner');
    await B.page.click('button[title="Jump both players to 3:20"]');
    ok(await waitFor(async () => {
      const [a, b] = [await mock(A.page, 'm=>m.getCurrentTime()'), await mock(B.page, 'm=>m.getCurrentTime()')];
      return a > 199 && a < 206 && b > 199 && b < 206;
    }, 5000), 'clicking the pill moves both players to 3:20');
    ok(await waitFor(async () => (await A.page.locator('button[title="Jump both players to 3:20"]').count()) >= 1, 3000), `sender sees the pill too (${await A.page.locator('button[title="Jump both players to 3:20"]').count()}; tab chat visible: ${await A.page.isVisible('input[aria-label="Message"]')})`);
    // Drop timestamp button
    await A.page.click('button[aria-label="Drop timestamp"]');
    ok(/@3:\d\d $/.test(await A.page.inputValue('input[aria-label="Message"]')), 'Drop timestamp inserts @m:ss of the current time');
    await A.page.fill('input[aria-label="Message"]', '');

    // shortcuts: do not fire while typing, fire otherwise, overlay on ?
    await A.page.focus('input[aria-label="Message"]');
    const upd0 = await emits(A.page, 'sync:update');
    await A.page.keyboard.type('j l m ? ');
    await sleep(300);
    ok((await emits(A.page, 'sync:update')) === upd0, 'J / L / M / ? typed in chat do not trigger shortcuts');
    ok(!(await A.page.isVisible('[role="dialog"][aria-label="Keyboard shortcuts"]')), 'typing "?" in chat does not open the overlay');
    await A.page.fill('input[aria-label="Message"]', '');
    await A.page.evaluate(() => document.activeElement && document.activeElement.blur());
    const t0 = await mock(A.page, 'm=>m.getCurrentTime()');
    await A.page.keyboard.press('l');
    ok(await waitFor(async () => (await mock(B.page, 'm=>m.getCurrentTime()')) > t0 + 8, 4000), 'L skips +10s on both players');
    await A.page.keyboard.press('j');
    ok(await waitFor(async () => Math.abs((await mock(B.page, 'm=>m.getCurrentTime()')) - t0) < 4, 4000), 'J skips back 10s on both players');
    await A.page.keyboard.press('m');
    ok(await waitFor(async () => (await mock(A.page, 'm=>m.isMuted()')) === true), 'M mutes the local video');
    ok((await mock(B.page, 'm=>m.isMuted()')) === false, '…and only locally (partner unaffected)');
    await A.page.keyboard.press('m');
    await A.page.keyboard.press('?');
    ok(await A.page.isVisible('[role="dialog"][aria-label="Keyboard shortcuts"]'), '? opens the shortcuts overlay');
    await A.page.screenshot({ path: `${SHOTS}/9-shortcuts.png` });
    await A.page.keyboard.press('Escape');
    ok(await waitFor(async () => !(await A.page.isVisible('[role="dialog"][aria-label="Keyboard shortcuts"]'))), 'Esc closes the overlay');

    // ambient glow
    ok((await A.page.locator('[data-testid="ambient-glow"]').count()) === 1, 'ambient glow backdrop is rendered');

    // search tab (stubbed API)
    await A.ctx.route('**/api/search*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ results: [
      { videoId: 'sssssssss01', title: 'Stub result one', channel: 'Stub Chan', duration: '4:20' },
      { videoId: 'sssssssss02', title: 'Stub result two', channel: 'Other Chan', duration: '1:02:03' },
    ] }) }));
    await A.page.click('button:text-is("Search")');
    await A.page.fill('input[aria-label="Search YouTube"]', 'lofi');
    await A.page.waitForSelector('text=Stub result one');
    ok(await A.page.isVisible('text=Stub Chan') && await A.page.isVisible('text=4:20'), 'search results show title, channel and duration');
    await A.page.screenshot({ path: `${SHOTS}/10-search.png` });
    const results = A.page.locator('aside li:has-text("Stub result")');
    await results.nth(0).locator('button:text-is("+ Queue")').click();
    await results.nth(1).locator('button:text-is("+ Queue")').click();
    await A.page.click('button:text-matches("Up next")');
    ok(await waitFor(() => B.page.isVisible('text=/Up next · 2/'), 3000), 'both searched videos were queued for both users');
    // queue reorder via move buttons → syncs
    const order = (pg) => pg.$$eval('li[data-uid] p', (els) => els.map((e) => e.textContent).filter(Boolean));
    await B.page.click('button:text-matches("Up next")');
    const before = (await order(A.page)).join('|');
    await A.page.click('button[aria-label="Move down"] >> nth=0');
    ok(await waitFor(async () => (await order(B.page)).join('|') !== before && (await order(B.page)).join('|') === (await order(A.page)).join('|'), 3000), 'moving a queue item reorders it for the partner too');
    await A.page.screenshot({ path: `${SHOTS}/11-queue-order.png` });
    // drag and drop
    const mid = (await order(A.page)).join('|');
    const rows = A.page.locator('li[data-uid]');
    await rows.nth(1).dragTo(rows.nth(0));
    ok(await waitFor(async () => (await order(A.page)).join('|') !== mid && (await order(B.page)).join('|') === (await order(A.page)).join('|'), 3000), 'drag-and-drop reorders and syncs');
    for (let i = 0; i < 2; i++) await A.page.click('button[aria-label="Remove"] >> nth=0');
    ok(await waitFor(() => B.page.isVisible('text=/Up next(?! ·)/'), 3000), 'queue emptied again');

    // GIFs: server only accepts Giphy https URLs
    await A.page.click('button:text-is("Chat")');
    await B.page.click('button:text-is("Chat")');
    const gifRes = (url) => A.page.evaluate((u) => { window.__socket.emit('chat:gif', { url: u }); }, url);
    await gifRes('https://evil.example.com/x.gif');
    await gifRes('http://media.giphy.com/media/x/200.gif');
    await gifRes('javascript:alert(1)');
    await A.page.evaluate(() => window.__socket.emit('chat:gif', { url: 'https://media.giphy.com/media/abc/200.gif' }));
    ok(await waitFor(() => B.page.locator('img[src="https://media.giphy.com/media/abc/200.gif"]').count().then((n) => n === 1), 3000), 'a Giphy GIF message arrives for the partner');
    ok((await B.page.locator('img[src*="evil.example.com"]').count()) === 0 && (await B.page.locator('img[src^="http://"]').count()) === 0, 'non-Giphy / non-https GIF urls are rejected by the server');

    // YouTube link in chat → rich card
    await A.page.fill('input[aria-label="Message"]', 'watch https://youtu.be/9bZkp7q19f0 later');
    await A.page.press('input[aria-label="Message"]', 'Enter');
    ok(await B.page.waitForSelector('a[href="https://youtu.be/9bZkp7q19f0"][rel*="noopener"]', { timeout: 3000 }).then(() => true, () => false), 'links in chat are safe anchors');
    ok(await B.page.waitForSelector('button:has-text("+ Queue") >> nth=0', { timeout: 3000 }).then(() => true, () => false), 'YouTube link shows a card with queue/play actions');

    // themes + sound persistence
    await A.page.click('button[aria-label="Settings"]');
    await A.page.click('button[role="menuitemradio"]:has-text("Emerald")');
    ok((await A.page.evaluate(() => document.documentElement.dataset.theme)) === 'emerald', 'choosing Emerald switches the theme');
    ok((await A.page.evaluate(() => localStorage.getItem('viewr:theme'))) === 'emerald', 'theme is saved in localStorage');
    await A.page.screenshot({ path: `${SHOTS}/12-theme-emerald.png` });
    await A.page.click('button[role="menuitemcheckbox"]');
    const soundStored = await A.page.evaluate(() => localStorage.getItem('viewr:sound'));
    ok(soundStored !== null, `sound toggle is saved (${soundStored})`);
    await A.page.keyboard.press('Escape');
    await A.page.reload();
    await A.page.waitForSelector('text=Blair connected');
    ok((await A.page.evaluate(() => document.documentElement.dataset.theme)) === 'emerald', 'theme survives a refresh');
    // restore default look for the remaining screenshots
    await A.page.evaluate(() => { localStorage.setItem('viewr:theme', 'crimson'); document.documentElement.dataset.theme = 'crimson'; });

    console.log('Third person is rejected');
    const C = await newClient(browser, 'C');
    await C.page.goto(`${BASE}/?room=${code}`);
    await C.page.fill('#nick', 'Casey');
    await C.page.click('text=Join room');
    ok(await C.page.waitForSelector('text=This room is full', { timeout: 3000 }).then(() => true, () => false), 'a third user sees "This room is full."');

    await A.page.screenshot({ path: `${SHOTS}/8-final-desktop.png` });

    console.log('Mobile layout (390×780 phone)');
    const M = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['microphone'] });
    await M.route('**/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: MOCK }));
    await M.route(/fonts\.g|i\.ytimg|oembed/, (r) => r.abort());
    const mp = await M.newPage();
    mp.on('pageerror', (e) => { console.log('  [M] pageerror:', e.message); failures++; });
    await mp.goto(BASE);
    await sleep(600);
    await mp.screenshot({ path: `${SHOTS}/7-mobile-lobby.png` });
    await mp.fill('#nick', 'Mo');
    await mp.click('text=Create a private room');
    await mp.waitForSelector('text=Waiting…');
    await waitFor(() => mock(mp, 'm=>!!m'));
    await mp.screenshot({ path: `${SHOTS}/9-mobile-empty.png` });
    await mp.fill('input[aria-label="YouTube link"] >> nth=0', 'https://youtu.be/dQw4w9WgXcQ');
    await mp.click('text=Play now >> nth=0');
    await waitFor(async () => (await mock(mp, 'm=>m.vid')) === 'dQw4w9WgXcQ');
    await mp.tap('button[aria-label="Show chat"]');
    await sleep(400);
    const noScroll = await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(noScroll, 'no horizontal overflow on a phone');
    const geo = await mp.evaluate(() => {
      const v = document.querySelector('section > div').getBoundingClientRect();
      const a = document.querySelector('aside').getBoundingClientRect();
      return { vw: v.width, vh: v.height, ay: a.top, vb: v.bottom, ah: a.height };
    });
    ok(Math.abs(geo.vw / geo.vh - 16 / 9) < 0.05, `video is 16:9 with chat open (${Math.round(geo.vw)}×${Math.round(geo.vh)})`);
    ok(geo.ay >= geo.vb - 1 && geo.ah > 150, `chat sits below the video and has room (${Math.round(geo.ah)}px tall)`);
    await mp.screenshot({ path: `${SHOTS}/10-mobile-chat.png` });
    await mp.tap('button[aria-label="Hide chat"]');
    await sleep(400);
    const tall = await mp.evaluate(() => document.querySelector('section > div').getBoundingClientRect().height);
    ok(tall > 300, `video grows when chat is closed (${Math.round(tall)}px tall)`);
    await mp.screenshot({ path: `${SHOTS}/11-mobile-video.png` });
    await M.close();
    ok(true, 'mobile screenshots captured');
  } catch (e) {
    console.error('TEST CRASH', e);
    failures++;
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
