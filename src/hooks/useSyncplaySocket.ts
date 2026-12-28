import { useCallback, useEffect, useRef } from 'react';
import type { ExternalRoomRequest, UserAccount } from '../types';
import { dispatchSyncplayMessage } from './syncplayMessageHandlers';
import type { SyncplayRefs, SyncplaySetters } from './syncplayTypes';
import {
  REPORT_INTERVAL_MS,
  RETURN_DELAYS_MS,
  RETURN_FOR_MS,
  RETURN_TRY_MS,
  shouldDisconnectSyncplay,
  SILENCE_MS,
} from './syncplayTypes';
import type { NotifyFn } from './useToasts';

interface SocketSetupOptions {
  currentUser: UserAccount | null;
  connected: boolean;
  refs: SyncplayRefs;
  setters: SyncplaySetters;
  pushSystem: (text: string) => void;
  notify: NotifyFn;
}

function sendJoinPayload(ws: WebSocket, room: ExternalRoomRequest, isReturn: boolean, user: UserAccount, refs: SyncplayRefs) {
  const active = refs.bindingRef.current;
  const isReady = isReturn ? refs.isReadyRef.current : Boolean(user.syncplayAutoReady);
  const snap = active?.getPlayer() ?? { position: refs.returnPositionRef.current, paused: true };
  ws.send(JSON.stringify({
    type: 'join', tabId: refs.tabIdRef.current, isReturn, server: room.server, room: room.name,
    password: room.password || undefined, username: user.displayName,
    fileName: active?.fileName || '', durationSec: active?.durationSec || 0, isReady, ...snap,
  }));
}

function resetDisconnectedState(refs: SyncplayRefs, setters: SyncplaySetters) {
  refs.pendingSeekRef.current = null;
  refs.pendingCommandRef.current = null;
  refs.pendingPickRef.current = null;
  refs.assignedUsernameRef.current = '';
  refs.intentionalCloseRef.current = true;
  refs.hadConnectedRef.current = false;
  refs.lastAnnouncedFileRef.current = '';
  refs.lastAnnouncedPickRef.current = '';
  if (refs.wsRef.current) {
    try { refs.wsRef.current.send(JSON.stringify({ type: 'leave' })); } catch { /* Ignore */ }
    refs.wsRef.current.close();
    refs.wsRef.current = null;
  }
  setters.setConnected(false);
  setters.setConnecting(false);
  setters.setReturning(false);
  setters.setNeedsPassword(false);
  setters.setConnectionError(null);
  // An open player keeps its file for the next room
  setters.setCurrentFileName(refs.bindingRef.current?.fileName ?? '');
  setters.setMessages([]);
  refs.isReadyRef.current = false;
  setters.setIsReady(false);
  setters.setPeers([]);
  setters.setRoomName('');
  setters.setServerAddress('');
  setters.setAssignedUsername('');
  setters.setLastSeenMessageId(null);
}

function useSyncplayPlayerReporter(
  connected: boolean,
  refs: SyncplayRefs,
  sendWs: (payload: Record<string, unknown>) => void,
  loseRoomRef: { current: () => void }
) {
  // Tell the room where the player is, so it can keep everyone together
  useEffect(() => {
    if (!connected) return;
    let lastTick = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      // After a sleep, the messages that waited come first
      if (now - lastTick > SILENCE_MS / 2) refs.lastHeardRef.current = now;
      lastTick = now;
      if (now - refs.lastHeardRef.current > SILENCE_MS) {
        loseRoomRef.current();
        return;
      }
      const binding = refs.bindingRef.current;
      if (!binding || binding.isScrubbing?.()) return;
      const snap = binding.getPlayer();
      const pending = refs.pendingSeekRef.current;
      if (pending) {
        if (Date.now() < pending.until && Math.abs(snap.position - pending.target) > 2) return;
        refs.pendingSeekRef.current = null;
      }
      sendWs({ type: 'player', ...snap, seq: refs.commandSeqRef.current });
    }, REPORT_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [connected, refs, sendWs, loseRoomRef]);
}

