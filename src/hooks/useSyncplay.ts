import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExternalRoomRequest, SyncMessage, UserAccount } from '../types';
import { playChatNotificationSound } from '../utils/chatSound';
import { forgetRoomReturn, saveRoomReturn, takeRoomReturn } from '../utils/roomReturn';
import {
  advanceLastSeenMessageId,
  getLatestIncomingMessageId,
  hasUnreadIncomingMessages,
} from '../utils/syncplayUnread';
import type { NotifyFn } from './useToasts';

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
const REPORT_INTERVAL_MS = 500;
/** How long to suppress stale pre-seek player reports while <video> seeks to a local target. */
const PENDING_SEEK_GRACE_MS = 2000;
/** How long the video may be stuck loading before the room waits for it, in milliseconds. */
const STALL_NOTICE_MS = 1000;
/** The server says something every two seconds, so this much silence means the link is dead. */
const SILENCE_MS = 10_000;
/** How long a lost room is tried again before asking the person. */
const RETURN_FOR_MS = 2 * 60_000;
/** A try that hangs longer than this, as on a bad mobile connection, starts over. */
const RETURN_TRY_MS = 15_000;
const RETURN_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 15_000];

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
  /** Connecting to a room we were in already. */
  const [isReturning, setReturning] = useState(false);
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
  /** Tells the server which old connection this page replaces. */
  const tabIdRef = useRef(`${Date.now()}-${Math.random()}`);
  /** Set from losing the room until being back in it, or leaving it. */
  const lostAtRef = useRef<number | null>(null);
  const returnTimerRef = useRef<number | null>(null);
  const returnTriesRef = useRef(0);
  const connectedAtRef = useRef(0);
  const lastHeardRef = useRef(0);
  /** Where the video was before a refresh, until the player is there again. */
  const returnPositionRef = useRef(0);
  const hasCheckedReturnRef = useRef(false);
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

  const setReturnTimer = useCallback((run: (() => void) | null, delay = 0) => {
    if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current);
    returnTimerRef.current = run && window.setTimeout(run, delay);
  }, []);

  const stopReturning = useCallback(() => {
    setReturnTimer(null);
    returnTriesRef.current = 0;
    lostAtRef.current = null;
    returnPositionRef.current = 0;
  }, [setReturnTimer]);

  const disconnect = useCallback(() => {
    stopReturning();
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
  }, [clearStall, stopReturning]);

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
      stopReturning();
      intentionalCloseRef.current = true;
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [clearStall, stopReturning]);

  // Tell the room where the player is, so it can keep everyone together
  useEffect(() => {
    if (!connected) return;
    let lastTick = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      // After a sleep, the messages that waited come first
      if (now - lastTick > SILENCE_MS / 2) lastHeardRef.current = now;
      lastTick = now;
      if (now - lastHeardRef.current > SILENCE_MS) {
        loseRoomRef.current();
        return;
      }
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

      returnPositionRef.current = 0;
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

  const connect = useCallback(
    (room: ExternalRoomRequest, isReturn: boolean) => {
      const user = userRef.current;
      if (!user || !user.syncplayEnabled) return;
      lastRoomRef.current = room;
      if (!isReturn) disconnect();
      else setReturnTimer(() => loseRoomRef.current(), RETURN_TRY_MS);
      intentionalCloseRef.current = false;
      hadConnectedRef.current = isReturn;
      setConnectionError(null);
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/api/ws/syncplay`);
      wsRef.current = ws;
      setRoomName(room.name);
      setServerAddress(room.server);
      setNeedsPassword(Boolean(room.password));
      setReturning(isReturn);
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
        const initialReady = isReturn ? isReadyRef.current : Boolean(user.syncplayAutoReady);
        const snap = active?.getPlayer() ?? { position: returnPositionRef.current, paused: true };
        ws.send(
          JSON.stringify({
            type: 'join',
            tabId: tabIdRef.current,
            isReturn,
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
        lastHeardRef.current = Date.now();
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
            itemId?: string;
            season?: number;
            episode?: number;
            label?: string;
            chosen?: boolean;
            syncToRoom?: boolean;
          };

          if (msg.type === 'connected') {
            hadConnectedRef.current = true;
            lostAtRef.current = null;
            setReturnTimer(null);
            connectedAtRef.current = Date.now();
            setConnecting(false);
            setConnected(true);
            setConnectionError(null);
            const assigned = msg.username || userRef.current?.displayName || '';
            assignedUsernameRef.current = assigned;
            setAssignedUsername(assigned);
            const active = bindingRef.current;
            if (msg.room) setRoomName(msg.room);
            if (!isReturn) {
              const initialReady = Boolean(userRef.current?.syncplayAutoReady);
              isReadyRef.current = initialReady;
              setIsReady(initialReady);
              setMessages([]);
              pushSystem(`Joined ${msg.room || room.name}`);
            }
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
            if (msg.itemId && msg.label && msg.username) {
              const pick: RoomPick = {
                itemId: msg.itemId,
                label: msg.label,
                username: msg.username,
                chosen: Boolean(msg.chosen),
                ...(typeof msg.season === 'number' ? { season: msg.season } : {}),
                ...(typeof msg.episode === 'number' ? { episode: msg.episode } : {}),
                ...(typeof msg.syncToRoom === 'boolean' ? { syncToRoom: msg.syncToRoom } : {}),
              };
              if (bindingRef.current) {
                bindingRef.current.onPicked(pick);
              } else {
                pendingPickRef.current = pick;
              }
            }
          } else if (msg.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', t: msg.t }));
          } else if (hadConnectedRef.current && ['error', 'disconnected'].includes(msg.type)) {
            loseRoomRef.current();
          } else if (msg.type === 'error') {
            const errMsg = msg.message || 'Try again in a moment';
            setConnecting(false);
            setConnected(false);
            notify('Could Not Join Room', errMsg, 'warning');
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        // A room we left may still say goodbye, and a lost one is handled when it closes
        if (wsRef.current !== ws || hadConnectedRef.current) return;
        setConnecting(false);
        setConnected(false);
        if (!intentionalCloseRef.current) {
          notify('Could Not Join Room', 'Yotsuba does not answer', 'warning');
        }
      };

      ws.onclose = () => {
        // A room we left may still say goodbye
        if (wsRef.current !== ws) return;
        if (hadConnectedRef.current) {
          loseRoomRef.current();
          return;
        }
        setConnecting(false);
        setConnected(false);
        setPeers([]);
      };
    },
    [disconnect, clearStall, setReturnTimer, notify, pushSystem]
  );

  /** Joins a room, leaving the one we are in. Works with or without an open video. */
  const join = useCallback((room: ExternalRoomRequest) => connect(room, false), [connect]);

  const dropSocket = useCallback(() => {
    const old = wsRef.current;
    wsRef.current = null;
    old?.close();
  }, []);

  /** The room is gone without anyone leaving it: goes back in, waiting longer after each try. */
  const loseRoom = () => {
    const now = Date.now();
    dropSocket();
    setReturnTimer(null);
    clearStall();
    setConnected(false);
    setPeers([]);
    // A room that is lost again right away is not tried any faster
    if (connectedAtRef.current && now - connectedAtRef.current > SILENCE_MS) {
      returnTriesRef.current = 0;
    }
    connectedAtRef.current = 0;
    lostAtRef.current ??= now;
    const room = lastRoomRef.current;
    if (!room || now - lostAtRef.current > RETURN_FOR_MS) {
      setConnecting(false);
      setConnectionError('Connection to the room was lost');
      notify('Room Connection Lost', 'Reconnect from the button at the top', 'warning');
      return;
    }
    setConnecting(true);
    setReturning(true);
    const tries = returnTriesRef.current++;
    const delay = RETURN_DELAYS_MS[Math.min(tries, RETURN_DELAYS_MS.length - 1)];
    setReturnTimer(() => connect(room, true), delay);
  };
  const loseRoomRef = useRef(loseRoom);
  loseRoomRef.current = loseRoom;

  /** Tries right now, with the full time to get back. */
  const reconnect = useCallback(() => {
    if (!lastRoomRef.current) return;
    dropSocket();
    returnTriesRef.current = 0;
    lostAtRef.current = Date.now();
    connect(lastRoomRef.current, true);
  }, [connect, dropSocket]);

  const leave = useCallback(() => {
    // The chat window can leave while this tab is in the background
    forgetRoomReturn(window.sessionStorage);
    disconnect();
  }, [disconnect]);

  // A refresh, or a phone that dropped the page in the background, goes back into the room
  useEffect(() => {
    if (!currentUser || hasCheckedReturnRef.current) return;
    hasCheckedReturnRef.current = true;
    const saved = takeRoomReturn(window.sessionStorage, currentUser.id, Date.now());
    if (!saved || !currentUser.syncplayEnabled) return;
    tabIdRef.current = saved.tabId;
    returnPositionRef.current = saved.position;
    isReadyRef.current = saved.isReady;
    setIsReady(saved.isReady);
    nextMessageIdRef.current = saved.messages.at(-1)?.id ?? 0;
    setMessages(saved.messages);
    setLastSeenMessageId(saved.lastSeenMessageId);
    lostAtRef.current = Date.now();
    connect(saved.room, true);
  }, [currentUser, connect]);

  const lastSeenMessageIdRef = useRef(lastSeenMessageId);
  lastSeenMessageIdRef.current = lastSeenMessageId;
  useEffect(() => {
    const save = () => {
      const room = lastRoomRef.current;
      const user = userRef.current;
      if (!room || !user || (!connectedRef.current && lostAtRef.current === null)) return;
      saveRoomReturn(window.sessionStorage, {
        userId: user.id,
        room,
        tabId: tabIdRef.current,
        isReady: isReadyRef.current,
        position: bindingRef.current?.getPlayer().position ?? returnPositionRef.current,
        messages: messagesRef.current,
        lastSeenMessageId: lastSeenMessageIdRef.current,
        at: Date.now(),
      });
    };
    const returnIfLost = () => {
      if (lostAtRef.current !== null) reconnect();
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        save();
        return;
      }
      forgetRoomReturn(window.sessionStorage);
      returnIfLost();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', save);
    window.addEventListener('online', returnIfLost);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', save);
      window.removeEventListener('online', returnIfLost);
    };
  }, [reconnect]);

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

  const effectiveUsername = assignedUsername || currentUser?.displayName || '';
  const hasUnreadMessages =
    connected && hasUnreadIncomingMessages(messages, effectiveUsername, lastSeenMessageId);

  return {
    connected,
    connecting,
    isReturning,
    connectionError,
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
    leave,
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
