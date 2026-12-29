import { useCallback, useEffect } from 'react';
import type { ExternalRoomRequest, UserAccount } from '../types';
import { forgetRoomReturn, saveRoomReturn, takeRoomReturn } from '../utils/roomReturn';
import {
  advanceLastSeenMessageId,
  getLatestIncomingMessageId,
  resolveSyncUsername,
} from '../utils/syncplayUnread';
import type {
  SyncplayPlayerBinding,
  SyncplayRefs,
  SyncplaySetters,
  WatchPick,
} from './syncplayTypes';
import { fileKeyOf, PENDING_SEEK_GRACE_MS, STALL_NOTICE_MS } from './syncplayTypes';

interface ReturnPersistenceOptions {
  currentUser: UserAccount | null;
  refs: SyncplayRefs;
  setters: SyncplaySetters;
  connect: (room: ExternalRoomRequest, isReturn: boolean) => void;
  reconnect: () => void;
}

export function useSyncplayReturnPersistence({
  currentUser,
  refs,
  setters,
  connect,
  reconnect,
}: ReturnPersistenceOptions) {
  // A refresh, or a phone that dropped the page in the background, goes back into the room
  useEffect(() => {
    if (!currentUser || refs.hasCheckedReturnRef.current) return;
    refs.hasCheckedReturnRef.current = true;
    const saved = takeRoomReturn(window.sessionStorage, currentUser.id, Date.now());
    if (!saved || !currentUser.syncplayEnabled) return;
    refs.tabIdRef.current = saved.tabId;
    refs.returnPositionRef.current = saved.position;
    refs.isReadyRef.current = saved.isReady;
    setters.setIsReady(saved.isReady);
    refs.nextMessageIdRef.current = saved.messages.at(-1)?.id ?? 0;
    setters.setMessages(saved.messages);
    setters.setLastSeenMessageId(saved.lastSeenMessageId);
    refs.lostAtRef.current = Date.now();
    connect(saved.room, true);
  }, [currentUser, refs, setters, connect]);

  useEffect(() => {
    const save = () => {
      const room = refs.lastRoomRef.current;
      const user = refs.userRef.current;
      if (!room || !user || (!refs.connectedRef.current && refs.lostAtRef.current === null)) return;
      saveRoomReturn(window.sessionStorage, {
        userId: user.id,
        room,
        tabId: refs.tabIdRef.current,
        isReady: refs.isReadyRef.current,
        position: refs.bindingRef.current?.getPlayer().position ?? refs.returnPositionRef.current,
        messages: refs.messagesRef.current,
        lastSeenMessageId: refs.lastSeenMessageIdRef.current,
        at: Date.now(),
      });
    };
    const returnIfLost = () => {
      if (refs.lostAtRef.current !== null) reconnect();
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
  }, [refs, reconnect]);
}

interface SyncplayActionsOptions {
  connected: boolean;
  refs: SyncplayRefs;
  setters: SyncplaySetters;
  sendWs: (payload: Record<string, unknown>) => void;
  clearStall: () => void;
  disconnect: () => void;
}

function applyPlayerBinding(
  binding: SyncplayPlayerBinding | null,
  refs: SyncplayRefs,
  setters: SyncplaySetters,
  sendWs: (payload: Record<string, unknown>) => void,
  clearStall: () => void
) {
  refs.bindingRef.current = binding;
  if (!binding) {
    if (refs.stallReportedRef.current) sendWs({ type: 'loaded' });
    clearStall();
    refs.pendingSeekRef.current = null;
    refs.lastAnnouncedFileRef.current = '';
    refs.lastAnnouncedPickRef.current = '';
    setters.setCurrentFileName('');
    return;
  }
  refs.returnPositionRef.current = 0;
  setters.setCurrentFileName(binding.fileName || '');
  if (refs.roomRateRef.current !== 1) binding.onCommand({ rate: refs.roomRateRef.current });
  if (!refs.connectedRef.current) return;
  const fileKey = fileKeyOf(binding);
  if (binding.fileName && refs.lastAnnouncedFileRef.current !== fileKey) {
    refs.lastAnnouncedFileRef.current = fileKey;
    sendWs({ type: 'file', fileName: binding.fileName, durationSec: binding.durationSec });
  }
  const pickKey = `${binding.watching.itemId}|${binding.watching.season ?? ''}|${binding.watching.episode ?? ''}`;
  if (refs.lastAnnouncedPickRef.current !== pickKey) {
    refs.lastAnnouncedPickRef.current = pickKey;
    sendWs({ type: 'pick', ...binding.watching, chosen: false });
  }
  if (refs.pendingPickRef.current) {
    const pendingPick = refs.pendingPickRef.current;
    refs.pendingPickRef.current = null;
    binding.onPicked(pendingPick);
  }
  if (refs.pendingCommandRef.current) {
    const pendingCommand = refs.pendingCommandRef.current;
    refs.pendingCommandRef.current = null;
    binding.onCommand(pendingCommand);
  }
}

function updateStallState(
  loading: boolean,
  connected: boolean,
  refs: SyncplayRefs,
  sendWs: (payload: Record<string, unknown>) => void
) {
  if (refs.stallTimerRef.current !== null) window.clearTimeout(refs.stallTimerRef.current);
  refs.stallTimerRef.current = null;
  if (!loading) {
    if (refs.stallReportedRef.current) sendWs({ type: 'loaded' });
    refs.stallReportedRef.current = false;
    return;
  }
  const snap = refs.bindingRef.current?.getPlayer();
  if (!connected || !snap || snap.paused) return;
  refs.stallTimerRef.current = window.setTimeout(() => {
    refs.stallTimerRef.current = null;
    const latest = refs.bindingRef.current?.getPlayer();
    if (!latest) return;
    // Also when paused by now: the room may be waiting for someone else, and only the server knows that
    refs.stallReportedRef.current = true;
    sendWs({ type: 'stalled', position: latest.position });
  }, STALL_NOTICE_MS);
}

export function useSyncplayActions({
  connected,
  refs,
  setters,
  sendWs,
  clearStall,
  disconnect,
}: SyncplayActionsOptions) {
  /** Attaches or detaches the active WatchView player without dropping the Syncplay room. */
  const bindPlayer = useCallback(
    (binding: SyncplayPlayerBinding | null) =>
      applyPlayerBinding(binding, refs, setters, sendWs, clearStall),
    [refs, setters, clearStall, sendWs]
  );

  const leave = useCallback(() => {
    // The chat window can leave while this tab is in the background
    forgetRoomReturn(window.sessionStorage);
    disconnect();
  }, [disconnect]);

  /** The video got stuck loading, or can play again. A long stall makes the room wait. */
  const reportLoading = useCallback(
    (loading: boolean) => updateStallState(loading, connected, refs, sendWs),
    [refs, connected, sendWs]
  );

  const sendAction = useCallback(
    (position: number, paused: boolean, seeked: boolean) => {
      if (!connected) return;
      if (seeked) {
        refs.pendingSeekRef.current = { target: position, until: Date.now() + PENDING_SEEK_GRACE_MS };
      }
      sendWs({ type: 'action', position, paused, seeked });
    },
    [refs, connected, sendWs]
  );

  const pick = useCallback(
    (choice: WatchPick) => {
      if (connected) sendWs({ type: 'pick', ...choice, chosen: true });
    },
    [connected, sendWs]
  );

  const toggleReady = useCallback(() => {
    const next = !refs.isReadyRef.current;
    refs.isReadyRef.current = next;
    setters.setIsReady(next);
    if (connected) sendWs({ type: 'ready', isReady: next });
  }, [refs, setters, connected, sendWs]);

  const markMessagesSeen = useCallback(
    (upToId?: number | null) => {
      const me = resolveSyncUsername(refs.assignedUsernameRef.current, refs.userRef.current);
      const candidate =
        upToId !== undefined ? upToId : getLatestIncomingMessageId(refs.messagesRef.current, me);
      if (candidate === null) return;
      setters.setLastSeenMessageId((prev) => advanceLastSeenMessageId(prev, candidate));
    },
    [refs, setters]
  );

  const sendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !connected) return;
      sendWs({ type: 'chat', message: trimmed });
      markMessagesSeen();
    },
    [connected, sendWs, markMessagesSeen]
  );

  return { leave, bindPlayer, toggleReady, sendAction, reportLoading, pick, markMessagesSeen, sendMessage };
}
