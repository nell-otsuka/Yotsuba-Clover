import { describe, expect, it } from 'vitest';
import { FULL_HOST, readFeatures } from '../features';
import {
  AppRoute,
  canAccessRoute,
  DEFAULT_COLLECTION_QUERY,
  DEFAULT_DISCOVER_QUERY,
  DEFAULT_ROUTE,
  formatRoute,
  homeRoute,
  parseRoute,
  parseTmdbItemId,
  routeForTab,
  routeToActiveTab,
} from '../routes';

describe('parseRoute & formatRoute', () => {
  it('leaves it to the host which collection the root is', () => {
    const parsed = parseRoute('/');
    expect(parsed.canonical).toBe(false);
    expect(parsed.route).toEqual(DEFAULT_ROUTE);
    expect(canAccessRoute(parsed.route, true, readFeatures(FULL_HOST))).toBe(false);
  });

  it('parses and formats collection routes with filters, sorting, direction, and page', () => {
    const parsed = parseRoute(
      '/movies',
      '?status=ready&genre=Sci-Fi&season=2026-spring&release=finished&sort=rating&dir=asc&page=3'
    );
    expect(parsed.canonical).toBe(true);
    expect(parsed.route).toEqual({
      kind: 'collection',
      id: 'movies',
      query: {
        status: 'ready',
        genre: 'Sci-Fi',
        season: '2026-spring',
        release: 'finished',
        list: 'all',
        sort: 'rating',
        dir: 'asc',
        page: 3,
      },
    });
    expect(formatRoute(parsed.route)).toBe(
      '/movies?status=ready&genre=Sci-Fi&season=2026-spring&release=finished&sort=rating&dir=asc&page=3'
    );

    const bySize = parseRoute('/anime', '?sort=size');
    expect(bySize.canonical).toBe(true);
    expect(bySize.route).toEqual({
      kind: 'collection',
      id: 'anime',
      query: { ...DEFAULT_COLLECTION_QUERY, sort: 'size' },
    });
    expect(formatRoute(bySize.route)).toBe('/anime?sort=size');
  });

  it('omits default collection query params in canonical URLs', () => {
    const parsed = parseRoute('/tv', '?status=all&genre=All&sort=added&dir=desc&page=1');
    expect(parsed.canonical).toBe(false);
    expect(parsed.route).toEqual({
      kind: 'collection',
      id: 'tv',
      query: DEFAULT_COLLECTION_QUERY,
    });
    expect(formatRoute(parsed.route)).toBe('/tv');

    const legacyRecent = parseRoute('/tv', '?sort=recent');
    expect(legacyRecent.canonical).toBe(false);
    expect(legacyRecent.route).toEqual({
      kind: 'collection',
      id: 'tv',
      query: DEFAULT_COLLECTION_QUERY,
    });
  });

  it('falls back invalid collection query values to defaults', () => {
    const parsed = parseRoute(
      '/anime',
      '?status=bogus&season=2026-monsoon&release=soon&sort=nope&page=-2'
    );
    expect(parsed.canonical).toBe(false);
    expect(parsed.route).toEqual({
      kind: 'collection',
      id: 'anime',
      query: DEFAULT_COLLECTION_QUERY,
    });
  });

  it('parses and formats discover routes with tab, sort, dir, status, query, library, and page', () => {
    const parsed = parseRoute(
      '/discover',
      '?tab=anime&season=2027&release=upcoming&sort=rating&dir=asc&q=frieren&library=not-in-library&page=2'
    );
    expect(parsed.canonical).toBe(true);
    expect(parsed.route).toEqual({
      kind: 'discover',
      query: {
        tab: 'anime',
        genre: 'All',
        season: '2027',
        release: 'upcoming',
        list: 'all',
        sort: 'rating',
        dir: 'asc',
        q: 'frieren',
        library: 'not-in-library',
        page: 2,
      },
    });
    expect(formatRoute(parsed.route)).toBe(
      '/discover?tab=anime&season=2027&release=upcoming&sort=rating&dir=asc&q=frieren&library=not-in-library&page=2'
    );

    const legacy = parseRoute('/discover', '?hideInLibrary=1');
    expect(legacy.canonical).toBe(false);
    expect(legacy.route).toEqual({
      kind: 'discover',
      query: { ...DEFAULT_DISCOVER_QUERY, library: 'not-in-library' },
    });

    // Addresses from before: the genre is gone, and `all` is no tab any more
    expect(parseRoute('/discover', '?tab=all&genre=Drama').route).toEqual({
      kind: 'discover',
      query: DEFAULT_DISCOVER_QUERY,
    });
    expect(formatRoute(parseRoute('/discover', '?tab=tv&sort=newest').route)).toBe(
      '/discover?tab=tv&sort=newest'
    );
    expect(DEFAULT_DISCOVER_QUERY.sort).toBe('popular');
    expect(DEFAULT_DISCOVER_QUERY.dir).toBe('desc');
    expect(DEFAULT_DISCOVER_QUERY.release).toBe('all');
  });

  it('keeps the AniList status in the address', () => {
    for (const address of ['/anime?list=planning', '/discover?tab=anime&list=repeating']) {
      const { route, canonical } = parseRoute(...(address.split(/(?=\?)/) as [string, string]));
      expect(canonical).toBe(true);
      expect(formatRoute(route)).toBe(address);
    }
    expect(parseRoute('/anime', '?list=nonsense').route).toMatchObject({ query: { list: 'all' } });
  });

  it('parses top-level utility routes', () => {
    expect(parseRoute('/schedule')).toEqual({ route: { kind: 'schedule' }, canonical: true });
    const anime = { kind: 'schedule', collection: 'anime' } as const;
    expect(parseRoute(formatRoute(anime))).toEqual({ route: anime, canonical: true });
    expect(parseRoute('/downloads')).toEqual({ route: { kind: 'downloads' }, canonical: true });
    expect(parseRoute('/system')).toEqual({ route: { kind: 'system' }, canonical: true });
    expect(parseRoute('/system/storage')).toEqual({
      route: { kind: 'system', tab: 'storage' },
      canonical: true,
    });
  });

  it('parses settings routes and defaults bare /settings to profile', () => {
    const bare = parseRoute('/settings');
    expect(bare).toEqual({ route: { kind: 'settings', section: 'profile' }, canonical: false });
    expect(formatRoute(bare.route)).toBe('/settings/profile');

    expect(parseRoute('/settings/syncplay')).toEqual({
      route: { kind: 'settings', section: 'syncplay' },
      canonical: true,
    });
    // Addresses of older versions
    expect(parseRoute('/settings/general')).toEqual({
      route: { kind: 'settings', section: 'downloads' },
      canonical: false,
    });
    expect(parseRoute('/settings/unknown')).toEqual({
      route: DEFAULT_ROUTE,
      canonical: false,
      isUnknown: true,
    });
  });

  it('parses and encodes title and watch routes', () => {
    const title = parseRoute('/title/jf-abc123');
    expect(title).toEqual({ route: { kind: 'title', itemId: 'jf-abc123' }, canonical: true });
    expect(formatRoute(title.route)).toBe('/title/jf-abc123');
    for (const season of [0, 2, 'all'] as const) {
      const route = { kind: 'title', itemId: 'jf-abc123', season } as const;
      const url = `/title/jf-abc123?s=${season}`;
      expect(formatRoute(route)).toBe(url);
      expect(parseRoute('/title/jf-abc123', `?s=${season}`)).toEqual({ route, canonical: true });
    }

    const watchMovie = parseRoute('/watch/jf-movie1');
    expect(watchMovie).toEqual({
      route: { kind: 'watch', itemId: 'jf-movie1', season: undefined, episode: undefined },
      canonical: true,
    });
    expect(formatRoute(watchMovie.route)).toBe('/watch/jf-movie1');

    const watchEp = parseRoute('/watch/jf-series1', '?s=2&e=5');
    expect(watchEp).toEqual({
      route: { kind: 'watch', itemId: 'jf-series1', season: 2, episode: 5 },
      canonical: true,
    });
    expect(formatRoute(watchEp.route)).toBe('/watch/jf-series1?s=2&e=5');

    const watchSpecial = parseRoute('/watch/jf-series1', '?s=0&e=1');
    expect(watchSpecial).toEqual({
      route: { kind: 'watch', itemId: 'jf-series1', season: 0, episode: 1 },
      canonical: true,
    });
    expect(formatRoute(watchSpecial.route)).toBe('/watch/jf-series1?s=0&e=1');

    expect(parseRoute('/watch/jf-series1', '?s=1&e=0').route).toMatchObject({ episode: 0 });

    const watchInvalidEp = parseRoute('/watch/jf-series1', '?s=0&e=-1');
    expect(watchInvalidEp).toEqual({
      route: { kind: 'watch', itemId: 'jf-series1', season: 0, episode: undefined },
      canonical: false,
    });
    expect(formatRoute(watchInvalidEp.route)).toBe('/watch/jf-series1?s=0');

    const watchNegativeSeason = parseRoute('/watch/jf-series1', '?s=-1&e=2');
    expect(watchNegativeSeason).toEqual({
      route: { kind: 'watch', itemId: 'jf-series1', season: undefined, episode: 2 },
      canonical: false,
    });
    expect(formatRoute(watchNegativeSeason.route)).toBe('/watch/jf-series1?e=2');
  });

  it('canonicalizes trailing slashes', () => {
    const anime = parseRoute('/anime/');
    expect(anime.canonical).toBe(false);
    expect(anime.route).toEqual({
      kind: 'collection',
      id: 'anime',
      query: DEFAULT_COLLECTION_QUERY,
    });
    expect(formatRoute(anime.route)).toBe('/anime');

    const title = parseRoute('/title/123/');
    expect(title.canonical).toBe(false);
    expect(title.route).toEqual({ kind: 'title', itemId: '123' });
    expect(formatRoute(title.route)).toBe('/title/123');
  });

  it('routes unknown paths and malformed encoding to the start page', () => {
    expect(parseRoute('/does-not-exist')).toMatchObject({ route: DEFAULT_ROUTE, isUnknown: true });
    expect(parseRoute('/anime/extra')).toMatchObject({ route: DEFAULT_ROUTE, isUnknown: true });
    expect(parseRoute('/title/%E0%A4%A')).toMatchObject({ route: DEFAULT_ROUTE, isUnknown: true });
  });
});

