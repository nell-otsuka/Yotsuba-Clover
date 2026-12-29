import type { AniListHistory } from './anilistHistory.js';
import type { AnimeLibrary } from './animeLibrary.js';
import type { AnimeLinks } from './animeLinks.js';
import type { LibraryTitle } from './anilistLibraryMatch.js';
import type { ArrClient } from './arrClient.js';
import {
  type JellyfinClient,
  type JellyfinItemDto,
  resolveWatchThresholds,
  type WatchThresholds,
} from './jellyfinClient.js';
import { findJoined, withJoined } from './joinedSeasons.js';
import { episodeKey, type MissingEpisodes } from './missingEpisodes.js';
import { buildLibraryImageUrl } from './remoteArtwork.js';
import type { Rewatches } from './rewatches.js';
import { type SeerrClient, type TmdbDetailDto, usualRuntime } from './seerrClient.js';
import { sumGB } from './seriesSize.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import { classifySpecials } from './specialsClassifier.js';
import { progressPercent, titleWatchState } from './watchState.js';
import { type AnimeGenreStore, withAnimeGenres } from '../store/animeGenreStore.js';
import type { TitleFactsStore } from '../store/titleFactsStore.js';
import { GB } from '../utils/bytes.js';
import { TICKS_PER_MINUTE } from '../utils/ticks.js';

const FACTS_WAIT_MS = 1500;

export interface LibraryDetailDeps {
  jellyfin: JellyfinClient;
  seerr: SeerrClient;
  arr?: ArrClient;
  facts?: TitleFactsStore;
  history?: AniListHistory;
  rewatches?: Rewatches;
  missing?: MissingEpisodes;
  genres?: AnimeGenreStore;
  anime?: AnimeLibrary;
  links?: Pick<AnimeLinks, 'find'>;
  keyLoader?: ServiceKeyLoader;
}

/** A series with all of its episodes, to find it on AniList without any files. */
function toWholeTitle(key: string, detail: TmdbDetailDto): LibraryTitle {
  return {
    id: key,
    key,
    name: detail.title,
    year: Number(detail.year) || undefined,
    airDate: detail.releaseDate || undefined,
    isMovie: false,
    isWhole: !detail.incomplete,
    episodes: detail.episodes
      .filter((ep) => ep.season > 0)
      .map(({ season, number, airDate }) => ({
        itemId: '',
        season,
        number,
        lastNumber: number,
        airDate: airDate || undefined,
      }))
      .sort((a, b) => a.season - b.season || a.number - b.number),
  };
}

function mapSeriesEpisode(
  ep: JellyfinItemDto,
  taken: Set<string>,
  watchThresholds: WatchThresholds
) {
  const src = ep.MediaSources?.[0];
  const first = {
    jellyfinEpisodeId: ep.Id,
    season: ep.ParentIndexNumber ?? 1,
    number: ep.IndexNumber ?? 1,
    title: ep.Name || `Episode ${ep.IndexNumber ?? 1}`,
    overview: ep.Overview || '',
    durationMin: ep.RunTimeTicks ? Math.max(1, Math.round(ep.RunTimeTicks / TICKS_PER_MINUTE)) : 0,
    airDate: ep.PremiereDate?.slice(0, 10) || '',
    still: ep.ImageTags?.Primary
      ? buildLibraryImageUrl(ep.Id, 'Primary', 600, ep.ImageTags.Primary)
      : '',
    downloaded: true,
    unnumbered: ep.IndexNumber === undefined ? true : undefined,
    watched: Boolean(ep.UserData?.Played),
    progressPct: progressPercent(ep, watchThresholds),
    sizeGB: src?.Size ? src.Size / GB : undefined,
    airsBeforeSeason: ep.AirsBeforeSeasonNumber,
    airsBeforeEpisode: ep.AirsBeforeEpisodeNumber,
    airsAfterSeason: ep.AirsAfterSeasonNumber,
  };
  // One file can hold several episodes, and each of them is installed
  const others = [];
  for (let n = first.number + 1; n <= (ep.IndexNumberEnd ?? 0); n += 1) {
    if (taken.has(`${first.season}:${n}`)) continue;
    others.push({
      ...first,
      number: n,
      title: `Episode ${n}`,
      sizeGB: undefined,
      airsBeforeSeason: undefined,
      airsBeforeEpisode: undefined,
      airsAfterSeason: undefined,
    });
  }
  return [first, ...others];
}

type ItemDetailDeps = Pick<LibraryDetailDeps, 'jellyfin' | 'seerr' | 'rewatches' | 'missing' | 'genres' | 'keyLoader'>;

export interface UserSession {
  userId: string;
  jellyfinToken: string;
}

/** An installed series with its files, as they are in a rewatch, and its episodes for the app. */
export async function readSeries(deps: ItemDetailDeps, session: UserSession, jfItem: JellyfinItemDto, thresholds: WatchThresholds) {
  const { userId, jellyfinToken } = session;
  const saved = await deps.jellyfin.getSeriesEpisodes(userId, jellyfinToken, jfItem.Id);
  const { items: files, rewatch } = deps.rewatches?.view(userId, jfItem.Id, saved) ?? {
    items: saved,
    rewatch: undefined,
  };
  const taken = new Set(files.map((ep) => `${ep.ParentIndexNumber ?? 1}:${ep.IndexNumber ?? 1}`));
  const rawEpisodes = files.flatMap((ep) => mapSeriesEpisode(ep, taken, thresholds));
  const tmdbId = Number(jfItem.ProviderIds?.Tmdb || 0);
  const hasSeasonZero = rawEpisodes.some((ep) => ep.season === 0);
  const searchMovies =
    hasSeasonZero && deps.seerr.isOn
      ? await deps.seerr.findRelatedMovies(jfItem.Name || '', jfItem.OriginalTitle).catch(() => [])
      : [];
  const animeMovies = tmdbId > 0 ? (deps.genres?.getMovies(`tv:${tmdbId}`) ?? []) : [];
  const episodes = classifySpecials(rawEpisodes, {
    usualRuntimeMin: usualRuntime(rawEpisodes.filter((ep) => ep.season > 0)),
    movies: [...animeMovies, ...searchMovies],
  });
  return { saved, files, rewatch, episodes };
}

