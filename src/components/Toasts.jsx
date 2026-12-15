export default function Toasts({ toasts }) {
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-4"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`animate-pop-in glass pointer-events-auto max-w-sm rounded-full px-5 py-3 text-sm ${
            t.kind === 'error' ? 'border-rose-400/30 text-rose-200' : 'text-[#F5F5F7]'
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
