import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { socket } from '../lib/socket.js';
import { useSyncedPlayer } from '../hooks/useSyncedPlayer.js';
import Emoji from './Emoji.jsx';
import UrlForm from './UrlForm.jsx';

const canFullscreen = () =>
  typeof document !== 'undefined' && !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;

const SYNC_LABEL = {
  synced: ['In sync', 'bg-accent'],
  drifting: ['Catching up…', 'bg-accent animate-pulse'],
  buffering: ['Buffering…', 'bg-[#8E8E93] animate-pulse'],
};

/**
 * The player lives in a stable DOM node that React never re-renders, and this component
 * is never unmounted while the room is open — so opening/closing the chat just resizes
 * the container; the iframe is never reloaded and playback is never interrupted.
 */
export default function VideoStage({ initialState, reactions, onPlay, controlRef, onNotify }) {
  const {
    mountRef, videoId, blocked, error, apiError, syncState, muted,
    resync, resume, skip, seekTo, seekBy, togglePlay, toggleMute, getTime,
  } = useSyncedPlayer({ socket, initialState });
  const stageRef = useRef(null);
  const [fullscreen, setFullscreen] = useState(false);

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (fsElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => {});
  }, []);

  const syncNow = useCallback(() => {
    resync();
    onNotify?.('Re-synced with the room');
  }, [resync, onNotify]);

  useImperativeHandle(
    controlRef,
    () => ({ toggleFullscreen, syncNow, seekTo, seekBy, togglePlay, toggleMute, getTime }),
    [toggleFullscreen, syncNow, seekTo, seekBy, togglePlay, toggleMute, getTime],
  );

  useEffect(() => {
    const on = () => setFullscreen(fsElement() === stageRef.current);
    document.addEventListener('fullscreenchange', on);
    document.addEventListener('webkitfullscreenchange', on);
    return () => {
      document.removeEventListener('fullscreenchange', on);
      document.removeEventListener('webkitfullscreenchange', on);
    };
  }, []);

  const [label, dot] = SYNC_LABEL[syncState] ?? [];
  const showPill = videoId && !error && label;
  const ctl =
    'glass flex h-9 items-center gap-2 rounded-full px-3 text-xs font-medium text-[#F5F5F7] transition hover:bg-field hover:text-[#F5F5F7]';

  return (
    <div
      ref={stageRef}
      className="group relative h-full w-full overflow-hidden rounded-2xl border border-white/10 bg-black shadow-[0_0_60px_var(--glow)] [&:fullscreen]:rounded-none"
    >
      <div ref={mountRef} className="absolute inset-0 [&>iframe]:h-full [&>iframe]:w-full [&>div]:h-full [&>div]:w-full" />

      {/* floating reactions */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {reactions.map((r) => (
          <span
            key={r.id}
            style={{ left: `${r.x}%` }}
            className="animate-float-up absolute bottom-6 select-none text-5xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)] sm:text-6xl"
          >
            <Emoji e={r.emoji} />
          </span>
        ))}
      </div>

      {/* sync status + quick actions */}
      {videoId && !error && (
        <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          <span
            role="status"
            className={`glass pointer-events-auto flex h-9 items-center gap-2 rounded-full px-3 text-xs font-medium text-[#F5F5F7] transition-opacity duration-300 ${
              syncState === 'synced' ? 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-60' : 'opacity-100'
            } ${showPill ? '' : 'invisible'}`}
          >
            <span className={`h-2 w-2 rounded-full ${dot ?? ''}`} />
            {label}
          </span>
          <div className="pointer-events-auto flex gap-2 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-70">
            <button onClick={syncNow} className={ctl} title="Jump to where the room is (S)" aria-label="Sync now">
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a9 9 0 01-15.5 6.2M3 12a9 9 0 0115.5-6.2M18 3v4h-4M6 21v-4h4" />
              </svg>
              Sync now
            </button>
            <button
              onClick={toggleMute}
              className={`${ctl} !px-0 w-9 justify-center`}
              title={muted ? 'Unmute video (M)' : 'Mute video for you only (M)'}
              aria-label={muted ? 'Unmute video' : 'Mute video'}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5L6 9H3v6h3l5 4V5z" />
                {muted ? <path d="M22 9l-6 6M16 9l6 6" /> : <path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" />}
              </svg>
            </button>
            {canFullscreen() && (
              <button
                onClick={toggleFullscreen}
                className={ctl}
                title={fullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  {fullscreen ? (
                    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
                  ) : (
                    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                  )}
                </svg>
              </button>
            )}
          </div>
        </div>
      )}

      {!videoId && !apiError && (
        <div className="absolute inset-0 flex items-center justify-center overflow-y-auto bg-panel p-6">
          <div className="animate-pop-in w-full max-w-xl text-center">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-field text-[#F5F5F7]">
              <svg viewBox="0 0 24 24" className="h-8 w-8 fill-current"><path d="M8 5v14l11-7z" /></svg>
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-[#F5F5F7]">What are we watching?</h2>
            <p className="mb-6 mt-1.5 text-sm text-[#8E8E93]">Paste a YouTube link. It starts for both of you at the same moment.</p>
            <UrlForm large hasVideo={false} onPlay={onPlay} onQueue={onPlay} />
          </div>
        </div>
      )}

      {apiError && (
        <Overlay title="Couldn't load the YouTube player" body={apiError}>
          <button onClick={() => window.location.reload()} className="btn-primary">Reload</button>
        </Overlay>
      )}

      {error && (
        <Overlay title="This video can't be played here" body={`${error.message} You can skip to the next video or paste a different link.`}>
          <button onClick={skip} className="btn-primary">Skip video</button>
        </Overlay>
      )}

      {blocked && !error && (
        <button onClick={resume} className="absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-sm">
          <span className="animate-pop-in flex items-center gap-3 rounded-full bg-accent px-6 py-4 text-base font-semibold text-white">
            <svg viewBox="0 0 24 24" className="h-5 w-5 fill-white"><path d="M8 5v14l11-7z" /></svg>
            Tap to join playback
          </span>
        </button>
      )}
    </div>
  );
}

function Overlay({ title, body, children }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6 text-center backdrop-blur-sm">
      <div className="max-w-sm">
        <h3 className="text-base font-semibold tracking-tight text-[#F5F5F7]">{title}</h3>
        <p className="mb-4 mt-1 text-sm text-[#8E8E93]">{body}</p>
        {children}
      </div>
    </div>
  );
}
