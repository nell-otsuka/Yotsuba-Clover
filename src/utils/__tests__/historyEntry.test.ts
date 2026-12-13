import { describe, expect, it } from 'vitest';
import { isRightBelow, readHistoryEntry } from '../historyEntry';

describe('readHistoryEntry', () => {
  it('reads what the app stored and ignores anything else', () => {
    expect(readHistoryEntry({ idx: 2, scrollY: 40, from: '/title/jf-1' })).toEqual({
      idx: 2,
      scrollY: 40,
      from: '/title/jf-1',
    });
    expect(readHistoryEntry(null)).toEqual({ idx: 0, scrollY: 0 });
    expect(readHistoryEntry({ idx: 'x', from: 5 })).toEqual({ idx: 0, scrollY: 0 });
  });
});

describe('isRightBelow', () => {
  it('goes back to the title page the player was opened from', () => {
    expect(isRightBelow({ idx: 3, scrollY: 0, from: '/title/jf-1' }, '/title/jf-1')).toBe(true);
  });

  it('does not go back to another page', () => {
    expect(isRightBelow({ idx: 3, scrollY: 0, from: '/anime' }, '/title/jf-1')).toBe(false);
    expect(isRightBelow({ idx: 0, scrollY: 0, from: '/title/jf-1' }, '/title/jf-1')).toBe(false);
    expect(isRightBelow({ idx: 3, scrollY: 0 }, '/title/jf-1')).toBe(false);
  });
});
