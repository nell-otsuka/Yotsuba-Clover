import type { AnimeFactsStore } from '../store/animeFactsStore.js';
import { cardIdOf } from './animeCards.js';
import type { AnimeFollower } from './animeFollower.js';
import type { AnimeIds } from './animeIds.js';
import type { AnimeSources } from './animeLibrary.js';
import type { AnimeLinks } from './animeLinks.js';
import { listReleases } from './animeReleases.js';
import type { AnimeSeries } from './animeSeries.js';
import type { LiveScheduleEventDto } from './arrClient.js';

interface AnimeScheduleDeps {
  ids: Pick<AnimeIds, 'load'>;
  links: Pick<AnimeLinks, 'get'>;
  series: Pick<AnimeSeries, 'isLinked'>;
  facts: Pick<AnimeFactsStore, 'get' | 'refresh'>;
  follower: Pick<AnimeFollower, 'listFollowed' | 'listWaiting'>;
  getSources: () => AnimeSources;
}

/** Gives the anime that Sonarr waits for the dates of AniList. */
export class AnimeSchedule {
  constructor(private readonly deps: AnimeScheduleDeps) {}

  /**
   * The events of Sonarr stay for a show that somebody keeps as a normal TV show, marked as
   * linked. Only the app knows which ones those are.
   */
  adapt = async (events: LiveScheduleEventDto[]): Promise<LiveScheduleEventDto[]> => {
    const { ids, series, facts, follower, getSources } = this.deps;
    if (getSources().animeSeries !== 'anilist') return events;
    await ids.load();
    const marked = events.map((event) => {
      const isLinked = event.series && series.isLinked('tvdb', { tvdb: event.series.tvdbId, tmdb: event.tmdbId });
      return isLinked ? { ...event, isLinked } : event;
    });
    const waiting = new Map(
      marked.flatMap(({ isLinked, series: own, monitored, tmdbId }) =>
        isLinked && own && monitored ? [[own.id, { ...own, tmdbId }] as const] : []
      )
    );
    const found = await Promise.all([...waiting.values()].map((own) => follower.listWaiting(own)));
    const entries = [...new Set([...follower.listFollowed(), ...found.flatMap(({ entries: own }) => own)])];
    await facts.refresh(entries);
    return [...marked, ...entries.flatMap((id) => this.listEvents(id))];
  };

  private listEvents(id: number): LiveScheduleEventDto[] {
    const entry = this.deps.facts.get(id);
    if (!entry) return [];
    const mediaId = cardIdOf(id);
    const tmdbId = Number(this.deps.links.get(id)?.key.split(':')[1] ?? 0);
    return listReleases(entry).map(({ label, airDate }) => ({
      id: `${mediaId}-${label}`,
      mediaId,
      tmdbId,
      arrId: 0,
      source: 'anilist',
      title: entry.title,
      category: 'anime',
      subtitle: label,
      airDate,
      poster: entry.poster,
      monitored: true,
    }));
  }
}
