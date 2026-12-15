import { thumbUrl } from '../lib/youtube.js';
import UrlForm from './UrlForm.jsx';

export default function QueuePanel({ queue, onPlay, onRemove, onAdd, onPlayUrl, showForm }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showForm && (
        <div className="border-b border-white/10 p-5">
          <UrlForm onPlay={onPlayUrl} onQueue={onAdd} />
        </div>
      )}
      {queue.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 py-8 text-center">
          <span className="text-3xl">🎞️</span>
          <p className="text-sm font-medium tracking-tight text-[#F5F5F7]">Nothing up next</p>
          <p className="text-xs text-[#8E8E93]">Paste a link and hit “+ Queue”. Videos play in order when the current one ends.</p>
        </div>
      ) : (
        <ol className="scroll-thin flex-1 space-y-3 overflow-y-auto p-5">
          {queue.map((q, i) => (
            <li key={q.uid} className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-[#1F1F23] p-3">
              <span className="w-4 text-center text-[11px] text-[#8E8E93]">{i + 1}</span>
              <img src={thumbUrl(q.videoId)} alt="" loading="lazy" className="h-11 w-20 shrink-0 rounded-xl bg-black/40 object-cover" />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-[13px] leading-tight text-[#F5F5F7]">{q.title || `youtu.be/${q.videoId}`}</p>
                <p className="mt-0.5 text-[11px] text-[#8E8E93]">added by {q.addedBy}</p>
              </div>
              <div className="flex gap-1 opacity-70 transition group-hover:opacity-100">
                <button onClick={() => onPlay(q.uid)} aria-label="Play now" title="Play now" className="rounded-full p-2 text-[#F5F5F7] hover:bg-white/10">
                  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M8 5v14l11-7z" /></svg>
                </button>
                <button onClick={() => onRemove(q.uid)} aria-label="Remove" title="Remove" className="rounded-full p-2 text-[#F5F5F7] hover:bg-white/10">
                  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
