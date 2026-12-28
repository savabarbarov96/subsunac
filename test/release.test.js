const test = require('node:test');
const assert = require('node:assert/strict');
const { rankByRelease, retimeFrom } = require('../lib/release');
const { processSubtitleBuffer } = require('../lib/subtitle-content');
const { sanitizeTitle } = require('../lib/utils');

const results = [
  {id: '1', release: null},
  {id: '2', release: 'Show.S01E02.WEB-DL.1080p-OTHER'},
  {id: '3', release: 'Show.S01E02.720p.BluRay.X264-REWARD'}
];
const ids = list => list.map(item => item.id);

test('puts the matching release first', () => {
  assert.deepEqual(ids(rankByRelease(results, 'Show.S01E02.720p.BluRay.x264-REWARD.mkv')), ['3', '1', '2']);
});
test('keeps provider order without a filename', () => {
  assert.deepEqual(ids(rankByRelease(results)), ['1', '2', '3']);
});
test('strips accents from search titles', () => {
  assert.equal(sanitizeTitle('Amélie'), 'Amelie');
});

test('retimes only 25 fps subtitles on BluRay or web video', () => {
  assert.equal(retimeFrom('25.000', 'A.1080p.BluRay.x264-G.mkv'), 25);
  assert.equal(retimeFrom('23.976', 'A.1080p.BluRay.x264-G.mkv'), null);
  assert.equal(retimeFrom('25.000', 'A.HDTV.x264-G.mkv'), null);
  assert.equal(retimeFrom('25.000', undefined), null);
});
test('stretches timestamps to 23.976 fps', async () => {
  const srt = Buffer.from('1\n00:16:40,000 --> 00:16:42,000\nТекст\n');
  assert.match(await processSubtitleBuffer(srt, {retime: 25}), /00:17:22,708 --> 00:17:24,794/);
});
