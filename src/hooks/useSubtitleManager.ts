import { subtitlesApi } from '../api/subtitlesApi';
import type { ManualSubtitleResult, SubtitleTargetQuery } from '../api/subtitlesApi';

type VisibilityBatchPayload = Parameters<typeof subtitlesApi.setVisibilityBatch>[0];
type RemoveSubtitlePayload = {
  language: string;
  forced: boolean;
  hi: boolean;
  path: string;
};
type DownloadSubtitleCandidate = Pick<
  ManualSubtitleResult,
  'provider' | 'subtitle' | 'releaseInfo' | 'hi' | 'forced'
>;

/** Loads installed subtitle tracks and provider status for an episode or movie. */
export function fetchSubtitleState(query: SubtitleTargetQuery) {
  return subtitlesApi.getState(query);
}

/** Searches external subtitle providers for an episode or movie. */
export function searchSubtitles(query: SubtitleTargetQuery) {
  return subtitlesApi.search(query);
}

/** Loads aggregated subtitle visibility state across a series or season. */
export function fetchSeriesSubtitleState(seriesJellyfinId: string, season?: number) {
  return subtitlesApi.getSeriesState(seriesJellyfinId, season);
}

/** Updates visibility for a single subtitle track on one item. */
export function setSubtitleVisibility(jellyfinItemId: string, trackKey: string, hidden: boolean) {
  return subtitlesApi.setVisibility(jellyfinItemId, trackKey, hidden);
}

/** Updates visibility for matching subtitle tracks across a series or season. */
export function setSubtitleVisibilityBatch(payload: VisibilityBatchPayload) {
  return subtitlesApi.setVisibilityBatch(payload);
}

/** Deletes an external subtitle file from disk. */
export function removeSubtitle(query: SubtitleTargetQuery, sub: RemoveSubtitlePayload) {
  return subtitlesApi.remove(query, sub);
}

/** Downloads a subtitle candidate from a provider. */
export function downloadSubtitle(
  query: SubtitleTargetQuery,
  candidate: DownloadSubtitleCandidate
) {
  return subtitlesApi.download(query, candidate);
}
