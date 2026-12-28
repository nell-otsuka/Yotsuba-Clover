import type { MutableRefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { buildFaviconDataUrl } from '../utils/brandIcon';
import type { SyncplayPopoutMessage, SyncplayPopoutState } from '../utils/syncplayPopout';
import {
  advancePopoutLiveness,
  createDisconnectedPopoutState,
  mergePopoutState,
  POPOUT_PING_INTERVAL_MS,
  SYNCPLAY_POPOUT_CHANNEL,
} from '../utils/syncplayPopout';
import {
  getFirstUnreadIncomingMessageId,
  getLatestIncomingMessageId,
} from '../utils/syncplayUnread';
import { ACCENT_PRESETS } from '../utils/theme';

const EMPTY_POPOUT_STATE: SyncplayPopoutState = {
  sessionId: '',
  connected: false,
  roomName: '',
  serverAddress: '',
  currentFileName: '',
  isReady: false,
  peers: [],
  messages: [],
  lastSeenMessageId: null,
  currentUser: null,
  accent: 'white',
};

type PopoutOutgoingMessage =
  | { type: 'send'; text: string }
  | { type: 'mark-seen'; messageId: number }
  | { type: 'set-chat-color'; chatColor: string }
  | { type: 'toggle-ready' }
  | { type: 'leave' };

function shouldResetMissedPings(incoming: SyncplayPopoutState, currentSessionId: string): boolean {
  if (incoming.connected && incoming.sessionId) return true;
  return !incoming.connected && Boolean(incoming.sessionId) && incoming.sessionId === currentSessionId;
}

function applyAccentTheme(accent: string) {
  const preset = ACCENT_PRESETS.find((p) => p.id === (accent || 'white')) || ACCENT_PRESETS[0];
  document.documentElement.style.setProperty('--accent', preset.hex);
  document.documentElement.style.setProperty('--accent-fg', preset.fg);
  const faviconLink = document.querySelector<HTMLLinkElement>(
    'link[rel="icon"][type="image/svg+xml"]'
  );
  if (faviconLink) faviconLink.href = buildFaviconDataUrl(preset.hex);
}

function usePopoutChannel(
  state: SyncplayPopoutState,
  setState: (fn: (prev: SyncplayPopoutState) => SyncplayPopoutState) => void
) {
  const channelRef = useRef<BroadcastChannel | null>(null);
  const sessionIdRef = useRef('');
  sessionIdRef.current = state.sessionId;
  const missedPingsRef = useRef(0);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(SYNCPLAY_POPOUT_CHANNEL);
    channelRef.current = channel;
    channel.onmessage = (evt: MessageEvent<SyncplayPopoutMessage>) => {
      if (evt.data?.type !== 'state' || !evt.data.state) return;
      const incoming = evt.data.state;
      if (shouldResetMissedPings(incoming, sessionIdRef.current)) missedPingsRef.current = 0;
      setState((prev) => {
        const next = mergePopoutState(prev, incoming);
        if (next === prev) return prev;
        return !next.connected && prev.connected ? createDisconnectedPopoutState(next) : next;
      });
    };
    channel.postMessage({ type: 'request-state' } satisfies SyncplayPopoutMessage);
    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [setState]);

  // Poll the owning tab so closing or reloading it clears a dead popout session
  useEffect(() => {
    if (!state.connected || !state.sessionId) {
      missedPingsRef.current = 0;
      return;
    }
    const id = window.setInterval(() => {
      const channel = channelRef.current;
      if (!channel) return;
      const step = advancePopoutLiveness(missedPingsRef.current);
      missedPingsRef.current = step.missedPings;
      if (step.shouldDisconnect) {
        missedPingsRef.current = 0;
        setState((prev) => (prev.connected ? createDisconnectedPopoutState(prev) : prev));
        return;
      }
      channel.postMessage({ type: 'request-state' } satisfies SyncplayPopoutMessage);
    }, POPOUT_PING_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [state.connected, state.sessionId, setState]);

  const post = useCallback((msg: PopoutOutgoingMessage) => {
    const targetSessionId = sessionIdRef.current || undefined;
    channelRef.current?.postMessage({ ...msg, targetSessionId } satisfies SyncplayPopoutMessage);
  }, []);

  return { channelRef, post };
}

function usePopoutReadTracking(
  state: SyncplayPopoutState,
  channelRef: MutableRefObject<BroadcastChannel | null>
) {
  const [isVisible, setIsVisible] = useState(() => !document.hidden);
  const [unreadDividerId, setUnreadDividerId] = useState<number | null>(null);
  const wasVisibleRef = useRef(false);

  useEffect(() => {
    const syncVisibility = () => setIsVisible(!document.hidden);
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('focus', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('focus', syncVisibility);
    };
  }, []);

  // Mark incoming messages seen whenever the popout is visible, syncing back to the main window
  useEffect(() => {
    const active = isVisible && state.connected && Boolean(state.currentUser);
    if (!active) {
      wasVisibleRef.current = false;
      setUnreadDividerId(null);
      return;
    }
    const userName = state.assignedUsername || state.currentUser!.displayName;
    if (!wasVisibleRef.current) {
      wasVisibleRef.current = true;
      setUnreadDividerId(
        getFirstUnreadIncomingMessageId(state.messages, userName, state.lastSeenMessageId)
      );
    }
    const latestId = getLatestIncomingMessageId(state.messages, userName);
    if (latestId !== null && latestId !== state.lastSeenMessageId) {
      channelRef.current?.postMessage({
        type: 'mark-seen',
        messageId: latestId,
        targetSessionId: state.sessionId || undefined,
      } satisfies SyncplayPopoutMessage);
    }
  }, [
    isVisible,
    state.connected,
    state.currentUser,
    state.assignedUsername,
    state.messages,
    state.lastSeenMessageId,
    state.sessionId,
    channelRef,
  ]);

  const clearUnreadDivider = useCallback(() => setUnreadDividerId(null), []);
  return { unreadDividerId, clearUnreadDivider };
}

export function useSyncplayPopout() {
  const [state, setState] = useState<SyncplayPopoutState>(EMPTY_POPOUT_STATE);
  const { channelRef, post } = usePopoutChannel(state, setState);
  const { unreadDividerId, clearUnreadDivider } = usePopoutReadTracking(state, channelRef);

  useEffect(() => {
    document.title =
      state.connected && state.roomName ? `Chat in ${state.roomName}` : 'Syncplay Chat';
  }, [state.connected, state.roomName]);

  useEffect(() => {
    applyAccentTheme(state.accent);
  }, [state.accent]);

  return { state, unreadDividerId, clearUnreadDivider, post };
}
