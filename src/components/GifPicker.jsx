import { useEffect, useState } from 'react';

/** GIF search via the server's Giphy proxy (the API key never reaches the browser). */
export default function GifPicker({ onPick, onClose }) {
  const [q, setQ] = useState('');
  const [state, setState] = useState({ status: 'loading', results: [], error: '' });

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const ctl = new AbortController();
    setState((s) => ({ ...s, status: 'loading' }));
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/gifs?q=${encodeURIComponent(q.trim())}`, { signal: ctl.signal });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not load GIFs.');
        setState({ status: 'done', results: data.results ?? [], error: '' });
      } catch (err) {
        if (err.name !== 'AbortError') setState({ status: 'error', results: [], error: err.message });
      }
    }, q ? 350 : 0);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q]);

  return (
    <div className="glass animate-pop-in absolute inset-x-5 bottom-[calc(100%-0.5rem)] z-20 rounded-2xl p-3" role="dialog" aria-label="GIF picker">
      <input
        autoFocus
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search GIFs…"
        aria-label="Search GIFs"
        className="mb-3 w-full rounded-full border border-white/10 bg-field px-4 py-2 text-base outline-none focus:border-white/30 sm:text-sm"
      />
      <div className="scroll-thin max-h-56 overflow-y-auto">
        {state.status === 'loading' && <p className="py-6 text-center text-xs text-[#8E8E93]">Loading…</p>}
        {state.status === 'error' && <p role="alert" className="px-2 py-4 text-center text-xs text-[#8E8E93]">{state.error}</p>}
        {state.status === 'done' && state.results.length === 0 && <p className="py-6 text-center text-xs text-[#8E8E93]">No GIFs found.</p>}
        {state.status === 'done' && (
          <div className="grid grid-cols-3 gap-1.5">
            {state.results.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => onPick(g.url)}
                title={g.title}
                className="aspect-square overflow-hidden rounded-xl bg-field transition hover:opacity-80"
              >
                <img src={g.preview} alt={g.title || 'GIF'} loading="lazy" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="mt-2 text-right text-[10px] text-[#8E8E93]">Powered by GIPHY</p>
    </div>
  );
}
