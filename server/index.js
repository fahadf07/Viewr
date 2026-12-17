import express from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import { REACTIONS } from '../shared/reactions.js';
import { parseYouTubeId } from '../shared/youtube.js';
import { createApi } from './api.js';
import { fetchVideoMeta } from './meta.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const MAX_USERS = 2;
const TICK_MS = 4000;
const EMPTY_ROOM_TTL = 10 * 60 * 1000;
const ALLOWED_REACTIONS = new Set(REACTIONS);
const ALLOWED_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });

/** @type {Map<string, any>} */
const rooms = new Map();

const now = () => Date.now();
const uid = () => crypto.randomBytes(6).toString('hex');

function makeCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 6; i++) c += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
}

function cleanName(n) {
  const s = String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
  return s || 'Guest';
}

function snapshot(room) {
  const s = room.state;
  let time = s.time;
  if (s.videoId && s.playing) time += ((now() - s.updatedAt) / 1000) * s.rate;
  // serverNow lets clients compensate for network latency when they receive this snapshot.
  return {
    videoId: s.videoId,
    title: s.title,
    channel: s.channel,
    time,
    playing: s.playing,
    rate: s.rate,
    seq: s.seq,
    serverNow: now(),
  };
}

const publicUsers = (room) =>
  [...room.users.values()].map((u) => ({ id: u.id, name: u.name, connected: u.connected, voice: !!u.voice }));

function pushSystem(room, text) {
  const m = { id: uid(), type: 'system', text, at: now() };
  room.messages.push(m);
  if (room.messages.length > 200) room.messages.shift();
  io.to(room.code).emit('chat:message', m);
}

function loadVideo(room, videoId, title, channel) {
  const s = room.state;
  s.videoId = videoId;
  s.title = title || null;
  s.channel = channel || null;
  s.time = 0;
  s.playing = true;
  s.rate = 1;
  s.updatedAt = now();
  s.seq += 1;
  io.to(room.code).emit('sync:state', { ...snapshot(room), reload: true });
  // Playback starts immediately; real title/channel are filled in as soon as oEmbed answers.
  if (!title || !channel) enrichCurrent(room, videoId);
}

async function enrichCurrent(room, videoId) {
  const meta = await fetchVideoMeta(videoId);
  if (!meta || room.state.videoId !== videoId) return;
  room.state.title = meta.title;
  room.state.channel = meta.channel;
  io.to(room.code).emit('meta:update', { videoId, title: meta.title, channel: meta.channel });
}

async function enrichQueued(room, itemUid, videoId) {
  const meta = await fetchVideoMeta(videoId);
  const item = meta && room.queue.find((q) => q.uid === itemUid);
  if (!item) return;
  item.title = meta.title;
  item.channel = meta.channel;
  io.to(room.code).emit('queue:update', room.queue);
}

function sanitizeTitle(t) {
  return typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, 120) || null : null;
}

function joinRoom(socket, room, clientId, name) {
  let user = room.users.get(clientId);
  if (!user) {
    if (room.users.size >= MAX_USERS) return { ok: false, error: 'This room is full.' };
    user = { id: clientId, name, connected: true, socketId: socket.id };
    room.users.set(clientId, user);
    pushSystem(room, `${name} joined`);
  } else {
    const old = user.socketId && user.socketId !== socket.id ? io.sockets.sockets.get(user.socketId) : null;
    if (old) {
      old.data.code = null; // superseded tab / stale connection
      old.leave(room.code);
    }
    const wasOffline = !user.connected;
    user.name = name;
    user.socketId = socket.id;
    user.connected = true;
    if (wasOffline) pushSystem(room, `${name} reconnected`);
  }
  clearTimeout(room.cleanup);
  room.cleanup = null;
  socket.join(room.code);
  socket.data.code = room.code;
  socket.data.clientId = clientId;
  io.to(room.code).emit('room:users', publicUsers(room));
  return {
    ok: true,
    code: room.code,
    you: clientId,
    users: publicUsers(room),
    state: snapshot(room),
    queue: room.queue,
    messages: room.messages,
  };
}

function scheduleCleanup(room) {
  if ([...room.users.values()].some((u) => u.connected)) return;
  clearTimeout(room.cleanup);
  room.cleanup = setTimeout(() => rooms.delete(room.code), EMPTY_ROOM_TTL);
}

function ctx(socket) {
  const room = rooms.get(socket.data.code);
  if (!room) return null;
  const user = room.users.get(socket.data.clientId);
  return user ? { room, user } : null;
}

