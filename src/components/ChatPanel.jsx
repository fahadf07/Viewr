import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';
import Emoji from './Emoji.jsx';
import LinkCard from './LinkCard.jsx';
import GifPicker from './GifPicker.jsx';
import { REACTIONS } from '../../shared/reactions.js';
import { parseYouTubeId } from '../lib/youtube.js';

const fmt = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const GROUP_GAP_MS = 2 * 60 * 1000;
const pad = (n) => String(n).padStart(2, '0');

/** "1:02:03" | "12:34" → seconds (null if not a valid clock value) */
export function parseClock(str) {
  const parts = str.split(':').map(Number);
  if (parts.some((n) => !Number.isInteger(n) || n < 0)) return null;
  if (parts.length === 3 && (parts[1] > 59 || parts[2] > 59)) return null;
  if (parts.length === 2 && parts[1] > 59) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

export function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

// links, or @12:34 / @1:02:03 timestamps
const TOKEN = /(https?:\/\/[^\s<]*[^\s<.,;:!?)\]'"])|@((?:\d{1,2}:)?\d{1,2}:\d{2})\b/g;

function MessageBody({ text, onSeek }) {
  const nodes = [];
  const videoIds = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    if (m[1]) {
      const url = m[1];
      let label = url;
      try {
        const u = new URL(url);
        label = u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname : '');
        if (label.length > 38) label = label.slice(0, 37) + '…';
      } catch { /* leave raw */ }
      const id = parseYouTubeId(url);
      if (id && !videoIds.includes(id)) videoIds.push(id);
      nodes.push(
        <a key={key++} href={url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-[#F5F5F7] underline decoration-white/30 underline-offset-2 hover:decoration-white/70">
          {label}
        </a>,
      );
    } else {
      const sec = parseClock(m[2]);
      if (sec == null) nodes.push(m[0]);
      else {
        nodes.push(
          <button
            key={key++}
            type="button"
            onClick={() => onSeek(sec)}
            title={`Jump both players to ${formatClock(sec)}`}
            className="mx-0.5 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/25 px-2 py-0.5 align-baseline text-[12px] font-medium tabular-nums text-[#F5F5F7] transition hover:bg-black/45"
          >
            <svg viewBox="0 0 24 24" className="h-3 w-3 fill-none stroke-current" strokeWidth="2.4" strokeLinecap="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 3h6" /></svg>
            {formatClock(sec)}
          </button>,
        );
      }
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return { nodes, videoIds };
}

export default function ChatPanel({
  messages, me, partner, partnerTyping, onSend, onTyping, active,
  onSeek, getTime, onPlayUrl, onQueueUrl, onSendGif, onNotify, onReact,
}) {
  const [picker, setPicker] = useState(null); // id of the message whose reaction picker is open
  const [text, setText] = useState('');
  const [gifOpen, setGifOpen] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const stick = useRef(true);

  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, partnerTyping, active]);

  useEffect(() => {
    if (!picker) return;
    const onKey = (e) => e.key === 'Escape' && setPicker(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picker]);

  useEffect(() => {
    if (active && window.matchMedia('(hover: hover)').matches) inputRef.current?.focus({ preventScroll: true });
  }, [active]);

  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    setText('');
    stick.current = true;
  };

  // "Drop timestamp": insert @m:ss for the current position at the cursor
  const dropTimestamp = () => {
    const stamp = `@${formatClock(getTime?.() ?? 0)} `;
    const el = inputRef.current;
    const a = el?.selectionStart ?? text.length;
    const b = el?.selectionEnd ?? text.length;
    const next = text.slice(0, a) + stamp + text.slice(b);
    setText(next);
    onTyping(true);
    requestAnimationFrame(() => {
      el?.focus({ preventScroll: true });
      el?.setSelectionRange(a + stamp.length, a + stamp.length);
    });
  };

  const iconBtn = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#8E8E93] transition hover:bg-panel hover:text-[#F5F5F7]';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
        className="scroll-thin flex-1 overflow-y-auto px-5 pb-4 pt-12"
        aria-live="polite"
      >
        {messages.length === 0 && <p className="pt-8 text-center text-sm text-[#8E8E93]">No messages yet. Say hi 👋</p>}
        {messages.map((m, i) => {
          if (m.type === 'system') {
            return <p key={m.id} className="my-2 text-center text-[11px] text-[#8E8E93]">{m.text}</p>;
          }
          const prev = messages[i - 1];
          const next = messages[i + 1];
          const mine = m.from === me;
          const joinsPrev = prev?.type === 'chat' && prev.from === m.from && m.at - prev.at < GROUP_GAP_MS;
          const joinsNext = next?.type === 'chat' && next.from === m.from && next.at - m.at < GROUP_GAP_MS;
          const radius = mine
            ? `rounded-2xl ${joinsPrev ? 'rounded-tr-md' : ''} rounded-br-md`
            : `rounded-2xl ${joinsPrev ? 'rounded-tl-md' : ''} rounded-bl-md`;
          const isGif = m.kind === 'gif';
          const body = isGif ? null : MessageBody({ text: m.text, onSeek });
          return (
            <div key={m.id} className={`flex items-end gap-2 ${joinsPrev ? 'mt-0.5' : 'mt-3'} ${mine ? 'flex-row-reverse' : ''}`}>
              {!mine && (
                <span className="w-6 shrink-0">{!joinsNext && <Avatar user={{ id: m.from, name: m.name }} size={24} />}</span>
              )}
              <div className={`flex min-w-0 max-w-[82%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
                <div className="relative">
                  {picker === m.id && (
                    <div
                      role="group"
                      aria-label="React to message"
                      className={`animate-pop-in absolute bottom-full z-20 mb-1.5 flex gap-0.5 rounded-full border border-white/10 bg-panel/95 px-1.5 py-1 shadow-2xl backdrop-blur-2xl ${mine ? 'right-0' : 'left-0'}`}
                    >
                      {REACTIONS.map((e) => {
                        const on = m.reactions?.[e]?.includes(me);
                        return (
                          <button
                            key={e}
                            type="button"
                            aria-label={`React ${e}`}
                            aria-pressed={!!on}
                            onClick={() => { onReact(m.id, e); setPicker(null); }}
                            className={`rounded-full px-1.5 py-1 text-lg transition hover:scale-125 active:scale-90 ${on ? 'bg-white/15' : ''}`}
                          >
                            <Emoji e={e} />
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div
                    data-testid="message-bubble"
                    onMouseDown={(ev) => { if (ev.detail > 1) ev.preventDefault(); }} /* double-tap hearts instead of selecting a word */
                    onClick={(ev) => {
                      if (ev.target.closest('a,button')) return;
                      setPicker((p) => (p === m.id ? null : m.id));
                    }}
                    onDoubleClick={(ev) => {
                      if (ev.target.closest('a,button')) return;
                      onReact(m.id, '❤️');
                      setPicker(null);
                    }}
                    className="cursor-pointer"
                  >
                    {isGif ? (
                      <img src={m.url} alt="GIF" loading="lazy" className="max-h-44 max-w-full select-none rounded-2xl bg-field" />
                    ) : (
                      <div
                        className={`whitespace-pre-wrap break-words px-3.5 py-2 text-sm leading-snug ${radius} ${
                          mine ? 'bg-white/15 text-[#F5F5F7]' : 'bg-field text-[#F5F5F7]'
                        }`}
                      >
                        {body.nodes}
                      </div>
                    )}
                  </div>
                  {Object.keys(m.reactions ?? {}).length > 0 && (
                    <div className={`-mt-2 flex flex-wrap gap-1 ${mine ? 'justify-end pr-2' : 'pl-2'}`}>
                      {Object.entries(m.reactions).map(([e, users]) => (
                        <button
                          key={e}
                          type="button"
                          data-testid="message-reaction"
                          aria-label={`${e} ${users.length}${users.includes(me) ? ', yours' : ''}`}
                          onClick={() => onReact(m.id, e)}
                          className={`relative flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs shadow-lg backdrop-blur-xl transition hover:scale-105 ${
                            users.includes(me) ? 'border-white/40 bg-white/20' : 'border-white/10 bg-panel/95'
                          }`}
                        >
                          <Emoji e={e} />
                          {users.length > 1 && <span className="tabular-nums text-[#F5F5F7]">{users.length}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {body?.videoIds.slice(0, 1).map((id) => (
                  <LinkCard key={id} id={id} onPlay={onPlayUrl} onQueue={onQueueUrl} onNotify={onNotify} />
                ))}
                {!joinsNext && (
                  <span className="mt-1 px-1 text-[10px] text-[#8E8E93]">
                    {mine ? 'You' : m.name} · {fmt(m.at)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
        {partnerTyping && (
          <div className="mt-3 flex items-center gap-2 text-xs text-[#8E8E93]" role="status">
            <span className="flex gap-0.5 rounded-full bg-field px-3 py-2.5">
              {[0, 1, 2].map((i) => (
                <span key={i} style={{ animationDelay: `${i * 0.15}s` }} className="animate-dot inline-block h-1.5 w-1.5 rounded-full bg-[#8E8E93]" />
              ))}
            </span>
            {partner?.name || 'Partner'} is typing…
          </div>
        )}
      </div>

      <form onSubmit={submit} className="relative border-t border-white/10 p-5">
        {gifOpen && <GifPicker onPick={(url) => { onSendGif(url); setGifOpen(false); }} onClose={() => setGifOpen(false)} />}
        <div className="flex items-center gap-1 rounded-full border border-white/10 bg-field pl-2 pr-1.5 transition">
          <button type="button" onClick={dropTimestamp} aria-label="Drop timestamp" title="Drop the current time (@m:ss) into your message" className={iconBtn}>
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 3h6" /></svg>
          </button>
          <button
            type="button"
            onClick={() => setGifOpen((o) => !o)}
            aria-label="Add a GIF"
            aria-expanded={gifOpen}
            title="Send a GIF"
            className={`${iconBtn} text-[11px] font-bold tracking-wide`}
          >
            GIF
          </button>
          <input
            ref={inputRef}
            value={text}
            maxLength={1000}
            onChange={(e) => {
              setText(e.target.value);
              onTyping(!!e.target.value);
            }}
            onBlur={() => onTyping(false)}
            placeholder="Message"
            aria-label="Message"
            enterKeyHint="send"
            className="min-w-0 flex-1 bg-transparent py-2.5 pl-1 text-base outline-none sm:text-sm"
          />
          <button
            disabled={!text.trim()}
            aria-label="Send"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-white transition hover:bg-accent-hover disabled:opacity-30"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M3 20.5v-6.8l9-1.7-9-1.7V3.5L22 12z" /></svg>
          </button>
        </div>
      </form>
    </div>
  );
}
