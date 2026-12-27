import { playbackApi } from '../api/playbackApi';
import type { PlaybackInfo, ProgressReport } from '../api/playbackApi';
import type { SavedWatchState } from '../types';

export { pickPreferredAudioIndex, pickPreferredSubtitleIndex } from '../api/playbackApi';

/** Fetches playback metadata and stream URLs for a Jellyfin item. */
export function fetchPlaybackInfo(itemId: string): Promise<PlaybackInfo> {
  return playbackApi.getInfo(itemId);
}

/** Sends a playback progress report (optionally with keepalive during page teardown). */
export function reportPlaybackProgress(
  payload: ProgressReport,
  init?: RequestInit
): Promise<{ ok: boolean; saved?: SavedWatchState }> {
  return playbackApi.reportProgress(payload, init);
}
