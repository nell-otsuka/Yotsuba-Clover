import { describe, expect, it } from 'vitest';
import {
  BYTES_PER_GB,
  computeCategoryStorageBreakdown,
  computeStorageBreakdown,
  filterAndSortStorageItems,
  formatLastWatched,
  formatStorageBytes,
  storagePressureTone,
  totalItemBytes,
} from '../storage';
import { MediaItem } from '../../types';
import { createItem } from './fixtures';

describe('computeStorageBreakdown', () => {
  it('separates media library usage from other host disk usage', () => {
    const res = computeStorageBreakdown(931, 49.1, 48.0);
    expect(res.usedPct).toBe(95);
    expect(res.mediaPct).toBe(5);
    expect(res.mediaGB).toBeCloseTo(48.0, 1);
    expect(res.otherGB).toBeCloseTo(833.9, 1);
    expect(res.mediaWidthPct + res.otherWidthPct).toBeCloseTo((881.9 / 931) * 100, 2);
  });

  it('clamps media usage to total used space and handles empty drives', () => {
    const clamped = computeStorageBreakdown(100, 90, 25);
    expect(clamped.mediaGB).toBe(10);
    expect(clamped.otherGB).toBe(0);
    expect(clamped.otherWidthPct).toBe(0);

    const empty = computeStorageBreakdown(0, 0, 10);
    expect(empty.usedPct).toBe(0);
    expect(empty.mediaWidthPct).toBe(0);
    expect(empty.usedGB).toBe(0);
    expect(empty.otherGB).toBe(0);

    const negative = computeStorageBreakdown(-10, 5, 10);
    expect(negative.usedPct).toBe(0);
    expect(negative.mediaWidthPct).toBe(0);
    expect(negative.otherWidthPct).toBe(0);
  });

  it('keeps a visible sliver when media usage is very small on a large disk', () => {
    const tiny = computeStorageBreakdown(4000, 1000, 2);
    expect(tiny.mediaWidthPct).toBeGreaterThanOrEqual(0.75);
    expect(tiny.mediaWidthPct + tiny.otherWidthPct).toBeCloseTo(75, 2);
  });
});

