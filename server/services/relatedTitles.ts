import { mapLimit } from '../utils/mapLimit.js';
import { TitleAnswers } from '../utils/titleAnswers.js';
import type { AnimeIds } from './animeIds.js';
import type { DiscoverMediaDto, SeerrClient } from './seerrClient.js';
import {
  ANILIST_PAGE,
  AnimeNode,
  askAniList,
  findUnlinkedEntries,
  findUnlinkedTitle,
  NODE_FIELDS,
} from './anilistPublic.js';

export type TitleType = 'movie' | 'tv';

export interface RelatedTitle {
  /** `movie:<TMDB id>` or `tv:<TMDB id>`. */
  key: string;
  /** Missing when Seerr does not know it, or when there is no Seerr. */
  item?: DiscoverMediaDto;
}

/** What AniList says about the entries of one title. */
export interface AnimeRelations {
  relations: { edges: { relationType: string; node: AnimeNode }[] };
  recommendations: {
    nodes: {
      rating: number;
      mediaRecommendation: { id: number; isAdult: boolean } | null;
    }[];
  };
}

const MAX_TITLES = 20;
const MAX_SAME_SERIES = 8;
const PARALLEL_TITLES = 6;
const TTL_MS = 24 * 60 * 60_000;
/** Votes for exactly this title say more about anime than what the same people watched. */
const TMDB_WEIGHT = 0.3;
const SAME_SERIES = new Set([
  'PREQUEL',
  'SEQUEL',
  'PARENT',
  'SIDE_STORY',
  'SPIN_OFF',
  'ALTERNATIVE',
  'COMPILATION',
  'CONTAINS',
]);

const RELATIONS_QUERY = `query ($ids: [Int]) {
  Page(perPage: ${ANILIST_PAGE}) {
    media(id_in: $ids, type: ANIME) {
      relations { edges { relationType(version: 2) node { ${NODE_FIELDS} } } }
      recommendations(sort: RATING_DESC, perPage: 25) {
        nodes { rating mediaRecommendation { id isAdult } }
      }
    }
  }
}`;
interface RankAccumulator {
  own: string;
  findTitle: (anilistId: number) => string | undefined;
  series: Set<string>;
  movies: Map<number, AnimeNode>;
  votes: Map<string, number>;
}

function recordRelationEdge(
  edge: AnimeRelations['relations']['edges'][number],
  acc: RankAccumulator
): void {
  if (!SAME_SERIES.has(edge.relationType) || edge.node.type !== 'ANIME') return;
  const key = acc.findTitle(edge.node.id);
  // Some movies are listed as an extra of their series, but have their own page
  if (edge.node.format === 'MOVIE' && !key?.startsWith('movie:')) {
    acc.movies.set(edge.node.id, edge.node);
  } else if (key && key !== acc.own) {
    acc.series.add(key);
  }
}

function recordRecommendationNode(
  node: AnimeRelations['recommendations']['nodes'][number],
  acc: RankAccumulator
): void {
  const other = node.mediaRecommendation;
  if (!other || other.isAdult || node.rating <= 0) return;
  const key = acc.findTitle(other.id);
  if (key && key !== acc.own) {
    acc.votes.set(key, Math.max(acc.votes.get(key) ?? 0, node.rating));
  }
}

/** The titles of the same series, its movies without a link, and the recommended ones. */
export function rankAnime(
  own: string,
  entries: AnimeRelations[],
  tmdb: string[],
  findTitle: (anilistId: number) => string | undefined
): { series: string[]; movies: AnimeNode[]; recommended: string[] } {
  const acc: RankAccumulator = {
    own,
    findTitle,
    series: new Set<string>(),
    movies: new Map<number, AnimeNode>(),
    votes: new Map<string, number>(),
  };
  for (const { relations, recommendations } of entries) {
    for (const edge of relations.edges) recordRelationEdge(edge, acc);
    for (const node of recommendations.nodes) recordRecommendationNode(node, acc);
  }
  const most = Math.max(...acc.votes.values(), 1);
  // The first ones get many times the votes of others that fit just as well
  const points = new Map([...acc.votes].map(([key, rating]) => [key, Math.sqrt(rating / most)]));
  tmdb.forEach((key, i) => {
    points.set(key, (points.get(key) ?? 0) + TMDB_WEIGHT * (1 - i / tmdb.length));
  });
  const recommended = [...points].sort(([, a], [, b]) => b - a).map(([key]) => key);
  return { series: [...acc.series], movies: [...acc.movies.values()], recommended };
}

/** The closest ones when a series has many, in the order they came out. */
export function pickSameSeries<T extends { releaseDate?: string }>(titles: T[], day: string): T[] {
  const time = (value?: string) => Date.parse(value || '') || Infinity;
  const distance = (title: T) => {
    const between = Math.abs(time(title.releaseDate) - time(day));
    return Number.isNaN(between) ? Infinity : between;
  };
  const byNumber = (a: number, b: number) => (a === b ? 0 : a - b);
  return [...titles]
    .sort((a, b) => byNumber(distance(a), distance(b)))
    .slice(0, MAX_SAME_SERIES)
    .sort((a, b) => byNumber(time(a.releaseDate), time(b.releaseDate)));
}

