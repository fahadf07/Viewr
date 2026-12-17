import { useCallback, useEffect, useRef, useState } from 'react';
import { socket, clientId, request } from '../lib/socket.js';

const SAVED_KEY = 'wt:session';

function saveSession(s) {
  try {
    if (s) sessionStorage.setItem(SAVED_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(SAVED_KEY);
  } catch { /* storage unavailable */ }
}
function loadSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SAVED_KEY) || 'null');
  } catch {
    return null;
  }
}

export function useRoom() {
  const [session, setSession] = useState(null); // { code, me, name, initialState }
  const [users, setUsers] = useState([]);
  const [queue, setQueue] = useState([]);
  const [messages, setMessages] = useState([]);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [reactions, setReactions] = useState([]);
  const [nowPlaying, setNowPlaying] = useState({ videoId: null, title: null, channel: null });
  const [connected, setConnected] = useState(socket.connected);
  const [booting, setBooting] = useState(() => !!loadSession());
  const sessionRef = useRef(null);
  const typingTimer = useRef(null);
  const typingSent = useRef({ at: 0, on: false });
  const stopTypingTimer = useRef(null);

  const enter = useCallback((res, name) => {
    const s = { code: res.code, me: res.you, name, initialState: res.state };
    sessionRef.current = s;
    saveSession({ code: res.code, name });
    setUsers(res.users);
    setQueue(res.queue);
    setMessages(res.messages);
    setNowPlaying({ videoId: res.state.videoId, title: res.state.title, channel: res.state.channel });
    setSession(s);
    const url = new URL(window.location.href);
    url.searchParams.set('room', res.code);
    window.history.replaceState(null, '', url);
  }, []);

  const create = useCallback(
    async (name) => {
      const res = await request('room:create', { name, clientId });
      if (!res?.ok) throw new Error(res?.error || 'Could not create a room.');
      enter(res, name);
    },
    [enter],
  );

  const join = useCallback(
    async (code, name) => {
      const res = await request('room:join', { code, name, clientId });
      if (!res?.ok) throw new Error(res?.error || 'Could not join the room.');
      enter(res, name);
    },
    [enter],
  );

  const leave = useCallback(() => {
    socket.emit('room:leave');
    sessionRef.current = null;
    saveSession(null);
    setSession(null);
    setUsers([]);
    setQueue([]);
    setMessages([]);
    setReactions([]);
    setNowPlaying({ videoId: null, title: null, channel: null });
    setPartnerTyping(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState(null, '', url);
  }, []);

  // socket listeners
  useEffect(() => {
    const onConnect = async () => {
      setConnected(true);
      const s = sessionRef.current;
      if (!s) return;
      // Reconnected (network blip / server restart): rejoin and resync chat + queue.
      try {
        const res = await request('room:join', { code: s.code, name: s.name, clientId });
        if (res?.ok) {
          setUsers(res.users);
          setQueue(res.queue);
          setMessages(res.messages);
        }
      } catch { /* next reconnect will retry */ }
    };
    const onDisconnect = () => setConnected(false);
    const onUsers = (u) => setUsers(u);
    const onQueue = (q) => setQueue(q);
    const onMessage = (m) =>
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev.slice(-199), m]));
    const onTyping = ({ userId, typing }) => {
      if (userId === clientId) return;
      clearTimeout(typingTimer.current);
      setPartnerTyping(!!typing);
      if (typing) typingTimer.current = setTimeout(() => setPartnerTyping(false), 4000);
    };
    const onSyncState = (st) =>
      setNowPlaying((p) =>
        p.videoId === st.videoId && p.title === st.title && p.channel === st.channel
          ? p
          : { videoId: st.videoId, title: st.title, channel: st.channel },
      );
    const onMeta = (m) =>
      setNowPlaying((p) => (p.videoId === m.videoId ? { ...p, title: m.title, channel: m.channel } : p));
    const onReaction = (r) => {
      const item = { ...r, x: 8 + Math.random() * 80 };
      setReactions((prev) => [...prev.slice(-30), item]);
      setTimeout(() => setReactions((prev) => prev.filter((x) => x.id !== r.id)), 3300);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:users', onUsers);
    socket.on('queue:update', onQueue);
    const onReactions = ({ id, reactions }) => setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, reactions } : m)));
    socket.on('chat:reactions', onReactions);
    socket.on('chat:message', onMessage);
    socket.on('chat:typing', onTyping);
    socket.on('reaction', onReaction);
    socket.on('sync:state', onSyncState);
    socket.on('meta:update', onMeta);
    return () => {
      socket.off('sync:state', onSyncState);
      socket.off('meta:update', onMeta);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:users', onUsers);
      socket.off('queue:update', onQueue);
      socket.off('chat:reactions', onReactions);
      socket.off('chat:message', onMessage);
      socket.off('chat:typing', onTyping);
      socket.off('reaction', onReaction);
      clearTimeout(typingTimer.current);
      clearTimeout(stopTypingTimer.current);
    };
  }, []);

  // Rejoin the previous room after a page refresh.
  useEffect(() => {
    const saved = loadSession();
    if (!saved) return;
    let cancelled = false;
    const attempt = async () => {
      try {
        if (!socket.connected) await new Promise((r) => socket.once('connect', r));
        const res = await request('room:join', { code: saved.code, name: saved.name, clientId });
        if (cancelled) return;
        if (res?.ok) enter(res, saved.name);
        else saveSession(null);
      } catch {
        saveSession(null);
      } finally {
        if (!cancelled) setBooting(false);
      }
    };
    attempt();
    return () => {
      cancelled = true;
    };
  }, [enter]);

  const loadUrl = useCallback(async (url) => {
    const res = await request('video:load', { url });
    if (!res?.ok) throw new Error(res?.error || 'Could not load that video.');
  }, []);

  const addToQueue = useCallback(async (url) => {
    const res = await request('queue:add', { url });
    if (!res?.ok) throw new Error(res?.error || 'Could not add that video.');
    return res;
  }, []);

  const removeFromQueue = useCallback((uid) => socket.emit('queue:remove', { uid }), []);
  const playQueued = useCallback((uid) => socket.emit('queue:playnow', { uid }), []);
  const moveInQueue = useCallback((uid, toIndex) => socket.emit('queue:move', { uid, toIndex }), []);
  const sendGif = useCallback((url) => socket.emit('chat:gif', { url }), []);

  const setTyping = useCallback((typing) => {
    const t = typingSent.current;
    const at = Date.now();
    clearTimeout(stopTypingTimer.current);
    if (typing) {
      if (!t.on || at - t.at > 2000) {
        socket.emit('chat:typing', { typing: true });
        typingSent.current = { at, on: true };
      }
      stopTypingTimer.current = setTimeout(() => {
        socket.emit('chat:typing', { typing: false });
        typingSent.current = { at: 0, on: false };
      }, 2500);
    } else if (t.on) {
      socket.emit('chat:typing', { typing: false });
      typingSent.current = { at: 0, on: false };
    }
  }, []);

  const sendMessage = useCallback(
    (text) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      socket.emit('chat:message', { text: trimmed });
      setTyping(false);
    },
    [setTyping],
  );

  const reactToMessage = useCallback((id, emoji) => socket.emit('chat:react', { id, emoji }), []);
  const react = useCallback((emoji) => socket.emit('reaction', { emoji }), []);

  return {
    session,
    users,
    queue,
    messages,
    partnerTyping,
    reactions,
    connected,
    booting,
    create,
    join,
    leave,
    loadUrl,
    addToQueue,
    removeFromQueue,
    playQueued,
    moveInQueue,
    sendGif,
    nowPlaying,
    sendMessage,
    reactToMessage,
    setTyping,
    react,
  };
}
