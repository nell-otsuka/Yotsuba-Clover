import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalRoomRequest, SyncMessage, UserAccount } from '../types';
import { playChatNotificationSound } from '../utils/chatSound';
import {
  advanceLastSeenMessageId,
  getLatestIncomingMessageId,
  hasUnreadIncomingMessages,
} from '../utils/syncplayUnread';
import { NotifyFn } from './useToasts';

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

/** Someone else picked an episode on purpose (`chosen`), or joined with this open. */
export interface RoomPick extends WatchPick {
  username: string;
  chosen: boolean;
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
const REPORT_INTERVAL_MS = 500;
/** How long to suppress stale pre-seek player reports while <video> seeks to a local target. */
const PENDING_SEEK_GRACE_MS = 2000;
/** How long the video may be stuck loading before the room waits for it, in milliseconds. */
const STALL_NOTICE_MS = 1000;

interface UseSyncplayOptions {
  currentUser: UserAccount | null;
  notify: NotifyFn;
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

export function useSyncplay({ currentUser, notify }: UseSyncplayOptions) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  /** The room joined, or being joined. */
  const [roomName, setRoomName] = useState('');
  const [serverAddress, setServerAddress] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [assignedUsername, setAssignedUsername] = useState('');
  const [currentFileName, setCurrentFileName] = useState('');
  const [isReady, setIsReady] = useState(false);
  const isReadyRef = useRef(false);
  const [peers, setPeers] = useState<SyncplayPeerInfo[]>([]);
  const [messages, setMessages] = useState<SyncMessage[]>([]);
  const [lastSeenMessageId, setLastSeenMessageId] = useState<number | null>(null);

  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const wsRef = useRef<WebSocket | null>(null);
  const lastRoomRef = useRef<ExternalRoomRequest | null>(null);
  const intentionalCloseRef = useRef(false);
  const hadConnectedRef = useRef(false);
  const connectedRef = useRef(false);
  connectedRef.current = connected;
  const userRef = useRef(currentUser);
  userRef.current = currentUser;
  const assignedUsernameRef = useRef('');

  const bindingRef = useRef<SyncplayPlayerBinding | null>(null);
  const lastAnnouncedFileRef = useRef<string>('');
  const lastAnnouncedPickRef = useRef<string>('');
  /** Latest command/pick received before a player attached. */
  const pendingCommandRef = useRef<SyncCommand | null>(null);
  const pendingPickRef = useRef<RoomPick | null>(null);
  /** Strictly monotonic message ID counter so unread comparisons never collide. */
  const nextMessageIdRef = useRef(0);
  /** The last command the player followed, so the room can skip reports made before it. */
  const commandSeqRef = useRef(0);
  /** A local seek just sent via sendAction; suppress stale pre-seek reports until <video> catches up. */
  const pendingSeekRef = useRef<{ target: number; until: number } | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  /** The room was told the video is stuck loading. */
  const stallReportedRef = useRef(false);

