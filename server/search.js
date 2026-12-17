// In-app YouTube search.
//  - With YOUTUBE_API_KEY: uses the official YouTube Data API v3 (reliable; ~100 quota units/search).
//  - Without a key: falls back to reading YouTube's public results page. That works with no setup
//    but is unofficial and can break if YouTube changes its page, so a key is recommended.

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'" };
export const decodeEntities = (s = '') =>
  s
    .replace(/&(?:amp|lt|gt|quot|apos|#39);/g, (m) => ENTITIES[m])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

/** Extract video results from a YouTube results page (looks for videoRenderer objects). */
export function parseSearchHtml(html) {
  const m = String(html).match(/var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s);
  if (!m) throw new Error('Search results are unavailable right now.');
  let data;
  try {
    data = JSON.parse(m[1]);
  } catch {
    throw new Error('Search results are unavailable right now.');
  }
  const out = [];
  const seen = new Set();
  const walk = (n) => {
    if (!n || typeof n !== 'object' || out.length >= 20) return;
    if (Array.isArray(n)) return n.forEach(walk);
    const v = n.videoRenderer;
    if (v?.videoId && !seen.has(v.videoId)) {
      seen.add(v.videoId);
      const title = (v.title?.runs ?? []).map((r) => r.text).join('') || v.title?.simpleText || '';
      if (title) {
        out.push({
          videoId: v.videoId,
          title,
          channel: v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || '',
          duration: v.lengthText?.simpleText || null,
        });
      }
    }
    for (const k of Object.keys(n)) walk(n[k]);
  };
  walk(data);
  return out;
}

export async function searchVideos(q, { apiKey, fetchImpl = fetch, timeoutMs = 6000 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    if (apiKey) {
      const url =
        'https://www.googleapis.com/youtube/v3/search?' +
        new URLSearchParams({ part: 'snippet', type: 'video', maxResults: '12', safeSearch: 'moderate', q, key: apiKey });
      const res = await fetchImpl(url, { signal: ctl.signal });
      if (!res.ok) throw new Error(res.status === 403 ? 'YouTube API quota or key problem.' : 'YouTube search failed.');
      const j = await res.json();
      return (j.items ?? [])
        .filter((i) => i.id?.videoId)
        .map((i) => ({
          videoId: i.id.videoId,
          title: decodeEntities(i.snippet?.title),
          channel: decodeEntities(i.snippet?.channelTitle),
          duration: null,
        }));
    }
    const url =
      'https://www.youtube.com/results?' + new URLSearchParams({ search_query: q, sp: 'EgIQAQ==', hl: 'en', gl: 'US' });
    const res = await fetchImpl(url, {
      signal: ctl.signal,
      headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', cookie: 'CONSENT=YES+1' },
    });
    if (!res.ok) throw new Error('YouTube search failed.');
    return parseSearchHtml(await res.text());
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('Search timed out. Try again.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
