import { describe, expect, it } from 'vitest';
import { computeAniListStatus } from '../services/anilistClient.js';
import { parseSyncplayAddress } from '../services/syncplayBridge.js';

describe('Syncplay & AniList helpers', () => {
  it('parses Syncplay server host and port cleanly', () => {
    expect(parseSyncplayAddress('syncplay.example.ts.net:8999')).toEqual({
      host: 'syncplay.example.ts.net',
      port: 8999,
    });
    expect(parseSyncplayAddress('syncplay.pl')).toEqual({
      host: 'syncplay.pl',
      port: 8999,
    });
  });

  it('computes AniList status as COMPLETED for movies and final episodes', () => {
    expect(computeAniListStatus(1, 1, true)).toBe('COMPLETED');
    expect(computeAniListStatus(12, 12, false)).toBe('COMPLETED');
    expect(computeAniListStatus(5, 12, false)).toBe('CURRENT');
  });
});
