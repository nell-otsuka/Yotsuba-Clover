import { EpisodeItem } from '../../types';
export { localTodayIso } from '../../utils/format';

export type EpisodePlayState = 'playing' | 'in-progress' | 'watched' | 'unwatched';

export interface EpisodeDisplayStateOptions {
  playingSeason?: number;
  playingEpisode?: number;
}

export interface EpisodeDisplayState {
  state: EpisodePlayState;
  progressPct: number;
}

/**
 * Pure 4-state episode display model driven strictly by Jellyfin playback state:
 * playing -> watched -> in-progress (progressPct > 0) -> unwatched.
 * A watched episode stays watched while it is seen again, and only gains a progress bar.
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
      progressPct,
    };
  }
  if (ep.watched) {
    return {
      state: 'watched',
      progressPct,
    };
  }
  if (progressPct > 0) {
    return {
      state: 'in-progress',
      progressPct,
    };
  }
  return {
    state: 'unwatched',
    progressPct: 0,
  };
}
