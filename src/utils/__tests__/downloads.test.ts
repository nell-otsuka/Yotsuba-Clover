import { describe, expect, it } from 'vitest';
import {
  addDownloadingTitles,
  attachDownloads,
  describeEpisodes,
  describeNumbers,
  describePart,
  describeStep,
  formatEpisodeProgressSummary,
  hasEpisodeProgressDetails,
  isEpisodeDownloading,
  formatAgo,
  formatDuration,
  formatEpisodes,
  formatSpeed,
  isOpen,
  isReplacingRelease,
  listNewSeasons,
  listRecentAdditions,
  listSeasonDownloads,
  nameDownload,
  nameSeason,
  needsAttention,
  summarizeDownloads,
} from '../downloads';
import { createDownload, createItem } from './fixtures';

describe('new seasons', () => {
  it('lists a season until it is downloading', () => {
    const show = createItem({ format: 'tv', libraryStatus: 'ready', newSeason: 2 });
    const downloads = [createDownload({ step: 'downloading', season: 2 })];
    expect(listNewSeasons([show, { ...show, newSeason: undefined }])).toEqual([show]);
    expect(listNewSeasons([{ ...show, downloads }])).toEqual([]);
  });
});

describe('replace release status', () => {
  it('uses explicit replacing labels across steps and summary', () => {
    expect(describeStep(createDownload({ step: 'checking', replacing: true }), 'English')).toBe(
      'Checking the files'
    );
    expect(describeStep(createDownload({ step: 'downloading', replacing: true }), 'English')).toBe(
      'Downloading the new release'
    );
    expect(describeStep(createDownload({ step: 'importing', replacing: true }), 'English')).toBe(
      'Replacing the old release'
    );
    expect(describeStep(createDownload({ step: 'ready', replacing: true }), 'English')).toBe(
      'Release replaced'
    );
    expect(describeStep(createDownload({ step: 'failed', replacing: true }), 'English')).toBe(
      'Replacement failed'
    );
    expect(summarizeDownloads([createDownload({ step: 'importing', replacing: true })])).toEqual({
      label: 'Replacing',
      needsAttention: false,
    });
  });

  it('detects when a release pick replaces an installed movie or season', () => {
    const readyMovie = createItem({ format: 'movie', libraryStatus: 'ready' });
    const savedMovie = createItem({ format: 'movie', libraryStatus: 'saved' });
    expect(isReplacingRelease(readyMovie, null)).toBe(true);
    expect(isReplacingRelease(savedMovie, null)).toBe(false);

    const readySeries = createItem({
      format: 'tv',
      libraryStatus: 'ready',
      episodes: [
        {
          number: 1,
          season: 1,
          title: 'Ep 1',
          overview: '',
          durationMin: 24,
          airDate: '',
          still: '',
          downloaded: true,
          watched: false,
        },
        {
          number: 1,
          season: 2,
          title: 'Ep 1',
          overview: '',
          durationMin: 24,
          airDate: '',
          still: '',
          downloaded: false,
          watched: false,
        },
      ],
    });
    expect(isReplacingRelease(readySeries, 1)).toBe(true);
    expect(isReplacingRelease(readySeries, 2)).toBe(false);
    // Per-episode checks avoid marking new airing episodes as replacements
    expect(isReplacingRelease(readySeries, 1, [1])).toBe(true);
    expect(isReplacingRelease(readySeries, 1, [2])).toBe(false);
    expect(isReplacingRelease(readySeries, 1, [1, 2])).toBe(true);
    expect(isReplacingRelease(readySeries, 1, [2, 3])).toBe(false);
    expect(isReplacingRelease(readySeries, 1, null)).toBe(true);
  });
});

describe('attachDownloads', () => {
  it('matches by title and type, because movies and series share numbers', () => {
    const series = createItem();
    const movie = createItem({ id: 'm', format: 'movie' });
    const download = createDownload();
    const [first, second] = attachDownloads([series, movie], [download]);
    expect(first.downloads).toEqual([download]);
    expect(second.downloads).toBeUndefined();
  });

  it('never matches titles without a number', () => {
    const [item] = attachDownloads([createItem({ tmdbId: 0 })], [createDownload({ tmdbId: 0 })]);
    expect(item.downloads).toBeUndefined();
  });
});

describe('addDownloadingTitles', () => {
  it('adds a title once, also when two of its seasons are downloading', () => {
    const downloads = [
      createDownload({ tmdbId: 9, title: 'New Show', season: 1 }),
      createDownload({ id: 'd2', tmdbId: 9, title: 'New Show', season: 2 }),
    ];
    const items = addDownloadingTitles([createItem()], downloads);
    expect(items.map((i) => i.title)).toEqual(['New Show', 'Sample Show']);
    expect(items[0].downloads).toHaveLength(2);
    expect(items[0].category).toBe('anime');
  });
});

