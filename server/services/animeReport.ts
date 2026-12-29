import type { AnimeIds } from './animeIds.js';
import type { ListSite } from './animeList.js';
import { type PlacedSeries, placeSeries, type SeriesEpisode } from './animePlaces.js';
import type { JellyfinItemDto } from './jellyfinClient.js';
import type { LoadedLibrary } from './libraryLoader.js';

interface ReportedSeries {
  title: string;
  /** The AniList entries that have something installed. */
  entries: number[];
  episodes: number;
  /** Episodes no entry has. */
  unplaced: SeriesEpisode[];
  /** Specials without an entry of their own. They will be shown with the main entry. */
  specials: SeriesEpisode[];
  /** Episodes two entries have. */
  doubled: (SeriesEpisode & { ids: number[] })[];
}

export interface AnimeReport {
  series: ReportedSeries[];
  movies: { title: string; entry: number | null }[];
}

type Ids = Pick<AnimeIds, 'load' | 'listByShow' | 'listEntries'>;

/** A file can hold several episodes. */
function listInstalled(items: JellyfinItemDto[]): SeriesEpisode[] {
  const keys = new Map<string, SeriesEpisode>();
  for (const { LocationType, ParentIndexNumber, IndexNumber, IndexNumberEnd } of items) {
    if (LocationType === 'Virtual' || IndexNumber === undefined) continue;
    const season = ParentIndexNumber ?? 1;
    for (let number = IndexNumber; number <= Math.max(IndexNumber, IndexNumberEnd ?? 0); number += 1) {
      keys.set(`${season}:${number}`, { season, number });
    }
  }
  return [...keys.values()].sort((a, b) => a.season - b.season || a.number - b.number);
}

/** Sonarr counts seasons like TheTVDB. TMDB is for series that are only known there. */
function placeInstalled(item: JellyfinItemDto, episodes: SeriesEpisode[], ids: Ids): PlacedSeries<SeriesEpisode> {
  const sites: [ListSite, string | undefined][] = [
    ['tvdb', item.ProviderIds?.Tvdb],
    ['tmdb', item.ProviderIds?.Tmdb],
  ];
  for (const [site, given] of sites) {
    const id = Number(given || 0);
    const entries = id > 0 ? ids.listByShow(site, id) : [];
    if (entries.length > 0) return placeSeries({ site, id }, episodes, entries);
  }
  return placeSeries({ site: 'tvdb', id: 0 }, episodes, []);
}

/** How the anime in the library divides into AniList entries, and what does not fit. */
export async function reportAnime(libraries: LoadedLibrary[], ids: Ids): Promise<AnimeReport> {
  await ids.load();
  const report: AnimeReport = { series: [], movies: [] };
  for (const { items, episodesBySeries } of libraries) {
    for (const item of items) {
      if (item.Type === 'Movie') {
        const [entry = null] = ids.listEntries(`movie:${item.ProviderIds?.Tmdb ?? 0}`);
        report.movies.push({ title: item.Name, entry });
        continue;
      }
      const episodes = listInstalled(episodesBySeries.get(item.Id) ?? []);
      const { owners, unplaced, specials, doubled } = placeInstalled(item, episodes, ids);
      report.series.push({
        title: item.Name,
        entries: [...new Set([...owners.values()].map(({ id }) => id))],
        episodes: episodes.length,
        unplaced,
        specials,
        doubled: doubled.map(({ episode, ids: both }) => ({ ...episode, ids: both })),
      });
    }
  }
  return report;
}
