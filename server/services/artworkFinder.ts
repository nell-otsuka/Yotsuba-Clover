import {
  fetchExternalArtwork,
  type ExternalArtworkQuery,
} from './artworkSources.js';
import type { JellyfinClient, RemoteSearchHit } from './jellyfinClient.js';
import type { SeerrClient } from './seerrClient.js';
import type { ArtworkMediaType, ArtworkSlot } from '../store/artworkStore.js';

export interface ArtworkOption {
  url: string;
  thumbnailUrl: string;
  provider: string;
  width: number;
  height: number;
  /** Missing when the source does not say it. An empty text means a picture without words. */
  language?: string;
  rating: number;
  /** The title a picture belongs to, when it was found by name. */
  caption?: string;
}

export type ExternalArtworkFetcher = (
  query: ExternalArtworkQuery,
  type: ArtworkSlot
) => Promise<ArtworkOption[]>;

interface Deps {
  jellyfin: Pick<JellyfinClient, 'remoteSearch'>;
  seerr: Pick<SeerrClient, 'getArtworkDetail' | 'search'>;
  external?: ExternalArtworkFetcher;
}

/** With more hits than this from one source, the name is too common to trust. */
const MAX_TRUSTED_HITS = 10;

function describeTitle(name?: string, year?: number | string | null): string | undefined {
  return name && year ? `${name} (${year})` : name || year?.toString();
}

function toOption(hit: RemoteSearchHit): ArtworkOption {
  const url = hit.ImageUrl?.trim() ?? '';
  return {
    url,
    thumbnailUrl: url,
    provider: hit.SearchProviderName?.trim() || 'Remote',
    width: 0,
    height: 0,
    rating: 0,
    caption: describeTitle(hit.Name?.trim(), hit.ProductionYear),
  };
}

export function uniqueImages(options: ArtworkOption[]): ArtworkOption[] {
  const seen = new Set<string>();
  return options.filter(({ url }) => {
    if (!/^https?:\/\//i.test(url) || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

/** Leaves out other titles that only share a word with the wanted one. */
function keepSameTitle(
  hits: RemoteSearchHit[],
  wanted: { ids: Record<string, string>; year?: number }
): RemoteSearchHit[] {
  const perSource = new Map<string | undefined, number>();
  for (const { SearchProviderName: source } of hits) {
    perSource.set(source, (perSource.get(source) ?? 0) + 1);
  }
  return hits.filter((hit) => {
    const known = Object.entries(wanted.ids).filter(([source]) => hit.ProviderIds?.[source]);
    if (known.length > 0) return known.some(([source, id]) => hit.ProviderIds?.[source] === id);
    if (perSource.get(hit.SearchProviderName)! <= MAX_TRUSTED_HITS) return true;
    return Boolean(wanted.year) && hit.ProductionYear === wanted.year;
  });
}

/** Artwork of one title. Searches with the original title, because translated ones are often vague. */
export async function findTitleArtwork(
  { jellyfin, seerr, external = fetchExternalArtwork }: Deps,
  token: string,
  title: { mediaType: ArtworkMediaType; tmdbId: number; name: string },
  type: ArtworkSlot
): Promise<ArtworkOption[]> {
  const detail = await seerr
    .getArtworkDetail(title.mediaType, title.tmdbId, type)
    .catch(() => null);
  const ids = { ...detail?.ids, Tmdb: String(title.tmdbId) };
  const extPromise = external(
    {
      name: title.name,
      originalName: detail?.originalTitle,
      mediaType: title.mediaType,
      year: detail?.year,
      ids,
      exact: true,
    },
    type
  ).catch(() => []);

  if (type === 'Backdrop') {
    const extra = await extPromise;
    return uniqueImages([...(detail?.images ?? []), ...extra]);
  }

  const [hits, extra] = await Promise.all([
    jellyfin
      .remoteSearch(token, title.mediaType, {
        name: detail?.originalTitle || title.name,
        tmdbId: title.tmdbId,
      })
      .catch(() => []),
    extPromise,
  ]);
  const same = keepSameTitle(hits, { ids, year: detail?.year });
  return uniqueImages([...(detail?.images ?? []), ...same.map(toOption), ...extra]);
}

/** Artwork of every series and movie that matches the typed name. */
export async function searchArtwork(
  { jellyfin, seerr, external = fetchExternalArtwork }: Deps,
  token: string,
  name: string,
  type: ArtworkSlot
): Promise<ArtworkOption[]> {
  const extPromise = external({ name, exact: false }, type).catch(() => []);
  if (type === 'Backdrop') {
    const [{ items }, extra] = await Promise.all([
      seerr.search(name).catch(() => ({ items: [] })),
      extPromise,
    ]);
    return uniqueImages([
      ...items.map((item) => ({
        url: item.backdrop.replace('/t/p/w1280/', '/t/p/original/'),
        thumbnailUrl: item.backdrop.replace('/t/p/w1280/', '/t/p/w780/'),
        provider: 'TheMovieDb',
        width: 0,
        height: 0,
        rating: 0,
        caption: describeTitle(item.title, item.year),
      })),
      ...extra,
    ]);
  }
  const [series, movies, extra] = await Promise.all([
    jellyfin.remoteSearch(token, 'tv', { name }).catch(() => []),
    jellyfin.remoteSearch(token, 'movie', { name }).catch(() => []),
    extPromise,
  ]);
  return uniqueImages([...series, ...movies].map(toOption).concat(extra));
}
