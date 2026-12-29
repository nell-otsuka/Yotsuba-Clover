import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { ExternalRoomRequest, SyncMessage, UserAccount } from '../types';

export interface SyncplayPeerInfo {
  username: string;
  isReady: boolean;
  fileName?: string;
  avatarUrl?: string;
  chatColor?: string;
  /** Watching in this app, rather than with the Syncplay program. */
  inApp?: boolean;
}

/** What the room asks the player to do to stay in sync. */
export interface SyncCommand {
  seek?: number;
  paused?: boolean;
  rate?: number;
}

export interface PlayerSnapshot {
  position: number;
  paused: boolean;
}

/** What someone in the room is watching. */
export interface WatchPick {
  itemId: string;
  season?: number;
  episode?: number;
  /** Such as "Frieren - S01E03". */
  label: string;
}

/** Someone else picked an episode on purpose (`chosen`), or opened something in the room. */
export interface RoomPick extends WatchPick {
  username: string;
  chosen: boolean;
  /** What the room plays, told to someone who opened something else. */
  syncToRoom?: boolean;
}

/** Live player hooks attached while WatchView is open. */
export interface SyncplayPlayerBinding {
  fileName: string;
  durationSec: number;
  getPlayer: () => PlayerSnapshot;
  isScrubbing?: () => boolean;
  onCommand: (command: SyncCommand) => void;
  watching: WatchPick;
  onPicked: (pick: RoomPick) => void;
}

/** How often the player reports where it is, in milliseconds. */
export const REPORT_INTERVAL_MS = 500;
/** How long to suppress stale pre-seek player reports while <video> seeks to a local target. */
export const PENDING_SEEK_GRACE_MS = 2000;
/** How long the video may be stuck loading before the room waits for it, in milliseconds. */
export const STALL_NOTICE_MS = 1000;
/** The server says something every two seconds, so this much silence means the link is dead. */
export const SILENCE_MS = 10_000;
/** How long a lost room is tried again before asking the person. */
export const RETURN_FOR_MS = 2 * 60_000;
/** A try that hangs longer than this, as on a bad mobile connection, starts over. */
export const RETURN_TRY_MS = 15_000;
export const RETURN_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 15_000];

/** Tells one file from another, so the room only hears about a change. */
export function fileKeyOf(file: Pick<SyncplayPlayerBinding, 'fileName' | 'durationSec'>): string {
  return `${file.fileName}|${Math.round(file.durationSec)}`;
}

export function shouldDisconnectSyncplay(
  user: Pick<UserAccount, 'syncplayEnabled'> | null | undefined
): boolean {
  return !user || !user.syncplayEnabled;
}

export function resolveSelfPeerReady(
  peers: readonly SyncplayPeerInfo[],
  assignedUsername: string
): boolean | null {
  const me = assignedUsername.trim().toLowerCase();
  if (!me) return null;
  const entry = peers.find((peer) => peer.username.trim().toLowerCase() === me);
  return entry && typeof entry.isReady === 'boolean' ? entry.isReady : null;
}

export interface SyncplayRefs {
  isReadyRef: MutableRefObject<boolean>;
  messagesRef: MutableRefObject<SyncMessage[]>;
  lastSeenMessageIdRef: MutableRefObject<number | null>;
  wsRef: MutableRefObject<WebSocket | null>;
  lastRoomRef: MutableRefObject<ExternalRoomRequest | null>;
  tabIdRef: MutableRefObject<string>;
  lostAtRef: MutableRefObject<number | null>;
  returnTimerRef: MutableRefObject<number | null>;
  returnTriesRef: MutableRefObject<number>;
  connectedAtRef: MutableRefObject<number>;
  lastHeardRef: MutableRefObject<number>;
  returnPositionRef: MutableRefObject<number>;
  hasCheckedReturnRef: MutableRefObject<boolean>;
  intentionalCloseRef: MutableRefObject<boolean>;
  hadConnectedRef: MutableRefObject<boolean>;
  connectedRef: MutableRefObject<boolean>;
  userRef: MutableRefObject<UserAccount | null>;
  assignedUsernameRef: MutableRefObject<string>;
  bindingRef: MutableRefObject<SyncplayPlayerBinding | null>;
  lastAnnouncedFileRef: MutableRefObject<string>;
  lastAnnouncedPickRef: MutableRefObject<string>;
  pendingCommandRef: MutableRefObject<SyncCommand | null>;
  pendingPickRef: MutableRefObject<RoomPick | null>;
  nextMessageIdRef: MutableRefObject<number>;
  commandSeqRef: MutableRefObject<number>;
  /** The speed the room asked for last, also for a player that opens later. */
  roomRateRef: MutableRefObject<number>;
  pendingSeekRef: MutableRefObject<{ target: number; until: number } | null>;
  stallTimerRef: MutableRefObject<number | null>;
  stallReportedRef: MutableRefObject<boolean>;
}

export interface SyncplaySetters {
  setConnected: Dispatch<SetStateAction<boolean>>;
  setConnecting: Dispatch<SetStateAction<boolean>>;
  setReturning: Dispatch<SetStateAction<boolean>>;
  setConnectionError: Dispatch<SetStateAction<string | null>>;
  setRoomName: Dispatch<SetStateAction<string>>;
  setServerAddress: Dispatch<SetStateAction<string>>;
  setNeedsPassword: Dispatch<SetStateAction<boolean>>;
  setAssignedUsername: Dispatch<SetStateAction<string>>;
  setCurrentFileName: Dispatch<SetStateAction<string>>;
  setIsReady: Dispatch<SetStateAction<boolean>>;
  setPeers: Dispatch<SetStateAction<SyncplayPeerInfo[]>>;
  setMessages: Dispatch<SetStateAction<SyncMessage[]>>;
  setLastSeenMessageId: Dispatch<SetStateAction<number | null>>;
}
