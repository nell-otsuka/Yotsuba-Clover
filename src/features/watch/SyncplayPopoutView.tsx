import { useEffect, useRef, useState } from 'react';
import { Users } from 'lucide-react';
import { SyncplayChat } from '../../components/watchParty/SyncplayChat';
import { SyncplayRoomHeader } from '../../components/watchParty/SyncplayRoomHeader';
import { ACCENT_PRESETS } from '../../utils/theme';
import type { UserAccount } from '../../types';
import { buildFaviconDataUrl } from '../../utils/brandIcon';
import type { SyncplayPopoutMessage, SyncplayPopoutState } from '../../utils/syncplayPopout';
import {
  advancePopoutLiveness,
  createDisconnectedPopoutState,
  mergePopoutState,
  POPOUT_PING_INTERVAL_MS,
  SYNCPLAY_POPOUT_CHANNEL,
} from '../../utils/syncplayPopout';
import {
  getFirstUnreadIncomingMessageId,
  getLatestIncomingMessageId,
} from '../../utils/syncplayUnread';

const EMPTY_STATE: SyncplayPopoutState = {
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

export function SyncplayPopoutView() {
  const [state, setState] = useState<SyncplayPopoutState>(EMPTY_STATE);
  const [isVisible, setIsVisible] = useState(() => !document.hidden);
  const [unreadDividerId, setUnreadDividerId] = useState<number | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const sessionIdRef = useRef('');
  sessionIdRef.current = state.sessionId;
  const missedPingsRef = useRef(0);
  const wasVisibleRef = useRef(false);

  useEffect(() => {
    document.title =
      state.connected && state.roomName ? `Chat in ${state.roomName}` : 'Syncplay Chat';
  }, [state.connected, state.roomName]);

  useEffect(() => {
    const preset =
      ACCENT_PRESETS.find((p) => p.id === (state.accent || 'white')) || ACCENT_PRESETS[0];
    document.documentElement.style.setProperty('--accent', preset.hex);
    document.documentElement.style.setProperty('--accent-fg', preset.fg);
    const faviconLink = document.querySelector<HTMLLinkElement>(
      'link[rel="icon"][type="image/svg+xml"]'
    );
    if (faviconLink) {
      faviconLink.href = buildFaviconDataUrl(preset.hex);
    }
  }, [state.accent]);

  useEffect(() => {
    const syncVisibility = () => setIsVisible(!document.hidden);
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('focus', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('focus', syncVisibility);
    };
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(SYNCPLAY_POPOUT_CHANNEL);
    channelRef.current = channel;

    channel.onmessage = (evt: MessageEvent<SyncplayPopoutMessage>) => {
      if (evt.data?.type === 'state' && evt.data.state) {
        const incoming = evt.data.state;
        if (incoming.connected && incoming.sessionId) {
          missedPingsRef.current = 0;
        } else if (
          !incoming.connected &&
          incoming.sessionId &&
          incoming.sessionId === sessionIdRef.current
        ) {
          missedPingsRef.current = 0;
        }
        setState((prev) => {
          const next = mergePopoutState(prev, incoming);
          if (next === prev) return prev;
          if (!next.connected && prev.connected) {
            return createDisconnectedPopoutState(next);
          }
          return next;
        });
      }
    };

    channel.postMessage({ type: 'request-state' } satisfies SyncplayPopoutMessage);

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, []);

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
  }, [state.connected, state.sessionId]);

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
      const firstUnread = getFirstUnreadIncomingMessageId(
        state.messages,
        userName,
        state.lastSeenMessageId
      );
      setUnreadDividerId(firstUnread);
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
  ]);

  const post = (
    msg:
      | { type: 'send'; text: string }
      | { type: 'mark-seen'; messageId: number }
      | { type: 'set-chat-color'; chatColor: string }
      | { type: 'toggle-ready' }
      | { type: 'leave' }
  ) => {
    const targetSessionId = sessionIdRef.current || undefined;
    channelRef.current?.postMessage({ ...msg, targetSessionId } satisfies SyncplayPopoutMessage);
  };

  if (!state.connected || !state.currentUser) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-obsidian p-6 text-center text-zinc-100">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-zinc-400">
          <Users className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <h1 className="font-display text-sm font-bold text-white">Not in a Room</h1>
          <p className="max-w-[240px] text-xs text-zinc-400">
            Join a room in the main window
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-obsidian text-zinc-100 selection:bg-white selection:text-black">
      <SyncplayRoomHeader
        currentUser={state.currentUser as UserAccount}
        myUsername={state.assignedUsername}
        room={{ name: state.roomName, server: state.serverAddress }}
        isReady={state.isReady}
        peers={state.peers}
        currentFileName={state.currentFileName}
        showPopout={false}
        onToggleReady={() => post({ type: 'toggle-ready' })}
        onLeave={() => post({ type: 'leave' })}
      />
      <SyncplayChat
        messages={state.messages}
        currentUser={state.currentUser}
        assignedUsername={state.assignedUsername}
        unreadDividerMessageId={unreadDividerId}
        onSendMessage={(text) => {
          setUnreadDividerId(null);
          post({ type: 'send', text });
        }}
        onChangeChatColor={(chatColor) => post({ type: 'set-chat-color', chatColor })}
        autoFocusInput
      />
    </div>
  );
}