interface AttachHandlersArgs {
  ws: WebSocket;
  room: ExternalRoomRequest;
  isReturn: boolean;
  user: UserAccount;
  refs: SyncplayRefs;
  setters: SyncplaySetters;
  clearStall: () => void;
  setReturnTimer: (run: (() => void) | null, delay?: number) => void;
  pushSystem: (text: string) => void;
  loseRoomRef: { current: () => void };
  notify: NotifyFn;
}

function attachSocketHandlers(args: AttachHandlersArgs) {
  const { ws, room, isReturn, user, refs, setters, clearStall, setReturnTimer, pushSystem, loseRoomRef, notify } = args;
  ws.onopen = () => {
    if (refs.wsRef.current !== ws) {
      ws.close();
      return;
    }
    refs.commandSeqRef.current = 0;
    refs.pendingCommandRef.current = null;
    refs.pendingPickRef.current = null;
    clearStall();
    sendJoinPayload(ws, room, isReturn, user, refs);
  };
  ws.onmessage = (evt) => {
    // A room we left may still say goodbye
    if (refs.wsRef.current !== ws) return;
    refs.lastHeardRef.current = Date.now();
    dispatchSyncplayMessage(evt.data, {
      ws, room, isReturn, refs, setters, setReturnTimer, pushSystem,
      loseRoom: () => loseRoomRef.current(), notify,
    });
  };
  ws.onerror = () => {
    // A room we left may still say goodbye, and a lost one is handled when it closes
    if (refs.wsRef.current !== ws || refs.hadConnectedRef.current) return;
    setters.setConnecting(false);
    setters.setConnected(false);
    if (!refs.intentionalCloseRef.current) {
      notify('Could Not Join Room', 'Yotsuba does not answer', 'warning');
    }
  };
  ws.onclose = () => {
    // A room we left may still say goodbye
    if (refs.wsRef.current !== ws) return;
    if (refs.hadConnectedRef.current) {
      loseRoomRef.current();
      return;
    }
    setters.setConnecting(false);
    setters.setConnected(false);
    setters.setPeers([]);
  };
}

function useSyncplaySocketPrimitives(refs: SyncplayRefs, setters: SyncplaySetters) {
  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (refs.wsRef.current?.readyState === WebSocket.OPEN) {
      refs.wsRef.current.send(JSON.stringify(payload));
    }
  }, [refs]);
  const clearStall = useCallback(() => {
    if (refs.stallTimerRef.current !== null) window.clearTimeout(refs.stallTimerRef.current);
    refs.stallTimerRef.current = null;
    refs.stallReportedRef.current = false;
  }, [refs]);
  const setReturnTimer = useCallback((run: (() => void) | null, delay = 0) => {
    if (refs.returnTimerRef.current !== null) window.clearTimeout(refs.returnTimerRef.current);
    refs.returnTimerRef.current = run && window.setTimeout(run, delay);
  }, [refs]);
  const stopReturning = useCallback(() => {
    setReturnTimer(null);
    refs.returnTriesRef.current = 0;
    refs.lostAtRef.current = null;
    refs.returnPositionRef.current = 0;
  }, [refs, setReturnTimer]);
  const dropSocket = useCallback(() => {
    const old = refs.wsRef.current;
    refs.wsRef.current = null;
    old?.close();
  }, [refs]);
  const disconnect = useCallback(() => {
    stopReturning();
    clearStall();
    resetDisconnectedState(refs, setters);
  }, [refs, setters, clearStall, stopReturning]);
  return { sendWs, clearStall, setReturnTimer, stopReturning, dropSocket, disconnect };
}

interface LostRoomArgs {
  refs: SyncplayRefs;
  setters: SyncplaySetters;
  dropSocket: () => void;
  setReturnTimer: (run: (() => void) | null, delay?: number) => void;
  clearStall: () => void;
  connect: (room: ExternalRoomRequest, isReturn: boolean) => void;
  notify: NotifyFn;
}

