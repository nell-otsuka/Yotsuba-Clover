import { MediaItem } from '../types';

const SEASON_NAMES = ['Winter', 'Spring', 'Summer', 'Fall'] as const;

/** `all`, a whole year such as `2026`, or one season such as `2026-spring`. */
export type SeasonFilter = string;

export function parseSeasonFilter(raw: string | null): SeasonFilter {
  return raw && /^(19|20)\d{2}(-(winter|spring|summer|fall))?$/.test(raw) ? raw : 'all';
}

/** "Spring 2026", or "2026" for a whole year. */
export function formatSeasonFilter(season: SeasonFilter): string {
  if (season === 'all') return 'Any Season';
  const [year, name] = season.split('-');
  return name ? `${name[0].toUpperCase()}${name.slice(1)} ${year}` : year;
}

/** What can be picked for one year. */
export function listSeasonOptions(year: number): { value: SeasonFilter; label: string }[] {
  return ['all', ...SEASON_NAMES.map((name) => `${year}-${name.toLowerCase()}`), String(year)].map(
    (value) => ({
      value,
      label: value === String(year) ? `All of ${year}` : formatSeasonFilter(value),
    })
  );
}

/** Shows of a season often start a few days before its quarter, like on the server. */
const EARLY_START_MS = 10 * 86_400_000;

function seasonOf(isoDate: string): SeasonFilter {
  const date = new Date(Date.parse(isoDate.slice(0, 10)) + EARLY_START_MS);
  const name = SEASON_NAMES[Math.floor(date.getUTCMonth() / 3)];
  return `${date.getUTCFullYear()}-${name.toLowerCase()}`;
}

/** A series also matches when one of its later seasons started then. */
export function matchesSeasonFilter(
  item: Pick<MediaItem, 'startDates' | 'releaseDate' | 'year'>,
  season: SeasonFilter
): boolean {
  if (season === 'all') return true;
  const dates = [...(item.startDates ?? []), item.releaseDate ?? ''].filter((date) =>
    /^\d{4}-\d{2}-\d{2}/.test(date)
  );
  if (!season.includes('-')) {
    return dates.length > 0 ? dates.some((date) => date.startsWith(season)) : item.year === season;
  }
  return dates.some((date) => seasonOf(date) === season);
}
