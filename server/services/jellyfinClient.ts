import crypto from 'node:crypto';

import type { JellyfinUserDto } from '../types.js';
import { sleep } from '../utils/sleep.js';
import { APP_VERSION } from '../version.js';
import { Live, readLive } from '../utils/live.js';

const CLIENT_HEADER = `MediaBrowser Client="Yotsuba Clover", Device="Web", Version="${APP_VERSION}"`;
const REQUEST_TIMEOUT_MS = 30_000;
const SPEECH_AUDIO_TIMEOUT_MS = 10 * 60_000;
const PLAYBACK_THRESHOLDS_TTL_MS = 5 * 60_000;

async function* readWebStream(stream: ReadableStream<Uint8Array>): AsyncIterable<Uint8Array> {
  const reader = stream.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value) yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

export interface WatchThresholds {
  minResumePct: number;
  maxResumePct: number;
  minResumeDurationSeconds: number;
}

export const DEFAULT_WATCH_THRESHOLDS: WatchThresholds = {
  minResumePct: 5,
  maxResumePct: 90,
  minResumeDurationSeconds: 300,
};

export async function resolveWatchThresholds(
  jellyfin: Pick<JellyfinClient, 'getPlaybackThresholds'>,
  keyLoader?: {
    getKeys: () => { jellyfin: string };
    ensureKeys?: () => Promise<{ jellyfin: string }>;
  },
  fallbackToken?: string
): Promise<WatchThresholds> {
  if (typeof jellyfin.getPlaybackThresholds !== 'function') {
    return { ...DEFAULT_WATCH_THRESHOLDS };
  }
  let token = fallbackToken || '';
  if (keyLoader) {
    let jfKey = keyLoader.getKeys().jellyfin;
    if (!jfKey && typeof keyLoader.ensureKeys === 'function') {
      jfKey = (await keyLoader.ensureKeys().catch(() => undefined))?.jellyfin || '';
    }
    if (jfKey) token = jfKey;
  }
  if (!token) return { ...DEFAULT_WATCH_THRESHOLDS };
  return jellyfin
    .getPlaybackThresholds(token)
    .catch(() => ({ ...DEFAULT_WATCH_THRESHOLDS }));
}

