import { SyncplayPeerInfo } from '../hooks/useSyncplay';
import { SyncMessage, UserAccount } from '../types';

export const SYNCPLAY_POPOUT_PARAM = 'syncplay-chat';
export const SYNCPLAY_POPOUT_CHANNEL = 'yotsuba_syncplay_chat';

export interface SyncplayPopoutState {
  connected: boolean;
  roomName: string;
  serverAddress: string;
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
  | { type: 'send'; text: string }
  | { type: 'mark-seen'; messageId: number }
  | { type: 'set-chat-color'; chatColor: string }
  | { type: 'toggle-ready' }
  | { type: 'leave' };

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
