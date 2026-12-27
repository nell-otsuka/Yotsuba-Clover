import type { SyncplayPeerInfo } from '../hooks/useSyncplay';
import type { SyncMessage, UserAccount } from '../types';

const SYNCPLAY_POPOUT_PARAM = 'syncplay-chat';
export const SYNCPLAY_POPOUT_CHANNEL = 'yotsuba_syncplay_chat';
export const POPOUT_PING_INTERVAL_MS = 2500;
export const POPOUT_MAX_MISSED_PINGS = 2;

export interface SyncplayPopoutState {
  sessionId: string;
  connected: boolean;
  roomName: string;
  serverAddress: string;
  currentFileName: string;
  assignedUsername?: string;
  isReady: boolean;
  peers: SyncplayPeerInfo[];
  messages: SyncMessage[];
  lastSeenMessageId: number | null;
  currentUser: Pick<UserAccount, 'id' | 'displayName' | 'avatarUrl' | 'accent' | 'chatColor'> | null;
  accent: UserAccount['accent'];
}

export type SyncplayPopoutMessage =
  | { type: 'state'; state: SyncplayPopoutState }
  | { type: 'request-state' }
  | { type: 'send'; text: string; targetSessionId?: string }
  | { type: 'mark-seen'; messageId: number; targetSessionId?: string }
  | { type: 'set-chat-color'; chatColor: string; targetSessionId?: string }
  | { type: 'toggle-ready'; targetSessionId?: string }
  | { type: 'leave'; targetSessionId?: string };

/** Builds a clean disconnected state for the owning session while keeping user theme context. */
export function createDisconnectedPopoutState(
  state: Pick<SyncplayPopoutState, 'sessionId' | 'accent' | 'currentUser'>
): SyncplayPopoutState {
  return {
    sessionId: state.sessionId,
    connected: false,
    roomName: '',
    serverAddress: '',
    currentFileName: '',
    assignedUsername: '',
    isReady: false,
    peers: [],
    messages: [],
    lastSeenMessageId: null,
    currentUser: state.currentUser,
    accent: state.accent,
  };
}

/** Tracks unanswered state probes before resetting a popout whose owning tab stopped responding. */
export function advancePopoutLiveness(
  missedPings: number,
  maxMissed = POPOUT_MAX_MISSED_PINGS
): { missedPings: number; shouldDisconnect: boolean } {
  const next = missedPings + 1;
  if (next > maxMissed) {
    return { missedPings: 0, shouldDisconnect: true };
  }
  return { missedPings: next, shouldDisconnect: false };
}

/**
 * Merges incoming BroadcastChannel popout state without allowing a disconnected secondary tab
 * to wipe out an active session owned by another tab.
 */
export function mergePopoutState(
  current: SyncplayPopoutState,
  incoming: SyncplayPopoutState
): SyncplayPopoutState {
  if (
    current.connected &&
    current.sessionId &&
    incoming.sessionId !== current.sessionId &&
    !incoming.connected
  ) {
    return current;
  }
  return incoming;
}

export function isSyncplayPopoutWindow(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('popout') === SYNCPLAY_POPOUT_PARAM;
  } catch {
    return false;
  }
}

export function openSyncplayPopoutWindow(): void {
  const url = `${window.location.origin}/?popout=${SYNCPLAY_POPOUT_PARAM}`;
  const popup = window.open(
    url,
    'yotsuba-syncplay-chat',
    'width=400,height=640,menubar=no,toolbar=no,location=no,status=no,resizable=yes'
  );
  popup?.focus();
}