function readThreshold(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export interface RemoteSearchHit {
  Name?: string;
  ProductionYear?: number;
  ProviderIds?: Record<string, string>;
  ImageUrl?: string;
  SearchProviderName?: string;
}

export class JellyfinError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

export interface JellyfinAuthResult {
  AccessToken: string;
  User: JellyfinUserDto;
}

export interface JellyfinViewDto {
  Id: string;
  Name: string;
  CollectionType?: string;
}

export interface JellyfinPersonDto {
  Name: string;
  Role?: string;
  Id?: string;
  PrimaryImageTag?: string;
  Type?: string;
}

export interface JellyfinMediaStreamDto {
  Type: 'Video' | 'Audio' | 'Subtitle' | string;
  Language?: string;
  Codec?: string;
  Profile?: string;
  BitDepth?: number;
  Width?: number;
  Height?: number;
  BitRate?: number;
  Channels?: number;
  Title?: string;
  DisplayTitle?: string;
  Index: number;
  IsDefault?: boolean;
  IsForced?: boolean;
  IsHearingImpaired?: boolean;
  IsExternal?: boolean;
  Path?: string;
}

export interface JellyfinMediaSourceDto {
  Id: string;
  Path?: string;
  Size?: number;
  Container?: string;
  RunTimeTicks?: number;
  MediaStreams?: JellyfinMediaStreamDto[];
}

export interface JellyfinItemDto {
  Id: string;
  Name: string;
  OriginalTitle?: string;
  DateCreated?: string;
  Type: 'Movie' | 'Series' | 'Episode' | 'Season' | string;
  ProductionYear?: number;
  PremiereDate?: string;
  CommunityRating?: number;
  Overview?: string;
  Genres?: string[];
  RunTimeTicks?: number;
  ChildCount?: number;
  RecursiveItemCount?: number;
  Status?: string;
  Studios?: { Name: string }[];
  ProviderIds?: Record<string, string>;
  People?: JellyfinPersonDto[];
  MediaSources?: JellyfinMediaSourceDto[];
  Chapters?: { StartPositionTicks?: number; Name?: string }[];
  Trickplay?: Record<
    string,
    Record<
      string,
      {
        Width: number;
        Height: number;
        TileWidth: number;
        TileHeight: number;
        ThumbnailCount: number;
        Interval: number;
      }
    >
  >;
  ParentIndexNumber?: number;
  IndexNumber?: number;
  /** Last episode in a file that holds several. */
  IndexNumberEnd?: number;
  AirsBeforeSeasonNumber?: number;
  AirsBeforeEpisodeNumber?: number;
  AirsAfterSeasonNumber?: number;
  LocationType?: string;
  SeriesId?: string;
  SeriesName?: string;
  ImageTags?: Record<string, string>;
  BackdropImageTags?: string[];
  UserData?: {
    PlaybackPositionTicks?: number;
    Played?: boolean;
    PlayedPercentage?: number;
    UnplayedItemCount?: number;
    LastPlayedDate?: string;
  };
}

export interface JellyfinRemoteImageDto {
  ProviderName?: string;
  Url?: string;
  ThumbnailUrl?: string;
  Height?: number;
  Width?: number;
  CommunityRating?: number;
  VoteCount?: number;
  Language?: string;
  Type?: string;
}

export interface JellyfinRemoteImagesResponse {
  Images?: JellyfinRemoteImageDto[];
  TotalRecordCount?: number;
  Providers?: string[];
}

export interface JellyfinItemImageDto {
  ImageType?: string;
  ImageIndex?: number;
  ImageTag?: string;
}

export interface ImportedMediaQuery {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  season: number | null;
  episodes: number[];
  excludeJellyfinId?: string;
  previousMediaPath?: string;
  previousMediaSize?: number;
}

export interface MovieAddedInfo {
  jellyfinId: string;
  dateCreated: string;
}

export interface MovieMediaSnapshot {
  jellyfinId: string;
  dateCreated?: string;
  path?: string;
  size?: number;
}

export class JellyfinClient {
  private readonly goneLibraries = new Set<string>();
  private playbackThresholdsCache: { value: WatchThresholds; expiresAt: number } | null = null;

  constructor(private readonly address: Live<string>) {}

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

  getBaseUrl(): string {
    return this.baseUrl;
  }

  private get baseUrl(): string {
    return readLive(this.address);
  }

  async getPublicUsers(): Promise<JellyfinUserDto[]> {
    try {
      const res = await this.request(`${this.baseUrl}/Users/Public`, {
        headers: { Authorization: this.authHeader() },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return [];
      return (await res.json()) as JellyfinUserDto[];
    } catch {
      return [];
    }
  }

  async authenticateByName(username: string, password: string): Promise<JellyfinAuthResult> {
    const res = await this.request(`${this.baseUrl}/Users/AuthenticateByName`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Jellyfin keeps one sign-in per device, so a shared id would sign out the user's other browsers
        Authorization: `${CLIENT_HEADER}, DeviceId="yotsuba-${crypto.randomUUID()}"`,
      },
      body: JSON.stringify({ Username: username, Pw: password }),
    });
    if (!res.ok) {
      const msg =
        res.status === 401 ? 'Wrong username or password' : 'Jellyfin does not answer';
      throw new JellyfinError(msg, res.status);
    }
    return (await res.json()) as JellyfinAuthResult;
  }

  /** Ends the Jellyfin sign-in that belongs to this token. */
  async signOut(token: string): Promise<void> {
    await this.request(`${this.baseUrl}/Sessions/Logout`, {
      method: 'POST',
      headers: { Authorization: this.authHeader(token) },
    });
  }

  async getUser(userId: string, token: string): Promise<JellyfinUserDto> {
    const res = await this.request(`${this.baseUrl}/Users/${encodeURIComponent(userId)}`, {
      headers: { Authorization: this.authHeader(token) },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new JellyfinError('Jellyfin did not accept this', res.status);
    return (await res.json()) as JellyfinUserDto;
  }

  async listUsers(adminToken: string): Promise<JellyfinUserDto[]> {
    const res = await this.request(`${this.baseUrl}/Users`, {
      headers: { Authorization: this.authHeader(adminToken) },
    });
    if (!res.ok) throw new Error('Jellyfin did not accept this');
    return (await res.json()) as JellyfinUserDto[];
  }

  async createUser(
    adminToken: string,
    name: string,
    password: string
  ): Promise<JellyfinUserDto> {
    const res = await this.request(`${this.baseUrl}/Users/New`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: this.authHeader(adminToken),
      },
      body: JSON.stringify({ Name: name, Password: password }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(
        /already exists/i.test(text)
          ? `There already is an account called ${name}`
          : 'Jellyfin did not accept this account'
      );
    }
    const created = (await res.json()) as JellyfinUserDto;
    try {
      return await this.updatePolicy(adminToken, created.Id, { IsHidden: true });
    } catch (err) {
      // The account exists at this point, so creating it still counts as a success
      console.warn('[jellyfin] could not hide the new account from the login screen:', err);
      return created;
    }
  }

  setUserAdmin(adminToken: string, userId: string, isAdmin: boolean): Promise<JellyfinUserDto> {
    return this.updatePolicy(adminToken, userId, { IsAdministrator: isAdmin });
  }

  /** Jellyfin replaces the whole policy on update, so existing fields are read and sent back. */
  private async updatePolicy(
    adminToken: string,
    userId: string,
    changes: NonNullable<JellyfinUserDto['Policy']>
  ): Promise<JellyfinUserDto> {
    const user = await this.getUser(userId, adminToken);
    if (!user.Policy) throw new Error('Jellyfin did not accept this');
    const policy = { ...user.Policy, ...changes };
    const keys = Object.keys(changes) as (keyof typeof changes)[];
    if (keys.every((key) => Boolean(user.Policy?.[key]) === changes[key])) return user;

    const res = await this.request(`${this.baseUrl}/Users/${encodeURIComponent(user.Id)}/Policy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: this.authHeader(adminToken),
      },
      body: JSON.stringify(policy),
    });
    if (!res.ok) throw new Error('Jellyfin did not accept this');
    return { ...user, Policy: policy };
  }

  async deleteUser(adminToken: string, userId: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/Users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: { Authorization: this.authHeader(adminToken) },
    });
    if (!res.ok) throw new Error('Jellyfin did not accept this');
  }

  async changePassword(
    userId: string,
    token: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    const res = await this.request(
      `${this.baseUrl}/Users/Password?userId=${encodeURIComponent(userId)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: this.authHeader(token),
        },
        body: JSON.stringify({
          CurrentPw: currentPassword,
          NewPw: newPassword,
        }),
      }
    );
    if (!res.ok) {
      const msg =
        res.status === 401 || res.status === 403
          ? 'Current password is incorrect'
          : 'Jellyfin did not accept this';
      throw new Error(msg);
    }
  }

  async resetPassword(
    adminToken: string,
    targetUserId: string,
    newPassword: string
  ): Promise<void> {
    const url = `${this.baseUrl}/Users/Password?userId=${encodeURIComponent(targetUserId)}`;
    const headers = {
      'Content-Type': 'application/json',
      Authorization: this.authHeader(adminToken),
    };

    const resetRes = await this.request(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ResetPassword: true }),
    });
    if (!resetRes.ok) {
      throw new Error('Jellyfin did not accept this');
    }

    if (newPassword) {
      const setRes = await this.request(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ CurrentPw: '', NewPw: newPassword }),
      });
      if (!setRes.ok) {
        throw new Error('The account has no password now. Set it again.');
      }
    }
  }

  async uploadAvatar(
    userId: string,
    token: string,
    base64Data: string,
    contentType: string
  ): Promise<void> {
    const res = await this.request(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/Images/Primary`,
      {
        method: 'POST',
        headers: {
          'Content-Type': contentType,
          Authorization: this.authHeader(token),
        },
        body: base64Data,
      }
    );
    if (!res.ok) throw new Error('Jellyfin did not accept this');
  }

  async deleteAvatar(userId: string, token: string): Promise<void> {
    const res = await this.request(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/Images/Primary`,
      {
        method: 'DELETE',
        headers: { Authorization: this.authHeader(token) },
      }
    );
    if (!res.ok && res.status !== 404) {
      throw new Error('Jellyfin did not accept this');
    }
  }

  async fetchAvatarStream(userId: string): Promise<Response> {
    return this.request(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/Images/Primary?maxWidth=256&quality=90`
    );
  }

  async getUserViews(
    userId: string,
    token: string,
    signal?: AbortSignal
  ): Promise<JellyfinViewDto[]> {
    const res = await this.request(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/Views`,
      { headers: { Authorization: this.authHeader(token) }, signal }
    );
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    const data = (await res.json()) as { Items?: JellyfinViewDto[] };
    return (data.Items || []).filter(({ Id }) => !this.goneLibraries.has(Id));
  }

  /** The collections made in Jellyfin. */
  async listBoxSets(userId: string, token: string): Promise<{ id: string; name: string }[]> {
    const params = new URLSearchParams({
      IncludeItemTypes: 'BoxSet',
      Recursive: 'true',
      SortBy: 'SortName',
    });
    const res = await this.request(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/Items?${params.toString()}`,
      { headers: { Authorization: this.authHeader(token) } }
    );
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    const data = (await res.json()) as { Items?: JellyfinItemDto[] };
    return (data.Items ?? []).map(({ Id, Name }) => ({ id: Id, name: Name }));
  }

  async getLibraryItems(
    userId: string,
    token: string,
    parentId: string,
    fields = 'Overview,Genres,Studios,ProviderIds,People,MediaSources,ChildCount,RecursiveItemCount,Status,OriginalTitle,DateCreated'
  ): Promise<JellyfinItemDto[]> {
    const params = new URLSearchParams({
      ParentId: parentId,
      IncludeItemTypes: 'Movie,Series',
      Recursive: 'true',
      Fields: fields,
      SortBy: 'DateCreated,SortName',
      SortOrder: 'Descending',
    });
    const res = await this.request(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/Items?${params.toString()}`,
      { headers: { Authorization: this.authHeader(token) } }
    );
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    const data = (await res.json()) as { Items?: JellyfinItemDto[] };
    return data.Items || [];
  }

  /** Every episode in a library, with what is needed to size each series and classify specials. */
  async getLibraryEpisodes(
    userId: string,
    token: string,
    parentId: string
  ): Promise<JellyfinItemDto[]> {
    const params = new URLSearchParams({
      ParentId: parentId,
      IncludeItemTypes: 'Episode',
      Recursive: 'true',
      Fields:
        'Overview,MediaSources,PremiereDate,AirsBeforeSeasonNumber,AirsBeforeEpisodeNumber,AirsAfterSeasonNumber',
      EnableImages: 'false',
    });
    const res = await this.request(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/Items?${params.toString()}`,
      { headers: { Authorization: this.authHeader(token) } }
    );
    if (!res.ok) throw new Error(`Jellyfin has a problem (${res.status})`);
    const data = (await res.json()) as { Items?: JellyfinItemDto[] };
    return data.Items || [];
  }

  async getItem(userId: string, token: string, itemId: string): Promise<JellyfinItemDto> {
    const res = await this.request(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/Items/${encodeURIComponent(itemId)}`,
      { headers: { Authorization: this.authHeader(token) } }
    );
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    return (await res.json()) as JellyfinItemDto;
  }

  /** Marks an item as seen on that date, or as not seen. */
  async setPlayed(
    userId: string,
    token: string,
    itemId: string,
    playedAt: string | null
  ): Promise<void> {
    const query = playedAt ? `?datePlayed=${encodeURIComponent(playedAt)}` : '';
    const res = await this.request(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/PlayedItems/${encodeURIComponent(itemId)}${query}`,
      {
        method: playedAt ? 'POST' : 'DELETE',
        headers: { Authorization: this.authHeader(token) },
      }
    );
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
  }

  async getSeriesEpisodes(
    userId: string,
    token: string,
    seriesId: string
  ): Promise<JellyfinItemDto[]> {
    const params = new URLSearchParams({
      UserId: userId,
      Fields:
        'Overview,MediaSources,PremiereDate,AirsBeforeSeasonNumber,AirsBeforeEpisodeNumber,AirsAfterSeasonNumber',
    });
    const res = await this.request(
      `${this.baseUrl}/Shows/${encodeURIComponent(seriesId)}/Episodes?${params.toString()}`,
      { headers: { Authorization: this.authHeader(token) } }
    );
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    const data = (await res.json()) as { Items?: JellyfinItemDto[] };
    return data.Items || [];
  }

  async fetchItemImage(itemId: string, imageType: string, maxWidth = 800): Promise<Response> {
    const safeType = ['Primary', 'Backdrop', 'Thumb'].includes(imageType) ? imageType : 'Primary';
    return this.request(
      `${this.baseUrl}/Items/${encodeURIComponent(itemId)}/Images/${safeType}?maxWidth=${maxWidth}&quality=90`
    );
  }

  async getRemoteImages(
    token: string,
    itemId: string,
    type: 'Primary' | 'Backdrop'
  ): Promise<JellyfinRemoteImagesResponse> {
    const params = new URLSearchParams({
      type,
      includeAllLanguages: 'true',
      limit: '100',
    });
    const res = await this.request(
      `${this.baseUrl}/Items/${encodeURIComponent(itemId)}/RemoteImages?${params.toString()}`,
      { headers: { Authorization: this.authHeader(token) } }
    );
    if (!res.ok) throw new Error(`Jellyfin has a problem (${res.status})`);
    return (await res.json()) as JellyfinRemoteImagesResponse;
  }

  async getItemImages(token: string, itemId: string): Promise<JellyfinItemImageDto[]> {
    const res = await this.request(`${this.baseUrl}/Items/${encodeURIComponent(itemId)}/Images`, {
      headers: { Authorization: this.authHeader(token) },
    });
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    return (await res.json()) as JellyfinItemImageDto[];
  }

  async downloadRemoteImage(
    token: string,
    itemId: string,
    type: 'Primary' | 'Backdrop',
    providerName: string,
    imageUrl: string
  ): Promise<void> {
    const beforeBackdrops =
      type === 'Backdrop' ? await this.getItemImages(token, itemId) : [];
    const params = new URLSearchParams({
      type,
      imageUrl,
      providerName,
    });
    const res = await this.request(
      `${this.baseUrl}/Items/${encodeURIComponent(itemId)}/RemoteImages/Download?${params.toString()}`,
      {
        method: 'POST',
        headers: { Authorization: this.authHeader(token) },
      }
    );
    if (!res.ok) throw new Error(`Jellyfin has a problem (${res.status})`);
    if (type === 'Backdrop') {
      await this.replaceOldBackdrops(token, itemId, beforeBackdrops);
    }
  }

  async uploadItemImage(
    token: string,
    itemId: string,
    type: 'Primary' | 'Backdrop',
    base64Data: string,
    contentType: string
  ): Promise<void> {
    const beforeBackdrops =
      type === 'Backdrop' ? await this.getItemImages(token, itemId) : [];
    const res = await this.request(
      `${this.baseUrl}/Items/${encodeURIComponent(itemId)}/Images/${type}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': contentType,
          Authorization: this.authHeader(token),
        },
        body: base64Data,
      }
    );
    if (!res.ok) throw new Error(`Jellyfin has a problem (${res.status})`);
    if (type === 'Backdrop') {
      await this.replaceOldBackdrops(token, itemId, beforeBackdrops);
    }
  }

  /**
   * Jellyfin appends new backdrops instead of replacing index 0 and can keep returning an old
   * BackdropImageTags[0] tag after reordering. Delete all previous backdrop indexes (highest to
   * lowest) so only the newly saved backdrop remains at index 0.
   */
  private async replaceOldBackdrops(
    token: string,
    itemId: string,
    before: JellyfinItemImageDto[]
  ): Promise<void> {
    const beforeTags = new Set(
      before.filter((i) => i.ImageType === 'Backdrop' && i.ImageTag).map((i) => i.ImageTag!)
    );
    const after = (await this.getItemImages(token, itemId))
      .filter((i) => i.ImageType === 'Backdrop' && typeof i.ImageIndex === 'number')
      .sort((a, b) => (a.ImageIndex ?? 0) - (b.ImageIndex ?? 0));
    if (after.length <= 1) return;

    const newest =
      after.find((i) => i.ImageTag && !beforeTags.has(i.ImageTag)) || after[after.length - 1];
    const keepIdx = newest?.ImageIndex ?? after[after.length - 1].ImageIndex!;

    // Delete from highest index down so removing an earlier index does not shift higher ones
    const toDelete = after
      .map((i) => i.ImageIndex!)
      .filter((idx) => idx !== keepIdx)
      .sort((a, b) => b - a);

    for (const idx of toDelete) {
      await this.request(
        `${this.baseUrl}/Items/${encodeURIComponent(itemId)}/Images/Backdrop/${idx}`,
        {
          method: 'DELETE',
          headers: { Authorization: this.authHeader(token) },
        }
      ).catch(() => undefined);
    }
  }

  /** What an admin does with the libraries themselves. */
  async callLibraries<T>(
    token: string,
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    query: Record<string, string> = {},
    body?: unknown
  ): Promise<T> {
    const res = await this.request(`${this.baseUrl}${path}?${new URLSearchParams(query)}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: this.authHeader(token) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => {
      throw new JellyfinError('Jellyfin does not answer', 502);
    });
    if (!res.ok) throw new JellyfinError('Jellyfin did not accept this', res.status);
    const text = await res.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  /** Jellyfin lists a removed library until its next scan is done. */
  setLibraryGone(id: string, isGone: boolean) {
    if (isGone) this.goneLibraries.add(id);
    else this.goneLibraries.delete(id);
  }

  /** Accounts that may only open some libraries keep the one that got a new id. */
  async moveLibraryAccess(token: string, from: string, to: string): Promise<void> {
    const plain = (id: string) => id.replaceAll('-', '').toLowerCase();
    for (const { Id, Policy } of await this.listUsers(token)) {
      const enabled = Policy?.EnabledFolders ?? [];
      if (Policy?.EnableAllFolders !== false || !enabled.some((id) => plain(id) === from)) continue;
      await this.updatePolicy(token, Id, {
        EnabledFolders: enabled.map((id) => (plain(id) === from ? to : id)),
      });
    }
  }

  async refreshLibrary(token: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/Library/Refresh`, {
      method: 'POST',
      headers: { Authorization: this.authHeader(token) },
    });
    if (!res.ok) throw new Error(`Jellyfin scan failed (${res.status})`);
  }

  /** Refreshes a single Jellyfin item so newly downloaded or deleted external subtitles appear right away. */
  async refreshItem(token: string, itemId: string): Promise<void> {
    const params = new URLSearchParams({
      MetadataRefreshMode: 'FullRefresh',
      ImageRefreshMode: 'Default',
      ReplaceAllMetadata: 'false',
      ReplaceAllImages: 'false',
    });
    await this.request(
      `${this.baseUrl}/Items/${encodeURIComponent(itemId)}/Refresh?${params.toString()}`,
      {
        method: 'POST',
        headers: { Authorization: this.authHeader(token) },
      }
    ).catch(() => undefined);
  }

  /** Every movie and episode with its files and tracks. */
  async getAllVideos(apiKey: string): Promise<JellyfinItemDto[]> {
    const params = new URLSearchParams({
      Recursive: 'true',
      IncludeItemTypes: 'Movie,Episode',
      Fields: 'MediaSources',
    });
    const res = await this.request(`${this.baseUrl}/Items?${params.toString()}`, {
      headers: { Authorization: this.authHeader(apiKey) },
    });
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    return ((await res.json()) as { Items?: JellyfinItemDto[] }).Items || [];
  }

  async getVideo(apiKey: string, itemId: string): Promise<JellyfinItemDto | null> {
    const params = new URLSearchParams({ Ids: itemId, Fields: 'MediaSources' });
    const res = await this.request(`${this.baseUrl}/Items?${params.toString()}`, {
      headers: { Authorization: this.authHeader(apiKey) },
    });
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    return ((await res.json()) as { Items?: JellyfinItemDto[] }).Items?.[0] ?? null;
  }

  /** The default sound of a video as a small mono WAV. A film takes up to a few minutes. */
  async openSpeechAudio(
    apiKey: string,
    itemId: string,
    mediaSourceId: string,
    sampleRate: number
  ): Promise<AsyncIterable<Uint8Array>> {
    const params = new URLSearchParams({
      static: 'false',
      mediaSourceId,
      audioCodec: 'pcm_s16le',
      audioChannels: '1',
      audioSampleRate: String(sampleRate),
    });
    const res = await fetch(
      `${this.baseUrl}/Audio/${encodeURIComponent(itemId)}/stream.wav?${params.toString()}`,
      {
        headers: { Authorization: this.authHeader(apiKey) },
        signal: AbortSignal.timeout(SPEECH_AUDIO_TIMEOUT_MS),
      }
    );
    if (!res.ok || !res.body) {
      throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    }
    return readWebStream(res.body);
  }

  async getSubtitleText(
    token: string,
    itemId: string,
    mediaSourceId: string,
    index: number,
    format: 'vtt' | 'srt' | 'ass'
  ): Promise<string> {
    const res = await this.request(
      `${this.baseUrl}/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${index}/0/Stream.${format}`,
      { headers: { Authorization: this.authHeader(token) } }
    );
    if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
    return res.text();
  }

  /** Checks whether Jellyfin has finished indexing an imported movie or series season. */
  async hasImportedMedia(
    apiKey: string,
    query: ImportedMediaQuery,
    signal?: AbortSignal
  ): Promise<boolean> {
    if (!apiKey || query.tmdbId <= 0) return false;
    const itemType = query.mediaType === 'movie' ? 'Movie' : 'Series';
    const fields =
      query.mediaType === 'movie' && query.excludeJellyfinId
        ? 'ProviderIds,MediaSources'
        : 'ProviderIds';
    const params = new URLSearchParams({
      Recursive: 'true',
      IncludeItemTypes: itemType,
      AnyProviderIdEquals: `tmdb.${query.tmdbId}`,
      Fields: fields,
    });
    const res = await this.request(`${this.baseUrl}/Items?${params.toString()}`, {
      headers: { Authorization: this.authHeader(apiKey) },
      signal,
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { Items?: JellyfinItemDto[] };
    const matches = (data.Items || []).filter((i) => Number(i.ProviderIds?.Tmdb) === query.tmdbId);
    if (matches.length === 0) return false;
    if (query.mediaType === 'movie') {
      if (!query.excludeJellyfinId) return true;
      if (matches.some((i) => i.Id !== query.excludeJellyfinId)) return true;
      const existing = matches.find((i) => i.Id === query.excludeJellyfinId);
      const source = existing?.MediaSources?.[0];
      if (
        query.previousMediaPath !== undefined &&
        source?.Path !== undefined &&
        source.Path !== query.previousMediaPath
      ) {
        return true;
      }
      if (
        query.previousMediaSize !== undefined &&
        source?.Size !== undefined &&
        source.Size !== query.previousMediaSize
      ) {
        return true;
      }
      return false;
    }

    const match = matches[0];
    const epParams = new URLSearchParams({
      ParentId: match.Id,
      Recursive: 'true',
      IncludeItemTypes: 'Episode',
      Fields: 'ParentIndexNumber,IndexNumber',
    });
    const epRes = await this.request(`${this.baseUrl}/Items?${epParams.toString()}`, {
      headers: { Authorization: this.authHeader(apiKey) },
      signal,
    });
    if (!epRes.ok) return false;
    const epData = (await epRes.json()) as { Items?: JellyfinItemDto[] };
    const items = epData.Items || [];
    if (query.season === null) return items.length > 0;
    const inSeason = new Set(
      items
        .filter((e) => (e.ParentIndexNumber ?? 1) === query.season)
        .map((e) => e.IndexNumber ?? 0)
    );
    if (query.episodes.length === 0) return inSeason.size > 0;
    return query.episodes.every((num) => inSeason.has(num));
  }

  /** Returns Jellyfin item IDs for a movie, or a series and its episodes optionally filtered by season/episode. */
  async getMediaItemIds(
    apiKey: string,
    query: { tmdbId: number; mediaType: 'movie' | 'tv'; season?: number | null; episodes?: number[] }
  ): Promise<string[]> {
    if (!apiKey || query.tmdbId <= 0) return [];
    const itemType = query.mediaType === 'movie' ? 'Movie' : 'Series';
    const params = new URLSearchParams({
      Recursive: 'true',
      IncludeItemTypes: itemType,
      AnyProviderIdEquals: `tmdb.${query.tmdbId}`,
      Fields: 'ProviderIds',
    });
    const res = await this.request(`${this.baseUrl}/Items?${params.toString()}`, {
      headers: { Authorization: this.authHeader(apiKey) },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { Items?: JellyfinItemDto[] };
    const match = (data.Items || []).find((i) => Number(i.ProviderIds?.Tmdb) === query.tmdbId);
    if (!match) return [];
    if (query.mediaType === 'movie') return [match.Id];

    const epParams = new URLSearchParams({
      ParentId: match.Id,
      Recursive: 'true',
      IncludeItemTypes: 'Episode',
      Fields: 'ParentIndexNumber,IndexNumber',
    });
    const epRes = await this.request(`${this.baseUrl}/Items?${epParams.toString()}`, {
      headers: { Authorization: this.authHeader(apiKey) },
      signal: AbortSignal.timeout(10_000),
    });
    if (!epRes.ok) return query.season != null ? [] : [match.Id];
    const epData = (await epRes.json()) as { Items?: JellyfinItemDto[] };
    const episodes = epData.Items || [];
    if (query.season != null) {
      const episodeFilter =
        query.episodes && query.episodes.length > 0 ? new Set(query.episodes) : null;
      return episodes
        .filter(
          (e) =>
            (e.ParentIndexNumber ?? 1) === query.season &&
            (!episodeFilter || episodeFilter.has(e.IndexNumber ?? 0))
        )
        .map((e) => e.Id);
    }
    return [match.Id, ...episodes.map((e) => e.Id)];
  }

  /** Returns the Jellyfin item ID and DateCreated timestamp for an installed movie by TMDB ID, if present. */
  async getMovieAddedInfo(apiKey: string, tmdbId: number): Promise<MovieAddedInfo | null> {
    if (!apiKey || tmdbId <= 0) return null;
    const params = new URLSearchParams({
      Recursive: 'true',
      IncludeItemTypes: 'Movie',
      AnyProviderIdEquals: `tmdb.${tmdbId}`,
      Fields: 'ProviderIds,DateCreated',
    });
    const res = await this.request(`${this.baseUrl}/Items?${params.toString()}`, {
      headers: { Authorization: this.authHeader(apiKey) },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { Items?: JellyfinItemDto[] };
    const match = (data.Items || []).find((i) => Number(i.ProviderIds?.Tmdb) === tmdbId);
    if (!match?.Id || !match.DateCreated) return null;
    return { jellyfinId: match.Id, dateCreated: match.DateCreated };
  }

  /** Returns the Jellyfin item ID, DateCreated, and primary file path/size for an installed movie. */
  async getMovieMediaSnapshot(apiKey: string, tmdbId: number): Promise<MovieMediaSnapshot | null> {
    if (!apiKey || tmdbId <= 0) return null;
    const params = new URLSearchParams({
      Recursive: 'true',
      IncludeItemTypes: 'Movie',
      AnyProviderIdEquals: `tmdb.${tmdbId}`,
      Fields: 'ProviderIds,DateCreated,MediaSources',
    });
    const res = await this.request(`${this.baseUrl}/Items?${params.toString()}`, {
      headers: { Authorization: this.authHeader(apiKey) },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { Items?: JellyfinItemDto[] };
    const match = (data.Items || []).find((i) => Number(i.ProviderIds?.Tmdb) === tmdbId);
    if (!match?.Id) return null;
    const primarySource = match.MediaSources?.[0];
    return {
      jellyfinId: match.Id,
      dateCreated: match.DateCreated || undefined,
      path: primarySource?.Path || undefined,
      size: primarySource?.Size,
    };
  }

  /** Returns the current Jellyfin DateCreated timestamp for an installed movie by TMDB ID, if present. */
  async getMovieDateCreated(apiKey: string, tmdbId: number): Promise<string | null> {
    const info = await this.getMovieAddedInfo(apiKey, tmdbId);
    return info?.dateCreated ?? null;
  }

  /** Writes DateCreated back onto a Jellyfin item while preserving its existing metadata fields. */
  async setItemDateCreated(apiKey: string, itemId: string, dateCreated: string): Promise<boolean> {
    if (!apiKey || !itemId || !dateCreated.trim()) return false;
    const params = new URLSearchParams({
      Ids: itemId,
      Fields: [
        'Overview',
        'Genres',
        'Tags',
        'Taglines',
        'Studios',
        'People',
        'ProviderIds',
        'OriginalTitle',
        'SortName',
        'DateCreated',
        'CustomRating',
        'ExternalUrls',
        'RemoteTrailers',
        'ProductionLocations',
      ].join(','),
    });
    const getRes = await this.request(`${this.baseUrl}/Items?${params.toString()}`, {
      headers: { Authorization: this.authHeader(apiKey) },
      signal: AbortSignal.timeout(10_000),
    });
    if (!getRes.ok) return false;
    const data = (await getRes.json()) as { Items?: Record<string, unknown>[] };
    const existing = (data.Items || []).find((i) => i.Id === itemId);
    if (!existing) return false;

    const currentMs =
      typeof existing.DateCreated === 'string' ? Date.parse(existing.DateCreated) : NaN;
    const targetMs = Date.parse(dateCreated);
    if (
      existing.DateCreated === dateCreated ||
      (Number.isFinite(currentMs) && Number.isFinite(targetMs) && currentMs === targetMs)
    ) {
      return true;
    }

    const postRes = await this.request(`${this.baseUrl}/Items/${encodeURIComponent(itemId)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: this.authHeader(apiKey),
      },
      body: JSON.stringify({ ...existing, DateCreated: dateCreated }),
      signal: AbortSignal.timeout(10_000),
    });
    return postRes.ok;
  }

  /** Waits until Jellyfin indexes the newly imported files, or until timeout. */
  async waitForImportedMedia(
    apiKey: string,
    query: ImportedMediaQuery,
    signal?: AbortSignal,
    opts: { timeoutMs?: number; pollMs?: number } = {}
  ): Promise<boolean> {
    if (!apiKey || query.tmdbId <= 0) return false;
    const timeoutMs = opts.timeoutMs ?? 90_000;
    const pollMs = opts.pollMs ?? 2_000;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (signal?.aborted) return false;
      const ready = await this.hasImportedMedia(apiKey, query, signal).catch(() => false);
      if (ready) return true;
      await sleep(pollMs, signal);
    }
    return false;
  }

  /** Queries Jellyfin metadata providers (TheMovieDb, AniList, etc.) for a title not yet in Jellyfin. */
  async remoteSearch(
    token: string,
    mediaType: 'movie' | 'tv',
    query: { name?: string; tmdbId?: number }
  ): Promise<RemoteSearchHit[]> {
    const endpoint = mediaType === 'movie' ? 'Movie' : 'Series';
    const res = await this.request(`${this.baseUrl}/Items/RemoteSearch/${endpoint}`, {
      method: 'POST',
      headers: {
        Authorization: this.authHeader(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        SearchInfo: {
          Name: query.name?.trim() || undefined,
          ProviderIds: query.tmdbId ? { Tmdb: String(query.tmdbId) } : {},
        },
        IncludeDisabledProviders: false,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as RemoteSearchHit[];
    return Array.isArray(data) ? data : [];
  }

  async getPlaybackThresholds(apiKey: string): Promise<WatchThresholds> {
    const now = Date.now();
    if (this.playbackThresholdsCache && now < this.playbackThresholdsCache.expiresAt) {
      return { ...this.playbackThresholdsCache.value };
    }
    if (!apiKey) return { ...DEFAULT_WATCH_THRESHOLDS };

    try {
      const res = await this.request(`${this.baseUrl}/System/Configuration`, {
        headers: { Authorization: this.authHeader(apiKey) },
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return { ...DEFAULT_WATCH_THRESHOLDS };

      const raw = (await res.json()) as Record<string, unknown> | null;
      const data = raw && typeof raw === 'object' ? raw : {};
      const value: WatchThresholds = {
        minResumePct: readThreshold(data.MinResumePct, DEFAULT_WATCH_THRESHOLDS.minResumePct, 0, 100),
        maxResumePct: readThreshold(data.MaxResumePct, DEFAULT_WATCH_THRESHOLDS.maxResumePct, 0, 100),
        minResumeDurationSeconds: readThreshold(
          data.MinResumeDurationSeconds,
          DEFAULT_WATCH_THRESHOLDS.minResumeDurationSeconds,
          0,
          Number.MAX_SAFE_INTEGER
        ),
      };
      this.playbackThresholdsCache = { value, expiresAt: now + PLAYBACK_THRESHOLDS_TTL_MS };
      return { ...value };
    } catch {
      return { ...DEFAULT_WATCH_THRESHOLDS };
    }
  }

  async ping(): Promise<boolean> {
    try {
      const res = await this.request(`${this.baseUrl}/System/Ping`, {
        signal: AbortSignal.timeout(4000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}
