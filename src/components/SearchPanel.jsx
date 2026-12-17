import { useEffect, useRef, useState } from 'react';
import { thumbUrl } from '../lib/youtube.js';

/** In-app YouTube search: results can be played for both people or queued. */
export default function SearchPanel({ onPlay, onQueue, onNotify, active }) {
  const [q, setQ] = useState('');
  const [state, setState] = useState({ status: 'idle', results: [], error: '' });
  const inputRef = useRef(null);

  useEffect(() => {
    if (active) inputRef.current?.focus({ preventScroll: true });
  }, [active]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setState({ status: 'idle', results: [], error: '' });
      return;
    }
    const ctl = new AbortController();
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctl.signal });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Search failed.');
        setState({ status: 'done', results: data.results ?? [], error: '' });
      } catch (err) {
        if (err.name !== 'AbortError') setState({ status: 'error', results: [], error: err.message });
      }
    }, 400); // debounce typing
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q]);

  const act = async (fn, v, okText) => {
    try {
      await fn(`https://youtu.be/${v.videoId}`);
      if (okText) onNotify?.(okText);
    } catch (e) {
      onNotify?.(e.message, 'error');
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-white/10 p-5">
        <input
          ref={inputRef}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search YouTube…"
          aria-label="Search YouTube"
          className="w-full rounded-full border border-white/10 bg-field px-4 py-2.5 text-base outline-none transition focus:border-white/30 sm:text-sm"
        />
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-5" aria-live="polite">
        {state.status === 'idle' && (
          <p className="px-4 py-8 text-center text-sm text-[#8E8E93]">Search for a video, then play it for both of you or add it to “Up next”.</p>
        )}
        {state.status === 'loading' && (
          <ul className="space-y-3" aria-label="Loading results">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="h-[76px] animate-pulse rounded-2xl bg-field" />
            ))}
          </ul>
        )}
        {state.status === 'error' && (
          <p role="alert" className="rounded-2xl border border-white/10 bg-field px-4 py-3 text-sm text-rose-300">{state.error}</p>
        )}
        {state.status === 'done' && state.results.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-[#8E8E93]">No videos found for “{q.trim()}”.</p>
        )}
        {state.status === 'done' && (
          <ul className="space-y-3">
            {state.results.map((v) => (
              <li key={v.videoId} className="rounded-2xl border border-white/10 bg-field p-3">
                <div className="flex gap-3">
                  <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-xl bg-black/40">
                    <img src={thumbUrl(v.videoId)} alt="" loading="lazy" className="h-full w-full object-cover" />
                    {v.duration && (
                      <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 text-[10px] text-[#F5F5F7]">{v.duration}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[13px] leading-tight text-[#F5F5F7]">{v.title}</p>
                    <p className="mt-1 truncate text-[11px] text-[#8E8E93]">{v.channel}</p>
                  </div>
                </div>
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => act(onPlay, v)}
                    className="flex-1 rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-hover"
                  >
                    Play now
                  </button>
                  <button
                    onClick={() => act(onQueue, v, 'Added to Up next')}
                    className="flex-1 rounded-full border border-white/10 px-3 py-1.5 text-xs font-semibold text-[#F5F5F7] transition hover:bg-panel"
                  >
                    + Queue
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
