// Video title / channel lookup via YouTube's public oEmbed endpoint (no API key needed).
// Done server-side so it works without CORS issues and is cached for both people.
const cache = new Map(); // id -> { meta, at }
const OK_TTL = 24 * 60 * 60 * 1000;
const FAIL_TTL = 60 * 1000;
const MAX_ENTRIES = 1000;

export function clearMetaCache() {
  cache.clear();
}

/** @returns {Promise<{title: string, channel: string} | null>} */
export async function fetchVideoMeta(id, fetchImpl = fetch, timeoutMs = 2500) {
  if (!/^[\w-]{11}$/.test(id)) return null;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < (hit.meta ? OK_TTL : FAIL_TTL)) return hit.meta;

  let meta = null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`;
    const res = await fetchImpl(url, { signal: ctl.signal });
    if (res.ok) {
      const j = await res.json();
      if (typeof j.title === 'string') {
        meta = {
          title: j.title.replace(/\s+/g, ' ').trim().slice(0, 150),
          channel: typeof j.author_name === 'string' ? j.author_name.slice(0, 80) : '',
        };
      }
    }
  } catch {
    meta = null;
  } finally {
    clearTimeout(timer);
  }
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(id, { meta, at: Date.now() });
  return meta;
}
