/**
 * Decides how a watched episode may change a user's AniList entry.
 *
 * Yotsuba Clover only ever moves an entry forward: it never lowers progress, never turns a status
 * back (Completed stays Completed), and never touches a status the user chose such as Paused or
 * Dropped. The one exception is a rewatch the user started, which sets a Completed entry to
 * Rewatching. Anything it does not need to change is left out of the update. What the user sets by
 * hand on the title page always counts (`planAniListEdit`).
 */

export type AniListStatus =
  'CURRENT' | 'PLANNING' | 'COMPLETED' | 'DROPPED' | 'PAUSED' | 'REPEATING';

export interface AniListEntry {
  status: AniListStatus;
  progress: number;
  /** How often it was watched again. */
  repeat?: number;
  /** In the score system of the user. 0 for no score. */
  score?: number;
}

/** How a user gives scores on AniList. */
export type AniListScoreFormat =
  'POINT_100' | 'POINT_10_DECIMAL' | 'POINT_10' | 'POINT_5' | 'POINT_3';

export interface WatchedEpisode {
  /** Episode number just watched. Movies count as 1. */
  episode: number;
  /** Episodes in the title according to AniList, when known. */
  totalEpisodes?: number | null;
  isMovie: boolean;
  /** Part of a rewatch that AniList does not know yet. Then episode 0 is its start. */
  isRewatch?: boolean;
}

/** The fields to send, or null when the entry must stay as it is. */
export interface AniListUpdate {
  progress?: number;
  status?: AniListStatus;
  repeat?: number;
  score?: number;
}

/** What the user set by hand. It counts as it is, also when it goes back. */
export type AniListEdit = Required<AniListEntry>;

export function planAniListEdit(
  edit: AniListEdit,
  totalEpisodes: number | null
): AniListUpdate {
  return {
    ...edit,
    progress: totalEpisodes ? Math.min(edit.progress, totalEpisodes) : edit.progress,
  };
}

function planActiveOrStopped(
  entry: AniListEntry,
  progress: number,
  current: number,
  finished: boolean
): AniListUpdate | null {
  if (entry.status === 'PLANNING') {
    return { progress: Math.max(progress, current), status: finished ? 'COMPLETED' : 'CURRENT' };
  }
  if (progress <= current) return null;
  if (entry.status === 'CURRENT' && finished) return { progress, status: 'COMPLETED' };
  return { progress };
}

function planExistingUpdate(
  entry: AniListEntry,
  progress: number,
  finished: boolean,
  isRewatch: boolean
): AniListUpdate | null {
  const seenAgain = { progress, status: 'COMPLETED' as const, repeat: (entry.repeat ?? 0) + 1 };
  const current = Math.max(0, Math.floor(entry.progress || 0));
  if (entry.status === 'COMPLETED') {
    if (!isRewatch) return null;
    return finished ? seenAgain : { progress, status: 'REPEATING' };
  }
  if (entry.status === 'REPEATING') {
    if (finished) return seenAgain;
    return progress > current ? { progress } : null;
  }
  if (['PLANNING', 'CURRENT', 'PAUSED', 'DROPPED'].includes(entry.status)) {
    return planActiveOrStopped(entry, progress, current, finished);
  }
  return null;
}

export function planAniListUpdate(
  entry: AniListEntry | null,
  watched: WatchedEpisode
): AniListUpdate | null {
  if (watched.isRewatch && watched.episode === 0) {
    return entry?.status === 'COMPLETED' ? { progress: 0, status: 'REPEATING' } : null;
  }
  const progress = watched.isMovie ? 1 : Math.floor(watched.episode);
  if (!Number.isFinite(progress) || progress < 1) return null;
  const total = watched.totalEpisodes && watched.totalEpisodes > 0 ? watched.totalEpisodes : null;
  // Never write a progress past the last episode AniList knows about
  if (total && progress > total) return null;
  const finished = watched.isMovie || progress === total;
  if (!entry) return { progress, status: finished ? 'COMPLETED' : 'CURRENT' };
  return planExistingUpdate(entry, progress, finished, Boolean(watched.isRewatch));
}
