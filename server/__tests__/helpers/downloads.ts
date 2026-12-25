import { ArrEpisode, TitleInfo } from '../../services/downloads/arrTitles.js';
import { Release } from '../../services/downloads/releaseReader.js';

/** Episodes of a series with the given number of episodes in each season. */
export function createEpisodes(seasons: number[], change: Partial<ArrEpisode> = {}): ArrEpisode[] {
  let absolute = 0;
  return seasons.flatMap((count, i) =>
    Array.from({ length: count }, (_, at) => ({
      id: (i + 1) * 1000 + at + 1,
      seasonNumber: i + 1,
      episodeNumber: at + 1,
      absoluteEpisodeNumber: ++absolute,
      airDateUtc: '2020-01-01T00:00:00Z',
      hasFile: false,
      episodeFileId: 0,
      ...change,
    }))
  );
}

export function createInfo(change: Partial<TitleInfo> = {}): TitleInfo {
  return {
    source: 'sonarr',
    title: 'Monogatari',
    year: 2009,
    anime: true,
    inOwnLanguage: false,
      subtitleLanguage: 'en',
    names: [
      { title: 'Monogatari', season: null },
      { title: 'Bakemonogatari', season: 1 },
      { title: 'Nisemonogatari', season: 2 },
    ],
    searchNames: ['Monogatari'],
    arrId: 7,
    episodes: createEpisodes([3, 2]),
    added: false,
    ...change,
  };
}

export function createRelease(change: Partial<Release> = {}): Release {
  return {
    id: 'aaa',
    uploadedAt: null,
    title: '[Group] Bakemonogatari S01 (BD 1080p)',
    indexer: 'Site',
    sizeGB: 10,
    seeders: 10,
    resolution: 1080,
    source: 'Blu-ray',
    group: 'Group',
    audio: 'original',
    subtitles: 'wanted',
    burnedIn: false,
    seasons: [1],
    episodes: null,
    confirmed: true,
    ...change,
  };
}
