import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ParsedRelease, TitleInfo } from '../services/downloads/arrTitles.js';
import { readResolution, readSource, withoutAddedSeason } from '../services/downloads/releaseName.js';
import { readRelease, Release } from '../services/downloads/releaseReader.js';
import { createEpisodes, createInfo } from './helpers/downloads.js';

interface Recorded {
  info: Pick<TitleInfo, 'source' | 'year' | 'anime' | 'originalEnglish'> & {
    names: [string, number | null][];
    /** Number of episodes in each season. */
    seasons: number[];
  };
  releases: {
    name: string;
    categories: number[];
    /** What Sonarr and Radarr answer for this name. */
    parsed: {
      series?: 'own' | 'other';
      episodes?: [number, number][];
      seriesTitle?: string;
      fullSeason?: boolean;
      movieTitles?: string[];
    };
    /** Null when the release must not be offered. */
    expected: Partial<Release> | null;
  }[];
}

/** Names of real releases, as Prowlarr lists them. */
const recorded = JSON.parse(
  readFileSync(new URL('./fixtures/releases.json', import.meta.url), 'utf8')
) as Record<string, Recorded>;

function toInfo(title: string, { seasons, names, ...rest }: Recorded['info']): TitleInfo {
  return createInfo({
    ...rest,
    title,
    arrId: 1,
    episodes: createEpisodes(seasons),
    names: names.map(([name, season]) => ({ title: name, season })),
    searchNames: [title],
  });
}

function createParsed({
  series,
  episodes,
  seriesTitle,
  fullSeason,
  movieTitles,
}: Recorded['releases'][number]['parsed']): ParsedRelease {
  return {
    series: series && { id: series === 'own' ? 1 : 2 },
    episodes: episodes?.map(([seasonNumber, episodeNumber]) => ({ id: 0, seasonNumber, episodeNumber })),
    parsedEpisodeInfo:
      seriesTitle === undefined
        ? undefined
        : {
            seriesTitle,
            fullSeason: fullSeason ?? false,
            seasonNumber: 0,
            episodeNumbers: [],
            absoluteEpisodeNumbers: [],
            special: false,
          },
    parsedMovieInfo: movieTitles && { movieTitles },
  };
}

describe.each(Object.entries(recorded))('releases of %s', (title, { info, releases }) => {
  it.each(releases.map((r) => [r.name, r] as const))('%s', (name, { categories, parsed, expected }) => {
    const release = readRelease(
      { title: name, guid: 'g', indexer: 'i', size: 1, seeders: 1, categories },
      createParsed(parsed),
      toInfo(title, info)
    );
    if (expected) expect(release).toMatchObject(expected);
    else expect(release).toBeNull();
  });
});

describe('upload date', () => {
  const { info, releases } = recorded.Monogatari;
  const sample = releases.find((r) => r.expected)!;
  const read = (publishDate?: string) =>
    readRelease(
      { title: sample.name, guid: 'g', indexer: 'i', size: 1, seeders: 1, categories: sample.categories, publishDate },
      createParsed(sample.parsed),
      toInfo('Monogatari', info)
    )!.uploadedAt;

  it('keeps the date the site gives', () => {
    expect(read('2026-12-01T03:54:00Z')).toBe('2026-12-01T03:54:00.000Z');
  });

  it('has no date when the site gives none or a broken one', () => {
    expect(read(undefined)).toBeNull();
    expect(read('soon')).toBeNull();
  });
});

describe('release names', () => {
  it.each([
    ['[DB] Title [10bit BD1080p][HEVC-x265]', 1080],
    ['Title (1920x1080 HEVC)', 1080],
    ['Title 4K UHD', 2160],
    ['Title (DVD)', null],
  ])('reads the resolution of %s', (name, resolution) => {
    expect(readResolution(name)).toBe(resolution);
  });

  it('reads the source', () => {
    expect(readSource('Title 1080p CR WEB-DL')).toBe('Web');
    expect(readSource('[Group]_Title_[BDRip]')).toBe('Blu-ray');
  });

  it('removes the season that Prowlarr adds to movies', () => {
    expect(withoutAddedSeason('Princess Mononoke S01 [BD 1080p]')).toBe('Princess Mononoke [BD 1080p]');
  });
});
