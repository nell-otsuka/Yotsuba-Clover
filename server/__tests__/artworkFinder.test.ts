import { describe, expect, it, vi } from 'vitest';
import { findTitleArtwork, searchArtwork } from '../services/artworkFinder.js';

const cover = (name: string) => `https://covers.example/${name}.jpg`;

function setUp(hits: object[], extra: object[] = []) {
  const remoteSearch = vi.fn().mockResolvedValue(hits);
  const external = vi.fn().mockResolvedValue(extra);
  const seerr = {
    isOn: true,
    getArtworkDetail: vi.fn().mockResolvedValue({
      originalTitle: '原題',
      year: 2009,
      ids: { Imdb: 'tt1' },
      images: [],
    }),
    search: vi.fn().mockResolvedValue({
      items: [{ title: 'Found', year: '2012', backdrop: 'https://image.example/t/p/w1280/b.jpg' }],
    }),
  };
  return { remoteSearch, external, deps: { jellyfin: { remoteSearch }, seerr, external } as never };
}

const title = { mediaType: 'tv' as const, tmdbId: 5, name: 'Story' };

describe('Artwork of a title with a common name', () => {
  it('searches with the original title and leaves out hits with another id', async () => {
    const { deps, remoteSearch } = setUp([
      { ImageUrl: cover('same'), SearchProviderName: 'A', ProviderIds: { Imdb: 'tt1' } },
      { ImageUrl: cover('other'), SearchProviderName: 'A', ProviderIds: { Imdb: 'tt2' } },
      { ImageUrl: cover('sequel'), SearchProviderName: 'B', ProductionYear: 2012 },
    ]);
    const images = await findTitleArtwork(deps, 'token', title, 'Primary');
    expect(remoteSearch).toHaveBeenCalledWith('token', 'tv', { name: '原題', tmdbId: 5 });
    expect(images.map((image) => image.url)).toEqual([cover('same'), cover('sequel')]);
  });

  it('keeps only the same year when a source answers with a long list', async () => {
    const { deps } = setUp(
      Array.from({ length: 12 }, (_, i) => ({
        ImageUrl: cover(String(i)),
        SearchProviderName: 'A',
        ProductionYear: 2000 + i,
      }))
    );
    const images = await findTitleArtwork(deps, 'token', title, 'Primary');
    expect(images.map((image) => image.url)).toEqual([cover('9')]);
  });
});

describe('When the main sources do not answer', () => {
  const down = () => {
    const setup = setUp([]);
    setup.remoteSearch.mockRejectedValue(new Error('Jellyfin does not answer'));
    return setup;
  };

  it('says so instead of finding nothing', async () => {
    await expect(searchArtwork(down().deps, 'token', 'Found', 'Primary')).rejects.toThrow('does not answer');
  });

  it('still shows what the others found', async () => {
    const { deps, external } = down();
    external.mockResolvedValue([{ url: cover('extra'), provider: 'AniList' }]);
    expect(await searchArtwork(deps, 'token', 'Found', 'Primary')).toHaveLength(1);
  });

  it('finds nothing when one of them answered with nothing', async () => {
    expect(await findTitleArtwork(down().deps, 'token', title, 'Primary')).toEqual([]);
  });
});

describe('Artwork search by name', () => {
  it('finds covers of series and movies once, and says which title they belong to', async () => {
    const { deps, remoteSearch } = setUp([
      { ImageUrl: cover('a'), Name: 'Found', ProductionYear: 2012 },
    ]);
    const images = await searchArtwork(deps, 'token', 'Found', 'Primary');
    expect(remoteSearch.mock.calls.map((call) => call[1])).toEqual(['tv', 'movie']);
    expect(images).toMatchObject([{ url: cover('a'), caption: 'Found (2012)' }]);
  });

  it('finds backgrounds in full size and merges external backdrop sources', async () => {
    const extBanner = {
      url: 'https://banner.example/bg.jpg',
      thumbnailUrl: 'https://banner.example/bg.jpg',
      provider: 'AniList',
      width: 0,
      height: 0,
      rating: 0,
    };
    const images = await searchArtwork(setUp([], [extBanner]).deps, 'token', 'Found', 'Backdrop');
    expect(images.map((i) => i.url)).toEqual([
      'https://image.example/t/p/original/b.jpg',
      'https://banner.example/bg.jpg',
    ]);
  });

  it('merges external backdrop sources for single-title lookups', async () => {
    const extBg = {
      url: 'https://tvmaze.example/bg.jpg',
      thumbnailUrl: 'https://tvmaze.example/bg-sm.jpg',
      provider: 'TVMaze',
      width: 1920,
      height: 1080,
      rating: 0,
    };
    const images = await findTitleArtwork(setUp([], [extBg]).deps, 'token', title, 'Backdrop');
    expect(images).toEqual([extBg]);
  });
});
