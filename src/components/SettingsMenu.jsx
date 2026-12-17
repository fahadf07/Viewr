import { useEffect, useRef, useState } from 'react';
import { THEMES } from '../lib/theme.js';

export default function SettingsMenu({ theme, onTheme, soundOn, onSound, onShortcuts, onLeave, buttonClass }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const away = (e) => !rootRef.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Settings"
        aria-expanded={open}
        title="Theme, sound and shortcuts"
        className={`${buttonClass} w-8 !px-0`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="8" cy="17" r="2" />
        </svg>
      </button>

      {open && (
        <div className="animate-pop-in absolute right-0 top-11 z-40 w-64 rounded-2xl border border-white/10 bg-panel/95 p-4 shadow-2xl backdrop-blur-2xl" role="menu">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#8E8E93]">Theme</p>
          <div className="mb-4 grid grid-cols-2 gap-2">
            {THEMES.map((t) => (
              <button
                key={t.id}
                role="menuitemradio"
                aria-checked={theme === t.id}
                onClick={() => onTheme(t.id)}
                className={`flex items-center gap-2 rounded-full border px-3 py-2 text-left text-xs transition hover:bg-field ${
                  theme === t.id ? 'border-white/40 text-[#F5F5F7]' : 'border-white/10 text-[#8E8E93]'
                }`}
              >
                <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: t.swatch }} />
                <span className="truncate">{t.name}</span>
              </button>
            ))}
          </div>

          <button
            role="menuitemcheckbox"
            aria-checked={soundOn}
            onClick={() => onSound(!soundOn)}
            className="mb-1 flex w-full items-center justify-between rounded-full px-3 py-2 text-sm text-[#F5F5F7] transition hover:bg-field"
          >
            Sound effects
            <span
              className={`flex h-5 w-9 items-center rounded-full p-0.5 transition ${soundOn ? 'bg-accent' : 'bg-field border border-white/10'}`}
            >
              <span className={`h-4 w-4 rounded-full bg-white transition-transform ${soundOn ? 'translate-x-4' : ''}`} />
            </span>
          </button>
          <button
            onClick={() => {
              setOpen(false);
              onShortcuts();
            }}
            className="flex w-full items-center justify-between rounded-full px-3 py-2 text-sm text-[#F5F5F7] transition hover:bg-field"
          >
            Keyboard shortcuts
            <kbd className="rounded-md border border-white/10 bg-field px-1.5 font-mono text-xs text-[#8E8E93]">?</kbd>
          </button>
          {onLeave && (
            <button
              onClick={onLeave}
              className="mt-1 flex w-full items-center rounded-full border-t border-white/10 px-3 pb-2 pt-3 text-sm text-[#8E8E93] transition hover:text-[#F5F5F7] sm:hidden"
            >
              Leave room
            </button>
          )}
        </div>
      )}
    </div>
  );
}
