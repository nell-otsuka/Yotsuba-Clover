import type { JellyfinUserDto } from '../types.js';
import { APP_VERSION } from '../version.js';
import { Live, readLive } from '../utils/live.js';
import { DEFAULT_WATCH_THRESHOLDS, JellyfinError } from './jellyfinTypes.js';
import type {
  ImportedMediaQuery, JellyfinAuthResult, JellyfinItemDto, JellyfinItemImageDto,
  JellyfinMediaSourceDto, JellyfinMediaStreamDto, JellyfinPersonDto,
  JellyfinRemoteImageDto, JellyfinRemoteImagesResponse, JellyfinTransport,
  JellyfinViewDto, MovieAddedInfo, MovieMediaSnapshot, RemoteSearchHit, WatchThresholds,
} from './jellyfinTypes.js';
import * as jfImages from './jellyfinImages.js';
import * as jfMedia from './jellyfinMedia.js';
import * as jfStreams from './jellyfinStreams.js';
import * as jfUsers from './jellyfinUsers.js';

export { DEFAULT_WATCH_THRESHOLDS, JellyfinError };
export type {
  ImportedMediaQuery, JellyfinAuthResult, JellyfinItemDto, JellyfinItemImageDto,
  JellyfinMediaSourceDto, JellyfinMediaStreamDto, JellyfinPersonDto,
  JellyfinRemoteImageDto, JellyfinRemoteImagesResponse, JellyfinViewDto,
  MovieAddedInfo, MovieMediaSnapshot, RemoteSearchHit, WatchThresholds,
};

const CLIENT_HEADER = `MediaBrowser Client="Yotsuba Clover", Device="Web", Version="${APP_VERSION}"`;
const REQUEST_TIMEOUT_MS = 30_000;
const PLAYBACK_THRESHOLDS_TTL_MS = 5 * 60_000;
const EPISODE_FIELDS =
  'Overview,MediaSources,PremiereDate,AirsBeforeSeasonNumber,AirsBeforeEpisodeNumber,AirsAfterSeasonNumber';
const LIBRARY_ITEM_FIELDS =
  'Overview,Genres,Studios,ProviderIds,People,MediaSources,ChildCount,RecursiveItemCount,Status,OriginalTitle,DateCreated';

export async function resolveWatchThresholds(
  jellyfin: Pick<JellyfinClient, 'getPlaybackThresholds'>,
  keyLoader?: { getKeys: () => { jellyfin: string }; ensureKeys?: () => Promise<{ jellyfin: string }> },
  fallbackToken?: string
): Promise<WatchThresholds> {
  if (typeof jellyfin.getPlaybackThresholds !== 'function') return { ...DEFAULT_WATCH_THRESHOLDS };
  let token = fallbackToken || '';
  if (keyLoader) {
    let jfKey = keyLoader.getKeys().jellyfin;
    if (!jfKey && typeof keyLoader.ensureKeys === 'function') {
      jfKey = (await keyLoader.ensureKeys().catch(() => undefined))?.jellyfin || '';
    }
    if (jfKey) token = jfKey;
  }
  if (!token) return { ...DEFAULT_WATCH_THRESHOLDS };
  return jellyfin.getPlaybackThresholds(token).catch(() => ({ ...DEFAULT_WATCH_THRESHOLDS }));
}

export class JellyfinClient {
  private readonly goneLibraries = new Set<string>();
  private playbackThresholdsCache: { value: WatchThresholds; expiresAt: number } | null = null;
  /** Counts the changes, so that an answer from another Jellyfin is not kept. */
  private changes = 0;
  private readonly transport: JellyfinTransport;

  constructor(private readonly address: Live<string>) {
    this.transport = {
      baseUrl: () => this.baseUrl,
      authHeader: (token) => this.authHeader(token),
      request: (url, init) => this.request(url, init),
      fetchJson: (path, token, signal) => this.fetchJson(path, token, signal),
      fetchItems: (path, token, signal) => this.fetchItems(path, token, signal),
    };
  }

  /** Without a DeviceId, Jellyfin uses the one that belongs to the token. */
  authHeader(token?: string): string {
    return token ? `${CLIENT_HEADER}, Token="${token}"` : CLIENT_HEADER;
  }

