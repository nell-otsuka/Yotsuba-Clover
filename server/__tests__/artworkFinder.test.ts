import { describe, expect, it, vi } from 'vitest';
import { findTitleArtwork, searchArtwork } from '../services/artworkFinder.js';

const cover = (name: string) => `https://covers.example/${name}.jpg`;

function setUp(hits: object[]) {
  const remoteSearch = vi.fn().mockResolvedValue(hits);
  const seerr = {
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
  return { remoteSearch, deps: { jellyfin: { remoteSearch }, seerr } as never };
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

describe('Artwork search by name', () => {
  it('finds covers of series and movies once, and says which title they belong to', async () => {
    const { deps, remoteSearch } = setUp([
      { ImageUrl: cover('a'), Name: 'Found', ProductionYear: 2012 },
    ]);
    const images = await searchArtwork(deps, 'token', 'Found', 'Primary');
    expect(remoteSearch.mock.calls.map((call) => call[1])).toEqual(['tv', 'movie']);
    expect(images).toMatchObject([{ url: cover('a'), caption: 'Found · 2012' }]);
  });

  it('finds backgrounds in full size', async () => {
    const images = await searchArtwork(setUp([]).deps, 'token', 'Found', 'Backdrop');
    expect(images[0].url).toBe('https://image.example/t/p/original/b.jpg');
  });
});
