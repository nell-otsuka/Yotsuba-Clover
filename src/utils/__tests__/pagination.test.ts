import { describe, expect, it } from 'vitest';
import { buildPageTokens, COLLECTION_PAGE_SIZE, getPageSlice } from '../pagination';

describe('COLLECTION_PAGE_SIZE', () => {
  it('fills complete rows at every responsive grid column count (2, 3, 4, 5, 6)', () => {
    for (const cols of [2, 3, 4, 5, 6]) {
      expect(COLLECTION_PAGE_SIZE % cols).toBe(0);
    }
  });
});

describe('getPageSlice', () => {
  const sample = Array.from({ length: 130 }, (_, i) => i + 1);

  it('slices pages accurately and clamps out-of-range page numbers', () => {
    const p1 = getPageSlice(sample, 1, 60);
    expect(p1.page).toBe(1);
    expect(p1.totalPages).toBe(3);
    expect(p1.items).toHaveLength(60);
    expect(p1.items[0]).toBe(1);

    const p3 = getPageSlice(sample, 3, 60);
    expect(p3.page).toBe(3);
    expect(p3.items).toHaveLength(10);
    expect(p3.items[0]).toBe(121);

    const tooHigh = getPageSlice(sample, 99, 60);
    expect(tooHigh.page).toBe(3);
    expect(tooHigh.items).toHaveLength(10);

    const tooLow = getPageSlice(sample, 0, 60);
    expect(tooLow.page).toBe(1);
    expect(tooLow.items).toHaveLength(60);
  });

  it('returns 1 total page for empty collections', () => {
    expect(getPageSlice([], 2, 60)).toEqual({ items: [], page: 1, totalPages: 1 });
  });
});

describe('buildPageTokens', () => {
  it('returns all pages without ellipsis when total <= 7', () => {
    expect(buildPageTokens(1, 1)).toEqual([1]);
    expect(buildPageTokens(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildPageTokens(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('places ellipsis on the right near the start', () => {
    expect(buildPageTokens(1, 12)).toEqual([1, 2, 3, 4, 5, 'ellipsis', 12]);
    expect(buildPageTokens(4, 12)).toEqual([1, 2, 3, 4, 5, 'ellipsis', 12]);
  });

  it('places ellipsis on both sides in the middle', () => {
    expect(buildPageTokens(6, 12)).toEqual([1, 'ellipsis', 5, 6, 7, 'ellipsis', 12]);
  });

  it('places ellipsis on the left near the end', () => {
    expect(buildPageTokens(9, 12)).toEqual([1, 'ellipsis', 8, 9, 10, 11, 12]);
    expect(buildPageTokens(12, 12)).toEqual([1, 'ellipsis', 8, 9, 10, 11, 12]);
  });
});