/** Loads real episode details, specials classification, size, and watch state for a Jellyfin item. */
export async function loadJellyfinItemDetail(
  deps: ItemDetailDeps & Pick<LibraryDetailDeps, 'anime' | 'facts'>,
  session: UserSession,
  jellyfinId: string
) {
  const [jfItem, thresholds] = await Promise.all([
    deps.jellyfin.getItem(session.userId, session.jellyfinToken, jellyfinId),
    resolveWatchThresholds(deps.jellyfin, deps.keyLoader, session.jellyfinToken),
  ]);
  if (jfItem.Type !== 'Series') {
    const { items, rewatch } = deps.rewatches?.view(session.userId, jfItem.Id, [jfItem]) ?? {
      items: [jfItem],
      rewatch: undefined,
    };
    return {
      episodes: [],
      sizeGB: sumGB([jfItem]),
      ...titleWatchState(items[0], [], thresholds, rewatch),
    };
  }
  const { saved, files, rewatch, episodes } = await readSeries(deps, session, jfItem, thresholds);
  const known = deps.facts?.getEpisodes(Number(jfItem.ProviderIds?.Tmdb || 0)) ?? [];
  const rest = deps.anime?.findRest({ series: jfItem, files, known });
  if (rest) {
    const ids = new Set(rest.map((ep) => ep.Id));
    return {
      episodes: episodes.filter((ep) => ids.has(ep.jellyfinEpisodeId)),
      sizeGB: sumGB(rest),
      ...titleWatchState(jfItem, rest, thresholds, rewatch),
    };
  }
  return {
    episodes,
    sizeGB: sumGB(files),
    ...titleWatchState(jfItem, files, thresholds, rewatch, deps.missing?.list(session.userId, jfItem, saved)),
  };
}

/** Loads live TMDB metadata via Seerr, classifies specials, remembers facts, and attaches AniList watched state. */
export async function loadTmdbMediaDetail(
  deps: Pick<LibraryDetailDeps, 'seerr' | 'arr' | 'facts' | 'history' | 'rewatches' | 'genres'>,
  userId: string,
  mediaType: 'movie' | 'tv',
  tmdbId: number
) {
  const askedIn = deps.facts?.generation;
  const loaded = await deps.seerr.getMediaDetail(mediaType, tmdbId);
  if (!loaded) return null;

  const animeKey = `${mediaType}:${tmdbId}`;
  const hasSeasonZero = mediaType === 'tv' && loaded.episodes.some((ep) => ep.season === 0);
  const [, searchMovies] = await Promise.all([
    loaded.category === 'anime'
      ? deps.genres?.refresh([{ ...loaded, key: animeKey }], FACTS_WAIT_MS)
      : undefined,
    hasSeasonZero && deps.seerr.isOn
      ? deps.seerr.findRelatedMovies(loaded.title, loaded.originalTitle).catch(() => [])
      : Promise.resolve([]),
  ]);
  const animeMovies = loaded.category === 'anime' ? (deps.genres?.getMovies(animeKey) ?? []) : [];
  const combinedMovies = [...animeMovies, ...searchMovies];
  const classifiedLoaded = {
    ...loaded,
    episodes: classifySpecials(loaded.episodes, {
      usualRuntimeMin: loaded.runtimeMin,
      movies: combinedMovies,
    }),
  };
  deps.facts?.remember(classifiedLoaded, combinedMovies, askedIn);
  // Seerr only knows the posters of seasons when it reads them from TMDB
  const posters = classifiedLoaded.seasons?.some((s) => !s.poster)
    ? await deps.arr?.getSeasonPosters(tmdbId)
    : undefined;
  const seasons = classifiedLoaded.seasons?.map((s) => ({
    ...s,
    poster: s.poster || posters?.get(s.number) || '',
  }));
  const joined = classifiedLoaded.incomplete
    ? undefined
    : findJoined(classifiedLoaded.episodes, deps.genres?.getRuns(animeKey));
  const detail = withJoined(
    withAnimeGenres({ ...classifiedLoaded, seasons }, deps.genres?.get(animeKey)),
    joined
  );

  const key = `tmdb-${mediaType}-${tmdbId}`;
  const seen =
    detail.category === 'anime' && mediaType === 'tv'
      ? deps.history?.findSeen(userId, toWholeTitle(key, detail))
      : undefined;
  if (!seen?.size) return detail;
  return {
    ...detail,
    episodes: detail.episodes.map((ep) => ({
      ...ep,
      watched:
        seen.has(episodeKey(ep.season, ep.number)) &&
        // A rewatch has its own progress
        !deps.rewatches?.isRunning(userId, `${key}:${ep.season}`),
    })),
  };
}
