const express = require('express');
const { addonBuilder, getRouter } = require('stremio-addon-sdk');
const landingTemplate = require('stremio-addon-sdk/src/landingTemplate');
const { AsyncLocalStorage } = require('node:async_hooks');
const { getIMDBInfo } = require('./imdb');
const { searchAllProviders, getProvider } = require('./providers');
const opensubtitles = require('./providers/opensubtitles');
const { findAlignment } = require('./sync');
const { rankByRelease, retimeFrom, chooseReference } = require('./release');
const { parseStremioId } = require('./utils');
const { getBaseUrl } = require('./base-url');
const { downloadSubtitle } = require('./subtitle-download');
const { processSubtitleBuffer, retimeSrt } = require('./subtitle-content');
const { SubtitleError } = require('./subtitle-error');
const { version } = require('../package.json');

function createApp(dependencies = {}) {
  const deps = {getIMDBInfo, searchAllProviders, downloadSubtitle, listReferences: opensubtitles.list, ...dependencies};

  async function findReference(parsed, extra = {}) {
    if (!extra.filename && !extra.videoHash) return null;
    try {
      const items = await deps.listReferences(parsed.imdbId, parsed.season ?? null, parsed.episode ?? null, extra);
      return chooseReference(items, extra);
    } catch (error) {
      console.error('[Sync] Reference lookup failed:', error.message);
      return null;
    }
  }
  const context = new AsyncLocalStorage();
  const manifest = {
    id: 'org.stremio.subsunacs', version, name: 'Bulgarian Subtitles',
    description: 'Bulgarian subtitles from SubsSab and OpenSubtitles, with auto-sync',
    logo: 'https://flagcdn.com/w320/bg.png', background: 'https://flagcdn.com/w1280/bg.png',
    resources: [{name: 'subtitles', types: ['movie', 'series'], idPrefixes: ['tt']}],
    types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [],
    behaviorHints: {configurable: false, configurationRequired: false}
  };
  // Any failure leaves the subtitle as it was.
  async function autoSync(text, referenceId, options) {
    try {
      const reference = await processSubtitleBuffer(await deps.downloadSubtitle('opensubtitles', referenceId), options);
      const found = findAlignment(text, reference);
      console.log('[Sync]', found ? `scale ${found.scale.toFixed(3)} offset ${found.offset.toFixed(1)}s score ${found.score.toFixed(2)}` : 'no confident alignment');
      return found ? retimeSrt(text, found.scale, found.offset) : text;
    } catch (error) {
      console.error('[Sync] Failed:', error.message);
      return text;
    }
  }
  const builder = new addonBuilder(manifest);
  builder.defineSubtitlesHandler(async args => {
    try {
      const parsed = parseStremioId(args.id);
      const info = await deps.getIMDBInfo(parsed.imdbId, parsed.type);
      // Which of filename, videoHash and videoSize the player sent (names only).
      console.log('[Addon] Player extras:', Object.keys(args.extra || {}).join(',') || 'none');
      const [found, reference] = await Promise.all([
        deps.searchAllProviders(info.title, info.year, parsed.season ?? null, parsed.episode ?? null, parsed.imdbId),
        findReference(parsed, args.extra)
      ]);
      const results = rankByRelease(found, args.extra?.filename);
      const baseUrl = context.getStore().baseUrl;
      const synced = [];
      const listed = results.flatMap((result, index) => {
        const episode = parsed.type === 'series' ? `?season=${parsed.season}&episode=${parsed.episode}` : '';
        let label = `[${result.providerName}] ${result.title}`;
        if (result.fps) label += ` [${result.fps}fps]`;
        if (result.uploader) label += ` - ${result.uploader}`;
        if (result.release) label += ` | ${result.release}`;
        const url = `${baseUrl}/subtitle/${result.provider}/${result.id}.srt${episode}`;
        const original = {id: `${result.provider}-${result.id}-${index}`, url, lang: 'bul', title: label, label};
        if (reference) {
          if (synced.length < 5) {
            const auto = `[auto-sync] ${label}`;
            synced.push({id: `${original.id}-sync`, url: `${url}${episode ? '&' : '?'}sync=${reference.id}`, lang: 'bul', title: auto, label: auto});
          }
          return [original];
        }
        if (!retimeFrom(result.fps, args.extra?.filename)) return [original];
        // Offer the retimed copy first and keep the original in case the guess is wrong.
        const retimed = `[retimed 25→23.976] ${label}`;
        return [{id: `${original.id}-retimed`, url: `${url}${episode ? '&' : '?'}retime=25`, lang: 'bul', title: retimed, label: retimed}, original];
      });
      return {subtitles: [...synced, ...listed]};
    } catch (error) {
      console.error('[Addon] Subtitle search failed:', error.message);
      return {subtitles: []};
    }
  });
  const app = express();
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Headers', '*');
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    context.run({baseUrl: getBaseUrl(req)}, next);
  });
  app.get('/health', (req, res) => res.json({status: 'ok', timestamp: new Date().toISOString(), version, providers: ['subsab', 'opensubtitles']}));
  app.get('/subtitle/:provider/:id.srt', async (req, res) => {
    const {provider, id} = req.params;
    try {
      if (!getProvider(provider) || !/^\d+$/.test(id)) throw new SubtitleError(400, 'Invalid subtitle request');
      const options = {};
      if (req.query.season !== undefined || req.query.episode !== undefined) {
        if (!/^\d+$/.test(req.query.season) || !/^[1-9]\d*$/.test(req.query.episode)) throw new SubtitleError(400, 'Invalid episode parameters');
        options.season = Number(req.query.season);
        options.episode = Number(req.query.episode);
        if (!Number.isSafeInteger(options.season) || !Number.isSafeInteger(options.episode)) throw new SubtitleError(400, 'Invalid episode parameters');
      }
      if (req.query.retime !== undefined) {
        if (req.query.retime !== '25') throw new SubtitleError(400, 'Invalid retime parameter');
        options.retime = 25;
      }
      const {sync} = req.query;
      if (sync !== undefined && !/^\d+$/.test(sync)) throw new SubtitleError(400, 'Invalid sync parameter');
      const buffer = await deps.downloadSubtitle(provider, id);
      let text = await processSubtitleBuffer(buffer, options);
      if (sync) text = await autoSync(text, sync, options);
      res.set('Content-Type', 'application/x-subrip; charset=utf-8');
      res.send(text);
    } catch (error) {
      console.error(`[Proxy] ${provider}/${id}:`, error.message, error.cause?.code || '', error.cause?.message || '');
      res.status(error instanceof SubtitleError ? error.status : 502).type('text/plain').send(error instanceof SubtitleError ? error.message : 'Subtitle download failed');
    }
  });
  app.get('/', (req, res) => res.type('html').send(landingTemplate(manifest)));
  app.use(getRouter(builder.getInterface()));
  return app;
}
module.exports = { createApp };
