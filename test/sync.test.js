const test = require('node:test');
const assert = require('node:assert/strict');
const { findAlignment } = require('../lib/sync');
const { retimeSrt } = require('../lib/subtitle-content');
const { chooseReference } = require('../lib/release');
const { createApp } = require('../lib/app');

function srt(seed, count = 300) {
  let state = seed, time = 30;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const stamp = s => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace('.', ',');
  return Array.from({length: count}, (_, i) => {
    time += 2 + random() * 9;
    return `${i + 1}\n${stamp(time)} --> ${stamp(time + 1.5)}\nLine\n`;
  }).join('\n');
}
const reference = srt(1);

test('recovers a constant offset', () => {
  const found = findAlignment(retimeSrt(reference, 1, 15), reference);
  assert.ok(Math.abs(found.offset + 15) < 0.3);
  assert.equal(found.scale, 1);
});
test('recovers a frame rate stretch with an offset', () => {
  const factor = 25 / (24000 / 1001);
  const found = findAlignment(retimeSrt(reference, 1 / factor, 3), reference);
  assert.ok(Math.abs(found.scale - factor) < 1e-9);
  assert.ok(found.score > 0.9);
});
test('rejects unrelated timings and short files', () => {
  assert.equal(findAlignment(srt(99), reference), null);
  assert.equal(findAlignment(srt(1, 20), reference), null);
});
test('needs evidence before choosing a reference', () => {
  const items = [{id: '1', lang: 'eng', name: 'a', release: 'Film.1080p.WEB-DL-AAA'}, {id: '2', lang: 'eng', name: 'b', release: 'Film.1080p.BluRay-BBB'}];
  assert.equal(chooseReference(items, {filename: 'Film.1080p.BluRay.x264-BBB.mkv'}).id, '2');
  assert.equal(chooseReference(items, {filename: 'film.mkv'}), null);
  assert.equal(chooseReference(items, {}), null);
});
test('lists an auto-sync entry and serves shifted timings', async t => {
  const files = {'7': retimeSrt(reference, 1, 15), '9': reference};
  const server = createApp({
    getIMDBInfo: async () => ({title: 'Film', year: 2025}),
    searchAllProviders: async () => [{provider: 'subsab', providerName: 'SubsSab', id: '7', title: 'Film'}],
    listReferences: async () => [{id: '9', lang: 'eng', name: 'r', release: 'Film.BluRay-BBB'}],
    downloadSubtitle: async (provider, id) => Buffer.from(files[id])
  }).listen(0);
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const {subtitles} = await (await fetch(`${base}/subtitles/movie/tt1/filename=Film.BluRay-BBB.mkv.json`)).json();
  assert.match(subtitles[0].label, /^\[auto-sync\]/);
  const first = text => text.match(/\d\d:\d\d:\d\d,\d{3}/)[0];
  const synced = await (await fetch(subtitles[0].url)).text();
  assert.equal(first(synced).slice(0, 8), first(reference).slice(0, 8));
});