describe('listSeasonDownloads', () => {
  it('lists every running download of the season', () => {
    const old = createDownload({ id: 'old', step: 'failed' });
    const first = createDownload({ id: 'first', episodes: [{ number: 1 }] });
    const second = createDownload({ id: 'second', episodes: [{ number: 2 }] });
    expect(listSeasonDownloads([old, first, second], 1)).toEqual([first, second]);
    expect(listSeasonDownloads([old, first], 2)).toEqual([]);
  });

  it('knows which episodes are downloading', () => {
    const running = [createDownload({ episodes: [{ number: 2 }] })];
    expect(isEpisodeDownloading(running, 2)).toBe(true);
    expect(isEpisodeDownloading(running, 3)).toBe(false);
    expect(isEpisodeDownloading([createDownload({ episodes: [] })], 3)).toBe(true);
  });
});

describe('summarizeDownloads', () => {
  it('shows the average of what is known', () => {
    const summary = summarizeDownloads([
      createDownload({ progressPct: 20 }),
      createDownload({ season: 2, progressPct: 41 }),
      createDownload({ season: 3, step: 'searching' }),
    ]);
    expect(summary).toEqual({ label: '30%', needsAttention: false, progressPct: 30 });
  });

  it('names the step while there is no progress', () => {
    const importing = createDownload({ step: 'importing', progressPct: 100 });
    expect(summarizeDownloads([importing])?.label).toBe('Adding');
    expect(summarizeDownloads([createDownload({ step: 'searching' })])?.label).toBe('Searching');
  });

  it('shows problems only when nothing is running', () => {
    const problem = createDownload({ step: 'failed' });
    expect(summarizeDownloads([problem])).toEqual({ label: 'Failed', needsAttention: true });
    expect(summarizeDownloads([problem, createDownload({ season: 2 })])?.needsAttention).toBe(
      false
    );
  });

  it('says nothing about finished downloads', () => {
    expect(
      summarizeDownloads([createDownload({ step: 'ready', subtitles: 'missing' })])
    ).toBeNull();
    expect(summarizeDownloads(undefined)).toBeNull();
  });
});

describe('status of one download', () => {
  it('asks for attention when something went wrong', () => {
    expect(needsAttention(createDownload())).toBe(false);
    expect(needsAttention(createDownload({ isStuck: true }))).toBe(true);
    expect(needsAttention(createDownload({ step: 'failed' }))).toBe(true);
    expect(needsAttention(createDownload({ step: 'ready', subtitles: 'missing' }))).toBe(true);
  });

  it('closes once ready unless subtitles are missing', () => {
    expect(isOpen(createDownload({ step: 'ready' }))).toBe(false);
    expect(isOpen(createDownload({ step: 'ready', subtitles: 'found' }))).toBe(false);
    expect(isOpen(createDownload({ step: 'ready', subtitles: 'searching' }))).toBe(false);
    expect(isOpen(createDownload({ step: 'ready', subtitles: 'missing' }))).toBe(true);
    expect(isOpen(createDownload({ step: 'importing' }))).toBe(true);
  });

  it('uses the detail only while the torrent is active', () => {
    expect(
      describeStep(createDownload({ step: 'waiting', detail: 'Finding seeders' }), 'English')
    ).toBe('Finding seeders');
    expect(
      describeStep(createDownload({ step: 'importing', detail: 'Finding seeders' }), 'English')
    ).toBe('Adding to the library');
  });

  it('leaves out numbers that nobody knows', () => {
    expect(describeNumbers(createDownload())).toEqual([]);
    expect(describeNumbers(createDownload({ step: 'searching', elapsedSeconds: 75 }))).toEqual([
      '1 min 15 s',
    ]);
    expect(
      describeNumbers(
        createDownload({ sizeGB: 20, progressPct: 25, speedMBs: 4, etaSeconds: 61, seeders: 1 })
      )
    ).toEqual(['5 GB of 20 GB', '4 MB/s', '2m left', '1 seeder']);
    expect(
      describeNumbers(
        createDownload({
          sizeGB: 5.7,
          progressPct: 2,
          speedMBs: 0.0303,
          etaSeconds: 3600,
          seeders: 43,
        })
      )
    ).toEqual(['0.1 GB of 5.7 GB', '31 KB/s', '1h left', '43 seeders']);
  });

  it('formats speeds below 1 MB/s in KB/s and >= 1 MB/s in MB/s', () => {
    expect(formatSpeed(0)).toBe('0 KB/s');
    expect(formatSpeed(-1)).toBe('0 KB/s');
    expect(formatSpeed(0.0002)).toBe('1 KB/s');
    expect(formatSpeed(0.0303)).toBe('31 KB/s');
    expect(formatSpeed(0.456)).toBe('467 KB/s');
    expect(formatSpeed(1)).toBe('1 MB/s');
    expect(formatSpeed(11.24)).toBe('11.2 MB/s');
  });
});