function handleLostRoom(args: LostRoomArgs) {
  const { refs, setters, dropSocket, setReturnTimer, clearStall, connect, notify } = args;
  const now = Date.now();
  dropSocket();
  setReturnTimer(null);
  clearStall();
  setters.setConnected(false);
  setters.setPeers([]);
  if (refs.connectedAtRef.current && now - refs.connectedAtRef.current > SILENCE_MS) {
    refs.returnTriesRef.current = 0;
  }
  refs.connectedAtRef.current = 0;
  refs.lostAtRef.current ??= now;
  const room = refs.lastRoomRef.current;
  if (!room || now - refs.lostAtRef.current > RETURN_FOR_MS) {
    setters.setConnecting(false);
    setters.setConnectionError('Connection to the room was lost');
    notify('Room Connection Lost', 'Reconnect from the button at the top', 'warning');
    return;
  }
  setters.setConnecting(true);
  setters.setReturning(true);
  const tries = refs.returnTriesRef.current++;
  setReturnTimer(() => connect(room, true), RETURN_DELAYS_MS[Math.min(tries, RETURN_DELAYS_MS.length - 1)]);
}

function openSyncplaySocket(
  room: ExternalRoomRequest,
  isReturn: boolean,
  setters: SyncplaySetters,
  refs: SyncplayRefs
): WebSocket {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${window.location.host}/api/ws/syncplay`);
  refs.wsRef.current = ws;
  setters.setRoomName(room.name);
  setters.setServerAddress(room.server);
  setters.setNeedsPassword(Boolean(room.password));
  setters.setReturning(isReturn);
  setters.setConnecting(true);
  return ws;
}

export function useSyncplaySocket({ currentUser, connected, refs, setters, pushSystem, notify }: SocketSetupOptions) {
  const { sendWs, clearStall, setReturnTimer, stopReturning, dropSocket, disconnect } =
    useSyncplaySocketPrimitives(refs, setters);
  const loseRoomRef = useRef<() => void>(() => {});
  const connect = useCallback(
    (room: ExternalRoomRequest, isReturn: boolean) => {
      const user = refs.userRef.current;
      if (!user || !user.syncplayEnabled) return;
      refs.lastRoomRef.current = room;
      if (!isReturn) disconnect();
      else setReturnTimer(() => loseRoomRef.current(), RETURN_TRY_MS);
      refs.intentionalCloseRef.current = false;
      refs.hadConnectedRef.current = isReturn;
      setters.setConnectionError(null);
      const ws = openSyncplaySocket(room, isReturn, setters, refs);
      attachSocketHandlers({
        ws, room, isReturn, user, refs, setters, clearStall, setReturnTimer, pushSystem, loseRoomRef, notify,
      });
    },
    [refs, setters, disconnect, clearStall, setReturnTimer, notify, pushSystem]
  );
  loseRoomRef.current = () =>
    handleLostRoom({ refs, setters, dropSocket, setReturnTimer, clearStall, connect, notify });
  useEffect(() => {
    if (shouldDisconnectSyncplay(currentUser)) {
      refs.lastRoomRef.current = null;
      disconnect();
    }
  }, [currentUser, refs, disconnect]);
  useEffect(() => () => {
    clearStall();
    stopReturning();
    refs.intentionalCloseRef.current = true;
    refs.wsRef.current?.close();
    refs.wsRef.current = null;
  }, [refs, clearStall, stopReturning]);
  useSyncplayPlayerReporter(connected, refs, sendWs, loseRoomRef);
  const reconnect = useCallback(() => {
    if (!refs.lastRoomRef.current) return;
    dropSocket();
    refs.returnTriesRef.current = 0;
    refs.lostAtRef.current = Date.now();
    connect(refs.lastRoomRef.current, true);
  }, [refs, connect, dropSocket]);
  return { sendWs, clearStall, connect, disconnect, reconnect };
}
