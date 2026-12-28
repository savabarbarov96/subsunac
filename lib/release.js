// Rank subtitles by how closely their release notes match the video being played.
const SOURCES = [
  ['bluray', /blu-?ray|b[dr]-?rip/i],
  ['web', /web-?(dl|rip)|\bweb\b/i],
  ['hdtv', /hdtv/i],
  ['dvd', /dvd-?(rip|scr)?/i]
];
const source = text => SOURCES.find(([, pattern]) => pattern.test(text))?.[0];
const resolution = text => text.match(/\b(480|720|1080|2160)p\b/i)?.[1];
// The release group is the suffix after the last dash: "...x264-REWARD.mkv".
const group = filename => filename.replace(/\.(mkv|mp4|avi|m4v|ts)$/i, '').match(/-([a-z0-9]{2,})(?:\[[^\]]*\])?$/i)?.[1];

function score(release, filename) {
  if (!release) return 0;
  let points = 0;
  const name = group(filename);
  if (name && new RegExp(`(^|[^a-z0-9])${name}([^a-z0-9]|$)`, 'i').test(release)) points += 4;
  if (source(filename) && source(filename) === source(release)) points += 2;
  if (resolution(filename) && resolution(filename) === resolution(release)) points += 1;
  return points;
}

// Stable sort: without a filename, or on ties, provider order is preserved.
function rankByRelease(results, filename) {
  if (!filename) return results;
  return [...results].sort((a, b) => score(b.release, filename) - score(a.release, filename));
}
// Pick the English subtitle timed for this video. Without real evidence, return null.
function chooseReference(items, {filename = '', videoHash} = {}) {
  const english = items.filter(item => item.lang === 'eng' && !/forced/i.test(item.name));
  const exact = videoHash && english.find(item => item.hashMatch);
  if (exact) return exact;
  if (!filename) return null;
  const best = english.map(item => ({item, points: score(item.release, filename)})).sort((a, b) => b.points - a.points)[0];
  // At least the source (BluRay, WEB, ...) or release group must match.
  return best && best.points >= 2 ? best.item : null;
}
module.exports = { rankByRelease, chooseReference };

// BluRay and web releases are almost always 23.976 fps. A 25 fps subtitle drifts on them.
// Returns the subtitle's frame rate when it needs retiming, otherwise null.
function retimeFrom(subtitleFps, filename) {
  const film = filename && ['bluray', 'web'].includes(source(filename));
  return film && Number(subtitleFps) === 25 ? 25 : null;
}
module.exports.retimeFrom = retimeFrom;
