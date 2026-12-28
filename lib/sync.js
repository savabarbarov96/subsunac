// Align one subtitle to another using only cue start times, so languages may differ.
const TIME = /^(\d{2}):(\d{2}):(\d{2}),(\d{3})\s*-->/gm;
const FILM = 24000 / 1001;
const SCALES = [1, 25 / FILM, FILM / 25];
const TOLERANCE = 0.4;
const MAX_OFFSET = 120;
const BIN = 0.1;

const starts = text => [...text.matchAll(TIME)].map(([, h, m, s, ms]) => h * 3600 + m * 60 + Number(s) + ms / 1000).sort((a, b) => a - b);

function lowerBound(values, target) {
  let low = 0, high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (values[middle] < target) low = middle + 1; else high = middle;
  }
  return low;
}
// Share of target cues that land on a reference cue.
function hitRate(target, reference, scale, offset) {
  let hits = 0;
  for (const time of target) {
    const moved = time * scale + offset;
    const next = reference[lowerBound(reference, moved - TOLERANCE)];
    if (next !== undefined && next <= moved + TOLERANCE) hits++;
  }
  return hits / target.length;
}
// Histogram of pairwise differences: true offsets show up as peaks.
function candidateOffsets(target, reference, scale) {
  const bins = new Map();
  for (const time of target) {
    const moved = time * scale;
    for (let i = lowerBound(reference, moved - MAX_OFFSET); i < reference.length && reference[i] <= moved + MAX_OFFSET; i++) {
      const bin = Math.round((reference[i] - moved) / BIN);
      bins.set(bin, (bins.get(bin) || 0) + 1);
    }
  }
  return [...bins].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([bin]) => bin * BIN);
}

/** Returns {scale, offset, score} or null when no alignment is clearly right. */
function findAlignment(targetText, referenceText) {
  const target = starts(targetText);
  const reference = starts(referenceText);
  // Short files (for example forced subtitles) cannot be aligned reliably.
  if (target.length < 50 || reference.length < 50) return null;
  const found = SCALES.flatMap(scale => candidateOffsets(target, reference, scale)
    .map(offset => ({scale, offset, score: hitRate(target, reference, scale, offset)})))
    // On near ties prefer the smallest change.
    .sort((a, b) => b.score - a.score || Math.abs(a.offset) - Math.abs(b.offset));
  const best = found[0];
  if (!best || best.score < 0.5) return null;
  const rival = found.find(item => item.scale !== best.scale || Math.abs(item.offset - best.offset) > 2);
  if (rival && best.score - rival.score < 0.15) return null;
  return best;
}
module.exports = { findAlignment };
