import path from 'node:path';
import { readJsonFile, writeJsonFile } from '../store/jsonFile.js';
import type { AnimeFactsStore } from '../store/animeFactsStore.js';
import type { AnimeIds } from './animeIds.js';
import type { AnimeSeries } from './animeSeries.js';
import type { ArrEpisode, ArrTitles } from './downloads/arrTitles.js';
import { hasAired } from './downloads/releaseReader.js';

const CHECK_MS = 24 * 60 * 60_000;
/** A server that just started has other things to do, and Sonarr may not be there yet. */
const FIRST_CHECK_MS = 2 * 60_000;
/** For so long, an entry without a file can still be downloading. */
const GRACE_MS = 7 * CHECK_MS;

interface SavedFollow {
  /** By AniList id, with the time it began. */
  entries: Record<string, string>;
  /** Episodes that were seen before. One that somebody turned off in Sonarr stays off. */
  seen: string[];
}

interface FollowedSeries {
  id: number;
  tvdbId?: number;
  tmdbId?: number;
  monitored?: boolean;
  seasons: { seasonNumber: number; monitored?: boolean }[];
}

/** What a download made Sonarr wait for. */
export interface Followed {
  entries: number[];
  episodeIds: number[];
}

type OwnEpisode = ArrEpisode & { season: number; number: number };

const keyOf = (ep: OwnEpisode) => `${ep.season}:${ep.number}`;

/**
 * Makes Sonarr download the next episodes of an anime by itself, one by one. Two entries can share
 * a season, and new episodes are often listed only days before they air, so it looks every day.
 */
export class AnimeFollower {
  private readonly filePath: string;
  private readonly follows: Map<number, SavedFollow>;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(
    dataDir: string,
    private readonly deps: {
      titles: Pick<ArrTitles, 'request' | 'getEpisodes' | 'sources'>;
      ids: Pick<AnimeIds, 'load'>;
      series: Pick<AnimeSeries, 'place'>;
      facts: Pick<AnimeFactsStore, 'get' | 'refresh'>;
    }
  ) {
    this.filePath = path.join(dataDir, 'anime-follows.json');
    const saved = (readJsonFile(this.filePath) ?? {}) as Record<string, SavedFollow>;
    this.follows = new Map(Object.entries(saved).map(([id, follow]) => [Number(id), follow]));
  }

  start(): void {
    if (this.timers.length > 0) return;
    const check = () => void this.check();
    this.timers = [setTimeout(check, FIRST_CHECK_MS), setInterval(check, CHECK_MS)];
    this.timers.forEach((timer) => timer.unref());
  }

  stop(): void {
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers = [];
  }

  /**
   * Follows the entries that the episodes of a season belong to. Null when no entry has them, or
   * when the whole season is followed already.
   */
  async follow(seriesId: number, season: number, numbers: number[] | null): Promise<Followed | null> {
    const series = await this.deps.titles.request<FollowedSeries>('sonarr', `series/${seriesId}`);
    const isWhole = series.monitored && series.seasons.find((s) => s.seasonNumber === season)?.monitored;
    if (!series.tvdbId || isWhole) return null;
    const { episodes, ownerOf } = await this.read(series);
    const wanted = episodes.filter(
      (ep) => ep.season === season && (!numbers || numbers.includes(ep.number))
    );
    const ids = [...new Set(wanted.flatMap((ep) => ownerOf(ep) ?? []))];
    if (ids.length === 0) return null;
    const running = await this.findRunning(ids, episodes, ownerOf);
    if (running.length === 0) return { entries: [], episodeIds: [] };

    const saved = this.follows.get(series.tvdbId) ?? { entries: {}, seen: [] };
    const now = new Date().toISOString();
    const fresh = running.filter((id) => !saved.entries[id]);
    const seen = new Set(saved.seen);
    const upcoming = episodes.filter((ep) => {
      const id = ownerOf(ep) ?? 0;
      return running.includes(id) && (fresh.includes(id) || !seen.has(keyOf(ep))) && !hasAired(ep);
    });
    await this.monitor(series, upcoming);
    this.follows.set(series.tvdbId, {
      entries: { ...saved.entries, ...Object.fromEntries(fresh.map((id) => [id, now])) },
      seen: episodes.map(keyOf),
    });
    this.save();
    return { entries: fresh, episodeIds: upcoming.map(({ id }) => id) };
  }

  /** The entries that still get episodes. */
  private async findRunning(
    ids: number[],
    episodes: OwnEpisode[],
    ownerOf: (ep: OwnEpisode) => number | undefined
  ): Promise<number[]> {
    await this.deps.facts.refresh(ids);
    return ids.filter(
      (id) =>
        this.deps.facts.get(id)?.status === 'RELEASING' ||
        episodes.some((ep) => ownerOf(ep) === id && !hasAired(ep))
    );
  }

  /**
   * Seasons that Sonarr follows as a whole are followed by episode from now on. What it waits for
   * stays the same. A season with episodes that belong to no entry is left alone.
   */
  async leaveSeasons(): Promise<void> {
    if (!this.deps.titles.sources.includes('sonarr')) return;
    const all = await this.deps.titles.request<FollowedSeries[]>('sonarr', 'series');
    for (const series of all) {
      if (series.monitored && series.tvdbId) await this.leaveSeasonsOf(series, series.tvdbId);
    }
    this.save();
  }

