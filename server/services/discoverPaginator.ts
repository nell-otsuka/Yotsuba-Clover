import { KeyedQueue } from '../utils/keyedQueue.js';

export const DISCOVER_PAGE_SIZE = 60;
export const MAX_UPSTREAM_PAGES = 500;

const BUFFER_TTL_MS = 3 * 60_000;
const MAX_CACHED_STREAMS = 40;
const PARALLEL_BATCH = 3;
const MAX_BATCHES_PER_REQUEST = 4;

export interface UpstreamPage<T extends { id: string }> {
  items: T[];
  totalPages: number;
  /** Raw upstream entry count before client-side filtering (0 means upstream is exhausted). */
  rawCount?: number;
  /** True when one of multiple upstream streams failed; prevents shrinking totalPages or marking exhausted. */
  partial?: boolean;
  /** True when only the next page is known, not how many there are. */
  isOpenEnded?: boolean;
}

export interface PackedPage<T> {
  items: T[];
  page: number;
  totalPages: number;
}

interface StreamBuffer<T extends { id: string }> {
  createdAt: number;
  items: T[];
  seenIds: Set<string>;
  nextUpstreamPage: number;
  fetchedPages: number;
  upstreamTotalPages: number | null;
  exhausted: boolean;
  isOpenEnded: boolean;
}

/**
 * Packs variable-length upstream pages (20-item TMDB pages that shrink after filtering out
 * people or posterless titles) into exact, full-row pages with zero duplicates across pages.
 */
export class DiscoverPaginator<T extends { id: string }> {
  private readonly buffers = new Map<string, StreamBuffer<T>>();
  private readonly queue = new KeyedQueue();

  constructor(
    private readonly pageSize = DISCOVER_PAGE_SIZE,
    private readonly ttlMs = BUFFER_TTL_MS
  ) {}

  private getBuffer(key: string): StreamBuffer<T> {
    const now = Date.now();
    const existing = this.buffers.get(key);
    if (existing && now - existing.createdAt < this.ttlMs) {
      // Refresh LRU position
      this.buffers.delete(key);
      this.buffers.set(key, existing);
      return existing;
    }

    if (this.buffers.size >= MAX_CACHED_STREAMS) {
      const oldestKey = this.buffers.keys().next().value;
      if (oldestKey !== undefined) this.buffers.delete(oldestKey);
    }

    const fresh: StreamBuffer<T> = {
      createdAt: now,
      items: [],
      seenIds: new Set<string>(),
      nextUpstreamPage: 1,
      fetchedPages: 0,
      upstreamTotalPages: null,
      exhausted: false,
      isOpenEnded: false,
    };
    this.buffers.set(key, fresh);
    return fresh;
  }

  private appendPage(buffer: StreamBuffer<T>, res: UpstreamPage<T>): boolean {
    const clampedTotal = Math.min(MAX_UPSTREAM_PAGES, Math.max(1, res.totalPages || 1));
    buffer.isOpenEnded = Boolean(res.isOpenEnded);
    if (res.isOpenEnded) {
      buffer.upstreamTotalPages = clampedTotal;
    } else if (!res.partial) {
      buffer.upstreamTotalPages =
        buffer.upstreamTotalPages === null
          ? clampedTotal
          : Math.min(buffer.upstreamTotalPages, clampedTotal);
    } else if (buffer.upstreamTotalPages === null) {
      buffer.upstreamTotalPages = clampedTotal;
    }
    buffer.fetchedPages += 1;

    for (const item of res.items) {
      if (!buffer.seenIds.has(item.id)) {
        buffer.seenIds.add(item.id);
        buffer.items.push(item);
      }
    }

    if (res.partial) return true;
    const rawCount = res.rawCount ?? res.items.length;
    return rawCount > 0;
  }

  getPage(
    cacheKey: string,
    page: number,
    fetchUpstream: (upstreamPage: number) => Promise<UpstreamPage<T>>,
    exclude?: (item: T) => boolean
  ): Promise<PackedPage<T>> {
    return this.queue.run(cacheKey, () =>
      this.loadPage(cacheKey, page, fetchUpstream, exclude)
    );
  }

