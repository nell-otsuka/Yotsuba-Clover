import type { JellyfinUserDto } from '../types.js';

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

export interface JellyfinTransport {
  baseUrl: () => string;
  authHeader: (token?: string) => string;
  request: (url: string, init?: RequestInit) => Promise<Response>;
  fetchJson: <T>(path: string, token: string, signal?: AbortSignal) => Promise<T>;
  fetchItems: <T = JellyfinItemDto>(
    path: string,
    token: string,
    signal?: AbortSignal
  ) => Promise<T[]>;
}
