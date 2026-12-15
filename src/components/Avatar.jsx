function hash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function avatarStyle(id) {
  const hue = hash(id) % 360;
  return { background: `linear-gradient(135deg, hsl(${hue} 32% 46%), hsl(${(hue + 40) % 360} 30% 34%))` };
}

export default function Avatar({ user, size = 28, dim = false, ring = false }) {
  const initial = (user?.name || '?').trim().charAt(0).toUpperCase();
  return (
    <span
      title={user?.name}
      style={{ ...avatarStyle(user?.id || user?.name || '?'), width: size, height: size, fontSize: size * 0.42 }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white transition-opacity ${
        dim ? 'opacity-40' : ''
      } ${ring ? 'ring-2 ring-white/30 ring-offset-2 ring-offset-[#09090B]' : ''}`}
    >
      {initial}
    </span>
  );
}