io.on('connection', (socket) => {
  socket.on('room:create', ({ name, clientId } = {}, ack) => {
    if (typeof ack !== 'function' || !clientId) return;
    const code = makeCode();
    const room = {
      code,
      users: new Map(),
      queue: [],
      messages: [],
      cleanup: null,
      state: { videoId: null, title: null, channel: null, time: 0, playing: false, rate: 1, updatedAt: now(), seq: 0 },
    };
    rooms.set(code, room);
    ack(joinRoom(socket, room, String(clientId), cleanName(name)));
  });

  socket.on('room:join', ({ code, name, clientId } = {}, ack) => {
    if (typeof ack !== 'function' || !clientId) return;
    const room = rooms.get(String(code ?? '').toUpperCase().trim());
    if (!room) return ack({ ok: false, error: 'Room not found. Check the code and try again.' });
    const res = joinRoom(socket, room, String(clientId), cleanName(name));
    ack(res);
    if (res.ok) socket.emit('sync:state', snapshot(room)); // late joiners catch the live state
  });

  socket.on('room:leave', () => {
    const c = ctx(socket);
    if (!c) return;
    const { room, user } = c;
    user.voice = false;
    room.users.delete(user.id);
    socket.leave(room.code);
    socket.data.code = null;
    pushSystem(room, `${user.name} left`);
    io.to(room.code).emit('room:users', publicUsers(room));
    if (room.users.size === 0) rooms.delete(room.code);
    else scheduleCleanup(room);
  });

  socket.on('disconnect', () => {
    const c = ctx(socket);
    if (!c || c.user.socketId !== socket.id) return;
    c.user.connected = false;
    c.user.voice = false;
    pushSystem(c.room, `${c.user.name} disconnected`);
    io.to(c.room.code).emit('room:users', publicUsers(c.room));
    scheduleCleanup(c.room);
  });

  // ---- clock sync (client estimates its offset from the server clock) ----
  socket.on('time:ping', (_p, ack) => {
    if (typeof ack === 'function') ack(now());
  });

  // ---- voice chat: the server only relays WebRTC signaling; audio is peer-to-peer ----
  socket.on('voice:set', ({ on } = {}) => {
    const c = ctx(socket);
    if (!c) return;
    c.user.voice = !!on;
    io.to(c.room.code).emit('room:users', publicUsers(c.room));
  });

  socket.on('rtc:signal', (payload) => {
    const c = ctx(socket);
    if (!c || !payload || typeof payload !== 'object') return;
    if (JSON.stringify(payload).length > 20000) return;
    socket.to(c.room.code).emit('rtc:signal', payload);
  });

  // ---- playback sync ----
  socket.on('sync:request', (_p, ack) => {
    const c = ctx(socket);
    if (typeof ack === 'function') ack(c ? snapshot(c.room) : null);
  });

  socket.on('sync:update', ({ time, playing, rate } = {}) => {
    const c = ctx(socket);
    if (!c || !c.room.state.videoId) return;
    const s = c.room.state;
    if (Number.isFinite(time)) s.time = Math.max(0, time);
    if (typeof playing === 'boolean') s.playing = playing;
    if (ALLOWED_RATES.includes(rate)) s.rate = rate;
    s.updatedAt = now();
    socket.to(c.room.code).emit('sync:state', snapshot(c.room));
  });

  socket.on('video:load', ({ url, title } = {}, ack) => {
    const c = ctx(socket);
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!c) return reply({ ok: false, error: 'Not in a room.' });
    const id = parseYouTubeId(url);
    if (!id) return reply({ ok: false, error: "That doesn't look like a YouTube link." });
    loadVideo(c.room, id, sanitizeTitle(title), null);
    pushSystem(c.room, `${c.user.name} started a new video`);
    reply({ ok: true });
  });

  socket.on('video:ended', ({ videoId, seq } = {}) => {
    const c = ctx(socket);
    if (!c) return;
    const { room } = c;
    const s = room.state;
    // Both clients report the end of a video; only the first report for this load counts.
    if (s.videoId !== videoId || s.seq !== seq) return;
    const next = room.queue.shift();
    if (next) {
      io.to(room.code).emit('queue:update', room.queue);
      loadVideo(room, next.videoId, next.title, next.channel);
    } else {
      s.playing = false;
      s.time = Math.max(0, s.time);
      s.updatedAt = now();
      s.seq += 1;
      io.to(room.code).emit('sync:state', snapshot(room));
    }
  });

  // ---- queue ----
  socket.on('queue:add', ({ url, title } = {}, ack) => {
    const c = ctx(socket);
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!c) return reply({ ok: false, error: 'Not in a room.' });
    const id = parseYouTubeId(url);
    if (!id) return reply({ ok: false, error: "That doesn't look like a YouTube link." });
    const t = sanitizeTitle(title);
    if (!c.room.state.videoId) {
      loadVideo(c.room, id, t, null);
      return reply({ ok: true, started: true });
    }
    if (c.room.queue.length >= 50) return reply({ ok: false, error: 'The queue is full.' });
    const item = { uid: uid(), videoId: id, title: t, channel: null, addedBy: c.user.name };
    c.room.queue.push(item);
    io.to(c.room.code).emit('queue:update', c.room.queue);
    enrichQueued(c.room, item.uid, id);
    reply({ ok: true });
  });

  socket.on('queue:move', ({ uid: itemUid, toIndex } = {}) => {
    const c = ctx(socket);
    if (!c || !Number.isInteger(toIndex)) return;
    const q = c.room.queue;
    const from = q.findIndex((x) => x.uid === itemUid);
    if (from < 0) return;
    const [item] = q.splice(from, 1);
    q.splice(Math.max(0, Math.min(q.length, toIndex)), 0, item);
    io.to(c.room.code).emit('queue:update', q);
  });

  socket.on('queue:remove', ({ uid: itemUid } = {}) => {
    const c = ctx(socket);
    if (!c) return;
    c.room.queue = c.room.queue.filter((q) => q.uid !== itemUid);
    io.to(c.room.code).emit('queue:update', c.room.queue);
  });

  socket.on('queue:playnow', ({ uid: itemUid } = {}) => {
    const c = ctx(socket);
    if (!c) return;
    const item = c.room.queue.find((q) => q.uid === itemUid);
    if (!item) return;
    c.room.queue = c.room.queue.filter((q) => q.uid !== itemUid);
    io.to(c.room.code).emit('queue:update', c.room.queue);
    loadVideo(c.room, item.videoId, item.title, item.channel);
  });

  // ---- chat & reactions ----
  socket.on('chat:message', ({ text } = {}) => {
    const c = ctx(socket);
    if (!c) return;
    const t = String(text ?? '').trim().slice(0, 1000);
    if (!t) return;
    const m = { id: uid(), type: 'chat', from: c.user.id, name: c.user.name, text: t, at: now() };
    c.room.messages.push(m);
    if (c.room.messages.length > 200) c.room.messages.shift();
    io.to(c.room.code).emit('chat:message', m);
  });

  // GIFs: only https URLs on Giphy's own domains are accepted, so nobody can embed arbitrary images.
  socket.on('chat:gif', ({ url } = {}) => {
    const c = ctx(socket);
    if (!c) return;
    let u;
    try {
      u = new URL(String(url));
    } catch {
      return;
    }
    if (u.protocol !== 'https:' || !/(^|\.)giphy\.com$/.test(u.hostname) || String(url).length > 400) return;
    const m = { id: uid(), type: 'chat', kind: 'gif', from: c.user.id, name: c.user.name, text: '', url: u.href, at: now() };
    c.room.messages.push(m);
    if (c.room.messages.length > 200) c.room.messages.shift();
    io.to(c.room.code).emit('chat:message', m);
  });

  socket.on('chat:typing', ({ typing } = {}) => {
    const c = ctx(socket);
    if (!c) return;
    socket.to(c.room.code).emit('chat:typing', { userId: c.user.id, typing: !!typing });
  });

  // iMessage-style reactions on a chat message: one per person, tap the same one again to remove it.
  socket.on('chat:react', ({ id, emoji } = {}) => {
    const c = ctx(socket);
    if (!c || !ALLOWED_REACTIONS.has(emoji)) return;
    const m = c.room.messages.find((x) => x.id === id && x.type === 'chat');
    if (!m) return;
    const rx = (m.reactions ??= {});
    const had = (rx[emoji] ?? []).includes(c.user.id);
    for (const k of Object.keys(rx)) {
      rx[k] = rx[k].filter((u) => u !== c.user.id);
      if (!rx[k].length) delete rx[k];
    }
    if (!had) (rx[emoji] ??= []).push(c.user.id);
    io.to(c.room.code).emit('chat:reactions', { id: m.id, reactions: rx });
  });

  socket.on('reaction', ({ emoji } = {}) => {
    const c = ctx(socket);
    if (!c || !ALLOWED_REACTIONS.has(emoji)) return;
    io.to(c.room.code).emit('reaction', { id: uid(), emoji, from: c.user.id });
  });
});

// Periodic authoritative tick: lets each client correct drift and missed events.
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.state.videoId && [...room.users.values()].some((u) => u.connected)) {
      io.to(room.code).emit('sync:tick', snapshot(room));
    }
  }
}, TICK_MS).unref();

app.set('trust proxy', 1); // correct client IPs behind Render/Railway/etc. for rate limiting
app.use('/api', createApi());

if (isProd) {
  const dist = path.join(root, 'dist');
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root,
    appType: 'spa',
    server: { middlewareMode: true, hmr: { server } },
  });
  app.use(vite.middlewares);
}

server.listen(PORT, () => {
  console.log(`Viewr running on http://localhost:${PORT} (${isProd ? 'production' : 'dev'})`);
});
