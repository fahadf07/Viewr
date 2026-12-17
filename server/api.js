import express from 'express';
import { fetchVideoMeta } from './meta.js';
import { searchVideos } from './search.js';

/**
 * Small JSON API used by the client:
 *   GET /api/config          which optional features are configured
 *   GET /api/search?q=       YouTube search (see search.js)
 *   GET /api/meta?id=        title + channel for a video id (for chat link cards)
 *   GET /api/gifs?q=         Giphy search/trending proxy (needs GIPHY_API_KEY; keeps the key off the client)
 */
export function createApi({ fetchImpl = fetch, env = process.env } = {}) {
  const router = express.Router();
  const hits = new Map(); // ip -> [timestamps]

  const limited = (req, max) => {
    const now = Date.now();
    const list = (hits.get(req.ip) ?? []).filter((t) => now - t < 60_000);
    list.push(now);
    hits.set(req.ip, list);
    if (hits.size > 5000) hits.clear();
    return list.length > max;
  };

  const searchCache = new Map();
  const gifCache = new Map();
  const remember = (map, key, value, max = 200) => {
    if (map.size >= max) map.delete(map.keys().next().value);
    map.set(key, { value, at: Date.now() });
  };
  const recall = (map, key, ttl) => {
    const e = map.get(key);
    return e && Date.now() - e.at < ttl ? e.value : null;
  };

  router.get('/config', (_req, res) => {
    res.json({ gifs: !!env.GIPHY_API_KEY, officialSearch: !!env.YOUTUBE_API_KEY });
  });

  router.get('/search', async (req, res) => {
    const q = String(req.query.q ?? '').trim().slice(0, 100);
    if (q.length < 2) return res.json({ results: [] });
    if (limited(req, 30)) return res.status(429).json({ error: 'Too many searches. Slow down a little.' });
    const key = q.toLowerCase();
    const cached = recall(searchCache, key, 5 * 60_000);
    if (cached) return res.json({ results: cached });
    try {
      const results = await searchVideos(q, { apiKey: env.YOUTUBE_API_KEY, fetchImpl });
      remember(searchCache, key, results);
      res.json({ results });
    } catch (err) {
      res.status(502).json({
        error:
          (err.message || 'Search failed.') +
          (env.YOUTUBE_API_KEY ? '' : ' You can also paste a link, or set YOUTUBE_API_KEY on the server for reliable search.'),
      });
    }
  });

  router.get('/meta', async (req, res) => {
    if (limited(req, 120)) return res.status(429).json({ error: 'Too many requests.' });
    const meta = await fetchVideoMeta(String(req.query.id ?? ''), fetchImpl);
    res.json({ meta });
  });

  router.get('/gifs', async (req, res) => {
    const apiKey = env.GIPHY_API_KEY;
    if (!apiKey) {
      return res.status(501).json({ error: 'GIFs need a Giphy API key. Set GIPHY_API_KEY on the server.' });
    }
    if (limited(req, 30)) return res.status(429).json({ error: 'Too many requests.' });
    const q = String(req.query.q ?? '').trim().slice(0, 60);
    const key = q.toLowerCase();
    const cached = recall(gifCache, key, 5 * 60_000);
    if (cached) return res.json({ results: cached });
    try {
      const base = q ? 'https://api.giphy.com/v1/gifs/search' : 'https://api.giphy.com/v1/gifs/trending';
      const params = new URLSearchParams({ api_key: apiKey, limit: '18', rating: 'pg-13' });
      if (q) params.set('q', q);
      const r = await fetchImpl(`${base}?${params}`);
      if (!r.ok) throw new Error('Giphy request failed.');
      const j = await r.json();
      const results = (j.data ?? [])
        .map((g) => ({
          id: g.id,
          url: g.images?.fixed_height?.url,
          preview: g.images?.fixed_width_small?.url || g.images?.fixed_height?.url,
          title: g.title || '',
        }))
        .filter((g) => g.url && g.preview);
      remember(gifCache, key, results);
      res.json({ results });
    } catch (err) {
      res.status(502).json({ error: err.message || 'GIF search failed.' });
    }
  });

  return router;
}
