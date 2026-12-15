import { useCallback, useEffect, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';
import VideoStage from './VideoStage.jsx';
import ChatPanel from './ChatPanel.jsx';
import QueuePanel from './QueuePanel.jsx';
import UrlForm from './UrlForm.jsx';
import Toasts from './Toasts.jsx';
import { useVoice } from '../hooks/useVoice.js';

const EMOJIS = ['👍', '😂', '😮', '❤️', '🔥', '👏', '😢'];
const DESKTOP = '(min-width: 1024px)';

const Icon = ({ children, className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={`${className} fill-none stroke-current`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

export default function RoomView({ room }) {
  const { session, users, queue, messages } = room;
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia(DESKTOP).matches);
  const [chatOpen, setChatOpen] = useState(() => window.matchMedia(DESKTOP).matches);
  const [tab, setTab] = useState('chat');
  const [seen, setSeen] = useState(0);
  const [copied, setCopied] = useState(false);
  const [toasts, setToasts] = useState([]);
  const stageControls = useRef(null);

  const me = users.find((u) => u.id === session.me) ?? { id: session.me, name: session.name, connected: true };
  const partner = users.find((u) => u.id !== session.me);

  const notify = useCallback((text, kind = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-2), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  const voice = useVoice({ meId: session.me, me, partner });

  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    const on = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // ---- toasts for presence and connection changes ----
  const prevPartner = useRef(null);
  useEffect(() => {
    const prev = prevPartner.current;
    if (partner) {
      if (!prev) notify(`${partner.name} joined the room`);
      else if (prev.connected && !partner.connected) notify(`${partner.name} disconnected`);
      else if (!prev.connected && partner.connected) notify(`${partner.name} is back`);
      if (partner.voice && !prev?.voice && partner.connected) notify(`${partner.name} started voice chat 🎙️`);
    } else if (prev) notify(`${prev.name} left the room`);
    prevPartner.current = partner ?? null;
  }, [partner, notify]);

  const wasConnected = useRef(true);
  useEffect(() => {
    if (!room.connected) notify('Connection lost. Reconnecting…', 'error');
    else if (!wasConnected.current) notify('Reconnected');
    wasConnected.current = room.connected;
  }, [room.connected, notify]);

  useEffect(() => {
    if (voice.error) {
      notify(voice.error, 'error');
      voice.clearError();
    }
  }, [voice.error]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- unread badge ----
  const viewingChat = chatOpen && tab === 'chat';
  useEffect(() => {
    if (viewingChat) setSeen(messages.length);
  }, [viewingChat, messages.length]);
  const unread = viewingChat
    ? 0
    : messages.slice(seen).filter((m) => m.type === 'chat' && m.from !== session.me).length;

  // ---- keyboard shortcuts: C chat · F fullscreen · M mute · S sync now ----
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const k = e.key.toLowerCase();
      if (k === 'c') setChatOpen((o) => !o);
      else if (k === 'f') stageControls.current?.toggleFullscreen();
      else if (k === 's') stageControls.current?.syncNow();
      else if (k === 'm' && voice.active) voice.toggleMute();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [voice.active, voice.toggleMute]); // eslint-disable-line react-hooks/exhaustive-deps

  const link = `${window.location.origin}/?room=${session.code}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: link });
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const status = !room.connected
    ? { text: 'Reconnecting…', dot: 'bg-[#8E8E93] animate-pulse' }
    : !partner
      ? { text: 'Waiting for partner…', short: 'Waiting…', dot: 'bg-[#8E8E93] animate-pulse' }
      : !partner.connected
        ? { text: `${partner.name} reconnecting…`, dot: 'bg-[#8E8E93] animate-pulse' }
        : { text: `${partner.name} connected`, dot: 'bg-[#FF0033]' };

  const stacked = !isDesktop; // phones & tablets: chat sits under the video
  const hdrBtn = 'glass flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-xs transition hover:bg-[#1F1F23]';

  return (
    <div className="flex h-dvh flex-col" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <Toasts toasts={toasts} />

      {/* top bar */}
      <header className="flex h-16 shrink-0 items-center gap-2 border-b border-white/10 bg-zinc-900/75 px-4 backdrop-blur-xl sm:gap-3 sm:px-5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#1F1F23]">
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-white"><path d="M8 5v14l11-7z" /></svg>
        </span>
        <span className="hidden text-sm font-semibold tracking-tight text-[#F5F5F7] md:block">Viewr</span>

        <div className="glass flex min-w-0 items-center gap-2.5 rounded-full py-1 pl-1.5 pr-3.5" role="status">
          <span className="flex shrink-0 -space-x-2">
            <Avatar user={me} size={26} ring />
            {partner && <Avatar user={partner} size={26} dim={!partner.connected} ring={partner.connected} />}
          </span>
          <span className="flex min-w-0 items-center gap-2 text-xs text-[#F5F5F7]">
            <span className={`h-2 w-2 shrink-0 rounded-full ${status.dot}`} />
            <span className="truncate">{status.short ? <><span className="sm:hidden">{status.short}</span><span className="hidden sm:inline">{status.text}</span></> : status.text}</span>
          </span>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* voice */}
          {voice.active ? (
            <div className="glass flex items-center gap-0.5 rounded-full p-0.5">
              <button
                onClick={voice.toggleMute}
                aria-label={voice.muted ? 'Unmute microphone' : 'Mute microphone'}
                title="Mute / unmute (M)"
                className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                  voice.muted ? 'bg-[#1F1F23] text-[#8E8E93]' : 'bg-[#FF0033] text-white'
                }`}
              >
                <Icon>
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0014 0M12 18v3" />
                  {voice.muted && <path d="M4 4l16 16" />}
                </Icon>
              </button>
              <span className="hidden px-2 text-[11px] text-[#8E8E93] sm:block">
                {voice.peerState === 'connected' ? 'Voice live' : partner?.voice ? 'Connecting…' : 'Voice on'}
              </span>
              <button onClick={voice.leave} aria-label="Leave voice chat" title="Leave voice" className="flex h-7 w-7 items-center justify-center rounded-full text-[#8E8E93] transition hover:bg-[#1F1F23] hover:text-[#F5F5F7]">
                <Icon><path d="M6 6l12 12M18 6L6 18" /></Icon>
              </button>
            </div>
          ) : (
            <button onClick={voice.join} className={hdrBtn} aria-label="Join voice chat" title="Talk to your partner">
              <Icon>
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0014 0M12 18v3" />
              </Icon>
              <span className="hidden sm:inline">{voice.partnerVoice ? 'Join voice' : 'Voice'}</span>
              {voice.partnerVoice && <span className="h-2 w-2 animate-pulse rounded-full bg-[#FF0033]" />}
            </button>
          )}

          <button onClick={copy} className={`${hdrBtn} font-mono`} title="Copy invite link" aria-label="Copy invite link">
            <Icon className="h-4 w-4 sm:hidden"><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3A4 4 0 0011 18.7l1-1" /></Icon>
            <span className="hidden font-semibold tracking-[0.18em] sm:inline">{session.code}</span>
            <span className="hidden font-sans text-[#8E8E93] sm:inline">{copied ? 'Copied ✓' : 'Copy link'}</span>
            {copied && <span className="font-sans text-[#F5F5F7] sm:hidden">✓</span>}
          </button>
          <button
            onClick={() => setChatOpen((o) => !o)}
            aria-pressed={chatOpen}
            aria-label={chatOpen ? 'Hide chat' : 'Show chat'}
            className={`${hdrBtn} w-8 !px-0`}
            title={chatOpen ? 'Hide chat (C)' : 'Show chat (C)'}
          >
            <Icon><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M15 4v16" /></Icon>
          </button>
          <button onClick={room.leave} className="rounded-full px-2.5 py-1.5 text-xs text-[#8E8E93] transition hover:bg-[#1F1F23] hover:text-[#F5F5F7]">
            Leave
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col gap-4 px-4 py-4 sm:px-5 lg:flex-row lg:gap-0">
        {/* video column */}
        <section
          className={`flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1 ${
            stacked && chatOpen ? 'shrink-0' : 'min-h-0 flex-1'
          }`}
        >
          <div className={stacked && chatOpen ? 'aspect-video w-full' : 'min-h-0 flex-1'}>
            <VideoStage
              initialState={session.initialState}
              reactions={room.reactions}
              onPlay={room.loadUrl}
              controlRef={stageControls}
              onNotify={notify}
            />
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#141416] p-4 lg:flex-row lg:items-center">
            {!(stacked && chatOpen) && (
              <div className="min-w-0 flex-1">
                <UrlForm onPlay={room.loadUrl} onQueue={room.addToQueue} />
              </div>
            )}
            <div className="flex items-center justify-between gap-0.5 overflow-x-auto lg:justify-end" role="group" aria-label="Reactions">
              {EMOJIS.map((e) => (
                <button
                  key={e}
                  onClick={() => room.react(e)}
                  aria-label={`React ${e}`}
                  className="rounded-full px-2 py-1 text-xl transition hover:scale-125 hover:bg-[#1F1F23] active:scale-90"
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* side panel: width-animated on desktop; stacked under the video on small screens */}
        <aside
          style={isDesktop ? { width: chatOpen ? 'clamp(320px, 25%, 440px)' : '0px', marginLeft: chatOpen ? 12 : 0 } : undefined}
          className={
            isDesktop
              ? 'shrink-0 overflow-hidden transition-[width,margin] duration-300 ease-out'
              : chatOpen
                ? 'animate-pop-in min-h-0 flex-1'
                : 'hidden'
          }
          aria-hidden={!chatOpen}
          inert={!chatOpen}
        >
          <div className={`flex h-full flex-col rounded-2xl border border-white/10 bg-[#141416] ${isDesktop ? 'w-full min-w-[320px]' : ''}`}>
            <div className="flex items-center gap-2 border-b border-white/10 p-4">
              {[
                ['chat', 'Chat'],
                ['queue', `Up next${queue.length ? ` · ${queue.length}` : ''}`],
              ].map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`rounded-full px-4 py-2 text-xs font-medium transition ${
                    tab === id ? 'bg-[#1F1F23] text-[#F5F5F7] shadow-[inset_0_-2px_0_#FF0033]' : 'text-[#8E8E93] hover:text-[#F5F5F7]'
                  }`}
                >
                  {label}
                </button>
              ))}
              <button
                onClick={() => setChatOpen(false)}
                aria-label="Close panel"
                className="ml-auto rounded-full p-1.5 text-[#8E8E93] hover:bg-[#1F1F23] hover:text-[#F5F5F7]"
              >
                <Icon><path d="M6 6l12 12M18 6L6 18" /></Icon>
              </button>
            </div>
            {tab === 'chat' ? (
              <ChatPanel
                messages={messages}
                me={session.me}
                partner={partner}
                partnerTyping={room.partnerTyping}
                onSend={room.sendMessage}
                onTyping={room.setTyping}
                active={chatOpen && tab === 'chat'}
              />
            ) : (
              <QueuePanel
                queue={queue}
                onPlay={room.playQueued}
                onRemove={room.removeFromQueue}
                onAdd={room.addToQueue}
                onPlayUrl={room.loadUrl}
                showForm={stacked}
              />
            )}
          </div>
        </aside>

        {/* floating chat button + unread badge when the panel is closed */}
        <button
          onClick={() => {
            setTab('chat');
            setChatOpen(true);
          }}
          aria-label={unread ? `Open chat, ${unread} unread` : 'Open chat'}
          className={`glass absolute bottom-36 right-5 z-20 lg:bottom-24 flex h-12 w-12 items-center justify-center rounded-full transition duration-300 hover:scale-105 hover:bg-[#1F1F23] ${
            chatOpen ? 'pointer-events-none scale-75 opacity-0' : 'opacity-90'
          }`}
          tabIndex={chatOpen ? -1 : 0}
          aria-hidden={chatOpen}
        >
          <Icon className="h-5 w-5"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z" /></Icon>
          {unread > 0 && (
            <span className="animate-pop-in absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FF0033] px-1 text-[11px] font-bold text-white ring-2 ring-[#09090B]">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
