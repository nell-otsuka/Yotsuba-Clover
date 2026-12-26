const ANILIST_URL = 'https://graphql.anilist.co';
const SAME_START_DAYS = 3;
const CACHE_TTL_MS = 60 * 60_000;
const MAX_CACHE_ENTRIES = 200;

const cache = new Map<string, { at: number; entries: AnimeName[] }>();

const QUERY = `query ($search: String) {
  Page(perPage: 50) {
    media(search: $search, type: ANIME, format_in: [TV, TV_SHORT, ONA, MOVIE, OVA, SPECIAL]) {
      id format episodes
      title { romaji english native }
      startDate { year month day }
      endDate { year month day }
    }
  }
}`;

export interface AnimeName {
  id: number;
  format: string | null;
  /** Null while it is not known how many there will be. */
  episodes: number | null;
  titles: string[];
  startDate: string;
  /** Empty while it is still coming out. */
  endDate: string;
}

interface RawDate {
  year: number | null;
  month: number | null;
  day: number | null;
}

export function clearAnimeNameCache(): void {
  cache.clear();
}

/** Releases often use the romanized name, which Sonarr and TMDB do not always know. */
export async function findAnimeNames(search: string): Promise<AnimeName[]> {
  const key = search.trim().toLowerCase();
  if (!key) return [];
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && now - cached.at < CACHE_TTL_MS) return cached.entries;

  const res = await fetch(ANILIST_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { search } }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`AniList error (${res.status})`);
  const json = (await res.json()) as {
    data?: {
      Page?: {
        media?: {
          id: number;
          format: string | null;
          episodes: number | null;
          title: Record<'romaji' | 'english' | 'native', string | null>;
          startDate: RawDate;
          endDate?: RawDate | null;
        }[];
      };
    };
  };
  const two = (n: number | null) => String(n ?? 1).padStart(2, '0');
  const toDay = (d?: RawDate | null) =>
    d?.year ? `${d.year}-${two(d.month)}-${two(d.day)}` : '';
  const entries = (json.data?.Page?.media ?? []).map((media) => ({
    id: media.id,
    format: media.format,
    episodes: media.episodes,
    titles: [media.title.romaji, media.title.english, media.title.native].filter(
      (t): t is string => Boolean(t)
    ),
    startDate: toDay(media.startDate),
    endDate: toDay(media.endDate),
  }));
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: now, entries });
  return entries;
}

/** Extras of a series, or a title that was never on TV. */
export function isOva({ format }: Pick<AnimeName, 'format'>): boolean {
  return format === 'OVA' || format === 'SPECIAL';
}

export function startedTogether(a: string | undefined, b: string | undefined): boolean {
  const days = Math.abs(Date.parse(a ?? '') - Date.parse(b ?? '')) / 86_400_000;
  return days <= SAME_START_DAYS;
}
