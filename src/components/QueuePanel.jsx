import { useState } from 'react';
import { thumbUrl } from '../lib/youtube.js';
import UrlForm from './UrlForm.jsx';

const Icon = ({ children }) => (
  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

export default function QueuePanel({ queue, nowPlaying, onPlay, onRemove, onMove, onAdd, onPlayUrl, showForm }) {
  const [dragUid, setDragUid] = useState(null);
  const [overIdx, setOverIdx] = useState(null);

  const endDrag = () => {
    setDragUid(null);
    setOverIdx(null);
  };
  const drop = (e, toIndex) => {
    e.preventDefault();
    const from = queue.findIndex((q) => q.uid === dragUid);
    if (from >= 0 && from !== toIndex) onMove(dragUid, toIndex);
    endDrag();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showForm && (
        <div className="border-b border-white/10 p-5">
          <UrlForm onPlay={onPlayUrl} onQueue={onAdd} />
        </div>
      )}

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-5">
        {nowPlaying?.videoId && (
          <section aria-label="Now playing" className="mb-5">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#8E8E93]">Now playing</p>
            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-field p-3">
              <img src={thumbUrl(nowPlaying.videoId)} alt="" className="h-11 w-20 shrink-0 rounded-xl bg-black/40 object-cover" />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-[13px] leading-tight text-[#F5F5F7]">{nowPlaying.title || 'Loading title…'}</p>
                {nowPlaying.channel && <p className="mt-0.5 truncate text-[11px] text-[#8E8E93]">{nowPlaying.channel}</p>}
              </div>
            </div>
          </section>
        )}

        <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#8E8E93]">Up next</p>
        {queue.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-8 text-center">
            <span className="text-3xl">🎞️</span>
            <p className="text-sm font-medium tracking-tight text-[#F5F5F7]">Nothing up next</p>
            <p className="text-xs text-[#8E8E93]">Search or paste a link and hit “+ Queue”. Videos play in order when the current one ends.</p>
          </div>
        ) : (
          <ol className="space-y-3" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOverIdx(null)}>
            {queue.map((q, i) => (
              <li
                key={q.uid}
                draggable
                onDragStart={(e) => {
                  setDragUid(q.uid);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', q.uid);
                }}
                onDragOver={(e) => {
                  if (!dragUid) return;
                  e.preventDefault();
                  setOverIdx(i);
                }}
                onDrop={(e) => drop(e, i)}
                onDragEnd={endDrag}
                data-uid={q.uid}
                className={`group flex items-center gap-3 rounded-2xl border bg-field p-3 transition ${
                  dragUid === q.uid ? 'opacity-40' : ''
                } ${dragUid && overIdx === i && dragUid !== q.uid ? 'border-white/60' : 'border-white/10'}`}
              >
                <span className="cursor-grab text-[#8E8E93] active:cursor-grabbing" title="Drag to reorder" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                    <circle cx="9" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" />
                    <circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" />
                    <circle cx="9" cy="18" r="1.5" /><circle cx="15" cy="18" r="1.5" />
                  </svg>
                </span>
                <img src={thumbUrl(q.videoId)} alt="" loading="lazy" draggable={false} className="h-11 w-20 shrink-0 rounded-xl bg-black/40 object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-[13px] leading-tight text-[#F5F5F7]">{q.title || `youtu.be/${q.videoId}`}</p>
                  <p className="mt-0.5 truncate text-[11px] text-[#8E8E93]">
                    {q.channel ? `${q.channel} · ` : ''}added by {q.addedBy}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5 text-[#F5F5F7] opacity-70 transition group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                  <button onClick={() => onMove(q.uid, i - 1)} disabled={i === 0} aria-label="Move up" title="Move up" className="rounded-full p-1.5 hover:bg-panel disabled:opacity-25">
                    <Icon><path d="M6 15l6-6 6 6" /></Icon>
                  </button>
                  <button onClick={() => onMove(q.uid, i + 1)} disabled={i === queue.length - 1} aria-label="Move down" title="Move down" className="rounded-full p-1.5 hover:bg-panel disabled:opacity-25">
                    <Icon><path d="M6 9l6 6 6-6" /></Icon>
                  </button>
                  <button onClick={() => onPlay(q.uid)} aria-label="Play now" title="Play now" className="rounded-full p-1.5 hover:bg-panel">
                    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M8 5v14l11-7z" /></svg>
                  </button>
                  <button onClick={() => onRemove(q.uid)} aria-label="Remove" title="Remove" className="rounded-full p-1.5 hover:bg-panel">
                    <Icon><path d="M6 6l12 12M18 6L6 18" /></Icon>
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
