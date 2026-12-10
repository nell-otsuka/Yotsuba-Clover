import { describe, expect, it } from 'vitest';
import {
  extractSegmentsFromChapters,
  extractSegmentsFromMediaSegments,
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

  it('extracts both Intro and Outro from Jellyfin MediaSegments', () => {
    const segs = extractSegmentsFromMediaSegments([
      { Type: 'Intro', StartTicks: 50 * T, EndTicks: 140 * T },
      { Type: 'Outro', StartTicks: 1436 * T, EndTicks: 1526 * T },
    ]);
    expect(segs.intro).toEqual({ startSec: 50, endSec: 140 });
    expect(segs.outro).toEqual({ startSec: 1436, endSec: 1526 });
  });
});
