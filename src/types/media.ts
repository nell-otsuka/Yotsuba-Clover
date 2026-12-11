import { Download } from './downloads';
import { CategoryTab } from './user';

export type MediaFormat = 'anime-series' | 'anime-movie' | 'movie' | 'tv';
export type LibraryStatus = 'ready' | 'saved' | 'discover';

export interface CastMember {
  name: string;
  character: string;
  profile: string | null;
}

export interface EpisodeItem {
  jellyfinEpisodeId?: string;
  season?: number;
  number: number;
  title: string;
  overview: string;
  durationMin: number;
  airDate: string;
  still: string;
  downloaded: boolean;
  watched: boolean;
  progressPct?: number;
  sizeGB?: number;
  subtitles?: string;
}

export interface MediaItem {
  id: string;
  jellyfinId?: string;
  tmdbId: number;
  category: CategoryTab;
  format: MediaFormat;
  title: string;
  originalTitle?: string;
  year: string;
  rating: number;
  poster: string;
  backdrop: string;
  overview: string;
  genres: string[];
  runtimeMin: number;
  episodesCount?: number;
  seasonsCount?: number;
  releaseStatus: string;
  studio: string;
  libraryStatus: LibraryStatus;
  inWatchlist: boolean;
  sizeGB?: number;
  audioLabel?: string;
  subtitleLabel?: string;
  resumeMinutes?: number;
  resumeSeason?: number;
  resumeEpisode?: number;
  /** What is downloading for this title, or went wrong. */
  downloads?: Download[];
  cast: CastMember[];
  episodes?: EpisodeItem[];
}

export interface ScheduleEvent {
  id: string;
  mediaId: string;
  title: string;
  category: CategoryTab;
  subtitle: string;
  source: string;
  airDate: string;
  countdown: string;
  poster: string;
  monitored: boolean;
}

export interface ServiceHealth {
  id: string;
  name: string;
  role: string;
  status: 'healthy' | 'warning' | 'unknown';
  detail: string;
  metric: string;
  url?: string;
}
