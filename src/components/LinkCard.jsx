import { useEffect, useState } from 'react';
import { thumbUrl } from '../lib/youtube.js';

// One lookup per video id for the whole session.
const metaCache = new Map();
function loadMeta(id) {
  if (!metaCache.has(id)) {
    metaCache.set(
      id,
      fetch(`/api/meta?id=${encodeURIComponent(id)}`)
        .then((r) => (r.ok ? r.json() : { meta: null }))
        .then((d) => d.meta ?? null)
        .catch(() => null),
    );
  }
  return metaCache.get(id);
}

/** Rich preview for a YouTube link shared in chat, with one-tap Play / Queue. */
export default function LinkCard({ id, onPlay, onQueue, onNotify }) {
  const [meta, setMeta] = useState(undefined); // undefined = loading, null = unavailable

  useEffect(() => {
    let alive = true;
    loadMeta(id).then((m) => alive && setMeta(m));
    return () => {
      alive = false;
    };
  }, [id]);

  const run = async (fn, okText) => {
    try {
      await fn(`https://youtu.be/${id}`);
      if (okText) onNotify?.(okText);
    } catch (e) {
      onNotify?.(e.message, 'error');
    }
  };

  return (
    <div className="mt-1.5 w-full max-w-[17rem] overflow-hidden rounded-2xl border border-white/10 bg-panel">
      <a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer nofollow" className="block">
        <img src={thumbUrl(id)} alt="" loading="lazy" className="aspect-video w-full bg-black/40 object-cover" />
      </a>
      <div className="p-3">
        <p className="line-clamp-2 text-[13px] leading-tight text-[#F5F5F7]">
          {meta === undefined ? 'Loading…' : meta?.title || 'YouTube video'}
        </p>
        {meta?.channel && <p className="mt-0.5 truncate text-[11px] text-[#8E8E93]">{meta.channel}</p>}
        <div className="mt-2.5 flex gap-2">
          <button onClick={() => run(onPlay)} className="flex-1 rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-hover">
            Play now
          </button>
          <button onClick={() => run(onQueue, 'Added to Up next')} className="flex-1 rounded-full border border-white/10 px-3 py-1.5 text-xs font-semibold text-[#F5F5F7] transition hover:bg-field">
            + Queue
          </button>
        </div>
      </div>
    </div>
  );
}
