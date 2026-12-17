import { useCallback, useEffect, useRef, useState } from 'react';
import { ERROR_MESSAGES, loadYouTubeApi } from '../lib/youtube.js';
import { serverNow } from '../lib/clock.js';

const ENDED = 0, PLAYING = 1, PAUSED = 2, BUFFERING = 3;

const DRIFT_LIMIT = 1.5; // seconds before the periodic tick hard-corrects us
const SEEK_JUMP = 1.3; // unexpected position jump that counts as a user seek
const LOCK_MS = 500; // ignore player events caused by our own remote-applied commands (dedupe covers the rest)
const SETTLE_MS = 5000; // window in which a freshly loaded video may still be buffering

/**
 * Keeps a YouTube player in lock-step with the room's authoritative state.
 *
 * Anti-feedback-loop design (three layers):
 *  1. LOCK: for LOCK_MS after we apply a remote command, player events are ignored.
 *  2. DEDUPE: a local event is only emitted if it *differs* from what the server
 *     already believes (play-state, rate, or position beyond tolerance). An echo of
 *     the state we just applied therefore never produces an emit.
 *  3. SETTLE: while a newly loaded/seeked video is still buffering, matching events are
 *     swallowed and position is silently corrected instead of being broadcast.
 *
 * The server additionally sends a `sync:tick` every few seconds; if our position drifts
 * more than DRIFT_LIMIT (or play-state disagrees) we correct ourselves.
 */
