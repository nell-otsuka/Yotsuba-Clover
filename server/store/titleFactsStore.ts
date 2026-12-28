import path from 'node:path';
import { episodeKey, KnownEpisode } from '../services/missingEpisodes.js';
import type { SeerrClient, TmdbDetailDto } from '../services/seerrClient.js';
import {
  classifySpecials,
  hasStandaloneSpecials,
  SpecialMovieHint,
} from '../services/specialsClassifier.js';
import { describeEpisode, pickUpcoming } from '../utils/upcoming.js';
import { mapLimit } from '../utils/mapLimit.js';
import { sleep } from '../utils/sleep.js';
import { CatalogMediaType, tmdbMediaKey } from './catalogStore.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

const HOUR_MS = 60 * 60 * 1000;
export const FACTS_SHORT_TTL_MS = 24 * HOUR_MS;
export const FACTS_LONG_TTL_MS = 7 * 24 * HOUR_MS;
/** How long a season that started counts as news. */
const NEW_SEASON_MS = 30 * 24 * HOUR_MS;
/** Longer than any holiday week without an episode. */
const BREAK_MS = 45 * 24 * HOUR_MS;
const RETRY_AFTER_FAILURE_MS = HOUR_MS / 4;
/** Facts that stay the same only get a new date in the file this often. */
const SAVE_AGAIN_MS = HOUR_MS;
const PARALLEL_TITLES = 3;
export const SPECIALS_VERSION = 3;

/** What TMDB knows about a whole title, also about seasons that are not installed. */
export interface TitleFacts {
  rating: number;
  ratingVotes: number;
  releaseDate?: string;
  releaseStatus?: string;
  /** The original one, two letters. Blank when TMDB does not know it. */
  language?: string;
  genres?: string[];
  runtimeMin?: number;
  studio?: string;
  studios?: string[];
  seasonsCount?: number;
  hasSpecials?: boolean;
  specialsVersion?: number;
  episodesCount?: number;
  latestSeason?: { number: number; startedAt: string };
  /** The day each part of a series started. A break within a season makes a new part. */
  startDates?: string[];
  /** The day every episode airs, or nothing when that is not known, by `season:number`. */
  episodes?: Record<string, string>;
  /** Everything with a date that is still to come. */
  upcoming?: UpcomingRelease[];
  refreshedAt: string;
}

export interface UpcomingRelease {
  label: string;
  airDate: string;
}

export interface TitleRef {
  mediaType: CatalogMediaType;
  tmdbId: number;
}

export function areFactsStale(facts: TitleFacts | undefined, nowMs = Date.now()): boolean {
  const refreshedMs = Date.parse(facts?.refreshedAt ?? '');
  const isWhole =
    facts?.upcoming &&
    facts.startDates &&
    facts.episodes &&
    facts.genres &&
    facts.hasSpecials !== undefined &&
    facts.specialsVersion === SPECIALS_VERSION &&
    facts.language !== undefined;
  if (!isWhole || !Number.isFinite(refreshedMs)) return true;
  const changesSoon =
    facts.releaseStatus === 'Upcoming' || facts.releaseStatus === 'Releasing' || !facts.runtimeMin;
  return nowMs - refreshedMs >= (changesSoon ? FACTS_SHORT_TTL_MS : FACTS_LONG_TTL_MS);
}

/** The season that just started for people who have the one before it, or undefined. */
export function findNewSeason(
  facts: TitleFacts | undefined,
  installedSeasons: Set<number>,
  nowMs = Date.now()
): number | undefined {
  if (!facts?.latestSeason) return undefined;
  const { number, startedAt } = facts.latestSeason;
  const isNew = nowMs - Date.parse(startedAt) < NEW_SEASON_MS;
  const goesOn = installedSeasons.has(number - 1) && !installedSeasons.has(number);
  return isNew && goesOn ? number : undefined;
}

/** What a title releases next, or undefined when no date is known. */
export function findUpcoming(
  facts: TitleFacts | undefined,
  nowMs = Date.now()
): UpcomingRelease[] | undefined {
  const next = pickUpcoming(onlyFuture(facts?.upcoming ?? [], nowMs), nowMs);
  return next.length > 0 ? next : undefined;
}

function onlyFuture<T extends { airDate: string }>(releases: T[], nowMs = Date.now()): T[] {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  return releases.filter((release) => release.airDate >= today);
}

/** The day each season started, and each part of a season that came back after a break. */
export function listStartDates(episodes: { season: number; airDate: string }[]): string[] {
  const starts = new Set<string>();
  const lastDay = new Map<number, string>();
  const dated = episodes.filter((ep) => ep.season > 0 && ep.airDate);
  for (const { season, airDate } of dated.sort((a, b) => a.airDate.localeCompare(b.airDate))) {
    const last = lastDay.get(season);
    if (!last || Date.parse(airDate) - Date.parse(last) > BREAK_MS) starts.add(airDate);
    lastDay.set(season, airDate);
  }
  return [...starts];
}

function listReleases(detail: TmdbDetailDto): UpcomingRelease[] {
  if (detail.mediaType === 'movie') return [{ label: 'Release', airDate: detail.releaseDate }];
  return detail.episodes
    .filter((ep) => ep.season > 0)
    .map((ep) => ({
      label: describeEpisode(ep.season, ep.number, ep.title),
      airDate: ep.airDate,
    }));
}

/** Keeps the facts of every title in the library, so lists never wait for one request per title. */
export class TitleFactsStore {
  private readonly filePath: string;
  private readonly facts: Map<string, TitleFacts>;
  private readonly retryAt = new Map<string, number>();
  private readonly loading = new Set<string>();
  /** Goes up with every clear, so an answer that was asked for before it is not kept. */
  generation = 0;

