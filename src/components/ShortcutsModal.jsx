import { useEffect, useRef } from 'react';

const ROWS = [
  ['Space', 'Play / pause (synced)'],
  ['J', 'Back 10 seconds (synced)'],
  ['L', 'Forward 10 seconds (synced)'],
  ['M', 'Mute the video, just for you'],
  ['V', 'Mute / unmute your microphone'],
  ['C', 'Show or hide chat'],
  ['F', 'Fullscreen'],
  ['S', 'Sync now'],
  ['/', 'Search YouTube'],
  ['?', 'This overlay'],
];

export default function ShortcutsModal({ onClose }) {
  const closeRef = useRef(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="glass animate-pop-in w-full max-w-sm rounded-2xl p-6"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight text-[#F5F5F7]">Keyboard shortcuts</h2>
          <button
            ref={closeRef}
            onClick={onClose}
            aria-label="Close shortcuts"
            className="rounded-full p-2 text-[#8E8E93] transition hover:bg-field hover:text-[#F5F5F7]"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <ul className="space-y-1">
          {ROWS.map(([k, label]) => (
            <li key={k} className="flex items-center justify-between gap-4 rounded-full px-1 py-1.5 text-sm">
              <span className="text-[#F5F5F7]">{label}</span>
              <kbd className="min-w-8 rounded-lg border border-white/10 bg-field px-2.5 py-1 text-center font-mono text-xs text-[#F5F5F7]">
                {k}
              </kbd>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-[#8E8E93]">Shortcuts are off while you type in a text box.</p>
      </div>
    </div>
  );
}