export function useSyncedPlayer({ socket, initialState }) {
  const mountRef = useRef(null);
  const initialRef = useRef(initialState);
  const resumeRef = useRef(() => {});
  const skipRef = useRef(() => {});
  const resyncRef = useRef(() => {});
  const controlsRef = useRef({});
  const [muted, setMuted] = useState(false); // local only — never synced
  const [syncState, setSyncState] = useState('idle'); // idle | synced | drifting | buffering
  const [videoId, setVideoId] = useState(initialState?.videoId ?? null);
  const [blocked, setBlocked] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [error, setError] = useState(null);
  const [apiError, setApiError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let player = null;
    let ready = false;
    let loadedId = null;
    let server = null; // last known authoritative state + local receive time
    let lockUntil = 0;
    let settleUntil = 0;
    let blockTimer = null;
    let pollTimer = null;
    let lastPoll = null;

    const now = () => Date.now();
    const locked = () => now() < lockUntil;
    const settling = () => now() < settleUntil;

    const serverTime = () => {
      if (!server) return 0;
      return server.playing ? server.time + ((now() - server.at) / 1000) * server.rate : server.time;
    };

    // A snapshot is stamped with the server's clock when sent. Time spent in transit is
    // added back so a 150ms-latency partner is still at the right frame, not 150ms behind.
    const compensate = (s) => {
      if (!s || !s.playing || !s.videoId || typeof s.serverNow !== 'number') return s;
      const lagMs = Math.min(2000, Math.max(0, serverNow() - s.serverNow));
      return { ...s, time: s.time + (lagMs / 1000) * s.rate };
    };

    const remember = (s) => {
      server = { ...s, at: now() };
      setVideoId(s.videoId ?? null);
    };

    const guard = (fn, fallback) => {
      try {
        return fn();
      } catch {
        return fallback;
      }
    };

    const apply = (s) => {
      if (!player || !ready) return;
      lockUntil = now() + LOCK_MS;
      settleUntil = now() + SETTLE_MS;
      guard(() => {
        if (!s.videoId) {
          if (loadedId) player.stopVideo();
          loadedId = null;
          setBlocked(false);
          return;
        }
        if (s.videoId !== loadedId) {
          loadedId = s.videoId;
          setError(null);
          const args = { videoId: s.videoId, startSeconds: Math.max(0, s.time) };
          if (s.playing) player.loadVideoById(args);
          else player.cueVideoById(args);
          // YouTube keeps the previous speed across loads; the server resets it per video.
          if (player.getPlaybackRate() !== s.rate) player.setPlaybackRate(s.rate);
        } else {
          if (Math.abs(player.getCurrentTime() - s.time) > 0.4) player.seekTo(s.time, true);
          if (player.getPlaybackRate() !== s.rate) player.setPlaybackRate(s.rate);
          const st = player.getPlayerState();
          if (s.playing && st !== PLAYING && st !== BUFFERING) player.playVideo();
          if (!s.playing && (st === PLAYING || st === BUFFERING)) player.pauseVideo();
        }
      });
      clearTimeout(blockTimer);
      if (s.playing && s.videoId) {
        // If the browser refuses to autoplay (no user gesture), offer a one-tap resume.
        blockTimer = setTimeout(() => {
          if (cancelled || !server?.playing) return;
          const st = guard(() => player.getPlayerState(), PLAYING);
          if (st !== PLAYING && st !== BUFFERING && st !== ENDED) setBlocked(true);
        }, 2200);
      } else {
        setBlocked(false);
      }
    };

    const needsCorrection = (s) => {
      if (!ready) return false;
      if ((s.videoId ?? null) !== loadedId) return true;
      if (!s.videoId) return false;
      const st = guard(() => player.getPlayerState(), BUFFERING);
      if (st === BUFFERING || st === ENDED) return false; // ended → server advances the queue
      if (guard(() => player.getPlaybackRate(), s.rate) !== s.rate) return true;
      if (s.playing && st !== PLAYING) return true;
      if (!s.playing && st === PLAYING) return true;
      return Math.abs(guard(() => player.getCurrentTime(), 0) - s.time) > DRIFT_LIMIT;
    };

    // Emit a local user action — only when it actually differs from the server's state.
    const emitLocal = () => {
      if (!ready || !loadedId || locked() || !server) return;
      const st = guard(() => player.getPlayerState(), -1);
      if (st !== PLAYING && st !== PAUSED) return;
      const playing = st === PLAYING;
      const time = guard(() => player.getCurrentTime(), 0);
      const rate = guard(() => player.getPlaybackRate(), 1);
      const differs =
        server.playing !== playing || server.rate !== rate || Math.abs(serverTime() - time) > 1.2;
      if (!differs) return;
      socket.emit('sync:update', { time, playing, rate });
      remember({ ...server, time, playing, rate });
    };

    const onStateChange = (e) => {
      const st = e.data;
      if (st === PLAYING) setBlocked(false);
      setBuffering(st === BUFFERING);

      if (st === ENDED) {
        if (loadedId && server && !locked()) {
          socket.emit('video:ended', { videoId: loadedId, seq: server.seq });
        }
        return;
      }
      if (st !== PLAYING && st !== PAUSED) return;
      if (!server) return;

      const matchesServer = (st === PLAYING) === server.playing;
      if (settling() && matchesServer) {
        // Remote-applied command landed. Quietly fix any residual offset, never broadcast.
        settleUntil = 0;
        if (st === PLAYING && Math.abs(guard(() => player.getCurrentTime(), 0) - serverTime()) > DRIFT_LIMIT) {
          apply({ ...server, time: serverTime() });
        }
        return;
      }
      if (locked()) return;
      emitLocal();
    };

    const onRateChange = () => emitLocal();

    const onError = (e) => {
      setError({ code: e.data, message: ERROR_MESSAGES[e.data] || 'This video cannot be played.' });
    };

    const onReady = () => {
      ready = true;
      const init = server;
      if (init) apply({ ...init, time: serverTime() });
      // Race-free join: always pull the freshest state once the player exists.
      resync();
    };

    const resync = () =>
      socket.emit('sync:request', null, (raw) => {
        if (cancelled || !raw) return;
        const s = compensate(raw);
        remember(s);
        apply(s);
      });

    const onSyncState = (raw) => {
      const s = compensate(raw);
      remember(s);
      apply(s);
    };
    const onTick = (raw) => {
      const s = compensate(raw);
      remember(s);
      if (needsCorrection(s)) apply(s);
    };

    resumeRef.current = () => {
      setBlocked(false);
      if (server) apply({ ...server, time: serverTime() });
      guard(() => player.playVideo());
    };
    skipRef.current = () => {
      if (loadedId && server) socket.emit('video:ended', { videoId: loadedId, seq: server.seq });
    };
    resyncRef.current = () => {
      setBlocked(false);
      resync();
    };

    // User-facing controls (keyboard shortcuts, chat timestamp pills). Seeks are broadcast
    // explicitly, under the same lock as remote commands so they can't echo back.
    const doSeek = (t) => {
      if (!ready || !loadedId || !server) return;
      const target = Math.max(0, t);
      lockUntil = now() + LOCK_MS;
      guard(() => player.seekTo(target, true));
      socket.emit('sync:update', { time: target, playing: server.playing, rate: server.rate });
      remember({ ...server, time: target });
    };
    controlsRef.current = {
      seekTo: doSeek,
      seekBy: (delta) => doSeek(guard(() => player.getCurrentTime(), 0) + delta),
      togglePlay: () => {
        if (!ready || !loadedId) return;
        const st = guard(() => player.getPlayerState(), -1);
        // The resulting player event is a genuine user action, so it syncs through emitLocal().
        guard(() => (st === PLAYING || st === BUFFERING ? player.pauseVideo() : player.playVideo()));
      },
      toggleMute: () => {
        if (!ready) return;
        guard(() => (player.isMuted() ? player.unMute() : player.mute()));
        setMuted(guard(() => player.isMuted(), false));
      },
      getTime: () => guard(() => player.getCurrentTime(), 0),
    };

    if (initialRef.current) remember(compensate(initialRef.current));
    socket.on('sync:state', onSyncState);
    socket.on('sync:tick', onTick);

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !mountRef.current) return;
        const el = document.createElement('div');
        mountRef.current.appendChild(el);
        player = new YT.Player(el, {
          width: '100%',
          height: '100%',
          playerVars: {
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            iv_load_policy: 3,
            origin: window.location.origin,
          },
          events: { onReady, onStateChange, onPlaybackRateChange: onRateChange, onError },
        });
      })
      .catch((err) => !cancelled && setApiError(err.message));

    // Detect scrubbing: YouTube has no seek event, so watch for unexpected position jumps.
    pollTimer = setInterval(() => {
      if (!ready || !loadedId) return;
      const st = guard(() => player.getPlayerState(), -1);
      const t = guard(() => player.getCurrentTime(), 0);
      const prev = lastPoll;
      lastPoll = { t, at: now(), st, rate: guard(() => player.getPlaybackRate(), 1) };
      if (!prev || locked() || settling()) return;
      if (st !== prev.st || (st !== PLAYING && st !== PAUSED)) return;
      const expected = st === PLAYING ? prev.t + ((lastPoll.at - prev.at) / 1000) * prev.rate : prev.t;
      if (Math.abs(t - expected) > SEEK_JUMP) emitLocal();
    }, 400);

    // Live sync indicator: how far is our player from where the room says it should be?
    const statusTimer = setInterval(() => {
      let next = 'idle';
      if (ready && loadedId && server) {
        const st = guard(() => player.getPlayerState(), -1);
        if (st === BUFFERING) next = 'buffering';
        else if (st === PLAYING || st === PAUSED) {
          const drift = Math.abs(guard(() => player.getCurrentTime(), 0) - serverTime());
          next = drift < 0.8 || settling() ? 'synced' : 'drifting';
        }
      }
      setSyncState((prev) => (prev === next ? prev : next));
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(statusTimer);
      socket.off('sync:state', onSyncState);
      socket.off('sync:tick', onTick);
      clearInterval(pollTimer);
      clearTimeout(blockTimer);
      guard(() => player?.destroy());
      if (mountRef.current) mountRef.current.innerHTML = '';
    };
  }, [socket]);

  return {
    mountRef,
    videoId,
    blocked,
    buffering,
    error,
    apiError,
    syncState,
    muted,
    seekTo: useCallback((t) => controlsRef.current.seekTo?.(t), []),
    seekBy: useCallback((d) => controlsRef.current.seekBy?.(d), []),
    togglePlay: useCallback(() => controlsRef.current.togglePlay?.(), []),
    toggleMute: useCallback(() => controlsRef.current.toggleMute?.(), []),
    getTime: useCallback(() => controlsRef.current.getTime?.() ?? 0, []),
    resync: useCallback(() => resyncRef.current(), []),
    resume: useCallback(() => resumeRef.current(), []),
    skip: useCallback(() => skipRef.current(), []),
  };
}
