const ANILIST_URL = 'https://graphql.anilist.co';
const SAME_START_DAYS = 3;

const QUERY = `query ($search: String) {
  Page(perPage: 25) {
    media(search: $search, type: ANIME, format_in: [TV, TV_SHORT, ONA, MOVIE]) {
      title { romaji english native }
      startDate { year month day }
    }
  }
}`;

export interface AnimeName {
  titles: string[];
  startDate: string;
}

/** Releases often use the romanized name, which Sonarr and TMDB do not always know. */
export async function findAnimeNames(search: string): Promise<AnimeName[]> {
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
          title: Record<'romaji' | 'english' | 'native', string | null>;
          startDate: { year: number | null; month: number | null; day: number | null };
        }[];
      };
    };
  };
  const two = (n: number | null) => String(n ?? 1).padStart(2, '0');
  return (json.data?.Page?.media ?? []).map(({ title, startDate: d }) => ({
    titles: [title.romaji, title.english, title.native].filter((t): t is string => Boolean(t)),
    startDate: d.year ? `${d.year}-${two(d.month)}-${two(d.day)}` : '',
  }));
}

export function startedTogether(a: string | undefined, b: string | undefined): boolean {
  const days = Math.abs(Date.parse(a ?? '') - Date.parse(b ?? '')) / 86_400_000;
  return days <= SAME_START_DAYS;
}
