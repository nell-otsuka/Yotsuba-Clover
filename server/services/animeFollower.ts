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
/** What came out just now is still on the schedule, and wanted as well. */
const JUST_OUT_MS = 2 * CHECK_MS;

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
  /** `all` when Sonarr takes seasons that are listed later. */
  monitorNewItems?: string;
  status?: string;
  seasons: { seasonNumber: number; monitored?: boolean }[];
}

/** What a download made Sonarr wait for. */
export interface Followed {
  entries: number[];
  episodeIds: number[];
}

type OwnEpisode = ArrEpisode & { season: number; number: number };

const SEASON_FORMATS = new Set(['TV', 'ONA', 'TV_SHORT']);

const keyOf = (ep: OwnEpisode) => `${ep.season}:${ep.number}`;

/** Not installed, and still to come or only just out when somebody asked for it. */
const isWanted = (ep: OwnEpisode, since: string) =>
  !ep.hasFile && (!hasAired(ep) || Date.parse(ep.airDateUtc!) > Date.parse(since) - JUST_OUT_MS);

/** One that no entry has yet is new once it has one. */
const listSeen = (episodes: OwnEpisode[], ownerOf: (ep: OwnEpisode) => number | undefined) =>
  episodes.filter(ownerOf).map(keyOf);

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
      series: Pick<AnimeSeries, 'place' | 'listIds'>;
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
   * Follows the entries that the episodes of a season belong to. Null when one that is wanted has
   * none, or when the whole season is followed already.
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
    if (ids.length === 0 || wanted.some((ep) => !hasAired(ep) && !ownerOf(ep))) return null;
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
      seen: listSeen(episodes, ownerOf),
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
      await this.followAnnounced(series);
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
    this.follows.set(tvdbId, { entries, seen: listSeen(episodes, ownerOf) });
  }

  /** For a download that was cancelled. */
  async unfollow(seriesId: number, entries: number[]): Promise<void> {
    const { tvdbId = 0 } = await this.deps.titles.request<FollowedSeries>('sonarr', `series/${seriesId}`);
    this.drop(tvdbId, entries);
    this.save();
  }

  /** Follows what was listed since the last time, and forgets what is gone. */
  async check(): Promise<void> {
    if (!this.deps.titles.sources.includes('sonarr')) return;
    try {
      const all = await this.deps.titles.request<FollowedSeries[]>('sonarr', 'series');
      for (const series of all) await this.followAnnounced(series);
    } catch (err) {
      console.warn('[anime follower]', err instanceof Error ? err.message : err);
    }
    for (const tvdbId of [...this.follows.keys()]) {
      try {
        await this.checkSeries(tvdbId);
      } catch (err) {
        console.warn('[anime follower]', err instanceof Error ? err.message : err);
      }
    }
    this.save();
  }

  /** Sonarr takes every season of these that is listed later, so their announced entries are on. */
  private async followAnnounced(series: FollowedSeries): Promise<void> {
    const { tvdbId, tmdbId, monitored, monitorNewItems, status } = series;
    if (!tvdbId || !monitored || monitorNewItems !== 'all' || status === 'ended') return;
    await this.deps.ids.load();
    const saved = this.follows.get(tvdbId);
    const announced = this.deps.series.listIds({ tvdb: tvdbId, tmdb: tmdbId }).filter((id) => {
      const entry = this.deps.facts.get(id);
      return entry?.status === 'NOT_YET_RELEASED' && SEASON_FORMATS.has(entry.format) && !saved?.entries[id];
    });
    if (announced.length === 0) return;
    const { episodes, ownerOf } = await this.read(series);
    // One with episodes is on or off by those
    const fresh = announced.filter((id) => !episodes.some((ep) => ownerOf(ep) === id));
    if (fresh.length === 0) return;
    const now = new Date().toISOString();
    this.follows.set(tvdbId, {
      entries: { ...saved?.entries, ...Object.fromEntries(fresh.map((id) => [id, now])) },
      seen: saved?.seen ?? listSeen(episodes, ownerOf),
    });
  }

  private async checkSeries(tvdbId: number): Promise<void> {
    const [series] = await this.deps.titles.request<FollowedSeries[]>('sonarr', `series?tvdbId=${tvdbId}`);
    if (!series) {
      this.follows.delete(tvdbId);
      return;
    }
    const saved = this.follows.get(tvdbId)!;
    await this.deps.facts.refresh(Object.keys(saved.entries).map(Number));
    const { episodes, ownerOf } = await this.read(series);
    const seen = new Set(saved.seen);
    // One can be listed only after it came out
    const isFresh = (ep: OwnEpisode) =>
      !seen.has(keyOf(ep)) && isWanted(ep, saved.entries[ownerOf(ep) ?? 0] ?? new Date().toISOString());
    const isGone = ([id, since]: [string, string]) => {
      const own = episodes.filter((ep) => ownerOf(ep) === Number(id));
      if (own.some(isFresh)) return false;
      // One that is still to come may not have any episodes for months
      const isListed = own.length > 0 || this.deps.facts.get(Number(id))?.status === 'FINISHED';
      return isListed && Date.now() - Date.parse(since) > GRACE_MS && !own.some((ep) => ep.hasFile || ep.monitored);
    };
    this.drop(tvdbId, Object.entries(saved.entries).filter(isGone).map(([id]) => Number(id)));
    const follow = this.follows.get(tvdbId);
    if (!follow) return;
    const fresh = episodes.filter((ep) => follow.entries[ownerOf(ep) ?? 0] && isFresh(ep));
    await this.monitorAndSearch(series, fresh);
    // Only once Sonarr has taken them, so a failed one is tried again
    this.follows.set(tvdbId, { ...follow, seen: listSeen(episodes, ownerOf) });
  }

  /** Every entry whose next episodes are downloaded as they air. */
  listFollowed(isWanted: (tvdbId: number) => boolean = () => true): number[] {
    return [...this.follows].flatMap(([tvdbId, { entries }]) =>
      isWanted(tvdbId) ? Object.keys(entries).map(Number) : []
    );
  }

  /** Whether Sonarr waits for any episode of a series, and which entries those belong to. */
  async listWaiting(
    series: Pick<FollowedSeries, 'id' | 'tvdbId' | 'tmdbId'>
  ): Promise<{ isWaiting: boolean; entries: number[] }> {
    const { episodes, ownerOf } = await this.read(series);
    const waiting = episodes.filter((ep) => ep.monitored && !hasAired(ep));
    const entries = [...new Set(waiting.flatMap((ep) => ownerOf(ep) ?? []))];
    return { isWaiting: waiting.length > 0, entries };
  }

  /** Follows one entry because somebody asked for it, also when none of its episodes is listed yet. */
  async want(seriesId: number, entryId: number): Promise<void> {
    const { titles } = this.deps;
    const series = await titles.request<FollowedSeries>('sonarr', `series/${seriesId}`);
    const { tvdbId } = series;
    if (!tvdbId) throw new Error('Sonarr does not know this series');
    await this.deps.facts.refresh([entryId]);
    const { episodes, ownerOf } = await this.read(series);
    const now = new Date().toISOString();
    const upcoming = episodes.filter((ep) => ownerOf(ep) === entryId && isWanted(ep, now));
    if (upcoming.length > 0) await this.monitorAndSearch(series, upcoming);
    else await titles.request('sonarr', `series/${seriesId}`, { method: 'PUT', body: { ...series, monitored: true } });
    const saved = this.follows.get(tvdbId)?.entries ?? {};
    this.follows.set(tvdbId, {
      entries: { ...saved, [entryId]: now },
      seen: listSeen(episodes, ownerOf),
    });
    this.save();
  }

  /** Waits for nothing more of an entry, or of the whole series. */
  async stopWaiting(seriesId: number, entryId?: number): Promise<void> {
    const series = await this.deps.titles.request<FollowedSeries>('sonarr', `series/${seriesId}`);
    const { episodes, ownerOf } = await this.read(series);
    const isListed = episodes.some((ep) => ownerOf(ep) === entryId);
    // The first episodes of an announced season have no day, so nobody knows yet whose they are
    const isIts = (ep: OwnEpisode) =>
      ownerOf(ep) === entryId || (!isListed && !ownerOf(ep) && ep.season > 0 && !ep.airDateUtc);
    const followed = this.follows.get(series.tvdbId ?? 0)?.entries ?? {};
    const isOpen = (ep: OwnEpisode) => {
      const since = followed[ownerOf(ep) ?? 0];
      return since ? isWanted(ep, since) : !hasAired(ep);
    };
    const waiting = episodes.filter((ep) => ep.monitored && isOpen(ep) && (!entryId || isIts(ep)));
    if (entryId && series.monitorNewItems === 'all') {
      const body = { ...series, monitorNewItems: 'none' };
      await this.deps.titles.request('sonarr', `series/${seriesId}`, { method: 'PUT', body });
    }
    if (waiting.length > 0) await this.setMonitored(waiting, false);
    this.drop(series.tvdbId ?? 0, entryId ? [entryId] : Object.keys(followed).map(Number));
    this.save();
  }

  private async read(series: Pick<FollowedSeries, 'id' | 'tvdbId' | 'tmdbId'>) {
    await this.deps.ids.load();
    const found = await this.deps.titles.getEpisodes(series.id);
    const episodes = found.map((ep): OwnEpisode => ({ ...ep, season: ep.seasonNumber, number: ep.episodeNumber }));
    const { owners } = this.deps.series.place('tvdb', { tvdb: series.tvdbId, tmdb: series.tmdbId }, episodes, true);
    return { episodes, ownerOf: (ep: OwnEpisode) => owners.get(ep)?.id };
  }

  /** Sonarr only looks by itself for what the sites add from now on, so it searches for what is out. */
  private async monitorAndSearch(series: FollowedSeries, episodes: OwnEpisode[]): Promise<void> {
    await this.monitor(series, episodes);
    const out = episodes.filter(hasAired);
    if (out.length === 0) return;
    const body = { name: 'EpisodeSearch', episodeIds: out.map(({ id }) => id) };
    await this.deps.titles.request('sonarr', 'command', { method: 'POST', body });
  }

  /** The season stays off. Sonarr would take every later episode of it otherwise. */
  private async monitor(series: FollowedSeries, episodes: OwnEpisode[]): Promise<void> {
    if (episodes.length === 0) return;
    const { titles } = this.deps;
    if (!series.monitored) {
      await titles.request('sonarr', `series/${series.id}`, { method: 'PUT', body: { ...series, monitored: true } });
    }
    await this.setMonitored(episodes, true);
  }

  private async setMonitored(episodes: OwnEpisode[], monitored: boolean): Promise<void> {
    await this.deps.titles.request('sonarr', 'episode/monitor', {
      method: 'PUT',
      body: { episodeIds: episodes.map(({ id }) => id), monitored },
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
