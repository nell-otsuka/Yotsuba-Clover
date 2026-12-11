import { describe, expect, it } from 'vitest';
import { EpisodeItem } from '../../types';
import { findNextSeason, getAdjacentDownloadedEpisodes, groupEpisodesBySeason } from '../seasons';

const mockEpisodes: EpisodeItem[] = [
  { season: 1, number: 1, title: 'S1E1', overview: '', durationMin: 24, airDate: '', still: '', downloaded: true, watched: true },
  { season: 1, number: 2, title: 'S1E2', overview: '', durationMin: 24, airDate: '', still: '', downloaded: true, watched: false },
  { season: 2, number: 1, title: 'S2E1', overview: '', durationMin: 24, airDate: '', still: '', downloaded: true, watched: false },
  { season: 3, number: 1, title: 'S3E1', overview: '', durationMin: 24, airDate: '', still: '', downloaded: false, watched: false },
];

describe('season utilities', () => {
  it('groups episodes by season with accurate installed counts', () => {
    const groups = groupEpisodesBySeason(mockEpisodes);
    expect(groups).toHaveLength(3);
    expect(groups[0]).toMatchObject({ seasonNum: 1, total: 2, downloadedCount: 2, allReady: true });
    expect(groups[2]).toMatchObject({ seasonNum: 3, total: 1, downloadedCount: 0, allReady: false });
  });

  it('takes the year of a season from its first episode', () => {
    const [season] = groupEpisodesBySeason([
      { ...mockEpisodes[0], airDate: '2024-01-05' },
      { ...mockEpisodes[1], airDate: '2023-12-29' },
    ]);
    expect(season.year).toBe('2023');
  });

  it('finds the next season to download', () => {
    const groups = groupEpisodesBySeason(mockEpisodes);
    expect(findNextSeason(groups)).toBe(3);
    expect(findNextSeason(groups, [3])).toBeUndefined();
  });

  it('navigates across downloaded seasons seamlessly and skips undownloaded seasons', () => {
    const atEndOfS1 = getAdjacentDownloadedEpisodes(mockEpisodes, 1, 2);
    expect(atEndOfS1.prev?.title).toBe('S1E1');
    expect(atEndOfS1.next?.title).toBe('S2E1');

    const atEndOfS2 = getAdjacentDownloadedEpisodes(mockEpisodes, 2, 1);
    expect(atEndOfS2.prev?.title).toBe('S1E2');
    expect(atEndOfS2.next).toBeNull();
  });
});
