import { useState } from 'react';

const initialCode = () => new URLSearchParams(window.location.search).get('room')?.toUpperCase() ?? '';
const savedName = () => {
  try {
    return localStorage.getItem('wt:name') ?? '';
  } catch {
    return '';
  }
};

export default function Lobby({ onCreate, onJoin }) {
  const [name, setName] = useState(savedName);
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const invited = !!initialCode();

  const run = async (kind, fn) => {
    const n = name.trim();
    if (!n) return setError('Pick a nickname first.');
    try {
      localStorage.setItem('wt:name', n);
    } catch { /* ignore */ }
    setError('');
    setBusy(kind);
    try {
      await fn(n);
    } catch (e) {
      setError(e.message);
      setBusy(null);
    }
  };

  const create = (e) => {
    e?.preventDefault();
    run('create', (n) => onCreate(n));
  };
  const join = (e) => {
    e?.preventDefault();
    if (code.trim().length < 4) return setError('Enter the room code you were sent.');
    run('join', (n) => onJoin(code.trim(), n));
  };

  const primary =
    'w-full rounded-full bg-[#FF0033] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#E6002E] active:scale-[0.99] disabled:opacity-60';
  const secondary =
    'w-full rounded-full border border-white/10 bg-transparent px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#1F1F23] active:scale-[0.99] disabled:opacity-60';

  return (
    <main className="flex h-full items-center justify-center overflow-y-auto p-4">
      <div className="animate-pop-in w-full max-w-md rounded-2xl border border-white/10 bg-[#141416] p-6 sm:p-8">
        <div className="mb-8">
          <span className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-[#1F1F23]">
            <svg viewBox="0 0 24 24" className="h-6 w-6 fill-white"><path d="M8 5v14l11-7z" /></svg>
          </span>
          <h1 className="text-3xl font-bold tracking-tight text-[#F5F5F7]">
            Viewr
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#8E8E93]">
            Press play at the same moment, from anywhere. Synced YouTube, chat, reactions and voice for two.
          </p>
          <div className="mt-4 flex flex-wrap gap-1.5 text-[11px] text-[#8E8E93]">
            {['Perfect sync', 'Live chat', 'Voice', 'Shared queue'].map((t) => (
              <span key={t} className="rounded-full border border-white/10 bg-[#1F1F23] px-2.5 py-1">{t}</span>
            ))}
          </div>
        </div>

        <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-[#8E8E93]" htmlFor="nick">
          Your nickname
        </label>
        <input
          id="nick"
          value={name}
          maxLength={24}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Sam"
          className="mb-5 w-full rounded-full border border-white/10 bg-[#1F1F23] px-4 py-3 text-base outline-none sm:text-sm transition focus:border-white/30"
        />

        {invited ? (
          <>
            <form onSubmit={join} className="space-y-3">
              <p className="rounded-2xl border border-white/10 bg-[#1F1F23] px-5 py-4 text-sm text-[#F5F5F7]">
                You've been invited to room <span className="font-mono font-semibold tracking-widest">{code}</span>
              </p>
              <button className={primary} disabled={!!busy}>{busy === 'join' ? 'Joining…' : 'Join room'}</button>
            </form>
            <div className="my-5 text-center text-xs text-[#8E8E93]">or</div>
            <button onClick={create} className={secondary} disabled={!!busy}>
              {busy === 'create' ? 'Creating…' : 'Create my own room'}
            </button>
          </>
        ) : (
          <>
            <button onClick={create} className={primary} disabled={!!busy}>
              {busy === 'create' ? 'Creating…' : 'Create a private room'}
            </button>
            <div className="my-5 flex items-center gap-3 text-xs text-[#8E8E93]">
              <span className="h-px flex-1 bg-white/10" /> or join with a code <span className="h-px flex-1 bg-white/10" />
            </div>
            <form onSubmit={join} className="flex gap-2">
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                maxLength={8}
                placeholder="ROOM CODE"
                aria-label="Room code"
                className="min-w-0 flex-1 rounded-full border border-white/10 bg-[#1F1F23] px-4 py-3 font-mono text-sm tracking-[0.25em] outline-none transition focus:border-white/30"
              />
              <button className="rounded-full border border-white/10 bg-transparent px-5 text-sm font-semibold transition hover:bg-[#1F1F23] disabled:opacity-60" disabled={!!busy}>
                {busy === 'join' ? '…' : 'Join'}
              </button>
            </form>
          </>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-2xl border border-white/10 bg-[#1F1F23] px-5 py-3 text-sm text-rose-300">{error}</p>
        )}
      </div>
    </main>
  );
}
