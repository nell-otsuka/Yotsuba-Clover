/** Reads the public list of which episodes of an AniList entry are which on TheTVDB and TMDB. */

export type ListSite = 'tvdb' | 'tmdb';

/** From and to, both counted in. Null when it goes on. */
export type EpisodeRange = [from: number, to: number | null];

/** Episodes of an entry, and where they are in the season. */
export interface ListedSpan {
  entry: EpisodeRange;
  /** Several when others stand between them. */
  season: EpisodeRange[];
}

export interface ListedPlace {
  site: ListSite;
  show: number;
  season: number;
  spans: ListedSpan[];
}

export interface ListedAnime {
  places: ListedPlace[];
  /** On TMDB. */
  movies: number[];
}

/** `{ "anilist:1": { "tvdb_show:2:s1": { "1-12": "13-24" } } }` */
export type RawAnimeList = Record<string, Record<string, Record<string, string>>>;

const SITES: Record<string, ListSite> = { tvdb_show: 'tvdb', tmdb_show: 'tmdb' };

function readRange(text: string): EpisodeRange | null {
  const [, from, dash, to] = /^(\d+)(-?)(\d*)$/.exec(text.trim()) ?? [];
  if (!from) return null;
  return [Number(from), to ? Number(to) : dash ? null : Number(from)];
}

function countOf(ranges: EpisodeRange[]): number {
  return ranges.reduce((sum, [from, to]) => sum + (to === null ? Infinity : to - from + 1), 0);
}

/** One episode can be several on the other side, as long as it comes out even. */
function fits({ entry, season }: ListedSpan): boolean {
  const [own, there] = [countOf([entry]), countOf(season)];
  if (own === Infinity || there === Infinity) return own === there && season.length === 1;
  return own > 0 && there > 0 && (own % there === 0 || there % own === 0);
}

function readSpans(episodes: Record<string, string>): ListedSpan[] {
  return Object.entries(episodes).flatMap(([own, there]) => {
    const entry = readRange(own);
    // The ratio behind the line says nothing that the two lengths do not say
    const season = there.split('|')[0].split(',').map(readRange);
    return entry && season.every((r) => r !== null) ? [{ entry, season }] : [];
  });
}

/**
 * Lengths that do not fit are mistakes. Most often the first episode was already in the season
 * before, and without it they fit.
 */
function dropMistakes(places: ListedPlace[]): ListedPlace[] {
  const isTaken = (site: ListSite, episode: number) =>
    places.some(
      (p) =>
        p.site === site &&
        p.spans.some(({ entry: [from, to] }) => from < episode && to !== null && to >= episode)
    );
  return places.flatMap((place) => {
    const spans = place.spans.flatMap((span) => {
      if (fits(span)) return [span];
      const [from, to] = span.entry;
      const later: ListedSpan = { ...span, entry: [from + 1, to] };
      return isTaken(place.site, from) && countOf([later.entry]) === countOf(span.season) ? [later] : [];
    });
    return spans.length > 0 ? [{ ...place, spans }] : [];
  });
}

export function readAnimeList(raw: RawAnimeList): Record<string, ListedAnime> {
  const entries: Record<string, ListedAnime> = {};
  for (const [source, targets] of Object.entries(raw)) {
    const id = /^anilist:(\d+)$/.exec(source)?.[1];
    if (!id) continue;
    const places: ListedPlace[] = [];
    const movies: number[] = [];
    for (const [target, episodes] of Object.entries(targets)) {
      const [provider, there, scope = ''] = target.split(':');
      const season = /^s(\d+)$/.exec(scope)?.[1];
      if (provider === 'tmdb_movie') movies.push(Number(there));
      if (!SITES[provider] || season === undefined) continue;
      const spans = readSpans(episodes);
      places.push({ site: SITES[provider], show: Number(there), season: Number(season), spans });
    }
    const right = dropMistakes(places);
    if (right.length > 0 || movies.length > 0) entries[id] = { places: right, movies };
  }
  return entries;
}
