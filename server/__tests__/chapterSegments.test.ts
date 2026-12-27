import { describe, expect, it } from 'vitest';
import {
  extractSegmentsFromChapters,
  extractSegmentsFromMediaSegments,
  pickSkipSegments,
} from '../services/chapterSegments.js';

const T = 10_000_000;

describe('chapterSegments', () => {
  it('picks OP (not cold-open Intro) and ED from anime MKV chapters', () => {
    const chapters = [
      { Name: 'Intro', StartPositionTicks: 0 },
      { Name: 'OP', StartPositionTicks: 178 * T },
      { Name: 'Episode', StartPositionTicks: 268 * T },
      { Name: 'ED', StartPositionTicks: 1436 * T },
      { Name: 'Preview', StartPositionTicks: 1526 * T },
    ];

    const result = extractSegmentsFromChapters(chapters, 1542);
    expect(result.intro).toEqual({ startSec: 178, endSec: 268 });
    expect(result.outro).toEqual({ startSec: 1436, endSec: 1526 });
  });

  it('falls back to Intro chapter when no explicit OP chapter exists', () => {
    const chapters = [
      { Name: 'Intro', StartPositionTicks: 15 * T },
      { Name: 'Part A', StartPositionTicks: 105 * T },
      { Name: 'Credits', StartPositionTicks: 1320 * T },
    ];

    const result = extractSegmentsFromChapters(chapters, 1410);
    expect(result.intro).toEqual({ startSec: 15, endSec: 105 });
    expect(result.outro).toEqual({ startSec: 1320, endSec: 1410 });
  });

  it('extracts Recap, Intro, and Outro from Jellyfin MediaSegments', () => {
    const segs = extractSegmentsFromMediaSegments([
      { Type: 'Recap', StartTicks: 0, EndTicks: 45 * T },
      { Type: 'Intro', StartTicks: 50 * T, EndTicks: 140 * T },
      { Type: 'Outro', StartTicks: 1436 * T, EndTicks: 1526 * T },
    ]);
    expect(segs.recap).toEqual({ startSec: 0, endSec: 45 });
    expect(segs.intro).toEqual({ startSec: 50, endSec: 140 });
    expect(segs.outro).toEqual({ startSec: 1436, endSec: 1526 });
  });

  it('extracts recap chapters and ignores invalid recap positions or lengths', () => {
    const chapters = [
      { Name: 'Previously on the Show', StartPositionTicks: 0 },
      { Name: 'OP', StartPositionTicks: 60 * T },
      { Name: 'Part A', StartPositionTicks: 150 * T },
      { Name: 'ED', StartPositionTicks: 1320 * T },
    ];
    const result = extractSegmentsFromChapters(chapters, 1410);
    expect(result.recap).toEqual({ startSec: 0, endSec: 60 });
    expect(result.intro).toEqual({ startSec: 60, endSec: 150 });
    expect(result.outro).toEqual({ startSec: 1320, endSec: 1410 });

    const lateRecap = [
      { Name: 'Recap', StartPositionTicks: 700 * T },
      { Name: 'Part B', StartPositionTicks: 760 * T },
    ];
    expect(extractSegmentsFromChapters(lateRecap, 1400).recap).toBeNull();
    expect(
      extractSegmentsFromMediaSegments([{ Type: 'Recap', StartTicks: 0, EndTicks: 400 * T }], 1400)
        .recap
    ).toBeNull();
    expect(
      extractSegmentsFromMediaSegments([{ Type: 'Recap', StartTicks: 0, EndTicks: 5 * T }], 1400)
        .recap
    ).toBeNull();
  });
});

// Madoka Magica episode 1 as it is on disk and in Jellyfin: the Chapter Segments plugin turns both
// the "Intro" prologue chapter and the "OP" chapter into Intro segments.
const madokaChapters = [
  { Name: 'Intro', StartPositionTicks: 0 },
  { Name: 'OP', StartPositionTicks: 178 * T },
  { Name: 'Episode', StartPositionTicks: 268 * T },
  { Name: 'ED', StartPositionTicks: 1436 * T },
  { Name: 'Preview', StartPositionTicks: 1526 * T },
];
const madokaSegments = [
  { Type: 'Intro', StartTicks: 0, EndTicks: 178 * T },
  { Type: 'Intro', StartTicks: 178 * T, EndTicks: 268 * T },
  { Type: 'Intro', StartTicks: 178 * T, EndTicks: 268 * T },
  { Type: 'Outro', StartTicks: 1436 * T, EndTicks: 1526 * T },
];

