import { vi } from 'vitest';
import type { PlaybackInfo } from '../../api/playbackApi';
import type { EpisodeItem, UserAccount } from '../../types';
import type { SyncplayController } from '../useSyncplay';

export function createUser(patch: Partial<UserAccount> = {}): UserAccount {
  return {
    id: 'user-1',
    username: 'mika',
    displayName: 'Mika',
    role: 'member',
    accent: 'crimson',
    detailBackdrop: true,
    defaultPlayer: 'web',
    preferredSubs: 'on',
    subtitleSize: 'normal',
    subtitleHonorifics: true,
    subtitleSoundDescriptions: true,
    autoPlay: true,
    autoSkipSegments: false,
    skipRecaps: false,
    autoNext: true,
    seekThumbnails: true,
    syncplayEnabled: true,
    syncplayServer: '',
    syncplayAutoReady: false,
    chatPopupModes: { fullscreen: true, cinema: true, normal: false, maxMessages: 3 },
    chatSound: false,
    chatSoundVolume: 50,
    anilistConnected: false,
    anilistAutoSync: false,
    anilistHistory: false,
    ...patch,
  };
}

export function createEpisode(number: number, patch: Partial<EpisodeItem> = {}): EpisodeItem {
  return {
    season: 1,
    number,
    title: `Episode ${number}`,
    overview: '',
    durationMin: 24,
    airDate: '2024-01-01',
    still: '',
    downloaded: true,
    watched: false,
    jellyfinEpisodeId: `ep-${number}`,
    ...patch,
  };
}

export function createPlaybackInfo(patch: Partial<PlaybackInfo> = {}): PlaybackInfo {
  return {
    itemId: 'ep-1',
    mediaSourceId: 'src-1',
    title: 'Sample Show',
    container: 'mp4',
    videoCodec: 'h264',
    durationSec: 1440,
    resumeSec: 0,
    directUrl: '/api/playback/ep-1/direct',
    hlsBaseUrl: '/api/playback/ep-1/master.m3u8?x=1',
    qualities: [],
    audioTracks: [],
    subtitleTracks: [],
    intro: null,
    outro: null,
    trickplay: null,
    ...patch,
  };
}

export function createSync(patch: Partial<SyncplayController> = {}): SyncplayController {
  return {
    connected: false,
    connecting: false,
    isReturning: false,
    connectionError: null,
    roomName: '',
    serverAddress: '',
    needsPassword: false,
    assignedUsername: '',
    currentFileName: '',
    isReady: true,
    peers: [],
    messages: [],
    lastSeenMessageId: null,
    canReconnect: false,
    hasUnreadMessages: false,
    join: vi.fn(),
    reconnect: vi.fn(),
    leave: vi.fn(),
    bindPlayer: vi.fn(),
    toggleReady: vi.fn(),
    sendAction: vi.fn(),
    reportLoading: vi.fn(),
    pick: vi.fn(),
    markMessagesSeen: vi.fn(),
    sendMessage: vi.fn(),
    pushSystem: vi.fn(),
    ...patch,
  };
}

/** An answer that comes when the test says so. */
export function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}
