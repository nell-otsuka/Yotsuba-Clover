import { anilistApi } from '../api/anilistApi';
import type {
  AniListConfigResponse,
  AniListEntry,
  AniListHistoryOverview,
  AniListMatchQuery,
  WaitingAniListAccount,
} from '../api/anilistApi';

/** Loads whether AniList is connected and how this host links accounts. */
export function getAniListConfig(): Promise<AniListConfigResponse> {
  return anilistApi.getConfig();
}

/** Starts AniList browser sign-in and returns the redirect URL and app origin. */
export function startAniListSignIn(): Promise<{ url: string; appAddress: string }> {
  return anilistApi.startSignIn();
}

/** Loads the AniList account waiting to be confirmed in the browser. */
export function getWaitingAniList(): Promise<WaitingAniListAccount> {
  return anilistApi.getWaiting();
}

/** Confirms the pending AniList account link. */
export function confirmWaitingAniList(): Promise<{ ok: boolean }> {
  return anilistApi.confirmWaiting();
}

/** Connects AniList using a pasted access token. */
export function connectAniList(token: string): Promise<{ ok: boolean; username: string }> {
  return anilistApi.connect(token);
}

/** Disconnects the current user's AniList account. */
export function disconnectAniList(): Promise<{ ok: boolean }> {
  return anilistApi.disconnect();
}

/** Loads the AniList watch-history sync overview for the current user. */
export function getAniListHistory(): Promise<AniListHistoryOverview> {
  return anilistApi.getHistory();
}

/** Toggles AniList watch-history sync and optionally removes prior marks. */
export function setAniListHistory(isOn: boolean, takeBack = false): Promise<{ ok: boolean }> {
  return anilistApi.setHistory(isOn, takeBack);
}

/** Saves or removes an AniList list entry and returns the stored entry. */
export function saveAniListEntry(
  query: AniListMatchQuery,
  mediaId: number,
  entry: AniListEntry | null,
  itemId: string
): Promise<AniListEntry | null> {
  return anilistApi.saveEntry(query, mediaId, entry, itemId).then((res) => res.entry);
}
