import { AniListMatchResponse, AniListMedia, AniListStatus } from '../api/anilistApi';

const STATUS_LABELS: Record<AniListStatus, string> = {
  CURRENT: 'Watching',
  PLANNING: 'Planning',
  COMPLETED: 'Completed',
  DROPPED: 'Dropped',
  PAUSED: 'Paused',
  REPEATING: 'Rewatching',
};

const FORMAT_LABELS: Record<string, string> = {
  TV: 'TV',
  TV_SHORT: 'TV Short',
  MOVIE: 'Movie',
  ONA: 'ONA',
  OVA: 'OVA',
  SPECIAL: 'Special',
  MUSIC: 'Music',
};

export function aniListTitle(media: AniListMedia): string {
  return media.title.english || media.title.romaji || media.title.native || `AniList ${media.id}`;
}

/** `TV · 2011 · 12 eps` */
export function aniListDetails(media: AniListMedia): string {
  return [
    media.format ? FORMAT_LABELS[media.format] || media.format : null,
    media.year,
    media.episodes ? `${media.episodes} ep${media.episodes === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** `Watching · 4 / 12`, or `Not on your list` */
export function aniListEntryLabel(match: AniListMatchResponse): string {
  if (!match.entry) return 'Not on your list';
  const total = match.media?.episodes;
  const progress = total ? `${match.entry.progress} / ${total}` : `${match.entry.progress}`;
  return `${STATUS_LABELS[match.entry.status]} · ${progress}`;
}

/** What saving the current episode will do, in a few words. */
export function aniListPlanLabel(match: AniListMatchResponse, isMovie: boolean): string {
  const plan = match.plan;
  if (!plan) {
    return match.entry?.status === 'COMPLETED'
      ? 'Already completed, nothing will change'
      : 'Already up to date, nothing will change';
  }
  if (isMovie || (plan.status === 'COMPLETED' && plan.progress === undefined)) {
    return 'Will be marked Completed';
  }
  const episode = plan.progress !== undefined ? `Episode ${plan.progress} will be saved` : '';
  if (plan.status === 'COMPLETED') return `${episode} and marked Completed`;
  if (plan.status === 'CURRENT' && match.entry?.status !== 'CURRENT') {
    return `${episode} and marked Watching`;
  }
  return episode;
}
