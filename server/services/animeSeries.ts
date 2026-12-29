import type { AnimeFactsStore } from '../store/animeFactsStore.js';
import type { AnimeIds, ShowEntry } from './animeIds.js';
import type { AnimeLinks } from './animeLinks.js';
import type { ListSite } from './animeList.js';
import { type PlacedSeries, placeSeries } from './animePlaces.js';
import { countOn, type DatedEpisode } from './animeStart.js';

export interface SeriesIds {
  tvdb?: number;
  tmdb?: number;
}

/** Divides a series between its AniList entries, those that no list has included. */
export class AnimeSeries {
  constructor(
    private readonly ids: Pick<AnimeIds, 'listByShow'>,
    private readonly links: Pick<AnimeLinks, 'get' | 'listOwn' | 'findStart'>,
    private readonly facts: Pick<AnimeFactsStore, 'get'>
  ) {}

  /** Whether any entry belongs to a series, for what does not need to know its episodes. */
  isLinked(site: ListSite, series: SeriesIds): boolean {
    const own = this.links.listOwn(`tv:${series.tmdb ?? 0}`);
    return own.length > 0 || this.listEntries(site, series, []).length > 0;
  }

  /** `site` is whose numbers the episodes have. */
  place<Episode extends DatedEpisode>(
    site: ListSite,
    series: SeriesIds,
    episodes: Episode[]
  ): PlacedSeries<Episode> {
    const id = series[site] ?? 0;
    return placeSeries({ site, id }, episodes, this.listEntries(site, series, episodes));
  }

  /** The entries of a series with their places. Episodes are only needed for what no list has. */
  listEntries(site: ListSite, series: SeriesIds, episodes: DatedEpisode[]): ShowEntry[] {
    const id = series[site] ?? 0;
    if (id <= 0) return [];
    const key = `tv:${series.tmdb ?? 0}`;
    const own = this.links.listOwn(key);
    // An entry that an admin moved to another title is no longer here
    const listed = this.ids.listByShow(site, id).filter((entry) => {
      const link = this.links.get(entry.id);
      return !own.includes(entry.id) && (link?.source !== 'admin' || link.key === key);
    });
    const found = own.flatMap((entryId) => {
      const facts = this.facts.get(entryId);
      const start = facts && this.links.findStart(entryId, site, episodes, facts.startDate);
      return start ? [{ id: entryId, places: countOn({ site, id }, start, episodes, facts.episodes) }] : [];
    });
    return [...listed, ...found];
  }
}
