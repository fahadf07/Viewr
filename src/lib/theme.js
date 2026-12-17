// Curated dark palettes. Colors live in CSS variables (see index.css), so switching is instant.
export const THEMES = [
  { id: 'crimson', name: 'Crimson', swatch: '#FF0033' },
  { id: 'indigo', name: 'Obsidian Indigo', swatch: '#6366F1' },
  { id: 'rose', name: 'Midnight Rose', swatch: '#F43F8E' },
  { id: 'emerald', name: 'Emerald Cinema', swatch: '#10B981' },
];

const KEY = 'viewr:theme';

export function getTheme() {
  try {
    const t = localStorage.getItem(KEY);
    return THEMES.some((x) => x.id === t) ? t : 'crimson';
  } catch {
    return 'crimson';
  }
}

export function applyTheme(id) {
  document.documentElement.dataset.theme = id;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim() || '#09090B');
}

export function setTheme(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch { /* private mode */ }
  applyTheme(id);
}
