import { useState } from 'react';

/** Renders an emoji as an Apple-style image so it looks the same on every device (falls back to the system glyph). */
export default function Emoji({ e, className = '' }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className={className}>{e}</span>;
  const code = [...e].map((c) => c.codePointAt(0).toString(16)).join('-');
  return (
    <img
      src={`/emoji/${code}.png`}
      alt={e}
      draggable="false"
      onError={() => setFailed(true)}
      className={`inline-block h-[1em] w-[1em] select-none align-[-0.15em] ${className}`}
    />
  );
}
