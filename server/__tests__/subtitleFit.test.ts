import { describe, expect, it } from 'vitest';
import { addForeignLines, Cue, parseCues } from '../services/subtitles/cues.js';
import { readSpeechLevels, SPEECH_HZ } from '../services/subtitles/speech.js';
import { fitSubtitle } from '../services/subtitles/subtitleFit.js';

const FILM_SEC = 3600;

function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function dialogue(seed: number, lengthSec = FILM_SEC): Cue[] {
  const next = random(seed);
  const cues: Cue[] = [];
  for (let t = 20; t < lengthSec - 20;) {
    const end = t + 1 + next() * 3;
    cues.push({ start: t, end, text: 'Someone speaks' });
    t = end + 0.3 + next() * next() * 20;
  }
  return cues;
}

/** Voices over a changing background that has nothing to do with them. */
function speech(cues: Cue[], seed = 9): Float32Array {
  const next = random(seed);
  const levels = Float32Array.from({ length: FILM_SEC * SPEECH_HZ }, () => 2 + next() * 1.2);
  for (const c of cues) {
    for (let i = Math.floor(c.start * SPEECH_HZ); i < c.end * SPEECH_HZ; i++) levels[i] += 0.4;
  }
  return levels;
}

const move = (cues: Cue[], scale: number, shift: number) =>
  cues.map((c) => ({ ...c, start: c.start * scale + shift, end: c.end * scale + shift }));

describe('fitSubtitle', () => {
  const spoken = dialogue(1);
  const levels = speech(spoken);

  it('accepts a subtitle that is in time', () => {
    expect(fitSubtitle(levels, spoken).status).toBe('fits');
  });

  it('finds how late a subtitle is', () => {
    const result = fitSubtitle(levels, move(spoken, 1, 42));
    if (result.status !== 'fixable') throw new Error(result.status);
    expect(result.timing).toMatchObject({ fromFps: 25, toFps: 25 });
    expect(result.timing.shiftSec).toBeCloseTo(-42, 0);
  });

  it('finds a subtitle made for the film at its normal speed', () => {
    const result = fitSubtitle(levels, move(spoken, 25 / 23.976, 12));
    if (result.status !== 'fixable') throw new Error(result.status);
    expect(result.timing).toMatchObject({ fromFps: 23.976, toFps: 25 });
    expect(result.timing.shiftSec).toBeCloseTo((-12 * 23.976) / 25, 0);
  });

  it('refuses the subtitle of another film', () => {
    expect(fitSubtitle(levels, dialogue(77)).status).toBe('wrong');
  });

  it('refuses a subtitle for a cut with an extra scene', () => {
    const longer = spoken.map((c) => (c.start > FILM_SEC / 2 ? move([c], 1, 40)[0] : c));
    expect(fitSubtitle(levels, longer).status).toBe('wrong');
  });

  it('does not judge a subtitle with only a few lines', () => {
    expect(fitSubtitle(levels, spoken.slice(0, 20)).status).toBe('partial');
  });
});

describe('readSpeechLevels', () => {
  it('reads loud and quiet parts across uneven chunks', async () => {
    const samples = Buffer.alloc(8000 * 2);
    for (let i = 0; i < 4000; i++) samples.writeInt16LE(i % 4 < 2 ? 8000 : -8000, i * 2);
    const wav = Buffer.concat([Buffer.from('RIFF....WAVEfmt data....'), samples]);
    async function* chunks() {
      for (let i = 0; i < wav.length; i += 777) yield wav.subarray(i, i + 777);
    }
    const levels = await readSpeechLevels(chunks());
    expect(levels).toHaveLength(10);
    expect(levels[2]).toBeGreaterThan(3);
    expect(levels[8]).toBeLessThan(0.1);
  });
});

describe('addForeignLines', () => {
  const full = [
    'WEBVTT',
    '00:01.000 --> 00:03.000\nGood morning.',
    '00:10.000 --> 00:13.000\n[speaking a made-up language]',
  ].join('\n\n');

  it('adds a translation where the full subtitle only names the language', () => {
    const merged = addForeignLines(
      full,
      'WEBVTT\n\n00:01.200 --> 00:02.800\nMorning.\n\n00:10.500 --> 00:12.500\nThe tide is early.\n'
    );
    expect(parseCues(merged).map((c) => c.text)).toEqual([
      'Good morning.',
      '[speaking a made-up language]',
      'The tide is early.',
    ]);
    expect(parseCues(merged)[2]).toMatchObject({ start: 10.5, end: 12.5 });
  });
});
