import { describe, expect, it, vi } from 'vitest';
import { DiscoverPaginator } from '../services/discoverPaginator.js';

interface FakeItem {
  id: string;
}

function makeItems(page: number, count = 20): FakeItem[] {
  return Array.from({ length: count }, (_, i) => ({ id: `item-${page}-${i}` }));
}

describe('DiscoverPaginator', () => {
  it('serializes concurrent getPage calls per cacheKey without duplicate upstream fetches', async () => {
    const paginator = new DiscoverPaginator<FakeItem>(20);
    const fetchedPages: number[] = [];

    const fetchUpstream = vi.fn(async (page: number) => {
      fetchedPages.push(page);
      await new Promise((resolve) => setTimeout(resolve, page === 1 ? 25 : 5));
      return { items: makeItems(page), totalPages: 5, rawCount: 20 };
    });

    const [p1, p2] = await Promise.all([
      paginator.getPage('movies:action', 1, fetchUpstream),
      paginator.getPage('movies:action', 2, fetchUpstream),
    ]);

    expect(p1.page).toBe(1);
    expect(p1.items).toHaveLength(20);
    expect(p2.page).toBe(2);
    expect(p2.items).toHaveLength(20);
    // Page 1 must be fetched only once even with concurrent callers
    expect(fetchedPages.filter((p) => p === 1)).toHaveLength(1);
    // Zero overlap between page 1 and page 2
    const ids1 = new Set(p1.items.map((i) => i.id));
    expect(p2.items.some((i) => ids1.has(i.id))).toBe(false);
  });

  it('does not report totalPages: 1 when heavy exclusion empties fetched pages before upstream exhaustion', async () => {
    const paginator = new DiscoverPaginator<FakeItem>(20);
    const fetchUpstream = vi.fn(async (page: number) => ({
      items: makeItems(page),
      totalPages: 50,
      rawCount: 20,
    }));

    const res = await paginator.getPage(
      'movies:excluded',
      1,
      fetchUpstream,
      () => true
    );

    expect(res.items).toHaveLength(0);
    expect(res.totalPages).toBeGreaterThan(1);
  });

  it('keeps totalPages above safePage when a jumped page hits batch cap before exhaustion', async () => {
    const paginator = new DiscoverPaginator<FakeItem>(60);
    const fetchUpstream = vi.fn(async (page: number) => ({
      items: makeItems(page, 20),
      totalPages: 200,
      rawCount: 20,
    }));

    const res = await paginator.getPage(
      'movies:jump',
      10,
      fetchUpstream,
      (item) => Number(item.id.split('-')[2]) > 3
    );

    expect(res.page).toBe(10);
    expect(res.totalPages).toBeGreaterThan(10);
  });
});
