import { useEffect, useRef, useState } from 'react';
import { Users } from 'lucide-react';
import { UserAccount } from '../../types';
import {
  SYNCPLAY_POPOUT_CHANNEL,
  SyncplayPopoutMessage,
  SyncplayPopoutState,
} from '../../utils/syncplayPopout';
import { SyncplayChat } from './SyncplayChat';
import { SyncplayRoomHeader } from './SyncplayRoomHeader';

const EMPTY_STATE: SyncplayPopoutState = {
  connected: false,
  roomName: '',
  serverAddress: '',
  isReady: false,
  peers: [],
  messages: [],
  currentUser: null,
  accent: 'crimson',
};

export function SyncplayPopoutView() {
  const [state, setState] = useState<SyncplayPopoutState>(EMPTY_STATE);
  const channelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    document.title = state.connected && state.roomName ? `${state.roomName} - Syncplay Chat` : 'Syncplay Chat';
  }, [state.connected, state.roomName]);

  useEffect(() => {
    const accent = state.accent || 'crimson';
    document.documentElement.dataset.accent = accent;
  }, [state.accent]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(SYNCPLAY_POPOUT_CHANNEL);
    channelRef.current = channel;

    channel.onmessage = (evt: MessageEvent<SyncplayPopoutMessage>) => {
      if (evt.data?.type === 'state') {
        setState(evt.data.state);
      }
    };

    channel.postMessage({ type: 'request-state' } satisfies SyncplayPopoutMessage);

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, []);

  const post = (msg: SyncplayPopoutMessage) => {
    channelRef.current?.postMessage(msg);
  };

  if (!state.connected || !state.currentUser) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-[#08080b] p-6 text-center text-zinc-100">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-zinc-400">
          <Users className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <h1 className="font-display text-sm font-bold text-white">No active Syncplay session</h1>
          <p className="max-w-[240px] text-xs text-zinc-400">
            Join a room in the main window and chat will appear here automatically.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-[#08080b] text-zinc-100 selection:bg-white selection:text-black">
      <SyncplayRoomHeader
        currentUser={state.currentUser as UserAccount}
        roomName={state.roomName}
        serverAddress={state.serverAddress}
        isReady={state.isReady}
        peers={state.peers}
        currentFileName=""
        showPopout={false}
        onToggleReady={() => post({ type: 'toggle-ready' })}
        onLeave={() => post({ type: 'leave' })}
      />
      <SyncplayChat
        messages={state.messages}
        onSendMessage={(text) => post({ type: 'send', text })}
        autoFocusInput
      />
    </div>
  );
}
