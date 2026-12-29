import { useCallback, useMemo, useRef, useState } from 'react';
import type { ExternalRoomRequest, SyncMessage, UserAccount } from '../types';
import { hasUnreadIncomingMessages, resolveSyncUsername } from '../utils/syncplayUnread';
import type {
  PlayerSnapshot,
  RoomPick,
  SyncCommand,
  SyncplayPeerInfo,
  SyncplayPlayerBinding,
  SyncplayRefs,
  SyncplaySetters,
  WatchPick,
} from './syncplayTypes';
import { resolveSelfPeerReady, shouldDisconnectSyncplay } from './syncplayTypes';
import { useSyncplayActions, useSyncplayReturnPersistence } from './useSyncplayActions';
import { useSyncplaySocket } from './useSyncplaySocket';
import type { NotifyFn } from './useToasts';

export type {
  PlayerSnapshot,
  RoomPick,
  SyncCommand,
  SyncplayPeerInfo,
  SyncplayPlayerBinding,
  WatchPick,
};
export { resolveSelfPeerReady, shouldDisconnectSyncplay };

interface UseSyncplayOptions {
  currentUser: UserAccount | null;
  notify: NotifyFn;
}

function useSyncplayCoreState(currentUser: UserAccount | null) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [isReturning, setReturning] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [roomName, setRoomName] = useState('');
  const [serverAddress, setServerAddress] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [assignedUsername, setAssignedUsername] = useState('');
  const [currentFileName, setCurrentFileName] = useState('');
  const [isReady, setIsReady] = useState(false);
  const [peers, setPeers] = useState<SyncplayPeerInfo[]>([]);
  const [messages, setMessages] = useState<SyncMessage[]>([]);
  const [lastSeenMessageId, setLastSeenMessageId] = useState<number | null>(null);

  const isReadyRef = useRef(false);
  const messagesRef = useRef(messages);
  const lastSeenMessageIdRef = useRef(lastSeenMessageId);
  const wsRef = useRef<WebSocket | null>(null);
  const lastRoomRef = useRef<ExternalRoomRequest | null>(null);
  const tabIdRef = useRef(`${Date.now()}-${Math.random()}`);
  const lostAtRef = useRef<number | null>(null);
  const returnTimerRef = useRef<number | null>(null);
  const returnTriesRef = useRef(0);
  const connectedAtRef = useRef(0);
  const lastHeardRef = useRef(0);
  const returnPositionRef = useRef(0);
  const hasCheckedReturnRef = useRef(false);
  const intentionalCloseRef = useRef(false);
  const hadConnectedRef = useRef(false);
  const connectedRef = useRef(connected);
  const userRef = useRef(currentUser);
  const assignedUsernameRef = useRef('');
  const bindingRef = useRef<SyncplayPlayerBinding | null>(null);
  const lastAnnouncedFileRef = useRef('');
  const lastAnnouncedPickRef = useRef('');
  const pendingCommandRef = useRef<SyncCommand | null>(null);
  const pendingPickRef = useRef<RoomPick | null>(null);
  const nextMessageIdRef = useRef(0);
  const commandSeqRef = useRef(0);
  const roomRateRef = useRef(1);
  const pendingSeekRef = useRef<{ target: number; until: number } | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const stallReportedRef = useRef(false);

  const refs = useMemo<SyncplayRefs>(
    () => ({
      isReadyRef, messagesRef, lastSeenMessageIdRef, wsRef, lastRoomRef, tabIdRef,
      lostAtRef, returnTimerRef, returnTriesRef, connectedAtRef, lastHeardRef,
      returnPositionRef, hasCheckedReturnRef, intentionalCloseRef, hadConnectedRef,
      connectedRef, userRef, assignedUsernameRef, bindingRef, lastAnnouncedFileRef,
      lastAnnouncedPickRef, pendingCommandRef, pendingPickRef, nextMessageIdRef,
      commandSeqRef, roomRateRef, pendingSeekRef, stallTimerRef, stallReportedRef,
    }),
    []
  );
  refs.messagesRef.current = messages;
  refs.lastSeenMessageIdRef.current = lastSeenMessageId;
  refs.connectedRef.current = connected;
  refs.userRef.current = currentUser;

  const setters = useMemo<SyncplaySetters>(
    () => ({
      setConnected, setConnecting, setReturning, setConnectionError,
      setRoomName, setServerAddress, setNeedsPassword, setAssignedUsername,
      setCurrentFileName, setIsReady, setPeers, setMessages, setLastSeenMessageId,
    }),
    []
  );

  return {
    state: {
      connected, connecting, isReturning, connectionError, roomName, serverAddress,
      needsPassword, assignedUsername, currentFileName, isReady, peers, messages, lastSeenMessageId,
    },
    refs,
    setters,
  };
}

export function useSyncplay({ currentUser, notify }: UseSyncplayOptions) {
  const { state, refs, setters } = useSyncplayCoreState(currentUser);

  const pushSystem = useCallback(
    (text: string) => {
      setters.setMessages((prev) => [
        ...prev.slice(-60),
        { id: ++refs.nextMessageIdRef.current, sender: 'System', text, at: Date.now(), system: true },
      ]);
    },
    [refs, setters]
  );

  const { sendWs, clearStall, connect, disconnect, reconnect } = useSyncplaySocket({
    currentUser,
    connected: state.connected,
    refs,
    setters,
    pushSystem,
    notify,
  });
  const join = useCallback((room: ExternalRoomRequest) => connect(room, false), [connect]);

  useSyncplayReturnPersistence({ currentUser, refs, setters, connect, reconnect });
  const actions = useSyncplayActions({
    connected: state.connected,
    refs,
    setters,
    sendWs,
    clearStall,
    disconnect,
  });

  const effectiveUsername = resolveSyncUsername(state.assignedUsername, currentUser);
  const hasUnreadMessages =
    state.connected && hasUnreadIncomingMessages(state.messages, effectiveUsername, state.lastSeenMessageId);

  return {
    ...state,
    canReconnect: Boolean(refs.lastRoomRef.current) && !state.connected && !state.connecting,
    hasUnreadMessages,
    join,
    reconnect,
    ...actions,
    pushSystem,
  };
}

export type SyncplayController = ReturnType<typeof useSyncplay>;
