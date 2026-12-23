import { describe, expect, it } from 'vitest';
import { formatShotTime, screenshotFileName } from '../screenshot';

describe('screenshot names', () => {
  it('formats the time', () => {
    expect(formatShotTime(845)).toBe('14m05s');
    expect(formatShotTime(3725.9)).toBe('1h02m05s');
    expect(formatShotTime(-3)).toBe('0m00s');
    expect(formatShotTime(Number.NaN)).toBe('0m00s');
    expect(formatShotTime(Number.POSITIVE_INFINITY)).toBe('0m00s');
  });

  it('names episodes and movies', () => {
    expect(
      screenshotFileName('Puella Magi Madoka Magica', 845, {
        season: 1,
        number: 1,
        multiSeason: false,
      })
    ).toBe('Puella Magi Madoka Magica - E01 - 14m05s.png');
    expect(screenshotFileName('Show', 61, { season: 2, number: 12, multiSeason: true })).toBe(
      'Show - S02E12 - 1m01s.png'
    );
    expect(screenshotFileName('Princess Mononoke', 3725)).toBe('Princess Mononoke - 1h02m05s.png');
    expect(screenshotFileName('  ', 0)).toBe('Screenshot - 0m00s.png');
  });
});
