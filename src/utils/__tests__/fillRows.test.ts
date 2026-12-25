import { describe, expect, it } from 'vitest';
import { fillRows } from '../fillRows';

describe('fillRows', () => {
  it('never leaves one card alone in the last row', () => {
    expect(fillRows(9, 4)).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3]);
    expect(fillRows(7, 4)).toEqual([4, 4, 4, 4, 3, 3, 3]);
    expect(fillRows(5, 4)).toEqual([3, 3, 3, 2, 2]);
    expect(fillRows(1, 4)).toEqual([1]);
    expect(fillRows(0, 4)).toEqual([]);
  });
});
