import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ParsedRelease, TitleInfo } from '../services/downloads/arrTitles.js';
import { readResolution, readSource, withoutAddedSeason } from '../services/downloads/releaseName.js';
import { hasMismatchedSeriesYear, readRelease, Release } from '../services/downloads/releaseReader.js';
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

  it('rejects wrong-year TV reboots while allowing matching run years and untagged releases', () => {
    const twilight1959: TitleInfo = {
      source: 'sonarr',
      title: 'The Twilight Zone',
      year: 1959,
      anime: false,
      originalEnglish: true,
      names: [{ title: 'The Twilight Zone', season: null }],
      searchNames: ['The Twilight Zone'],
      episodes: [
        { id: 1, seasonNumber: 1, episodeNumber: 1, airDate: '1959-10-02', hasFile: false, episodeFileId: 0 },
        { id: 2, seasonNumber: 5, episodeNumber: 1, airDate: '1964-06-19', hasFile: false, episodeFileId: 0 },
      ],
      added: false,
    };

    expect(hasMismatchedSeriesYear('The Twilight Zone (2019) - S01 - 1080p', twilight1959)).toBe(true);
    expect(hasMismatchedSeriesYear('The.Twilight.Zone.2019.S01E08.1080p.BluRay', twilight1959)).toBe(true);
    expect(hasMismatchedSeriesYear('The Twilight Zone 1985 S01 2 3', twilight1959)).toBe(true);
    expect(hasMismatchedSeriesYear('The Twilight Zone 2002 S01', twilight1959)).toBe(true);

    expect(hasMismatchedSeriesYear('The Twilight Zone 1959 Seasons 1 to 5 Complete 1080p', twilight1959)).toBe(false);
    expect(hasMismatchedSeriesYear('The Twilight Zone S01E02 One for the Angels 1080p', twilight1959)).toBe(false);
    expect(hasMismatchedSeriesYear('The Twilight Zone S01E20 2019 Future Story 1080p', twilight1959)).toBe(false);
    expect(hasMismatchedSeriesYear('The Twilight Zone S01 1080p BluRay 2024 Remaster', twilight1959)).toBe(false);
  });

  it('does not reject titles containing extra-like words while still rejecting actual extras', () => {
    const theMenu = createInfo({
      source: 'radarr',
      title: 'The Menu',
      year: 2022,
      anime: false,
      originalEnglish: true,
      names: [{ title: 'The Menu', season: null }],
      episodes: [],
    });
    expect(
      readRelease(
        { title: 'The.Menu.2022.1080p.BluRay.x264-GRP', guid: 'g', indexer: 'i', size: 1, seeders: 1, categories: [2000] },
        { parsedMovieInfo: { movieTitles: ['The Menu'], year: 2022 } },
        theMenu
      )
    ).not.toBeNull();
    expect(
      readRelease(
        { title: 'The.Menu.2022.Trailer.1080p.WEB-DL', guid: 'g', indexer: 'i', size: 1, seeders: 1, categories: [2000] },
        { parsedMovieInfo: { movieTitles: ['The Menu'], year: 2022 } },
        theMenu
      )
    ).toBeNull();
    expect(
      readRelease(
        { title: 'The.Menu.2022.Menu.1080p.BluRay', guid: 'g', indexer: 'i', size: 1, seeders: 1, categories: [2000] },
        { parsedMovieInfo: { movieTitles: ['The Menu'], year: 2022 } },
        theMenu
      )
    ).toBeNull();

    const trailerPark = createInfo({
      arrId: 1,
      title: 'Trailer Park Boys',
      year: 2001,
      anime: false,
      originalEnglish: true,
      names: [{ title: 'Trailer Park Boys', season: null }],
      episodes: createEpisodes([6]),
    });
    expect(
      readRelease(
        { title: 'Trailer.Park.Boys.S01.1080p.NF.WEB-DL', guid: 'g', indexer: 'i', size: 1, seeders: 1, categories: [5000] },
        createParsed({ series: 'own', episodes: [[1, 1], [1, 2]], fullSeason: true, seriesTitle: 'Trailer Park Boys' }),
        trailerPark
      )
    ).not.toBeNull();
    expect(
      readRelease(
        { title: 'Trailer.Park.Boys.S01.Trailer.1080p.WEB-DL', guid: 'g', indexer: 'i', size: 1, seeders: 1, categories: [5000] },
        createParsed({ series: 'own', episodes: [[1, 1]], seriesTitle: 'Trailer Park Boys' }),
        trailerPark
      )
    ).toBeNull();

    const lioness = createInfo({
      arrId: 1,
      title: 'Special Ops: Lioness',
      year: 2023,
      anime: false,
      originalEnglish: true,
      names: [{ title: 'Special Ops: Lioness', season: null }],
      episodes: createEpisodes([8]),
    });
    expect(
      readRelease(
        { title: 'Special.Ops.Lioness.S01E01.1080p.WEB-DL', guid: 'g', indexer: 'i', size: 1, seeders: 1, categories: [5000] },
        createParsed({ series: 'own', episodes: [[1, 1]], seriesTitle: 'Special Ops: Lioness' }),
        lioness
      )
    ).not.toBeNull();

    const vampire = createInfo({
      arrId: 1,
      title: 'Interview with the Vampire',
      year: 2022,
      anime: false,
      originalEnglish: true,
      names: [{ title: 'Interview with the Vampire', season: null }],
      episodes: createEpisodes([7]),
    });
    expect(
      readRelease(
        { title: 'Interview.with.the.Vampire.2022.S01E01.1080p.WEB-DL', guid: 'g', indexer: 'i', size: 1, seeders: 1, categories: [5000] },
        createParsed({ series: 'own', episodes: [[1, 1]], seriesTitle: 'Interview with the Vampire' }),
        vampire
      )
    ).not.toBeNull();
  });
});
