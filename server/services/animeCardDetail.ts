import type { AnimeLibrary } from './animeLibrary.js';
import type { AnimeLinks } from './animeLinks.js';
import { anilistAirDate } from './animeCardEpisodes.js';
import { type CardEpisodeOf, type CardParts, describeKnown, type KnownText } from './animeCards.js';
import { episodeKey } from './missingEpisodes.js';
import {
  type LibraryDetailDeps,
  loadJellyfinItemDetail,
  loadTmdbMediaDetail,
  readSeries,
  type UserSession,
} from './libraryDetail.js';
import { resolveWatchThresholds } from './jellyfinClient.js';

/** The page of one AniList entry. */

type Series = Awaited<ReturnType<typeof readSeries>>;
type DetailEpisode = Series['episodes'][number] | KnownText;

/** The episodes of a card. A file can hold several of them. */
function listCardEpisodes(
  own: CardEpisodeOf[],
  installed: Series['episodes'],
  texts: Map<string, KnownText>,
  isSeen: (own: number) => boolean,
  fallbackDate: (own: number) => string
): DetailEpisode[] {
  const shown = new Map<string, DetailEpisode>();
  for (const episode of own) {
    const { file, known } = episode;
    const text = known && texts.get(episodeKey(known.season, known.number));
    if (!file) {
      const key = episodeKey(episode.season, episode.number);
      if (!shown.has(key)) {
        shown.set(key, {
          ...describeKnown(episode, text, fallbackDate(episode.own)),
          watched: isSeen(episode.own),
        });
      }
      continue;
    }
    for (const ep of installed.filter(({ jellyfinEpisodeId }) => jellyfinEpisodeId === file.item.Id)) {
      const { specialKind, displaySeason, afterEpisode } = { ...text, ...dropUnknown(ep) };
      shown.set(episodeKey(ep.season, ep.number), { ...ep, specialKind, displaySeason, afterEpisode });
    }
  }
  return [...shown.values()];
}

const dropUnknown = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;

type CardDetailDeps = LibraryDetailDeps & { anime: AnimeLibrary; links: Pick<AnimeLinks, 'find'> };

/** The title an entry belongs to, or none while nobody knows it. */
async function findTitle(links: Pick<AnimeLinks, 'find'>, id: number) {
  const link = await links.find(id).catch(() => null);
  const [type, tmdbId] = link?.key.split(':') ?? [];
  return { isMovie: type === 'movie', tmdbId: Number(tmdbId ?? 0) };
}

function listEpisodes(card: CardParts, series: Series | undefined, known: KnownText[]) {
  const texts = new Map(known.map((ep) => [episodeKey(ep.season, ep.number), ep]));
  const dateOf = (own: number) => anilistAirDate(card.facts, own);
  const list = (own: CardEpisodeOf[], isSeen: (own: number) => boolean) =>
    listCardEpisodes(own, series?.episodes ?? [], texts, isSeen, dateOf);
  const { joined } = card.fields;
  const placeOf = (season: number, number: number) =>
    joined[season] && (joined[season].numbers?.[number] ?? number + joined[season].from - 1);
  const listed = card.episodes.filter((ep) => !ep.unlisted);
  const unlisted = card.episodes.filter((ep) => ep.unlisted);
  const ownByKey = new Map(listed.map((ep) => [episodeKey(ep.season, ep.number), ep.own]));
  const episodes = list(listed, (own) => own <= card.progress).map((ep) => ({
    ...ep,
    place: placeOf(ep.season, ep.number) ?? ownByKey.get(episodeKey(ep.season, ep.number)),
    displaySeason: undefined,
    afterEpisode: undefined,
  }));
  const pending = unlisted.map((ep) => ({
    number: ep.own,
    place: ep.own,
    unlisted: true as const,
    title: `Episode ${ep.own}`,
    overview: '',
    durationMin: 0,
    airDate: dateOf(ep.own),
    still: '',
    downloaded: false,
    watched: ep.own <= card.progress,
  }));
  // A recap stands between the episodes only when those are on this card
  const specials = list(card.specials, () => false).map((ep) => {
    const { displaySeason, afterEpisode } = ep;
    const place = displaySeason !== undefined && placeOf(displaySeason, afterEpisode ?? 0);
    const isHere = typeof place === 'number' && place >= 0 && place <= joined[displaySeason!].to;
    return isHere ? { ...ep, place: place + 0.5 } : { ...ep, displaySeason: undefined, afterEpisode: undefined };
  });
  return [...[...episodes, ...pending].sort((a, b) => (a.place ?? a.number) - (b.place ?? b.number)), ...specials];
}

/** What TMDB says about the title, and what is installed of it. */
async function loadSources(deps: CardDetailDeps, session: UserSession, id: number, jellyfinId?: string) {
  const { userId, jellyfinToken } = session;
  const { isMovie, tmdbId } = await findTitle(deps.links, id);
  const type = isMovie ? 'movie' : 'tv';
  const [detail, thresholds, jfItem] = await Promise.all([
    tmdbId > 0 && deps.seerr.isOn ? loadTmdbMediaDetail(deps, userId, type, tmdbId).catch(() => null) : null,
    resolveWatchThresholds(deps.jellyfin, deps.keyLoader, jellyfinToken),
    jellyfinId ? deps.jellyfin.getItem(userId, jellyfinToken, jellyfinId) : undefined,
  ]);
  const series = jfItem?.Type === 'Series' ? await readSeries(deps, session, jfItem, thresholds) : undefined;
  return { isMovie, tmdbId, detail, thresholds, jfItem, series };
}

const NOT_COUNTED = { joined: undefined, seasonsCount: undefined, episodesCount: undefined };

/** Everything about one AniList entry, whether it is in the library or not. */
export async function loadAnimeCard(deps: CardDetailDeps, session: UserSession, id: number, jellyfinId?: string) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const { isMovie, tmdbId, detail, thresholds, jfItem, series } = await loadSources(deps, session, id, jellyfinId);
  const known: KnownText[] = isMovie ? [] : (detail?.episodes ?? []);
  const card = await deps.anime.open(session.userId, id, {
    series: jfItem ?? { Id: '', Name: '', Type: 'Series', ProviderIds: deps.anime.findIds(tmdbId) },
    files: series?.files ?? [],
    known,
    thresholds,
    rewatch: series?.rewatch,
  });
  if (!card) return null;
  const shown = isMovie
    ? { ...NOT_COUNTED, ...(jfItem && (await loadJellyfinItemDetail(deps, session, jfItem.Id))), episodes: [] }
    : { episodes: listEpisodes(card, series, known) };
  return {
    ...card.fields,
    tmdbId,
    category: 'anime' as const,
    format: isMovie ? ('anime-movie' as const) : ('anime-series' as const),
    cast: detail?.cast ?? [],
    language: detail?.language,
    tmdbGenres: detail?.genres,
    ...shown,
    related: await deps.anime.listRelated(id),
  };
}
