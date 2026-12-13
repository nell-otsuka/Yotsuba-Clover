/**
 * Decides how a watched episode may change a user's AniList entry.
 *
 * Yotsuba Clover only ever moves an entry forward: it never lowers progress, never turns a status
 * back (Completed stays Completed), and never touches a status the user chose such as Paused,
 * Dropped or Repeating. Anything it does not need to change is left out of the update.
 */

export type AniListStatus =
  'CURRENT' | 'PLANNING' | 'COMPLETED' | 'DROPPED' | 'PAUSED' | 'REPEATING';

export interface AniListEntry {
  status: AniListStatus;
  progress: number;
}

export interface WatchedEpisode {
  /** Episode number just watched. Movies count as 1. */
  episode: number;
  /** Episodes in the title according to AniList, when known. */
  totalEpisodes?: number | null;
  isMovie: boolean;
}

/** The fields to send, or null when the entry must stay as it is. */
export interface AniListUpdate {
  progress?: number;
  status?: 'CURRENT' | 'COMPLETED';
}

export function planAniListUpdate(
  entry: AniListEntry | null,
  watched: WatchedEpisode,
): AniListUpdate | null {
  const progress = watched.isMovie ? 1 : Math.floor(watched.episode);
  if (!Number.isFinite(progress) || progress < 1) return null;
  const total = watched.totalEpisodes && watched.totalEpisodes > 0 ? watched.totalEpisodes : null;
  // Never write a progress past the last episode AniList knows about
  if (total && progress > total) return null;
  const finished = watched.isMovie || progress === total;
  const forwardStatus = finished ? 'COMPLETED' : 'CURRENT';

  if (!entry) return { progress, status: forwardStatus };

  const current = Math.max(0, Math.floor(entry.progress || 0));
  switch (entry.status) {
    case 'COMPLETED':
      return null;
    case 'PLANNING':
      return { progress: Math.max(progress, current), status: forwardStatus };
    case 'CURRENT':
      if (progress <= current) return null;
      return finished ? { progress, status: 'COMPLETED' } : { progress };
    case 'PAUSED':
    case 'DROPPED':
    case 'REPEATING':
      return progress > current ? { progress } : null;
    default:
      return null;
  }
}
