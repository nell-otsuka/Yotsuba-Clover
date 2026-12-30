import { apiFetch } from './client';

interface EpisodePlace {
  season: number;
  number: number;
}

/** How the anime of the library divides into cards, to look at before it does. */
export interface AnimeReport {
  series: {
    title: string;
    /** AniList ids of its cards. */
    entries: number[];
    /** Episodes no card has. */
    unplaced: EpisodePlace[];
    /** Episodes two cards have. */
    doubled: EpisodePlace[];
  }[];
  movies: { title: string; entry: number | null }[];
}

export interface AnimeLink {
  /** `tv:<TMDB id>` or `movie:<TMDB id>`. */
  key: string;
  /** Who linked them. Only `admin` was done by hand. */
  source: 'list' | 'sequel' | 'name' | 'prequel' | 'show' | 'admin';
}

export interface LinkableTitle {
  key: string;
  isMovie: boolean;
  title: string;
  year: string;
  poster: string;
}

export const animeApi = {
  getReport: () => apiFetch<AnimeReport>('/api/anime/report'),
  searchTitles: (query: string) =>
    apiFetch<{ titles: LinkableTitle[] }>(`/api/anime/titles?query=${encodeURIComponent(query)}`),
  getLink: (entryId: number) => apiFetch<{ link: AnimeLink | null }>(`/api/anime/${entryId}/link`),
  /** Null goes back to the automatic one. */
  setLink: (entryId: number, key: string | null) =>
    apiFetch<{ link: AnimeLink | null }>(`/api/anime/${entryId}/link`, {
      method: 'PUT',
      body: JSON.stringify({ key }),
    }),
};
