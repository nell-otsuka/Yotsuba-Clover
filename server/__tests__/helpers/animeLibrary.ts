import { AnimeCards } from '../../services/animeCards.js';
import { AnimeFamily } from '../../services/animeFamily.js';
import { AnimeLibrary, type AnimeLibraryDeps } from '../../services/animeLibrary.js';
import { type RawAnimeList, readAnimeList } from '../../services/animeList.js';
import { AnimeSeries } from '../../services/animeSeries.js';
import type { ListEntry } from '../../services/anilistLibraryMatch.js';
import type { AnimeFacts } from '../../store/animeFactsStore.js';

export const facts = (id: number, change: Partial<AnimeFacts> = {}): AnimeFacts => ({
  id, title: `Name ${id}`, native: `原題${id}`, format: 'TV', status: 'FINISHED', rating: 8, overview: 'Text',
  genres: ['Drama'], studios: ['Studio Fox'], startDate: '2026-01-04', endDate: '', poster: `p${id}`,
  backdrop: `b${id}`, relations: [], refreshedAt: '', ...change,
});

/** One season on TheTVDB and two on TMDB. */
export const HALVES: RawAnimeList = {
  'anilist:1': { 'tvdb_show:5:s1': { '1-3': '1-3' }, 'tmdb_show:50:s1': { '1-3': '1-3' } },
  'anilist:2': { 'tvdb_show:5:s1': { '1-3': '4-6' }, 'tmdb_show:50:s2': { '1-3': '1-3' } },
};

export function create(raw: RawAnimeList, known: AnimeFacts[], entries: Partial<ListEntry>[] = [], uses = 'anilist', more: Partial<AnimeLibraryDeps> = {}) {
  const list = readAnimeList(raw);
  const all = Object.entries(list).map(([id, { places }]) => ({ id: Number(id), places }));
  const factsStore = { get: (id: number) => known.find((f) => f.id === id), refresh: async () => {} };
  const links = {
    get: (id: number) => ({ key: list[id]?.movies.length ? `movie:${list[id].movies[0]}` : 'tv:50', source: 'list' as const }),
    listOwn: () => [],
    find: async () => null,
    findStart: () => undefined, getStart: () => undefined, setStart: (_id: number, _site: unknown, start: never) => start,
  };
  const ids = {
    load: async () => {},
    listByShow: (site: string, show: number) => all.filter((e) => e.places.some((p) => p.site === site && p.show === show)),
    listEntries: (key: string) => all.filter(({ id }) => links.get(id).key === key).map(({ id }) => id),
    findTvdb: () => 5,
  };
  const cards = new AnimeCards({ series: new AnimeSeries(ids, links, factsStore), facts: factsStore });
  const history = { createEntryFinder: () => (id: number) => entries.find((e) => e.id === id) as ListEntry | undefined };
  const source = uses as 'anilist' | 'tmdb';
  const getSources = () => ({ animeSeries: source, animeMovies: source });
  const family = new AnimeFamily({ ids, links, facts: factsStore });
  return new AnimeLibrary({ ids, links, facts: factsStore, family, cards, history, recommendations: { list: async () => [] }, getSources, ...more });
}
