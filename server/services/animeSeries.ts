import type { AnimeFactsStore } from '../store/animeFactsStore.js';
import type { AnimeIds, ShowEntry } from './animeIds.js';
import type { AnimeLinks } from './animeLinks.js';
import type { ListSite } from './animeList.js';
import { type PlacedSeries, placeSeries } from './animePlaces.js';
import { countOn, type DatedEpisode, findStartByDay, goOn } from './animeStart.js';

const OTHER_SITE = { tvdb: 'tmdb', tmdb: 'tvdb' } as const;

export interface SeriesIds {
  tvdb?: number;
  tmdb?: number;
}

/** Divides a series between its AniList entries, those that no list has included. */
export class AnimeSeries {
  constructor(
    private readonly ids: Pick<AnimeIds, 'listByShow'>,
    private readonly links: Pick<AnimeLinks, 'get' | 'listOwn' | 'findStart' | 'getStart' | 'setStart'>,
    private readonly facts: Pick<AnimeFactsStore, 'get'>
  ) {}

  /** Whether any entry belongs to a series, for what does not need to know its episodes. */
  isLinked(site: ListSite, series: SeriesIds): boolean {
    const own = this.links.listOwn(`tv:${series.tmdb ?? 0}`);
    return own.length > 0 || this.listEntries(site, series, []).length > 0;
  }

  /** Every entry of a series in Sonarr, also announced ones without any episode. */
  listIds(series: SeriesIds): number[] {
    const listed = this.listEntries('tvdb', series, []).map((entry) => entry.id);
    return [...new Set([...listed, ...this.links.listOwn(`tv:${series.tmdb ?? 0}`)])];
  }

  /** `site` is whose numbers the episodes have. `isFull`: these are all that it knows. */
  place<Episode extends DatedEpisode>(
    site: ListSite,
    series: SeriesIds,
    episodes: Episode[],
    isFull = false
  ): PlacedSeries<Episode> {
    const id = series[site] ?? 0;
    return placeSeries({ site, id }, episodes, this.listEntries(site, series, episodes, isFull));
  }

  /** The entries of a series with their places. Episodes are only needed for what no list has. */
  listEntries(site: ListSite, series: SeriesIds, episodes: DatedEpisode[], isFull = false): ShowEntry[] {
    const id = series[site] ?? 0;
    if (id <= 0) return [];
    const key = `tv:${series.tmdb ?? 0}`;
    const own = this.links.listOwn(key);
    const isOwn = (entry: ShowEntry) => own.includes(entry.id) && this.links.get(entry.id)?.source !== 'show';
    // An entry that an admin moved to another title is no longer here
    const listed = this.ids.listByShow(site, id).filter((entry) => {
      const link = this.links.get(entry.id);
      return !isOwn(entry) && (link?.source !== 'admin' || link.key === key);
    });
    const known = new Set([...listed.map((entry) => entry.id), ...own]);
    const elsewhere = this.listElsewhere(site, series).filter((entry) => !known.has(entry.id));
    const found = own.filter((entryId) => !listed.some((entry) => entry.id === entryId)).flatMap((entryId) => {
      const facts = this.facts.get(entryId);
      const start = facts && this.links.findStart(entryId, site, episodes, facts.startDate);
      return start ? [{ id: entryId, places: countOn({ site, id }, start, episodes, facts.episodes) }] : [];
    });
    const all = [...listed, ...elsewhere].map((entry) => this.correct(entry, { site, id }, episodes, isFull));
    return goOn({ site, id }, [...all, ...found], episodes, (entryId) => this.facts.get(entryId), isFull);
  }

  /** Entries of the series that the list only has with the numbers of the other site. */
  private listElsewhere(site: ListSite, series: SeriesIds): ShowEntry[] {
    const other = OTHER_SITE[site];
    const isRegular = ({ places }: ShowEntry) =>
      places.every((place) => place.site !== site) &&
      places.some((place) => place.show === series[other] && place.season > 0);
    return this.ids
      .listByShow(other, series[other] ?? 0)
      .filter((entry) => isRegular(entry) && this.links.get(entry.id)?.key === `tv:${series.tmdb ?? 0}`);
  }

  /**
   * The list can say another season than the site has now, mostly before one begins. Without any
   * episode there, the day it starts tells where it is. Installed files alone cannot tell, so they
   * go by what was found with the full list.
   */
  private correct(
    entry: ShowEntry,
    show: { site: ListSite; id: number },
    episodes: DatedEpisode[],
    isFull: boolean
  ): ShowEntry {
    const known = new Set(episodes.map(({ season }) => season));
    const own = entry.places.filter((place) => place.site === show.site && place.show === show.id);
    if (own.some(({ season }) => known.has(season))) return entry;
    const facts = this.facts.get(entry.id);
    const found = isFull && facts ? findStartByDay(episodes, facts.startDate) : undefined;
    if (found) this.links.setStart(entry.id, show.site, found);
    const start = found ?? this.links.getStart(entry.id, show.site);
    return start && facts ? { id: entry.id, places: countOn(show, start, episodes, facts.episodes) } : entry;
  }
}
