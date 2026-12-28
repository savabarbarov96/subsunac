/**
 * OpenSubtitles through the public Stremio v3 addon (no API key).
 * Used for extra Bulgarian subtitles and for timing references.
 */
const axios = require('axios');
const { Cache } = require('../utils');

const PROVIDER = 'opensubtitles';
const PROVIDER_NAME = 'OpenSubtitles';
const BASE_URL = 'https://opensubtitles-v3.strem.io';
const FILE_URL = 'https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file/';
const cache = new Cache(60 * 60 * 1000);

// Only numeric file IDs are accepted, so download URLs are always built by us.
const fileId = url => (typeof url === 'string' && url.startsWith(FILE_URL) && url.slice(FILE_URL.length).match(/^\d+$/)?.[0]) || null;

async function list(imdbId, season = null, episode = null, extra = {}) {
  if (!imdbId) return [];
  const path = season != null && episode != null ? `series/${imdbId}:${season}:${episode}` : `movie/${imdbId}`;
  const query = ['filename', 'videoHash', 'videoSize'].filter(key => extra[key])
    .map(key => `${key}=${encodeURIComponent(extra[key])}`).join('&');
  const url = `${BASE_URL}/subtitles/${path}${query ? `/${query}` : ''}.json`;
  if (cache.has(url)) return cache.get(url);
  const {data} = await axios.get(url, {timeout: 10000});
  const items = (data?.subtitles || []).map(item => ({
    id: fileId(item.url),
    lang: item.lang,
    hashMatch: item.m === 'h',
    release: [item.movieReleaseName, item.releaseFormat, item.releaseGroup && `-${item.releaseGroup}`].filter(Boolean).join(' '),
    name: item.subtitleFileName || item.movieReleaseName || '',
    fps: item.fpsMilli ? String(item.fpsMilli / 1000) : null
  })).filter(item => item.id);
  cache.set(url, items);
  return items;
}

async function search(title, year, season, episode, imdbId) {
  const items = await list(imdbId, season, episode);
  return items.filter(item => item.lang === 'bul').slice(0, 10).map(item => ({
    provider: PROVIDER, providerName: PROVIDER_NAME, id: item.id,
    title: item.name.replace(/\.(srt|sub)$/i, '') || title,
    fps: item.fps, uploader: null, release: item.release || null
  }));
}

const getDownloadUrl = id => `${FILE_URL}${id}`;

module.exports = { list, search, getDownloadUrl, PROVIDER, PROVIDER_NAME, BASE_URL };