  private request(url: string, init: RequestInit = {}): Promise<Response> {
    const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
    return fetch(url, { ...init, signal }).catch((cause: unknown) => {
      if (cause instanceof Error && cause.name === 'AbortError') throw cause;
      throw new Error('Jellyfin does not answer', { cause });
    });
  }

  private async fetchJson<T>(path: string, token: string, signal?: AbortSignal): Promise<T> {
    const res = await this.request(`${this.baseUrl}${path}`, {
      headers: { Authorization: this.authHeader(token) },
      signal,
    });
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    return (await res.json()) as T;
  }

  private async fetchItems<T = JellyfinItemDto>(
    path: string,
    token: string,
    signal?: AbortSignal
  ): Promise<T[]> {
    return (await this.fetchJson<{ Items?: T[] }>(path, token, signal)).Items || [];
  }

  /** After a service was added, changed or removed. */
  forget(): void {
    this.changes++;
    this.playbackThresholdsCache = null;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  private get baseUrl(): string {
    return readLive(this.address);
  }

  getPublicUsers(): Promise<JellyfinUserDto[]> {
    return jfUsers.getPublicUsers(this.transport);
  }

  authenticateByName(username: string, password: string): Promise<JellyfinAuthResult> {
    return jfUsers.authenticateByName(this.transport, username, password);
  }

  signOut(token: string): Promise<void> {
    return jfUsers.signOut(this.transport, token);
  }

  getUser(userId: string, token: string): Promise<JellyfinUserDto> {
    return jfUsers.getUser(this.transport, userId, token);
  }

  listUsers(adminToken: string): Promise<JellyfinUserDto[]> {
    return jfUsers.listUsers(this.transport, adminToken);
  }

  createUser(adminToken: string, name: string, password: string): Promise<JellyfinUserDto> {
    return jfUsers.createUser(this.transport, adminToken, name, password);
  }

  setUserAdmin(adminToken: string, userId: string, isAdmin: boolean): Promise<JellyfinUserDto> {
    return jfUsers.updateUserPolicy(this.transport, adminToken, userId, { IsAdministrator: isAdmin });
  }

  deleteUser(adminToken: string, userId: string): Promise<void> {
    return jfUsers.deleteUser(this.transport, adminToken, userId);
  }

  changePassword(userId: string, token: string, currentPassword: string, newPassword: string): Promise<void> {
    return jfUsers.changePassword(this.transport, userId, token, currentPassword, newPassword);
  }

  resetPassword(adminToken: string, targetUserId: string, newPassword: string): Promise<void> {
    return jfUsers.resetPassword(this.transport, adminToken, targetUserId, newPassword);
  }

  uploadAvatar(userId: string, token: string, base64Data: string, contentType: string): Promise<void> {
    return jfUsers.uploadAvatar(this.transport, userId, token, base64Data, contentType);
  }

  deleteAvatar(userId: string, token: string): Promise<void> {
    return jfUsers.deleteAvatar(this.transport, userId, token);
  }

  fetchAvatarStream(userId: string): Promise<Response> {
    return this.request(`${this.baseUrl}/Users/${encodeURIComponent(userId)}/Images/Primary?maxWidth=256&quality=90`);
  }

  async getUserViews(userId: string, token: string, signal?: AbortSignal): Promise<JellyfinViewDto[]> {
    const items = await this.fetchItems<JellyfinViewDto>(`/Users/${encodeURIComponent(userId)}/Views`, token, signal);
    return items.filter(({ Id }) => !this.goneLibraries.has(Id));
  }

  async listBoxSets(userId: string, token: string): Promise<{ id: string; name: string }[]> {
    const params = new URLSearchParams({ IncludeItemTypes: 'BoxSet', Recursive: 'true', SortBy: 'SortName' });
    const items = await this.fetchItems(`/Users/${encodeURIComponent(userId)}/Items?${params}`, token);
    return items.map(({ Id, Name }) => ({ id: Id, name: Name }));
  }

  getLibraryItems(userId: string, token: string, parentId: string, fields = LIBRARY_ITEM_FIELDS): Promise<JellyfinItemDto[]> {
    const params = new URLSearchParams({
      ParentId: parentId, IncludeItemTypes: 'Movie,Series', Recursive: 'true',
      Fields: fields, SortBy: 'DateCreated,SortName', SortOrder: 'Descending',
    });
    return this.fetchItems(`/Users/${encodeURIComponent(userId)}/Items?${params}`, token);
  }

  getLibraryEpisodes(userId: string, token: string, parentId: string): Promise<JellyfinItemDto[]> {
    const params = new URLSearchParams({
      ParentId: parentId, IncludeItemTypes: 'Episode', Recursive: 'true',
      Fields: EPISODE_FIELDS, EnableImages: 'false',
    });
    return this.fetchItems(`/Users/${encodeURIComponent(userId)}/Items?${params}`, token);
  }

  getItem(userId: string, token: string, itemId: string): Promise<JellyfinItemDto> {
    return this.fetchJson<JellyfinItemDto>(`/Users/${encodeURIComponent(userId)}/Items/${encodeURIComponent(itemId)}`, token);
  }

  setPlayed(userId: string, token: string, itemId: string, playedAt: string | null): Promise<void> {
    return jfStreams.setPlayed(this.transport, userId, token, itemId, playedAt);
  }

  getSeriesEpisodes(userId: string, token: string, seriesId: string): Promise<JellyfinItemDto[]> {
    const params = new URLSearchParams({ UserId: userId, Fields: EPISODE_FIELDS });
    return this.fetchItems(`/Shows/${encodeURIComponent(seriesId)}/Episodes?${params}`, token);
  }

  fetchItemImage(itemId: string, imageType: string, maxWidth = 800): Promise<Response> {
    const safeType = ['Primary', 'Backdrop', 'Thumb'].includes(imageType) ? imageType : 'Primary';
    return this.request(`${this.baseUrl}/Items/${encodeURIComponent(itemId)}/Images/${safeType}?maxWidth=${maxWidth}&quality=90`);
  }

  getRemoteImages(token: string, itemId: string, type: 'Primary' | 'Backdrop'): Promise<JellyfinRemoteImagesResponse> {
    return jfImages.getRemoteImages(this.transport, token, itemId, type);
  }

  getItemImages(token: string, itemId: string): Promise<JellyfinItemImageDto[]> {
    return jfImages.getItemImages(this.transport, token, itemId);
  }

  downloadRemoteImage(token: string, itemId: string, type: 'Primary' | 'Backdrop', providerName: string, imageUrl: string): Promise<void> {
    return jfImages.downloadRemoteImage(this.transport, token, itemId, type, providerName, imageUrl);
  }

  uploadItemImage(token: string, itemId: string, type: 'Primary' | 'Backdrop', base64Data: string, contentType: string): Promise<void> {
    return jfImages.uploadItemImage(this.transport, token, itemId, type, base64Data, contentType);
  }

  callLibraries<T>(
    token: string,
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    query: Record<string, string> = {},
    body?: unknown
  ): Promise<T> {
    return jfStreams.callLibraries(this.transport, token, method, path, query, body);
  }

  /** Jellyfin lists a removed library until its next scan is done. */
  setLibraryGone(id: string, isGone: boolean) {
    if (isGone) this.goneLibraries.add(id);
    else this.goneLibraries.delete(id);
  }

  /** Accounts that may only open some libraries keep the one that got a new id. */
  async moveLibraryAccess(token: string, from: string, to: string): Promise<void> {
    const plain = (id: string) => id.replaceAll('-', '').toLowerCase();
    const old = plain(from);
    for (const { Id, Policy } of await this.listUsers(token)) {
      const enabled = Policy?.EnabledFolders ?? [];
      if (Policy?.EnableAllFolders !== false || !enabled.some((id) => plain(id) === old)) continue;
      await jfUsers.updateUserPolicy(this.transport, token, Id, {
        EnabledFolders: enabled.map((id) => (plain(id) === old ? to : id)),
      });
    }
  }

  refreshLibrary(token: string): Promise<void> {
    return jfStreams.refreshLibrary(this.transport, token);
  }

  refreshItem(token: string, itemId: string): Promise<void> {
    return jfStreams.refreshItem(this.transport, token, itemId);
  }

  getAllVideos(apiKey: string): Promise<JellyfinItemDto[]> {
    const params = new URLSearchParams({ Recursive: 'true', IncludeItemTypes: 'Movie,Episode', Fields: 'MediaSources' });
    return this.fetchItems(`/Items?${params}`, apiKey);
  }

  async getVideo(apiKey: string, itemId: string): Promise<JellyfinItemDto | null> {
    const params = new URLSearchParams({ Ids: itemId, Fields: 'MediaSources' });
    return (await this.fetchItems(`/Items?${params}`, apiKey))[0] ?? null;
  }

  openSpeechAudio(apiKey: string, itemId: string, mediaSourceId: string, sampleRate: number): Promise<AsyncIterable<Uint8Array>> {
    return jfStreams.openSpeechAudio(this.transport, apiKey, itemId, mediaSourceId, sampleRate);
  }

  getSubtitleText(token: string, itemId: string, mediaSourceId: string, index: number, format: 'vtt' | 'srt' | 'ass'): Promise<string> {
    return jfStreams.getSubtitleText(this.transport, token, itemId, mediaSourceId, index, format);
  }

  hasImportedMedia(apiKey: string, query: ImportedMediaQuery, signal?: AbortSignal): Promise<boolean> {
    return jfMedia.hasImportedMedia(this.transport, apiKey, query, signal);
  }

  getMediaItemIds(
    apiKey: string,
    query: { tmdbId: number; mediaType: 'movie' | 'tv'; season?: number | null; episodes?: number[] }
  ): Promise<string[]> {
    return jfMedia.getMediaItemIds(this.transport, apiKey, query);
  }

  getMovieAddedInfo(apiKey: string, tmdbId: number): Promise<MovieAddedInfo | null> {
    return jfMedia.getMovieAddedInfo(this.transport, apiKey, tmdbId);
  }

  getMovieMediaSnapshot(apiKey: string, tmdbId: number): Promise<MovieMediaSnapshot | null> {
    return jfMedia.getMovieMediaSnapshot(this.transport, apiKey, tmdbId);
  }

  async getMovieDateCreated(apiKey: string, tmdbId: number): Promise<string | null> {
    return (await this.getMovieAddedInfo(apiKey, tmdbId))?.dateCreated ?? null;
  }

  setItemDateCreated(apiKey: string, itemId: string, dateCreated: string): Promise<boolean> {
    return jfMedia.setItemDateCreated(this.transport, apiKey, itemId, dateCreated);
  }

  waitForImportedMedia(
    apiKey: string,
    query: ImportedMediaQuery,
    signal?: AbortSignal,
    opts: { timeoutMs?: number; pollMs?: number } = {}
  ): Promise<boolean> {
    return jfMedia.waitForImportedMedia(this.transport, apiKey, query, signal, opts);
  }

  remoteSearch(token: string, mediaType: 'movie' | 'tv', query: { name?: string; tmdbId?: number }): Promise<RemoteSearchHit[]> {
    return jfMedia.remoteSearch(this.transport, token, mediaType, query);
  }

  async getPlaybackThresholds(apiKey: string): Promise<WatchThresholds> {
    const now = Date.now();
    if (this.playbackThresholdsCache && now < this.playbackThresholdsCache.expiresAt) {
      return { ...this.playbackThresholdsCache.value };
    }
    if (!apiKey) return { ...DEFAULT_WATCH_THRESHOLDS };
    const { changes } = this;
    const value = await jfStreams.fetchPlaybackThresholds(this.transport, apiKey);
    if (!value) return { ...DEFAULT_WATCH_THRESHOLDS };
    if (changes === this.changes) this.playbackThresholdsCache = { value, expiresAt: now + PLAYBACK_THRESHOLDS_TTL_MS };
    return { ...value };
  }

  async ping(): Promise<boolean> {
    try {
      const res = await this.request(`${this.baseUrl}/System/Ping`, { signal: AbortSignal.timeout(4000) });
      return res.ok;
    } catch {
      return false;
    }
  }
}
