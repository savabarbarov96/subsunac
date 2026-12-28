const test = require('node:test');
const assert = require('node:assert/strict');

const LIVE_URL = process.env.LIVE_URL || 'https://subsunac.vercel.app';
const { liveFetch } = require('./fixtures/live-fetch');
const SKIP_LIVE = process.env.RUN_LIVE_TESTS !== '1' || process.env.SKIP_LIVE_TESTS === '1';

test('live deployment returns manifest', { skip: SKIP_LIVE ? 'SKIP_LIVE_TESTS=1' : false }, async () => {
  const response = await liveFetch(`${LIVE_URL}/manifest.json`);
  assert.equal(response.status, 200);

  const manifest = await response.json();
  assert.equal(manifest.id, 'org.stremio.subsunacs');
  assert.equal(manifest.version, '2.1.0');
  assert.ok(Array.isArray(manifest.resources));
});

test('live deployment returns subtitles with stable base URL', { skip: SKIP_LIVE ? 'SKIP_LIVE_TESTS=1' : false }, async () => {
  const response = await liveFetch(`${LIVE_URL}/subtitles/movie/tt0133093.json`);
  assert.equal(response.status, 200);

  const payload = await response.json();
  assert.ok(Array.isArray(payload.subtitles));
  assert.ok(payload.subtitles.length > 0);

  const first = payload.subtitles[0];
  assert.equal(typeof first.url, 'string');

  const url = new URL(first.url);
  assert.equal(url.origin, new URL(LIVE_URL).origin);
  assert.match(url.pathname, /^\/subtitle\/(subsunacs|subsab|opensubtitles)\/\d+\.srt$/);
});

test('live deployment returns subtitles with provider prefixes', { skip: SKIP_LIVE ? 'SKIP_LIVE_TESTS=1' : false }, async () => {
  const response = await liveFetch(`${LIVE_URL}/subtitles/movie/tt0133093.json`);
  assert.equal(response.status, 200);

  const payload = await response.json();
  assert.ok(Array.isArray(payload.subtitles));
  assert.ok(payload.subtitles.length > 0);

  // Check that subtitle titles have provider prefixes
  // Note: yavka is disabled due to Cloudflare protection
  const hasProviderPrefix = payload.subtitles.some(sub =>
    sub.title && (
      sub.title.startsWith('[OpenSubtitles]') ||
      sub.title.startsWith('[SubsSab]')
    )
  );
  assert.ok(hasProviderPrefix, 'At least one subtitle should have a provider prefix');
});

test('live deployment rejects invalid provider', { skip: SKIP_LIVE ? 'SKIP_LIVE_TESTS=1' : false }, async () => {
  const response = await liveFetch(`${LIVE_URL}/subtitle/invalidprovider/12345.srt`);
  assert.equal(response.status, 400);
});

test('live deployment rejects invalid subtitle ID', { skip: SKIP_LIVE ? 'SKIP_LIVE_TESTS=1' : false }, async () => {
  const response = await liveFetch(`${LIVE_URL}/subtitle/subsunacs/invalid.srt`);
  assert.equal(response.status, 400);
});

test('live health check returns providers list', { skip: SKIP_LIVE ? 'SKIP_LIVE_TESTS=1' : false }, async () => {
  const response = await liveFetch(`${LIVE_URL}/health`);
  assert.equal(response.status, 200);

  const data = await response.json();
  assert.equal(data.status, 'ok');
  assert.ok(Array.isArray(data.providers));
  assert.ok(data.providers.includes('subsab'));
  // Note: yavka is disabled due to Cloudflare protection
  assert.ok(data.providers.includes('subsab'));
});

test('live installation page displays v2.1.0', {skip: SKIP_LIVE}, async () => {
  const response = await liveFetch(`${LIVE_URL}/`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /v2\.1\.0/);
});