  private async leaveSeasonsOf(series: FollowedSeries, tvdbId: number): Promise<void> {
    const { titles } = this.deps;
    const { episodes, ownerOf } = await this.read(series);
    const whole = series.seasons
      .filter(({ monitored }) => monitored)
      .map(({ seasonNumber }) => ({
        seasonNumber,
        own: episodes.filter(({ season }) => season === seasonNumber),
      }))
      .filter(({ own }) => own.length > 0 && own.every((ep) => ownerOf(ep)));
    if (whole.length === 0) return;
    const own = whole.flatMap((season) => season.own);
    const running = await this.findRunning([...new Set(own.map((ep) => ownerOf(ep)!))], episodes, ownerOf);
    const isLeft = (number: number) => whole.some(({ seasonNumber }) => seasonNumber === number);
    const seasons = series.seasons.map((s) => (isLeft(s.seasonNumber) ? { ...s, monitored: false } : s));
    await titles.request('sonarr', `series/${series.id}`, { method: 'PUT', body: { ...series, seasons } });
    try {
      // Sonarr turns every episode off together with its season
      await this.monitor(series, own.filter(({ monitored }) => monitored));
    } catch (err) {
      await titles.request('sonarr', `series/${series.id}`, { method: 'PUT', body: series });
      throw err;
    }
    if (running.length === 0) return;
    const now = new Date().toISOString();
    const saved = this.follows.get(tvdbId)?.entries ?? {};
    const entries = { ...Object.fromEntries(running.map((id) => [id, now])), ...saved };
    this.follows.set(tvdbId, { entries, seen: episodes.map(keyOf) });
  }

  /** For a download that was cancelled. */
  async unfollow(seriesId: number, entries: number[]): Promise<void> {
    const { tvdbId = 0 } = await this.deps.titles.request<FollowedSeries>('sonarr', `series/${seriesId}`);
    this.drop(tvdbId, entries);
    this.save();
  }

  /** Follows what was listed since the last time, and forgets what is gone. */
  async check(): Promise<void> {
    if (this.follows.size === 0 || !this.deps.titles.sources.includes('sonarr')) return;
    for (const tvdbId of [...this.follows.keys()]) {
      try {
        await this.checkSeries(tvdbId);
      } catch (err) {
        console.warn('[anime follower]', err instanceof Error ? err.message : err);
      }
    }
    this.save();
  }

  private async checkSeries(tvdbId: number): Promise<void> {
    const [series] = await this.deps.titles.request<FollowedSeries[]>('sonarr', `series?tvdbId=${tvdbId}`);
    if (!series) {
      this.follows.delete(tvdbId);
      return;
    }
    const { episodes, ownerOf } = await this.read(series);
    const isGone = ([id, since]: [string, string]) =>
      Date.now() - Date.parse(since) > GRACE_MS &&
      !episodes.some((ep) => ownerOf(ep) === Number(id) && (ep.hasFile || ep.monitored));
    const saved = this.follows.get(tvdbId)!;
    this.drop(tvdbId, Object.entries(saved.entries).filter(isGone).map(([id]) => Number(id)));
    const follow = this.follows.get(tvdbId);
    if (!follow) return;
    const seen = new Set(follow.seen);
    const fresh = episodes.filter(
      (ep) => follow.entries[ownerOf(ep) ?? 0] && !seen.has(keyOf(ep)) && !ep.hasFile && !hasAired(ep)
    );
    await this.monitor(series, fresh);
    // Only once Sonarr has taken them, so a failed one is tried again
    this.follows.set(tvdbId, { ...follow, seen: episodes.map(keyOf) });
  }

  /** Every entry whose next episodes are downloaded as they air. */
  listFollowed(): number[] {
    return [...this.follows.values()].flatMap(({ entries }) => Object.keys(entries).map(Number));
  }

  /** The entries that Sonarr waits for an episode of. */
  async listWaiting(series: Pick<FollowedSeries, 'id' | 'tvdbId' | 'tmdbId'>): Promise<number[]> {
    const { episodes, ownerOf } = await this.read(series);
    const waiting = episodes.filter((ep) => ep.monitored && !hasAired(ep));
    return [...new Set(waiting.flatMap((ep) => ownerOf(ep) ?? []))];
  }

  private async read(series: Pick<FollowedSeries, 'id' | 'tvdbId' | 'tmdbId'>) {
    await this.deps.ids.load();
    const found = await this.deps.titles.getEpisodes(series.id);
    const episodes = found.map((ep): OwnEpisode => ({ ...ep, season: ep.seasonNumber, number: ep.episodeNumber }));
    const { owners } = this.deps.series.place('tvdb', { tvdb: series.tvdbId, tmdb: series.tmdbId }, episodes);
    return { episodes, ownerOf: (ep: OwnEpisode) => owners.get(ep)?.id };
  }

  /** The season stays off. Sonarr would take every later episode of it otherwise. */
  private async monitor(series: FollowedSeries, episodes: OwnEpisode[]): Promise<void> {
    if (episodes.length === 0) return;
    const { titles } = this.deps;
    if (!series.monitored) {
      await titles.request('sonarr', `series/${series.id}`, { method: 'PUT', body: { ...series, monitored: true } });
    }
    await titles.request('sonarr', 'episode/monitor', {
      method: 'PUT',
      body: { episodeIds: episodes.map(({ id }) => id), monitored: true },
    });
  }

  private drop(tvdbId: number, ids: number[]): void {
    const follow = this.follows.get(tvdbId);
    if (!follow) return;
    const entries = Object.fromEntries(Object.entries(follow.entries).filter(([id]) => !ids.includes(Number(id))));
    if (Object.keys(entries).length === 0) this.follows.delete(tvdbId);
    else this.follows.set(tvdbId, { ...follow, entries });
  }

  private save(): void {
    try {
      writeJsonFile(this.filePath, Object.fromEntries(this.follows));
    } catch (err) {
      console.error('[anime follower] could not save:', err);
    }
  }
}