  constructor(
    dataDir: string,
    private readonly seerr: Pick<SeerrClient, 'getMediaDetail'> &
      Partial<Pick<SeerrClient, 'findRelatedMovies'>>,
    private readonly getAnimeMovies?: (key: string) => SpecialMovieHint[] | undefined
  ) {
    this.filePath = path.join(dataDir, 'title-facts.json');
    this.facts = new Map(Object.entries((readJsonFile(this.filePath) ?? {}) as object));
  }

  get({ mediaType, tmdbId }: TitleRef): TitleFacts | undefined {
    return this.facts.get(tmdbMediaKey(mediaType, tmdbId));
  }

  /** Every episode of a series, or undefined when it was not loaded yet. */
  getEpisodes(tmdbId: number): KnownEpisode[] | undefined {
    const episodes = this.get({ mediaType: 'tv', tmdbId })?.episodes;
    return (
      episodes &&
      Object.entries(episodes).map(([key, airDate]) => {
        const [season, number] = key.split(':').map(Number);
        return { season, number, airDate: airDate || undefined };
      })
    );
  }

  /** Updates a title of the library that was just opened. `askedIn` is the generation back then. */
  remember(
    detail: TmdbDetailDto,
    movies?: SpecialMovieHint[],
    askedIn = this.generation
  ): void {
    const known = this.get(detail);
    if (detail.incomplete || !known || askedIn !== this.generation) return;
    this.put(detail, movies);
    // Opening a page again must not write the whole file when nothing is new
    const { refreshedAt: before, ...old } = known;
    const { refreshedAt, ...now } = this.get(detail)!;
    const isRecent = Date.parse(refreshedAt) - Date.parse(before) < SAVE_AGAIN_MS;
    if (!isRecent || JSON.stringify(old) !== JSON.stringify(now)) this.save();
  }

  /** Loads what is missing or old, and waits for it only for a moment. */
  async refresh(titles: TitleRef[], waitMs: number): Promise<void> {
    const now = Date.now();
    const due = titles.filter((title) => {
      const key = tmdbMediaKey(title.mediaType, title.tmdbId);
      return (
        title.tmdbId > 0 &&
        !this.loading.has(key) &&
        (this.retryAt.get(key) ?? 0) <= now &&
        areFactsStale(this.facts.get(key), now)
      );
    });
    if (due.length === 0) return;
    for (const { mediaType, tmdbId } of due) this.loading.add(tmdbMediaKey(mediaType, tmdbId));
    const work = mapLimit(due, PARALLEL_TITLES, (title) => this.load(title)).then(() =>
      this.save()
    );
    await Promise.race([work, sleep(waitMs)]);
  }

  /** Loads everything again, after Seerr changed how it counts seasons. */
  clear(): void {
    this.generation += 1;
    this.facts.clear();
    this.loading.clear();
    this.retryAt.clear();
    this.save();
  }

  /** Loads these titles again the next time, and keeps what is known of them until then. */
  invalidate(keys: string[]): void {
    const known = keys.filter((key) => this.facts.has(key));
    if (known.length === 0) return;
    for (const key of known) this.facts.set(key, { ...this.facts.get(key)!, refreshedAt: '' });
    this.save();
  }

  private async load({ mediaType, tmdbId }: TitleRef): Promise<void> {
    const key = tmdbMediaKey(mediaType, tmdbId);
    const { generation } = this;
    const detail = await this.seerr.getMediaDetail(mediaType, tmdbId).catch(() => null);
    const isUsable = detail && !detail.incomplete;
    const searchMovies =
      isUsable && detail.mediaType === 'tv' && detail.episodes.some((ep) => ep.season === 0)
        ? ((await this.seerr
            .findRelatedMovies?.(detail.title, detail.originalTitle)
            .catch(() => [])) ?? [])
        : [];
    if (generation !== this.generation) return;
    if (isUsable) {
      const animeMovies = detail.category === 'anime' ? (this.getAnimeMovies?.(key) ?? []) : [];
      this.put(detail, [...animeMovies, ...searchMovies]);
    } else {
      this.retryAt.set(key, Date.now() + RETRY_AFTER_FAILURE_MS);
    }
    this.loading.delete(key);
  }

  private put(detail: TmdbDetailDto, providedMovies?: SpecialMovieHint[]): void {
    const key = tmdbMediaKey(detail.mediaType, detail.tmdbId);
    const movies =
      providedMovies ?? (detail.category === 'anime' ? this.getAnimeMovies?.(key) : undefined);
    const classified = classifySpecials(detail.episodes, {
      usualRuntimeMin: detail.runtimeMin,
      movies,
    });
    this.facts.set(key, {
      rating: detail.rating,
      ratingVotes: detail.ratingVotes,
      releaseDate: detail.releaseDate || undefined,
      releaseStatus: detail.releaseStatus || undefined,
      language: detail.language ?? '',
      genres: detail.genres,
      runtimeMin: detail.runtimeMin || undefined,
      studio: detail.studio,
      studios: detail.studios,
      seasonsCount: detail.seasonsCount,
      hasSpecials: hasStandaloneSpecials(classified),
      specialsVersion: SPECIALS_VERSION,
      episodesCount: detail.episodesCount,
      latestSeason: detail.latestSeason,
      startDates: listStartDates(detail.episodes),
      episodes: Object.fromEntries(
        detail.episodes
          .filter((ep) => ep.season > 0)
          .map((ep) => [episodeKey(ep.season, ep.number), ep.airDate])
      ),
      upcoming: onlyFuture(listReleases(detail)),
      refreshedAt: new Date().toISOString(),
    });
  }

  private save(): void {
    try {
      writeJsonFile(this.filePath, Object.fromEntries(this.facts));
    } catch (err) {
      console.error('[title-facts] could not save:', err);
    }
  }
}
