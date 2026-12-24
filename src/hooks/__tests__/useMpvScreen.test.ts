import { describe, expect, it } from 'vitest';
import { shouldApplyMpvSeek } from '../useMpvScreen';

describe('shouldApplyMpvSeek', () => {
  it('waits until MPV is ready and ignores missing or already-applied nonces', () => {
    expect(shouldApplyMpvSeek(false, { sec: 120, nonce: 2 }, undefined)).toBe(false);
    expect(shouldApplyMpvSeek(true, null, undefined)).toBe(false);
    expect(shouldApplyMpvSeek(true, { sec: 120, nonce: 3 }, 3)).toBe(false);
  });

  it('applies monotonic seeks across episode resets when appliedNonce clears to undefined', () => {
    // Episode 1 starts with pre-MPV seek nonce 3 already baked into startSec.
    expect(shouldApplyMpvSeek(true, { sec: 90, nonce: 3 }, 3)).toBe(false);
    // Next user seek uses a higher monotonic nonce.
    expect(shouldApplyMpvSeek(true, { sec: 150, nonce: 4 }, 3)).toBe(true);
    // After switching items, appliedNonce resets to undefined so even nonce 1 applies.
    expect(shouldApplyMpvSeek(true, { sec: 45, nonce: 1 }, undefined)).toBe(true);
    expect(shouldApplyMpvSeek(true, { sec: 45, nonce: 5 }, undefined)).toBe(true);
  });
});