  const pushSystem = useCallback((text: string) => {
    setMessages((prev) => [
      ...prev.slice(-60),
      { id: ++nextMessageIdRef.current, sender: 'System', text, at: Date.now(), system: true },
    ]);
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const clearStall = useCallback(() => {
    if (stallTimerRef.current !== null) window.clearTimeout(stallTimerRef.current);
    stallTimerRef.current = null;
    stallReportedRef.current = false;
  }, []);

  const disconnect = useCallback(() => {
    clearStall();
    pendingSeekRef.current = null;
    pendingCommandRef.current = null;
    pendingPickRef.current = null;
    assignedUsernameRef.current = '';
    intentionalCloseRef.current = true;
    hadConnectedRef.current = false;
    lastAnnouncedFileRef.current = '';
    lastAnnouncedPickRef.current = '';
    if (wsRef.current) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'leave' }));
      } catch {
        // Ignore
      }
      wsRef.current.close();
      wsRef.current = null;
    }
    setConnected(false);
    setConnecting(false);
    setConnectionError(null);
    isReadyRef.current = false;
    setIsReady(false);
    setPeers([]);
    setRoomName('');
    setServerAddress('');
    setAssignedUsername('');
    setLastSeenMessageId(null);
  }, [clearStall]);

  // Disconnect on sign-out, when Syncplay is disabled, or unmount
  useEffect(() => {
    if (shouldDisconnectSyncplay(currentUser)) {
      lastRoomRef.current = null;
      disconnect();
    }
  }, [currentUser, disconnect]);

  useEffect(() => {
    return () => {
      clearStall();
      intentionalCloseRef.current = true;
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [clearStall]);

  // Tell the room where the player is, so it can keep everyone together
  useEffect(() => {
    if (!connected) return;
    const id = window.setInterval(() => {
      const binding = bindingRef.current;
      if (!binding || binding.isScrubbing?.()) return;
      const snap = binding.getPlayer();
      const pending = pendingSeekRef.current;
      if (pending) {
        if (Date.now() < pending.until && Math.abs(snap.position - pending.target) > 2) return;
        pendingSeekRef.current = null;
      }
      sendWs({ type: 'player', ...snap, seq: commandSeqRef.current });
    }, REPORT_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [connected, sendWs]);

  /** Attaches or detaches the active WatchView player without dropping the Syncplay room. */
  const bindPlayer = useCallback(
    (binding: SyncplayPlayerBinding | null) => {
      bindingRef.current = binding;

      if (!binding) {
        if (stallReportedRef.current) sendWs({ type: 'loaded' });
        clearStall();
        pendingSeekRef.current = null;
        lastAnnouncedFileRef.current = '';
        lastAnnouncedPickRef.current = '';
        setCurrentFileName('');
        return;
      }

      setCurrentFileName(binding.fileName || '');

      if (!connectedRef.current) return;

      const fileKey = `${binding.fileName}|${Math.round(binding.durationSec)}`;
      if (binding.fileName && lastAnnouncedFileRef.current !== fileKey) {
        lastAnnouncedFileRef.current = fileKey;
        sendWs({ type: 'file', fileName: binding.fileName, durationSec: binding.durationSec });
      }

      const pickKey = `${binding.watching.itemId}|${binding.watching.season ?? ''}|${binding.watching.episode ?? ''}`;
      if (lastAnnouncedPickRef.current !== pickKey) {
        lastAnnouncedPickRef.current = pickKey;
        sendWs({ type: 'pick', ...binding.watching, chosen: false });
      }

      if (pendingPickRef.current) {
        const pendingPick = pendingPickRef.current;
        pendingPickRef.current = null;
        binding.onPicked(pendingPick);
      }

      if (pendingCommandRef.current) {
        const pendingCommand = pendingCommandRef.current;
        pendingCommandRef.current = null;
        binding.onCommand(pendingCommand);
      }
    },
    [clearStall, sendWs]
  );

  /** Joins a room, leaving the one we are in. Works with or without an open video. */
  const join = useCallback(
    (room: ExternalRoomRequest) => {
      const user = userRef.current;
      if (!user || !user.syncplayEnabled) return;
      lastRoomRef.current = room;
      if (wsRef.current) disconnect();
      intentionalCloseRef.current = false;
      hadConnectedRef.current = false;
      setConnectionError(null);
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/api/ws/syncplay`);
      wsRef.current = ws;
      setRoomName(room.name);
      setServerAddress(room.server);
      setNeedsPassword(Boolean(room.password));
      setConnecting(true);

      ws.onopen = () => {
        if (wsRef.current !== ws) {
          ws.close();
          return;
        }
        commandSeqRef.current = 0;
        pendingCommandRef.current = null;
        pendingPickRef.current = null;
        clearStall();
        const active = bindingRef.current;
        const initialReady = Boolean(user.syncplayAutoReady);
        const snap = active ? active.getPlayer() : { position: 0, paused: true };
        ws.send(
          JSON.stringify({
            type: 'join',
            server: room.server,
            room: room.name,
            password: room.password || undefined,
            username: user.displayName,
            fileName: active?.fileName || '',
            durationSec: active?.durationSec || 0,
            isReady: initialReady,
            ...snap,
          })
        );
      };

      ws.onmessage = (evt) => {
        // A room we left may still say goodbye
        if (wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(String(evt.data)) as {
            type: string;
            username?: string;
            room?: string;
            peers?: SyncplayPeerInfo[];
            message?: string;
            avatarUrl?: string;
            chatColor?: string;
            text?: string;
            seq?: number;
            seek?: number;
            paused?: boolean;
            rate?: number;
            t?: number;
          };

          if (msg.type === 'connected') {
            hadConnectedRef.current = true;
            setConnecting(false);
            setConnected(true);
            setConnectionError(null);
            const assigned = msg.username || userRef.current?.displayName || '';
            assignedUsernameRef.current = assigned;
            setAssignedUsername(assigned);
            const active = bindingRef.current;
            const initialReady = Boolean(userRef.current?.syncplayAutoReady);
            isReadyRef.current = initialReady;
            setIsReady(initialReady);
            setMessages([]);
            if (msg.room) setRoomName(msg.room);
            pushSystem(`Joined ${msg.room || room.name}`);
            if (active) {
              lastAnnouncedFileRef.current = `${active.fileName}|${Math.round(active.durationSec)}`;
              lastAnnouncedPickRef.current = `${active.watching.itemId}|${active.watching.season ?? ''}|${active.watching.episode ?? ''}`;
              ws.send(JSON.stringify({ type: 'pick', ...active.watching, chosen: false }));
            }
          } else if (msg.type === 'peers' && msg.peers) {
            setPeers(msg.peers);
            const selfReady = resolveSelfPeerReady(msg.peers, assignedUsernameRef.current);
            if (selfReady !== null && selfReady !== isReadyRef.current) {
              isReadyRef.current = selfReady;
              setIsReady(selfReady);
            }
          } else if (msg.type === 'chat' && msg.message) {
            const sender = msg.username || 'Guest';
            const me = (assignedUsernameRef.current || userRef.current?.displayName || '')
              .trim()
              .toLowerCase();
            const user = userRef.current;
            if (sender.trim().toLowerCase() !== me && user?.chatSound !== false) {
              void playChatNotificationSound(user?.chatSoundVolume);
            }
            setMessages((prev) => [
              ...prev.slice(-60),
              {
                id: ++nextMessageIdRef.current,
                sender,
                text: msg.message!,
                at: Date.now(),
                avatarUrl: msg.avatarUrl,
                chatColor: msg.chatColor,
              },
            ]);
          } else if (msg.type === 'system' && msg.text) {
            pushSystem(msg.text);
          } else if (msg.type === 'command' && typeof msg.seq === 'number') {
            commandSeqRef.current = msg.seq;
            if (typeof msg.seek === 'number') pendingSeekRef.current = null;
            const cmd: SyncCommand = { seek: msg.seek, paused: msg.paused, rate: msg.rate };
            if (bindingRef.current) {
              bindingRef.current.onCommand(cmd);
            } else {
              pendingCommandRef.current = {
                ...pendingCommandRef.current,
                ...(cmd.seek !== undefined ? { seek: cmd.seek } : {}),
                ...(cmd.paused !== undefined ? { paused: cmd.paused } : {}),
                ...(cmd.rate !== undefined ? { rate: cmd.rate } : {}),
              };
            }
          } else if (msg.type === 'picked') {
            const pick = msg as unknown as RoomPick;
            if (pick.itemId && pick.label && pick.username) {
              if (bindingRef.current) {
                bindingRef.current.onPicked(pick);
              } else {
                pendingPickRef.current = pick;
              }
            }
          } else if (msg.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', t: msg.t }));
          } else if (msg.type === 'error') {
            const errMsg = msg.message || 'Could not join the room. Try again.';
            setConnecting(false);
            setConnected(false);
            notify('Could Not Join Room', errMsg, 'warning');
          } else if (msg.type === 'disconnected') {
            setConnected(false);
            setConnecting(false);
            setPeers([]);
            if (!intentionalCloseRef.current && hadConnectedRef.current) {
              setConnectionError('Connection to the room was lost.');
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        // A room we left may still say goodbye
        if (wsRef.current !== ws) return;
        setConnecting(false);
        setConnected(false);
        if (!intentionalCloseRef.current) {
          notify('Syncplay Disconnected', 'Could not connect to the room.', 'warning');
        }
      };

      ws.onclose = () => {
        // A room we left may still say goodbye
        if (wsRef.current !== ws) return;
        setConnecting(false);
        setConnected(false);
        setPeers([]);
        if (!intentionalCloseRef.current && hadConnectedRef.current) {
          setConnectionError('Connection to the room was lost.');
        }
      };
    },
    [disconnect, clearStall, notify, pushSystem]
  );

  /** The video got stuck loading, or can play again. A long stall makes the room wait. */
  const reportLoading = useCallback(
    (loading: boolean) => {
      if (stallTimerRef.current !== null) window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
      if (!loading) {
        if (stallReportedRef.current) sendWs({ type: 'loaded' });
        stallReportedRef.current = false;
        return;
      }
      const snap = bindingRef.current?.getPlayer();
      if (!connected || stallReportedRef.current || !snap || snap.paused) return;
      stallTimerRef.current = window.setTimeout(() => {
        stallTimerRef.current = null;
        stallReportedRef.current = true;
        const latest = bindingRef.current?.getPlayer();
        if (latest) sendWs({ type: 'stalled', position: latest.position });
      }, STALL_NOTICE_MS);
    },
    [connected, sendWs]
  );

  /** The person played, paused or jumped: the room follows them. */
  const sendAction = useCallback(
    (position: number, paused: boolean, seeked: boolean) => {
      if (!connected) return;
      if (seeked) {
        pendingSeekRef.current = { target: position, until: Date.now() + PENDING_SEEK_GRACE_MS };
      }
      sendWs({ type: 'action', position, paused, seeked });
    },
    [connected, sendWs]
  );

  /** The person picked another episode: the others in the room follow. */
  const pick = useCallback(
    (choice: WatchPick) => {
      if (!connected) return;
      sendWs({ type: 'pick', ...choice, chosen: true });
    },
    [connected, sendWs]
  );

  const toggleReady = useCallback(() => {
    const next = !isReadyRef.current;
    isReadyRef.current = next;
    setIsReady(next);
    if (connected) sendWs({ type: 'ready', isReady: next });
  }, [connected, sendWs]);

  const markMessagesSeen = useCallback((upToId?: number | null) => {
    const me = assignedUsernameRef.current || userRef.current?.displayName || '';
    const candidate =
      upToId !== undefined ? upToId : getLatestIncomingMessageId(messagesRef.current, me);
    if (candidate === null) return;
    setLastSeenMessageId((prev) => advanceLastSeenMessageId(prev, candidate));
  }, []);

  const sendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !connected) return;
      sendWs({ type: 'chat', message: trimmed });
      markMessagesSeen();
    },
    [connected, sendWs, markMessagesSeen]
  );

  const reconnect = useCallback(() => {
    if (lastRoomRef.current) join(lastRoomRef.current);
  }, [join]);

  const effectiveUsername = assignedUsername || currentUser?.displayName || '';
  const hasUnreadMessages =
    connected && hasUnreadIncomingMessages(messages, effectiveUsername, lastSeenMessageId);

  return {
    connected,
    connecting,
    connectionError,
    clearConnectionError: () => setConnectionError(null),
    canReconnect: Boolean(lastRoomRef.current) && !connected && !connecting,
    roomName,
    serverAddress,
    needsPassword,
    assignedUsername,
    currentFileName,
    isReady,
    peers,
    messages,
    lastSeenMessageId,
    hasUnreadMessages,
    markMessagesSeen,
    join,
    reconnect,
    leave: disconnect,
    bindPlayer,
    toggleReady,
    sendAction,
    reportLoading,
    pick,
    sendMessage,
    pushSystem,
  };
}

export type SyncplayController = ReturnType<typeof useSyncplay>;
