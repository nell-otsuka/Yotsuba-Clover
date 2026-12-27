import type { CategoryTab, MediaItem, ScheduleEvent } from '../types';
import { isMovieFormat } from './format';

export const CATEGORIES: CategoryTab[] = ['anime', 'movies', 'tv'];

export const CATEGORY_LABELS: Record<CategoryTab, string> = {
  anime: 'Anime',
  movies: 'Movies',
  tv: 'TV Shows',
};

/** Without an anime library, anime is listed with the other movies and series. */
function fit<T extends { category: CategoryTab }>(
  entry: T,
  shown: CategoryTab[],
  isMovie: boolean
): T {
  if (entry.category !== 'anime' || shown.includes('anime')) return entry;
  return { ...entry, category: isMovie ? 'movies' : 'tv' };
}

export function fitItems(items: MediaItem[], shown: CategoryTab[]): MediaItem[] {
  return items.map((item) => fit(item, shown, isMovieFormat(item.format)));
}

export function fitEvents(events: ScheduleEvent[], shown: CategoryTab[]): ScheduleEvent[] {
  return events.map((event) => fit(event, shown, event.source === 'radarr'));
}
