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

  it('skips after resuming inside the opening', () => {
    expect(segmentToSkip(true, madoka, 200, new Set())).toBe('intro');
  });

  it('skips each one only once, and never when turned off', () => {
    expect(segmentToSkip(true, madoka, 200, new Set(['intro']))).toBeNull();
    expect(segmentToSkip(false, madoka, 200, new Set())).toBeNull();
  });

  it('does not count the landing point after a skip as inside', () => {
    expect(segmentAt(madoka, 267.5)).toBeNull();
    expect(segmentAt(madoka, 269)).toBeNull();
  });
});