describe('formatStorageBytes and totalItemBytes', () => {
  it('formats bytes cleanly across KB, MB, and GB', () => {
    expect(formatStorageBytes(500)).toBe('1 KB');
    expect(formatStorageBytes(420 * 1024)).toBe('420 KB');
    expect(formatStorageBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(formatStorageBytes(3.8 * BYTES_PER_GB)).toBe('3.8 GB');
    expect(formatStorageBytes(3.6 * 1024 * BYTES_PER_GB)).toBe('3.6 TB');
    expect(formatStorageBytes(500 * BYTES_PER_GB)).toBe('500 GB');
  });

  it('counts artwork bytes for Not Installed titles and combines both for downloaded titles', () => {
    expect(totalItemBytes({ libraryStatus: 'saved', sizeGB: 0, artworkBytes: 450_000 })).toBe(
      450_000
    );
    expect(totalItemBytes({ libraryStatus: 'saved', sizeGB: 0, artworkBytes: 0 })).toBe(0);
    expect(totalItemBytes({ libraryStatus: 'ready', sizeGB: 2, artworkBytes: 500_000 })).toBe(
      2 * BYTES_PER_GB + 500_000
    );
  });
});

describe('storagePressureTone', () => {
  it('returns neutral for invalid or zero total space', () => {
    expect(storagePressureTone(10, 0)).toBe('neutral');
    expect(storagePressureTone(10, -100)).toBe('neutral');
    expect(storagePressureTone(10, Number.NaN)).toBe('neutral');
    expect(storagePressureTone(10, Number.POSITIVE_INFINITY)).toBe('neutral');
    expect(storagePressureTone(Number.NaN, 500)).toBe('neutral');
    expect(storagePressureTone(Number.POSITIVE_INFINITY, 500)).toBe('neutral');
  });

  it('uses percentage thresholds on small drives (< 300 GB)', () => {
    // 200 GB drive: 5% = 10 GB, 15% = 30 GB
    expect(storagePressureTone(0, 200)).toBe('critical');
    expect(storagePressureTone(9.99, 200)).toBe('critical');
    expect(storagePressureTone(10, 200)).toBe('warning');
    expect(storagePressureTone(29.99, 200)).toBe('warning');
    expect(storagePressureTone(30, 200)).toBe('neutral');
    expect(storagePressureTone(120, 200)).toBe('neutral');

    // 100 GB drive: 5% = 5 GB, 15% = 15 GB
    expect(storagePressureTone(4.9, 100)).toBe('critical');
    expect(storagePressureTone(5, 100)).toBe('warning');
    expect(storagePressureTone(14.9, 100)).toBe('warning');
    expect(storagePressureTone(15, 100)).toBe('neutral');
  });

  it('uses absolute GB thresholds on medium drives (300 GB to 1 TB)', () => {
    // 300 GB boundary uses GB thresholds (>= 300 GB)
    expect(storagePressureTone(0, 300)).toBe('critical');
    expect(storagePressureTone(14.9, 300)).toBe('critical');
    expect(storagePressureTone(15, 300)).toBe('warning');
    expect(storagePressureTone(49.9, 300)).toBe('warning');
    expect(storagePressureTone(50, 300)).toBe('neutral');

    // 500 GB drive
    expect(storagePressureTone(10, 500)).toBe('critical');
    expect(storagePressureTone(15, 500)).toBe('warning');
    expect(storagePressureTone(49, 500)).toBe('warning');
    expect(storagePressureTone(50, 500)).toBe('neutral');

    // 1000 GB drive: 93% used (70 GB free) is still neutral
    expect(storagePressureTone(14.99, 1000)).toBe('critical');
    expect(storagePressureTone(15, 1000)).toBe('warning');
    expect(storagePressureTone(49.99, 1000)).toBe('warning');
    expect(storagePressureTone(50, 1000)).toBe('neutral');
    expect(storagePressureTone(70, 1000)).toBe('neutral');
  });

  it('uses absolute GB thresholds on multi-TB drives', () => {
    // 4 TB drive: 95% used (200 GB free) stays neutral
    expect(storagePressureTone(0, 4000)).toBe('critical');
    expect(storagePressureTone(14.9, 4000)).toBe('critical');
    expect(storagePressureTone(15, 4000)).toBe('warning');
    expect(storagePressureTone(49.9, 4000)).toBe('warning');
    expect(storagePressureTone(50, 4000)).toBe('neutral');
    expect(storagePressureTone(200, 4000)).toBe('neutral');
  });
});

const group = (items: MediaItem[]) =>
  (['anime', 'movies', 'tv'] as const).map((id) => ({
    id,
    items: items.filter((item) => item.category === id),
  }));

describe('computeCategoryStorageBreakdown', () => {
  it('breaks disk usage down across anime, movies, tv, other files, and free space', () => {
    const items = [
      createItem({ category: 'anime', libraryStatus: 'ready', sizeGB: 50 }),
      createItem({ category: 'anime', libraryStatus: 'saved', sizeGB: 0, artworkBytes: 0 }),
      createItem({ category: 'movies', libraryStatus: 'ready', sizeGB: 30 }),
      createItem({ category: 'tv', libraryStatus: 'ready', sizeGB: 20 }),
    ];

    const res = computeCategoryStorageBreakdown(group(items), 1000, 200);
    expect(res.totalInstalledCount).toBe(3);
    expect(res.mediaGB).toBeCloseTo(100, 1);
    expect(res.usedGB).toBeCloseTo(800, 1);
    expect(res.otherGB).toBeCloseTo(700, 1);
    expect(res.freeGB).toBeCloseTo(200, 1);
    expect(res.usedPct).toBe(80);
    expect(res.freePct).toBe(20);
    expect(res.pressureTone).toBe('neutral');

    expect(res.slices[0].gb).toBeCloseTo(50, 1);
    expect(res.slices[0].count).toBe(1);
    expect(res.slices[0].mediaPct).toBe(50);
    expect(res.slices[0].pct).toBe(5);

    expect(res.slices[1].gb).toBeCloseTo(30, 1);
    expect(res.slices[1].count).toBe(1);
    expect(res.slices[1].mediaPct).toBe(30);
    expect(res.slices[1].pct).toBe(3);

    expect(res.slices[2].gb).toBeCloseTo(20, 1);
    expect(res.slices[2].count).toBe(1);
    expect(res.slices[2].mediaPct).toBe(20);
    expect(res.slices[2].pct).toBe(2);

    const totalWidth =
      res.slices[0].widthPct +
      res.slices[1].widthPct +
      res.slices[2].widthPct +
      res.otherWidthPct;
    expect(totalWidth).toBeCloseTo(80, 2);
  });

  it('includes artwork bytes from saved items and handles unavailable disk metrics', () => {
    const items = [
      createItem({ category: 'anime', libraryStatus: 'ready', sizeGB: 10 }),
      createItem({ category: 'movies', libraryStatus: 'saved', sizeGB: 0, artworkBytes: 512_000 }),
    ];

    const unavailable = computeCategoryStorageBreakdown(group(items), 0, 0);
    expect(unavailable.usedGB).toBe(0);
    expect(unavailable.mediaGB).toBe(0);
    expect(unavailable.rawMediaGB).toBeCloseTo(10 + 512_000 / BYTES_PER_GB, 5);
    expect(unavailable.mediaBytes).toBe(10 * BYTES_PER_GB + 512_000);
    expect(unavailable.otherWidthPct).toBe(0);
    expect(unavailable.slices[0].widthPct).toBe(0);
    expect(unavailable.slices[0].count).toBe(1);
    expect(unavailable.slices[1].count).toBe(0);
    expect(unavailable.slices[1].bytes).toBe(512_000);
    expect(unavailable.pressureTone).toBe('neutral');
  });

  it('exposes unclamped rawMediaGB when media exceeds reported usedGB while keeping bar widths clamped', () => {
    const items = [
      createItem({ category: 'anime', libraryStatus: 'ready', sizeGB: 15 }),
      createItem({ category: 'movies', libraryStatus: 'ready', sizeGB: 10 }),
    ];

    const res = computeCategoryStorageBreakdown(group(items), 100, 90);
    expect(res.usedGB).toBe(10);
    expect(res.mediaGB).toBe(10);
    expect(res.rawMediaGB).toBeCloseTo(25, 5);
    expect(res.mediaBytes).toBe(25 * BYTES_PER_GB);
    expect(res.otherGB).toBe(0);
    expect(res.otherWidthPct).toBe(0);
    const totalMediaWidth =
      res.slices[0].widthPct +
      res.slices[1].widthPct +
      res.slices[2].widthPct;
    expect(totalMediaWidth).toBeCloseTo(10, 2);
  });

  it('gives tiny non-zero categories a visible sliver without overflowing used space', () => {
    const items = [
      createItem({ category: 'anime', libraryStatus: 'ready', sizeGB: 200 }),
      createItem({ category: 'movies', libraryStatus: 'ready', sizeGB: 0.2 }),
      createItem({ category: 'tv', libraryStatus: 'ready', sizeGB: 0.1 }),
    ];

    const res = computeCategoryStorageBreakdown(group(items), 4000, 1000);
    expect(res.slices[1].widthPct).toBeGreaterThanOrEqual(0.5);
    expect(res.slices[2].widthPct).toBeGreaterThanOrEqual(0.5);
    const totalWidth =
      res.slices[0].widthPct +
      res.slices[1].widthPct +
      res.slices[2].widthPct +
      res.otherWidthPct;
    expect(totalWidth).toBeCloseTo(75, 2);
  });

  it('reports warning and critical pressure tones on low free space', () => {
    const items = [createItem({ category: 'tv', libraryStatus: 'ready', sizeGB: 10 })];
    expect(computeCategoryStorageBreakdown(group(items), 500, 40).pressureTone).toBe('warning');
    expect(computeCategoryStorageBreakdown(group(items), 500, 10).pressureTone).toBe('critical');
  });
});

describe('filterAndSortStorageItems', () => {
  const sample = [
    createItem({
      id: '1',
      tmdbId: 1,
      category: 'anime',
      title: 'Frieren',
      originalTitle: 'Sousou no Frieren',
      sizeGB: 25,
      lastPlayedAt: '2026-12-10T00:00:00.000Z',
    }),
    createItem({
      id: '2',
      tmdbId: 2,
      category: 'movies',
      format: 'movie',
      title: 'Spirited Away',
      sizeGB: 12,
      lastPlayedAt: undefined,
    }),
    createItem({
      id: '3',
      tmdbId: 3,
      category: 'tv',
      format: 'tv',
      title: 'Andor',
      sizeGB: 40,
      lastPlayedAt: '2026-11-01T00:00:00.000Z',
    }),
    createItem({
      id: '4',
      tmdbId: 4,
      category: 'movies',
      format: 'movie',
      title: 'New Import',
      sizeGB: 0,
      lastPlayedAt: undefined,
    }),
  ];

  it('filters by search query across title and originalTitle', () => {
    expect(
      filterAndSortStorageItems(sample, { query: 'sousou', sort: 'largest' }).map(
        (i) => i.id
      )
    ).toEqual(['1']);
  });

  it('sorts largest first, smallest positive first (zero last), and least recently watched first', () => {
    expect(
      filterAndSortStorageItems(sample, { query: '', sort: 'largest' }).map(
        (i) => i.id
      )
    ).toEqual(['3', '1', '2', '4']);

    expect(
      filterAndSortStorageItems(sample, { query: '', sort: 'smallest' }).map(
        (i) => i.id
      )
    ).toEqual(['2', '1', '3', '4']);

    expect(
      filterAndSortStorageItems(sample, {
        query: '',
        sort: 'least-recently-watched',
      }).map((i) => i.id)
    ).toEqual(['2', '4', '3', '1']);
  });
});

describe('formatLastWatched', () => {
  const now = Date.parse('2026-12-23T12:00:00.000Z');

  it('handles missing, invalid, and relative timestamps', () => {
    expect(formatLastWatched(undefined, now)).toBe('Not watched by you');
    expect(formatLastWatched('not-a-date', now)).toBe('Not watched by you');
    expect(formatLastWatched('2026-12-23T08:00:00.000Z', now)).toBe('Watched by you today');
    expect(formatLastWatched('2026-12-22T10:00:00.000Z', now)).toBe('Watched by you yesterday');
    expect(formatLastWatched('2026-12-10T10:00:00.000Z', now)).toBe('Watched by you 13 days ago');
    expect(formatLastWatched('2026-09-10T10:00:00.000Z', now)).toBe('Watched by you 3 months ago');
    expect(formatLastWatched('2024-11-01T10:00:00.000Z', now)).toBe('Watched by you 2 years ago');
  });
});
