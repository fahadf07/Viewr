// Unit tests for server-side logic (no network: every fetch is faked).
// Run: node --test test/unit.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { parseYouTubeId } from '../shared/youtube.js';
import { parseSearchHtml, decodeEntities, searchVideos } from '../server/search.js';
import { fetchVideoMeta, clearMetaCache } from '../server/meta.js';
import { createApi } from '../server/api.js';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

test('parseYouTubeId handles every supported link shape', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&t=42s`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube.com/live/${id}`,
    `youtu.be/${id}`,
    id,
  ]) assert.equal(parseYouTubeId(url), id, url);
  for (const bad of ['', null, 'https://example.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com/watch?v=short', 'not a url']) {
    assert.equal(parseYouTubeId(bad), null, String(bad));
  }
});

test('decodeEntities', () => {
  assert.equal(decodeEntities('Tom &amp; Jerry &#39;99 &quot;hi&quot; &lt;3'), `Tom & Jerry '99 "hi" <3`);
  assert.equal(decodeEntities(undefined), '');
});

const PAGE = (data) => `<html><script>var ytInitialData = ${JSON.stringify(data)};</script></html>`;
const renderer = (id, title, channel, dur) => ({
  videoRenderer: {
    videoId: id,
    title: { runs: [{ text: title }] },
    ownerText: { runs: [{ text: channel }] },
    lengthText: dur ? { simpleText: dur } : undefined,
  },
});

test('parseSearchHtml extracts videos from nested results and de-duplicates', () => {
  const html = PAGE({
    contents: { sections: [{ items: [renderer('aaaaaaaaaaa', 'First', 'Chan A', '3:21'), { adRenderer: {} }, renderer('bbbbbbbbbbb', 'Second', 'Chan B', null)] }, { items: [renderer('aaaaaaaaaaa', 'Dup', 'x', '1:00')] }] },
  });
  const out = parseSearchHtml(html);
  assert.deepEqual(out, [
    { videoId: 'aaaaaaaaaaa', title: 'First', channel: 'Chan A', duration: '3:21' },
    { videoId: 'bbbbbbbbbbb', title: 'Second', channel: 'Chan B', duration: null },
  ]);
});

test('parseSearchHtml fails clearly on unexpected pages', () => {
  assert.throws(() => parseSearchHtml('<html>consent wall</html>'), /unavailable/);
  assert.throws(() => parseSearchHtml('<script>var ytInitialData = {oops};</script>'), /unavailable/);
});

test('searchVideos: official API path decodes titles and sends the key', async () => {
  let seen;
  const fetchImpl = async (url) => {
    seen = String(url);
    return json({ items: [{ id: { videoId: 'aaaaaaaaaaa' }, snippet: { title: 'Rock &amp; Roll', channelTitle: 'A &#39;B&#39;' } }, { id: {}, snippet: {} }] });
  };
  const out = await searchVideos('rock', { apiKey: 'K', fetchImpl });
  assert.deepEqual(out, [{ videoId: 'aaaaaaaaaaa', title: 'Rock & Roll', channel: "A 'B'", duration: null }]);
  assert.match(seen, /googleapis\.com\/youtube\/v3\/search/);
  assert.match(seen, /key=K/);
});

test('searchVideos: quota problems and timeouts become readable errors', async () => {
  await assert.rejects(searchVideos('x', { apiKey: 'K', fetchImpl: async () => json({}, 403) }), /quota/i);
  const hang = (_u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  await assert.rejects(searchVideos('x', { fetchImpl: hang, timeoutMs: 30 }), /timed out/i);
});

test('fetchVideoMeta: parses oEmbed, caches, and fails soft', async () => {
  clearMetaCache();
  let calls = 0;
  const ok = async () => (calls++, json({ title: '  Hello   World ', author_name: 'Someone' }));
  assert.deepEqual(await fetchVideoMeta('aaaaaaaaaaa', ok), { title: 'Hello World', channel: 'Someone' });
  await fetchVideoMeta('aaaaaaaaaaa', ok);
  assert.equal(calls, 1, 'second lookup is served from cache');

  assert.equal(await fetchVideoMeta('bbbbbbbbbbb', async () => json({}, 404)), null);
  assert.equal(await fetchVideoMeta('ccccccccccc', async () => { throw new Error('offline'); }), null);
  assert.equal(await fetchVideoMeta('not-an-id', ok), null, 'invalid ids never hit the network');
  const hang = (_u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('abort'))));
  const t0 = Date.now();
  assert.equal(await fetchVideoMeta('ddddddddddd', hang, 40), null);
  assert.ok(Date.now() - t0 < 1000, 'timeout is honoured');
});

async function withApi(opts, fn) {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api', createApi(opts));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    await fn(base);
  } finally {
    server.close();
  }
}
const get = async (url) => {
  const r = await fetch(url);
  return { status: r.status, body: await r.json() };
};

test('API: config, search, meta, gifs', async () => {
  clearMetaCache();
  const fetchImpl = async (url) => {
    url = String(url);
    if (url.includes('youtube.com/results')) return { ok: true, text: async () => PAGE({ x: renderer('aaaaaaaaaaa', 'Found it', 'Chan', '1:23') }) };
    if (url.includes('oembed')) return json({ title: 'Meta Title', author_name: 'Meta Chan' });
    if (url.includes('giphy.com')) {
      return json({ data: [{ id: 'g1', title: 'cat', images: { fixed_height: { url: 'https://media.giphy.com/media/g1/200.gif' }, fixed_width_small: { url: 'https://media.giphy.com/media/g1/100w.gif' } } }, { id: 'broken', images: {} }] });
    }
    throw new Error('unexpected ' + url);
  };

  await withApi({ fetchImpl, env: {} }, async (base) => {
    assert.deepEqual((await get(`${base}/config`)).body, { gifs: false, officialSearch: false });
    assert.deepEqual((await get(`${base}/search?q=a`)).body, { results: [] }, 'too-short queries return nothing');
    const s = await get(`${base}/search?q=lofi%20beats`);
    assert.equal(s.status, 200);
    assert.equal(s.body.results[0].title, 'Found it');
    const m = await get(`${base}/meta?id=aaaaaaaaaaa`);
    assert.deepEqual(m.body.meta, { title: 'Meta Title', channel: 'Meta Chan' });
    assert.equal((await get(`${base}/meta?id=bad`)).body.meta, null);
    const g = await get(`${base}/gifs?q=cat`);
    assert.equal(g.status, 501);
    assert.match(g.body.error, /GIPHY_API_KEY/);
  });

  await withApi({ fetchImpl, env: { GIPHY_API_KEY: 'G', YOUTUBE_API_KEY: 'Y' } }, async (base) => {
    assert.deepEqual((await get(`${base}/config`)).body, { gifs: true, officialSearch: true });
    const g = await get(`${base}/gifs?q=cat`);
    assert.equal(g.status, 200);
    assert.deepEqual(g.body.results, [{ id: 'g1', url: 'https://media.giphy.com/media/g1/200.gif', preview: 'https://media.giphy.com/media/g1/100w.gif', title: 'cat' }]);
  });
});

test('API: search failures are reported as 502 with a helpful hint; rate limiting kicks in', async () => {
  const failing = async () => { throw new Error('offline'); };
  await withApi({ fetchImpl: failing, env: {} }, async (base) => {
    const r = await get(`${base}/search?q=hello`);
    assert.equal(r.status, 502);
    assert.match(r.body.error, /YOUTUBE_API_KEY/);
    let last;
    for (let i = 0; i < 32; i++) last = await get(`${base}/search?q=query${i}`);
    assert.equal(last.status, 429);
  });
});
