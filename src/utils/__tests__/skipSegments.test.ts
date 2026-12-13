import { describe, expect, it } from 'vitest';
import { segmentAt, segmentToSkip } from '../skipSegments';

const madoka = { intro: { startSec: 178, endSec: 268 }, outro: { startSec: 1436, endSec: 1526 } };

describe('skipSegments', () => {
  it('plays the prologue and skips the opening', () => {
    expect(segmentToSkip(true, madoka, 60, new Set())).toBeNull();
    expect(segmentToSkip(true, madoka, 178.2, new Set())).toBe('intro');
  });

  it('skips the ending too', () => {
    expect(segmentToSkip(true, madoka, 1437, new Set())).toBe('outro');
  });

  it('skips every time playback is inside, also after seeking back or resuming', () => {
    expect(segmentToSkip(true, madoka, 200, new Set())).toBe('intro');
    expect(segmentToSkip(true, madoka, 179, new Set())).toBe('intro');
  });

  it('leaves only the unskipped part to play', () => {
    const unskipped = new Set(['intro'] as const);
    expect(segmentToSkip(true, madoka, 200, unskipped)).toBeNull();
    expect(segmentToSkip(true, madoka, 1440, unskipped)).toBe('outro');
  });

  it('never skips when turned off', () => {
    expect(segmentToSkip(false, madoka, 200, new Set())).toBeNull();
  });

  it('does not count the landing point after a skip as inside', () => {
    expect(segmentAt(madoka, 267.5)).toBeNull();
    expect(segmentAt(madoka, 269)).toBeNull();
  });
});