describe('pickSkipSegments', () => {
  it('skips the real opening of Madoka, not its prologue', () => {
    expect(pickSkipSegments(madokaChapters, madokaSegments, 1542)).toEqual({
      recap: null,
      intro: { startSec: 178, endSec: 268 },
      outro: { startSec: 1436, endSec: 1526 },
    });
  });

  it('picks the song-length opening from segments alone', () => {
    expect(extractSegmentsFromMediaSegments(madokaSegments, 1542).intro).toEqual({
      startSec: 178,
      endSec: 268,
    });
  });

  it('uses segments when the chapters have no OP or ED names', () => {
    const chapters = [
      { Name: 'Chapter 1', StartPositionTicks: 0 },
      { Name: 'Chapter 2', StartPositionTicks: 600 * T },
    ];
    expect(
      pickSkipSegments(chapters, [{ Type: 'Intro', StartTicks: 30 * T, EndTicks: 120 * T }], 1400)
    ).toEqual({ recap: null, intro: { startSec: 30, endSec: 120 }, outro: null });
  });

  it('prefers MediaSegments recap over chapter recap and falls back to chapters', () => {
    const chapters = [
      { Name: 'Story so far', StartPositionTicks: 0 },
      { Name: 'Main', StartPositionTicks: 50 * T },
    ];
    expect(
      pickSkipSegments(chapters, [{ Type: 'Recap', StartTicks: 10 * T, EndTicks: 55 * T }], 1400)
    ).toEqual({ recap: { startSec: 10, endSec: 55 }, intro: null, outro: null });
    expect(pickSkipSegments(chapters, [], 1400)).toEqual({
      recap: { startSec: 0, endSec: 50 },
      intro: null,
      outro: null,
    });
  });

  it('ignores an ending segment in the first half of the episode', () => {
    expect(
      extractSegmentsFromMediaSegments(
        [{ Type: 'Outro', StartTicks: 100 * T, EndTicks: 190 * T }],
        1400
      ).outro
    ).toBeNull();
  });

  it('does not treat narrative chapters like Opening Scene or Ending Scene as explicit skips', () => {
    const chapters = [
      { Name: 'Opening Scene', StartPositionTicks: 0 },
      { Name: 'Act 1', StartPositionTicks: 90 * T },
      { Name: 'Ending Scene', StartPositionTicks: 1300 * T },
      { Name: 'Epilogue', StartPositionTicks: 1390 * T },
    ];
    expect(extractSegmentsFromChapters(chapters, 1440)).toEqual({
      recap: null,
      intro: null,
      outro: null,
      explicitIntro: false,
      explicitOutro: false,
    });
    expect(
      pickSkipSegments(
        chapters,
        [
          { Type: 'Intro', StartTicks: 120 * T, EndTicks: 210 * T },
          { Type: 'Outro', StartTicks: 1320 * T, EndTicks: 1410 * T },
        ],
        1440
      )
    ).toEqual({
      recap: null,
      intro: { startSec: 120, endSec: 210 },
      outro: { startSec: 1320, endSec: 1410 },
    });
  });

  it('prefers MediaSegments over loose Intro/Credits chapter matches', () => {
    const chapters = [
      { Name: 'Intro', StartPositionTicks: 0 },
      { Name: 'Part A', StartPositionTicks: 90 * T },
      { Name: 'Credits', StartPositionTicks: 1300 * T },
    ];
    expect(
      pickSkipSegments(
        chapters,
        [
          { Type: 'Intro', StartTicks: 110 * T, EndTicks: 200 * T },
          { Type: 'Outro', StartTicks: 1330 * T, EndTicks: 1420 * T },
        ],
        1440
      )
    ).toEqual({
      recap: null,
      intro: { startSec: 110, endSec: 200 },
      outro: { startSec: 1330, endSec: 1420 },
    });
  });

  it('matches explicit Opening Theme and Ending Credits labels', () => {
    const chapters = [
      { Name: 'Opening Theme', StartPositionTicks: 60 * T },
      { Name: 'Main', StartPositionTicks: 150 * T },
      { Name: 'Ending Credits', StartPositionTicks: 1320 * T },
    ];
    expect(extractSegmentsFromChapters(chapters, 1410)).toEqual({
      recap: null,
      intro: { startSec: 60, endSec: 150 },
      outro: { startSec: 1320, endSec: 1410 },
      explicitIntro: true,
      explicitOutro: true,
    });
  });

  it('accepts short intros and long movie end credits', () => {
    const movieChapters = [
      { Name: 'Opening Theme', StartPositionTicks: 0 },
      { Name: 'Act 1', StartPositionTicks: 14 * T },
      { Name: 'End Credits', StartPositionTicks: 6600 * T },
    ];
    expect(extractSegmentsFromChapters(movieChapters, 7200)).toEqual({
      recap: null,
      intro: { startSec: 0, endSec: 14 },
      outro: { startSec: 6600, endSec: 7200 },
      explicitIntro: true,
      explicitOutro: false,
    });
  });
});