describe('listRecentAdditions', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  const entry = {
    tmdbId: 1,
    format: 'anime-series' as const,
    title: 'Sample Show',
    season: 1,
    episodes: [1],
    addedAt: '2026-01-01T11:55:00Z',
  };

  it('links to the title in the library', () => {
    const item = createItem();
    expect(listRecentAdditions([entry], [item], now)[0].item).toBe(item);
  });

  it('waits a moment for Jellyfin, and then treats the title as deleted', () => {
    expect(listRecentAdditions([entry], [], now)).toHaveLength(1);
    expect(listRecentAdditions([entry], [], now + 10 * 60_000)).toHaveLength(0);
  });
});

describe('texts', () => {
  it('shows episode progress details only for running multi-episode downloads with progress', () => {
    expect(hasEpisodeProgressDetails(createDownload({ episodes: [] }))).toBe(false);
    expect(
      hasEpisodeProgressDetails(createDownload({ episodes: [{ number: 1, progressPct: 50 }] }))
    ).toBe(false);
    expect(
      hasEpisodeProgressDetails(createDownload({ episodes: [{ number: 1 }, { number: 2 }] }))
    ).toBe(false);
    expect(
      hasEpisodeProgressDetails(
        createDownload({
          step: 'failed',
          episodes: [
            { number: 1, progressPct: 100 },
            { number: 2, progressPct: 40 },
          ],
        })
      )
    ).toBe(false);
    expect(
      hasEpisodeProgressDetails(
        createDownload({
          step: 'downloading',
          episodes: [
            { number: 1, progressPct: 100 },
            { number: 2, progressPct: 40 },
          ],
        })
      )
    ).toBe(true);
  });

  it('formats episode progress summaries with optional completed counts', () => {
    expect(formatEpisodeProgressSummary([])).toBe('');
    expect(formatEpisodeProgressSummary([{ number: 1, progressPct: 50 }])).toBe('1 episode');
    expect(formatEpisodeProgressSummary([{ number: 1, progressPct: 100 }])).toBe(
      '1 of 1 episode complete'
    );
    expect(
      formatEpisodeProgressSummary([
        { number: 1, progressPct: 0 },
        { number: 2, progressPct: 40 },
        { number: 3 },
      ])
    ).toBe('3 episodes');
    expect(
      formatEpisodeProgressSummary([
        { number: 1, progressPct: 100 },
        { number: 2, progressPct: 100 },
        { number: 3, progressPct: 60 },
        { number: 4, progressPct: 120 },
      ])
    ).toBe('3 of 4 episodes complete');
  });

  it('joins episodes that follow each other', () => {
    expect(formatEpisodes([3, 1, 2, 5])).toBe('Episodes 1-3, 5');
    expect(formatEpisodes([4])).toBe('Episode 4');
    expect(describePart(2, [], [4])).toEqual(['Season 2', 'Episode 4']);
    expect(describePart(0, [], [7])).toEqual(['Special 7']);
    expect(describePart(0)).toEqual(['Specials']);
    const specialJoined = { 0: { from: -40, to: 2, numbers: { 42: 1, 43: 2 } } };
    expect(describeEpisodes([42], 0, specialJoined)).toBe('Episode 1');
    expect(describeEpisodes([42, 43], 0, specialJoined)).toBe('Episodes 1-2');
    expect(describeEpisodes([42, 5], 0, specialJoined)).toBe('Episode 1, Special 5');
    expect(describePart(0, [], [], specialJoined)).toEqual(['Episodes 1-2']);
    expect(nameSeason({ joined: specialJoined }, 0)).toBe('Episodes 1-2');
    expect(nameDownload(createDownload({ title: 'Show', season: 0, episodes: [{ number: 42 }], joined: specialJoined }))).toBe(
      'Show Episode 1'
    );
    const midSeason = { 1: { from: -2, to: 2, numbers: { 4: 1, 5: 2 } } };
    expect(describePart(1, [], [], midSeason)).toEqual(['Episodes 1-2']);
  });

  it('rounds durations', () => {
    expect(formatDuration(30)).toBe('1m');
    expect(formatDuration(3600)).toBe('1h');
    expect(formatDuration(5400)).toBe('1h 30m');
    expect(formatDuration(200_000)).toBe('2d 7h');
  });

  it('tells how long ago something was', () => {
    const now = Date.parse('2026-01-03T12:00:00Z');
    expect(formatAgo('2026-01-03T11:59:40Z', now)).toBe('Just now');
    expect(formatAgo('2026-01-03T09:00:00Z', now)).toBe('3 h ago');
    expect(formatAgo('2026-01-02T09:00:00Z', now)).toBe('Yesterday');
  });
});
