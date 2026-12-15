import { useState } from 'react';
import { parseYouTubeId } from '../lib/youtube.js';

/** Paste a YouTube link (watch, youtu.be, Shorts) → play now or add to the shared queue. */
export default function UrlForm({ onPlay, onQueue, large = false, hasVideo = true }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (kind) => {
    if (!parseYouTubeId(value)) {
      setError('Paste a valid YouTube link (youtube.com, youtu.be or Shorts).');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await (kind === 'queue' ? onQueue(value) : onPlay(value));
      setValue('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit('play');
        }}
        className={`flex items-center gap-2 ${large ? 'flex-col sm:flex-row' : ''}`}
      >
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError('');
          }}
          placeholder="Paste a YouTube link…"
          aria-label="YouTube link"
          className={`min-w-0 flex-1 rounded-full border border-white/10 bg-[#1F1F23] outline-none transition focus:border-white/30 ${
            large ? 'w-full px-4 py-3 text-sm' : 'px-3 py-2 text-[13px]'
          }`}
        />
        <div className={`flex gap-2 ${large ? 'w-full sm:w-auto' : ''}`}>
          <button
            disabled={busy || !value.trim()}
            className={`rounded-full bg-[#FF0033] font-semibold text-white transition hover:bg-[#E6002E] disabled:opacity-40 ${
              large ? 'flex-1 px-5 py-3 text-sm' : 'px-3.5 py-2 text-[13px]'
            }`}
          >
            Play now
          </button>
          {hasVideo && (
            <button
              type="button"
              disabled={busy || !value.trim()}
              onClick={() => submit('queue')}
              className={`rounded-full border border-white/10 bg-transparent font-semibold transition hover:bg-[#1F1F23] disabled:opacity-40 ${
                large ? 'flex-1 px-5 py-3 text-sm' : 'px-3.5 py-2 text-[13px]'
              }`}
            >
              + Queue
            </button>
          )}
        </div>
      </form>
      {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
    </div>
  );
}
