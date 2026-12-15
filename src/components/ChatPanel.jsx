import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';

const fmt = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const GROUP_GAP_MS = 2 * 60 * 1000;

export default function ChatPanel({ messages, me, partner, partnerTyping, onSend, onTyping, active }) {
  const [text, setText] = useState('');
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const stick = useRef(true);

  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, partnerTyping, active]);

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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
        className="scroll-thin flex-1 overflow-y-auto px-5 py-4"
        aria-live="polite"
      >
        {messages.length === 0 && (
          <p className="pt-8 text-center text-sm text-[#8E8E93]">No messages yet. Say hi 👋</p>
        )}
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
            ? `rounded-2xl ${joinsPrev ? 'rounded-tr-md' : ''} ${joinsNext ? 'rounded-br-md' : 'rounded-br-md'}`
            : `rounded-2xl ${joinsPrev ? 'rounded-tl-md' : ''} ${joinsNext ? 'rounded-bl-md' : 'rounded-bl-md'}`;
          return (
            <div key={m.id} className={`flex items-end gap-2 ${joinsPrev ? 'mt-0.5' : 'mt-3'} ${mine ? 'flex-row-reverse' : ''}`}>
              {!mine && (
                <span className="w-6 shrink-0">
                  {!joinsNext && <Avatar user={{ id: m.from, name: m.name }} size={24} />}
                </span>
              )}
              <div className={`flex min-w-0 max-w-[82%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
                <div
                  className={`whitespace-pre-wrap break-words px-3.5 py-2 text-sm leading-snug ${radius} ${
                    mine ? 'bg-white/15 text-[#F5F5F7]' : 'bg-[#1F1F23] text-[#F5F5F7]'
                  }`}
                >
                  {m.text}
                </div>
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
            <span className="flex gap-0.5 rounded-full bg-[#1F1F23] px-3 py-2.5">
              {[0, 1, 2].map((i) => (
                <span key={i} style={{ animationDelay: `${i * 0.15}s` }} className="animate-dot inline-block h-1.5 w-1.5 rounded-full bg-[#8E8E93]" />
              ))}
            </span>
            {partner?.name || 'Partner'} is typing…
          </div>
        )}
      </div>
      <form onSubmit={submit} className="border-t border-white/10 p-5">
        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-[#1F1F23] pl-4 pr-1.5 transition focus-within:border-white/30">
          <input
            ref={inputRef}
            value={text}
            maxLength={1000}
            onChange={(e) => {
              setText(e.target.value);
              onTyping(!!e.target.value);
            }}
            onBlur={() => onTyping(false)}
            placeholder="Message…"
            aria-label="Message"
            enterKeyHint="send"
            className="min-w-0 flex-1 bg-transparent py-2.5 text-base outline-none sm:text-sm"
          />
          <button
            disabled={!text.trim()}
            aria-label="Send"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FF0033] text-white transition hover:bg-[#E6002E] disabled:opacity-30"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M3 20.5v-6.8l9-1.7-9-1.7V3.5L22 12z" /></svg>
          </button>
        </div>
      </form>
    </div>
  );
}
