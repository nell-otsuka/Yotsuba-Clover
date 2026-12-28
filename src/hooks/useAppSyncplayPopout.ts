import type { MutableRefObject } from 'react';
import { useEffect, useRef } from 'react';
import type { SyncplayController } from './useSyncplay';
import type { UserAccount } from '../types';
import {
  createDisconnectedPopoutState,
  SYNCPLAY_POPOUT_CHANNEL,
} from '../utils/syncplayPopout';
import type { SyncplayPopoutMessage, SyncplayPopoutState } from '../utils/syncplayPopout';

interface SyncPopoutActions {
  sendMessage: (text: string) => void;
  markMessagesSeen: (messageId: number) => void;
  setChatColor: (chatColor: string) => void;
  toggleReady: () => void;
  leave: () => void;
}

function buildPopoutState(
  sessionId: string,
  sync: SyncplayController,
  currentUser: UserAccount | null
): SyncplayPopoutState {
  return {
    sessionId,
    connected: sync.connected,
    roomName: sync.roomName,
    serverAddress: sync.serverAddress,
    currentFileName: sync.currentFileName,
    assignedUsername: sync.assignedUsername,
    isReady: sync.isReady,
    peers: sync.peers,
    messages: sync.messages,
    lastSeenMessageId: sync.lastSeenMessageId,
    currentUser: currentUser
      ? {
          id: currentUser.id,
          displayName: currentUser.displayName,
          avatarUrl: currentUser.avatarUrl,
          accent: currentUser.accent,
          chatColor: currentUser.chatColor,
        }
      : null,
    accent: currentUser?.accent || 'white',
  };
}

function dispatchPopoutMessage(
  msg: SyncplayPopoutMessage,
  channel: BroadcastChannel,
  sessionId: string,
  stateRef: MutableRefObject<SyncplayPopoutState>,
  actionsRef: MutableRefObject<SyncPopoutActions>
) {
  if (msg.type === 'request-state') {
    if (stateRef.current.connected) {
      channel.postMessage({ type: 'state', state: stateRef.current } satisfies SyncplayPopoutMessage);
    }
    return;
  }
  if (msg.type === 'state') return;
  if (msg.targetSessionId && msg.targetSessionId !== sessionId) return;
  switch (msg.type) {
    case 'send':
      actionsRef.current.sendMessage(msg.text);
      break;
    case 'mark-seen':
      actionsRef.current.markMessagesSeen(msg.messageId);
      break;
    case 'set-chat-color':
      actionsRef.current.setChatColor(msg.chatColor);
      break;
    case 'toggle-ready':
      actionsRef.current.toggleReady();
      break;
    case 'leave':
      actionsRef.current.leave();
      break;
  }
}

/** Mirrors the live Syncplay session to any popped-out chat window without opening a second connection. */
export function useAppSyncplayPopout(
  sync: SyncplayController,
  currentUser: UserAccount | null,
  onSetChatColor: (chatColor: string) => void
) {
  const popoutTabIdRef = useRef(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `tab-${Date.now()}-${Math.random()}`
  );
  const popoutStateRef = useRef<SyncplayPopoutState>(
    buildPopoutState(popoutTabIdRef.current, sync, currentUser)
  );
  popoutStateRef.current = buildPopoutState(popoutTabIdRef.current, sync, currentUser);

  const popoutChannelRef = useRef<BroadcastChannel | null>(null);
  const syncActionsRef = useRef<SyncPopoutActions>({
    sendMessage: sync.sendMessage,
    markMessagesSeen: sync.markMessagesSeen,
    setChatColor: onSetChatColor,
    toggleReady: sync.toggleReady,
    leave: sync.leave,
  });
  syncActionsRef.current = {
    sendMessage: sync.sendMessage,
    markMessagesSeen: sync.markMessagesSeen,
    setChatColor: onSetChatColor,
    toggleReady: sync.toggleReady,
    leave: sync.leave,
  };

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(SYNCPLAY_POPOUT_CHANNEL);
    popoutChannelRef.current = channel;
    channel.onmessage = (evt: MessageEvent<SyncplayPopoutMessage>) => {
      if (evt.data) {
        dispatchPopoutMessage(evt.data, channel, popoutTabIdRef.current, popoutStateRef, syncActionsRef);
      }
    };
    const broadcastDisconnect = () => {
      if (!popoutStateRef.current.connected) return;
      channel.postMessage({
        type: 'state',
        state: createDisconnectedPopoutState(popoutStateRef.current),
      } satisfies SyncplayPopoutMessage);
    };
    window.addEventListener('pagehide', broadcastDisconnect);
    return () => {
      window.removeEventListener('pagehide', broadcastDisconnect);
      broadcastDisconnect();
      channel.close();
      popoutChannelRef.current = null;
    };
  }, []);

  useEffect(() => {
    popoutChannelRef.current?.postMessage({
      type: 'state',
      state: popoutStateRef.current,
    } satisfies SyncplayPopoutMessage);
  }, [
    sync.connected,
    sync.roomName,
    sync.serverAddress,
    sync.currentFileName,
    sync.assignedUsername,
    sync.isReady,
    sync.peers,
    sync.messages,
    sync.lastSeenMessageId,
    currentUser,
  ]);
}
