import { EpisodeItem } from '../../types';

export type EpisodePlayState = 'playing' | 'in-progress' | 'watched' | 'unwatched';

export interface EpisodeDisplayStateOptions {
  playingSeason?: number;
  playingEpisode?: number;
}

export interface EpisodeDisplayState {
  state: EpisodePlayState;
  showWatchedCheck: boolean;
  progressPct: number;
}

/** Local calendar date formatted as YYYY-MM-DD so date-only air dates never shift by UTC offset. */
export function localTodayIso(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Pure 4-state episode display model driven strictly by Jellyfin playback state:
 * playing -> in-progress (progressPct > 0) -> watched -> unwatched.
 * During a rewatch (watched === true && progressPct > 0), state is 'in-progress'
 * while showWatchedCheck stays true so the watched mark is preserved.
 */
export function getEpisodeDisplayState(
  ep: Pick<EpisodeItem, 'season' | 'number' | 'watched' | 'progressPct'>,
  opts: EpisodeDisplayStateOptions = {}
): EpisodeDisplayState {
  const epSeason = ep.season ?? 1;
  const rawProgress = ep.progressPct ?? 0;
  const progressPct = Number.isFinite(rawProgress) ? Math.max(0, Math.min(100, rawProgress)) : 0;
  const isPlaying =
    opts.playingSeason !== undefined &&
    opts.playingEpisode !== undefined &&
    opts.playingSeason === epSeason &&
    opts.playingEpisode === ep.number;

  if (isPlaying) {
    return {
      state: 'playing',
      showWatchedCheck: Boolean(ep.watched),
      progressPct,
    };
  }
  if (progressPct > 0) {
    return {
      state: 'in-progress',
      showWatchedCheck: Boolean(ep.watched),
      progressPct,
    };
  }
  if (ep.watched) {
    return {
      state: 'watched',
      showWatchedCheck: true,
      progressPct: 0,
    };
  }
  return {
    state: 'unwatched',
    showWatchedCheck: false,
    progressPct: 0,
  };
}