describe('canAccessRoute', () => {
  const everything = readFeatures(FULL_HOST);

  it('closes the pages of services this host does not use', () => {
    const jellyfinOnly = readFeatures({ ...FULL_HOST, services: [] });
    const closed: AppRoute[] = [
      { kind: 'discover', query: DEFAULT_DISCOVER_QUERY },
      { kind: 'downloads' },
      { kind: 'schedule' },
      { kind: 'settings', section: 'syncplay' },
      { kind: 'settings', section: 'anilist' },
    ];
    for (const r of closed) expect(canAccessRoute(r, true, jellyfinOnly)).toBe(false);
    expect(canAccessRoute({ kind: 'system' }, true, jellyfinOnly)).toBe(true);
    expect(canAccessRoute(homeRoute(jellyfinOnly), true, jellyfinOnly)).toBe(true);
  });

  it('allows admins and moderators everywhere', () => {
    const adminRoutes: AppRoute[] = [
      { kind: 'discover', query: DEFAULT_DISCOVER_QUERY },
      { kind: 'downloads' },
      { kind: 'system' },
      { kind: 'settings', section: 'users' },
      { kind: 'settings', section: 'library' },
    ];
    for (const r of adminRoutes) {
      expect(canAccessRoute(r, true, everything)).toBe(true);
    }
  });

  it('blocks watchers from admin pages and admin settings sections', () => {
    expect(
      canAccessRoute({ kind: 'discover', query: DEFAULT_DISCOVER_QUERY }, false, everything)
    ).toBe(false);
    expect(canAccessRoute({ kind: 'downloads' }, false, everything)).toBe(false);
    expect(canAccessRoute({ kind: 'system' }, false, everything)).toBe(false);
    expect(canAccessRoute({ kind: 'settings', section: 'users' }, false, everything)).toBe(false);
    expect(canAccessRoute({ kind: 'settings', section: 'downloads' }, false, everything)).toBe(false);
    expect(canAccessRoute({ kind: 'settings', section: 'profile' }, false, everything)).toBe(true);
    expect(canAccessRoute({ kind: 'schedule' }, false, everything)).toBe(true);
    expect(canAccessRoute(homeRoute(everything), false, everything)).toBe(true);
  });
});

