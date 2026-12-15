import { parseYouTubeId } from '../../shared/youtube.js';

export { parseYouTubeId };

export const thumbUrl = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** Best-effort title lookup; resolves to null on any failure or after 2.5s. */
export async function fetchTitle(url) {
  const id = parseYouTubeId(url);
  if (!id) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 2500);
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`,
      { signal: ctl.signal },
    );
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.title === 'string' ? data.title : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let apiPromise = null;
/** Load the YouTube IFrame API once. */
export function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => {
      apiPromise = null;
      reject(new Error('Could not load the YouTube player. Check your connection or ad-blocker.'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

export const ERROR_MESSAGES = {
  2: 'That video link looks invalid.',
  5: 'The player hit an error loading this video.',
  100: 'This video was removed or is private.',
  101: 'The owner of this video has disabled embedding.',
  150: 'The owner of this video has disabled embedding.',
};
