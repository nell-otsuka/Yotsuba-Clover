import { Cue, isPartial, spokenCues } from './cues.js';
import { SPEECH_HZ } from './speech.js';

/** Frame rates a subtitle may have been made for, and the ones videos are sped up or slowed to. */
const RATE_CHANGES: [from: number, to: number][] = [
  [25, 25],
  [23.976, 25],
  [25, 23.976],
  [24, 25],
  [25, 24],
  [23.976, 24],
  [24, 23.976],
];
const MAX_SHIFT_SEC = 300;
/** Differences below this are not visible. */
const IN_TIME_SEC = 0.4;
const NORMAL_LEVEL_SEC = 20;

// Measured on films and episodes: matching subtitles reach 0.18 and 8, others stay below 0.08 and 5
const FITS_MATCH = 0.12;
const FITS_PEAK = 6;
const WRONG_MATCH = 0.1;
const WRONG_PEAK = 5.5;
const MIN_CUES = 60;

/** Another speed has to match clearly better than the normal one, since short videos barely differ. */
const RATE_CHANGE_GAIN = 1.1;

const PARTS = 5;
const MIN_PART_CUES = 30;
const PART_SHIFT_SEC = 90;

export interface Timing {
  /** The subtitle was made for a video with this frame rate... */
  fromFps: number;
  /** ...and this video plays at this one. Equal when the speed is right. */
  toFps: number;
  shiftSec: number;
}

export type FitResult =
  { status: 'fits' | 'partial' | 'wrong' | 'unknown' } | { status: 'fixable'; timing: Timing };

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / len;
    const half = len >> 1;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let k = 0; k < half; k++) {
      cos[k] = Math.cos(angle * k);
      sin[k] = Math.sin(angle * k);
    }
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const x = re[b] * cos[k] - im[b] * sin[k];
        const y = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

/** Loudness compared with the seconds around it, so a loud scene does not count as speech. */
function relativeLevels(levels: Float32Array): Float64Array {
  const half = (NORMAL_LEVEL_SEC * SPEECH_HZ) / 2;
  const n = levels.length;
  const sums = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + levels[i];
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n, i + half + 1);
    out[i] = Math.min(1, Math.max(-1, levels[i] - (sums[b] - sums[a]) / (b - a)));
  }
  return out;
}

function cueMask(cues: Cue[], scale: number, shiftSec: number, length: number): Float64Array {
  const mask = new Float64Array(length);
  for (const cue of cues) {
    const a = Math.max(0, Math.round((cue.start * scale + shiftSec) * SPEECH_HZ));
    const b = Math.min(length, Math.round((cue.end * scale + shiftSec) * SPEECH_HZ));
    if (b > a) mask.fill(1, a, b);
  }
  return mask;
}

function center(values: Float64Array): { values: Float64Array; deviation: number } {
  let mean = 0;
  for (const v of values) mean += v;
  mean /= values.length || 1;
  let square = 0;
  const out = values.map((v) => {
    square += (v - mean) * (v - mean);
    return v - mean;
  });
  return { values: out, deviation: Math.sqrt(square) };
}

interface Match {
  shiftSec: number;
  match: number;
  /** How far the best shift stands out from all others. */
  peak: number;
  /** The match without any shift. */
  unshifted: number;
}

/** Tries every shift at once and returns how well speech and subtitle go together. */
function createMatcher(levels: Float64Array, maxShiftSec: number): (mask: Float64Array) => Match {
  const lags = maxShiftSec * SPEECH_HZ;
  let size = 1;
  while (size < levels.length + lags) size <<= 1;
  const audio = center(levels);
  const audioRe = new Float64Array(size);
  const audioIm = new Float64Array(size);
  audioRe.set(audio.values);
  fft(audioRe, audioIm);

  return (mask) => {
    const sub = center(mask);
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    re.set(sub.values);
    fft(re, im);
    for (let i = 0; i < size; i++) {
      const x = audioRe[i] * re[i] + audioIm[i] * im[i];
      im[i] = audioIm[i] * re[i] - audioRe[i] * im[i];
      re[i] = x;
    }
    fft(re, im, true);
    const norm = size * audio.deviation * sub.deviation || 1;
    const at = (lag: number) => re[(lag + size) % size] / norm;
    let best = -lags;
    let sum = 0;
    let squares = 0;
    for (let lag = -lags; lag <= lags; lag++) {
      const v = at(lag);
      sum += v;
      squares += v * v;
      if (v > at(best)) best = lag;
    }
    const n = 2 * lags + 1;
    const mean = sum / n;
    const deviation = Math.sqrt(Math.max(0, squares / n - mean * mean)) || 1;
    return {
      shiftSec: best / SPEECH_HZ,
      match: at(best),
      peak: (at(best) - mean) / deviation,
      unshifted: at(0),
    };
  };
}

/** True when a part of the film clearly fits at another time, as in a longer or shorter cut. */
function hasOtherCut(levels: Float64Array, cues: Cue[], scale: number, shiftSec: number): boolean {
  const size = Math.floor(levels.length / PARTS);
  const mask = cueMask(cues, scale, shiftSec, levels.length);
  for (let part = 0; part < PARTS; part++) {
    const from = part * size;
    const inPart = cues.filter((c) => {
      const at = (c.start * scale + shiftSec) * SPEECH_HZ;
      return at >= from && at < from + size;
    });
    if (inPart.length < MIN_PART_CUES) continue;
    const local = createMatcher(
      levels.slice(from, from + size),
      PART_SHIFT_SEC
    )(mask.slice(from, from + size));
    if (
      Math.abs(local.shiftSec) > 1 &&
      local.match >= FITS_MATCH &&
      local.peak >= FITS_PEAK - 1 &&
      local.unshifted < local.match / 2
    ) {
      return true;
    }
  }
  return false;
}

/** Compares when people speak in the video with when the subtitle shows text. */
export function fitSubtitle(rawLevels: Float32Array, allCues: Cue[]): FitResult {
  const cues = spokenCues(allCues);
  if (isPartial(cues, rawLevels.length / SPEECH_HZ)) return { status: 'partial' };
  if (cues.length < MIN_CUES) return { status: 'unknown' };

  const levels = relativeLevels(rawLevels);
  const matcher = createMatcher(levels, MAX_SHIFT_SEC);
  let best: { from: number; to: number; found: Match } | null = null;
  for (const [from, to] of RATE_CHANGES) {
    const found = matcher(cueMask(cues, from / to, 0, levels.length));
    if (!best || found.match > best.found.match * (best.from === best.to ? RATE_CHANGE_GAIN : 1)) {
      best = { from, to, found };
    }
  }
  const { from, to, found } = best!;
  const isSure = found.match >= FITS_MATCH && found.peak >= FITS_PEAK;
  const isWrong = found.match < WRONG_MATCH && found.peak < WRONG_PEAK;
  if (isWrong || hasOtherCut(levels, cues, from / to, found.shiftSec)) return { status: 'wrong' };
  if (!isSure) return { status: 'unknown' };
  if (from === to && Math.abs(found.shiftSec) <= IN_TIME_SEC) return { status: 'fits' };
  return { status: 'fixable', timing: { fromFps: from, toFps: to, shiftSec: found.shiftSec } };
}