  private async primeBuffer(
    buffer: StreamBuffer<T>,
    fetchUpstream: (upstreamPage: number) => Promise<UpstreamPage<T>>
  ): Promise<void> {
    if (buffer.upstreamTotalPages !== null) return;
    const first = await fetchUpstream(1);
    const hadRaw = this.appendPage(buffer, first);
    buffer.nextUpstreamPage = 2;
    if (!hadRaw || (!first.partial && buffer.nextUpstreamPage > (buffer.upstreamTotalPages ?? 1))) {
      buffer.exhausted = true;
    }
  }

  private shouldJumpPage(
    buffer: StreamBuffer<T>,
    needed: number,
    visibleLength: number,
    avgYield: number
  ): boolean {
    if (buffer.exhausted || buffer.isOpenEnded || buffer.upstreamTotalPages === null) {
      return false;
    }
    const maxSequentialItems = MAX_BATCHES_PER_REQUEST * PARALLEL_BATCH * avgYield;
    return needed - visibleLength > maxSequentialItems;
  }

  private async fetchSequentialBatch(
    buffer: StreamBuffer<T>,
    needed: number,
    visibleLength: number,
    fetchUpstream: (upstreamPage: number) => Promise<UpstreamPage<T>>
  ): Promise<boolean> {
    const totalUpstream = buffer.upstreamTotalPages ?? 1;
    const remaining = totalUpstream - buffer.nextUpstreamPage + 1;
    if (remaining <= 0) {
      buffer.exhausted = true;
      return false;
    }
    const currentAvg = Math.max(5, visibleLength / Math.max(1, buffer.fetchedPages));
    const estimatedNeededPages = Math.ceil((needed - visibleLength) / currentAvg);
    const count = Math.min(PARALLEL_BATCH, remaining, Math.max(1, estimatedNeededPages));
    const pageNums = Array.from({ length: count }, (_, i) => buffer.nextUpstreamPage + i);
    const results = await Promise.all(pageNums.map((num) => fetchUpstream(num)));

    buffer.nextUpstreamPage += count;
    const hitEmpty = results.some((res) => !this.appendPage(buffer, res));
    const anyPartial = results.some((res) => res.partial);
    if (hitEmpty || (!anyPartial && buffer.nextUpstreamPage > (buffer.upstreamTotalPages ?? 1))) {
      buffer.exhausted = true;
    }
    return true;
  }

  private buildPackedPage(buffer: StreamBuffer<T>, visible: T[], safePage: number): PackedPage<T> {
    const totalPages = this.estimateTotalPages(buffer, visible.length, safePage);
    const loadedPages = Math.max(1, Math.ceil(visible.length / this.pageSize));
    const resolvedPage = buffer.exhausted
      ? Math.min(safePage, totalPages)
      : buffer.isOpenEnded
        ? Math.min(safePage, loadedPages)
        : safePage;
    const sliceStart = (resolvedPage - 1) * this.pageSize;
    return {
      items: visible.slice(sliceStart, sliceStart + this.pageSize),
      page: resolvedPage,
      totalPages,
    };
  }

  private async loadPage(
    cacheKey: string,
    page: number,
    fetchUpstream: (upstreamPage: number) => Promise<UpstreamPage<T>>,
    exclude?: (item: T) => boolean
  ): Promise<PackedPage<T>> {
    const safePage = Math.max(1, Math.floor(page) || 1);
    const buffer = this.getBuffer(cacheKey);
    const filter = (list: T[]) => (exclude ? list.filter((item) => !exclude(item)) : list);

    // Prime page 1 first so upstreamTotalPages is known before firing parallel batches
    await this.primeBuffer(buffer, fetchUpstream);

    const needed = safePage * this.pageSize + 1;
    let visible = filter(buffer.items);
    const avgYield =
      buffer.fetchedPages > 0 ? Math.max(1, visible.length / buffer.fetchedPages) : 20;

    // Distant page jump (e.g. jumping straight from page 1 to page 40): fetch a direct window
    if (this.shouldJumpPage(buffer, needed, visible.length, avgYield)) {
      return this.fetchJumpedPage(
        safePage,
        avgYield,
        buffer.upstreamTotalPages!,
        fetchUpstream,
        exclude
      );
    }

    let batches = 0;
    while (visible.length < needed && !buffer.exhausted && batches < MAX_BATCHES_PER_REQUEST) {
      const fetched = await this.fetchSequentialBatch(buffer, needed, visible.length, fetchUpstream);
      if (!fetched) break;
      batches += 1;
      visible = filter(buffer.items);
    }

    return this.buildPackedPage(buffer, visible, safePage);
  }