const keyOf = (item: DiscoverMediaDto) =>
  `${item.format === 'movie' || item.format === 'anime-movie' ? 'movie' : 'tv'}:${item.tmdbId}`;

/**
 * More titles for someone who liked one: first the same series, then what people recommend.
 * Anime goes by the votes on AniList, everything else by TMDB.
 */
export class RelatedTitles {
  private readonly answers = new TitleAnswers<RelatedTitle[]>(TTL_MS);

  constructor(
    private readonly seerr: Pick<
      SeerrClient,
      'isOn' | 'getTitle' | 'getRecommended' | 'getSameCollection' | 'search'
    >,
    private readonly animeIds: Pick<AnimeIds, 'findEntries' | 'findTitle' | 'has'>
  ) {}

  list(type: TitleType, tmdbId: number): Promise<RelatedTitle[]> {
    return this.answers.get(`${type}:${tmdbId}`, (forget) => this.find(type, tmdbId, forget));
  }

  /** Movies that are not linked are found by their name and the day they came out. */
  private async findEntries(type: TitleType, tmdbId: number): Promise<number[]> {
    const ids = await this.animeIds.findEntries(`${type}:${tmdbId}`);
    if (ids.length > 0 || type === 'tv' || !this.seerr.isOn) return ids;
    const movie = await this.seerr.getTitle(type, tmdbId);
    return movie?.category === 'anime' ? findUnlinkedEntries(movie) : [];
  }

  private async find(
    type: TitleType,
    tmdbId: number,
    onMissing: () => void
  ): Promise<RelatedTitle[]> {
    const own = `${type}:${tmdbId}`;
    const skip = () => {
      onMissing();
      return [];
    };
    const askSeerr = this.seerr.isOn;
    const [entries, recommended, collection] = await Promise.all([
      this.findEntries(type, tmdbId)
        .then((ids) =>
          ids.length > 0
            ? askAniList<AnimeRelations>(RELATIONS_QUERY, { ids: ids.slice(0, ANILIST_PAGE) }).then(
                ({ media }) => media
              )
            : []
        )
        .catch(skip),
      askSeerr ? this.seerr.getRecommended(type, tmdbId).catch(skip) : [],
      askSeerr && type === 'movie' ? this.seerr.getSameCollection(tmdbId).catch(skip) : [],
    ]);

    const items = new Map([...recommended, ...collection].map((item) => [keyOf(item), item]));
    const known = new Set(collection.map(keyOf));
    const isAnime = entries.length > 0 || this.animeIds.has(own);
    const tmdb = recommended.map(keyOf).filter((key) => !isAnime || this.animeIds.has(key));
    const ranked = rankAnime(own, entries, tmdb, (id) => this.animeIds.findTitle(id));
    const movies = askSeerr
      ? (
          await Promise.all(
            ranked.movies.map((movie) => findUnlinkedTitle(this.seerr, movie).catch(skip))
          )
        ).flatMap((movie) => movie ?? [])
      : [];
    const series = new Set([...collection, ...movies].map(keyOf));
    for (const key of ranked.series) series.add(key);
    // One movie of a series leads to its other parts
    const linked = [...series].filter((key) => key.startsWith('movie:') && !known.has(key));
    const parts = askSeerr
      ? await Promise.all(
          linked
            .slice(0, MAX_SAME_SERIES)
            .map((key) => this.seerr.getSameCollection(Number(key.slice(6))).catch(skip))
        )
      : [];
    for (const item of [...movies, ...parts.flat()]) {
      items.set(keyOf(item), item);
      series.add(keyOf(item));
    }
    const wanted = [...new Set([...series, ...ranked.recommended])]
      .filter((key) => key !== own)
      .slice(0, MAX_TITLES + series.size);

    if (askSeerr) {
      const unknown = [own, ...wanted].filter((key) => !items.has(key));
      await mapLimit(unknown, PARALLEL_TITLES, async (key) => {
        const [otherType, id] = key.split(':') as [TitleType, string];
        const item = await this.seerr.getTitle(otherType, Number(id)).catch(skip);
        if (item && !Array.isArray(item)) items.set(key, item);
      });
    }

    const day = items.get(own)?.releaseDate ?? '';
    const sameSeries = pickSameSeries(
      [...series]
        .filter((key) => key !== own)
        .map((key) => ({ key, releaseDate: items.get(key)?.releaseDate })),
      day
    ).map(({ key }) => key);
    const rest = wanted.filter((key) => !series.has(key));
    return [...sameSeries, ...rest]
      .slice(0, MAX_TITLES)
      .map((key) => ({ key, ...(items.has(key) ? { item: items.get(key) } : {}) }));
  }
}