describe('route helpers', () => {
  it('builds fresh routes for sidebar tabs without filters', () => {
    expect(formatRoute(routeForTab('anime'))).toBe('/anime');
    expect(formatRoute(routeForTab('late-night'))).toBe('/collection/late-night');
    expect(parseRoute('/collection/late-night')).toEqual({
      route: routeForTab('late-night'),
      canonical: true,
    });
    expect(formatRoute(routeForTab('discover'))).toBe('/discover');
    expect(formatRoute(routeForTab('settings'))).toBe('/settings/profile');
  });

  it('maps routes back to sidebar active tabs', () => {
    expect(routeToActiveTab({ kind: 'title', itemId: 'jf-1' }, 'movies')).toBe('movies');
    expect(routeToActiveTab({ kind: 'watch', itemId: 'jf-1' }, 'tv')).toBe('tv');
    expect(routeToActiveTab({ kind: 'settings', section: 'anilist' })).toBe('settings');
  });

  it('parses TMDB item ids safely', () => {
    expect(parseTmdbItemId('tmdb-tv-12345')).toEqual({ mediaType: 'tv', tmdbId: 12345 });
    expect(parseTmdbItemId('tmdb-movie-99')).toEqual({ mediaType: 'movie', tmdbId: 99 });
    expect(parseTmdbItemId('jf-12345')).toBeNull();
    expect(parseTmdbItemId('tmdb-tv-0')).toBeNull();
  });
});