  private collectJumpedResults(
    results: UpstreamPage<T>[],
    state: { collected: T[]; seen: Set<string>; totalUpstream: number },
    exclude?: (item: T) => boolean
  ): boolean {
    for (const res of results) {
      const clamped = Math.min(MAX_UPSTREAM_PAGES, Math.max(1, res.totalPages || 1));
      state.totalUpstream = Math.min(state.totalUpstream, clamped);
      if ((res.rawCount ?? res.items.length) === 0) return true;
      for (const item of res.items) {
        if (state.seen.has(item.id) || exclude?.(item)) continue;
        state.seen.add(item.id);
        state.collected.push(item);
      }
    }
    return false;
  }

  private async fetchJumpedPage(
    safePage: number,
    avgYield: number,
    upstreamTotalPages: number,
    fetchUpstream: (upstreamPage: number) => Promise<UpstreamPage<T>>,
    exclude?: (item: T) => boolean
  ): Promise<PackedPage<T>> {
    const startIdx = (safePage - 1) * this.pageSize;
    let cursor = Math.min(upstreamTotalPages, Math.max(1, Math.floor(startIdx / avgYield) + 1));
    const state = { collected: [] as T[], seen: new Set<string>(), totalUpstream: upstreamTotalPages };
    let batches = 0;
    let hitEmpty = false;

    while (
      state.collected.length < this.pageSize + 1 &&
      cursor <= state.totalUpstream &&
      batches < MAX_BATCHES_PER_REQUEST
    ) {
      const count = Math.min(PARALLEL_BATCH, state.totalUpstream - cursor + 1);
      const pageNums = Array.from({ length: count }, (_, i) => cursor + i);
      const results = await Promise.all(pageNums.map((num) => fetchUpstream(num)));
      cursor += count;
      batches += 1;
      hitEmpty = this.collectJumpedResults(results, state, exclude);
      if (hitEmpty) break;
    }

    const hasMore = state.collected.length > this.pageSize;
    const exhausted = hitEmpty || cursor > state.totalUpstream;
    const estimated = Math.max(1, Math.ceil((avgYield * state.totalUpstream) / this.pageSize));
    const totalPages = exhausted
      ? hasMore
        ? safePage + 1
        : Math.max(1, safePage)
      : Math.max(safePage + 1, estimated);

    return {
      items: state.collected.slice(0, this.pageSize),
      page: safePage,
      totalPages: Math.min(MAX_UPSTREAM_PAGES, totalPages),
    };
  }

  private estimateTotalPages(
    buffer: StreamBuffer<T>,
    visibleCount: number,
    requestedPage: number
  ): number {
    if (buffer.exhausted) {
      return Math.max(1, Math.ceil(visibleCount / this.pageSize));
    }
    if (buffer.isOpenEnded) return Math.max(1, Math.ceil((visibleCount + 1) / this.pageSize));
    const upstreamTotal = buffer.upstreamTotalPages ?? 1;
    const yieldPerUpstream = buffer.fetchedPages > 0 ? visibleCount / buffer.fetchedPages : 0;
    const hasMore = visibleCount > requestedPage * this.pageSize;
    if (yieldPerUpstream <= 0) {
      // Heavy exclusion filtered out everything fetched so far, but upstream is not exhausted
      const rawPerUpstream =
        buffer.fetchedPages > 0 ? buffer.items.length / buffer.fetchedPages : 0;
      const fallbackEst =
        rawPerUpstream > 0
          ? Math.ceil((rawPerUpstream * upstreamTotal) / this.pageSize)
          : requestedPage + 1;
      return Math.min(MAX_UPSTREAM_PAGES, Math.max(requestedPage + 1, fallbackEst));
    }

    const estimated = Math.ceil((yieldPerUpstream * upstreamTotal) / this.pageSize);
    const minPages = hasMore ? requestedPage + 1 : requestedPage;
    return Math.min(MAX_UPSTREAM_PAGES, Math.max(minPages, estimated));
  }
}
