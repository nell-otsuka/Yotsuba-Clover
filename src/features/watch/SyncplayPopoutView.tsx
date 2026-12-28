import { Users } from 'lucide-react';
import { SyncplayChat } from '../../components/watchParty/SyncplayChat';
import { SyncplayRoomHeader } from '../../components/watchParty/SyncplayRoomHeader';
import { useSyncplayPopout } from '../../hooks/useSyncplayPopout';
import type { UserAccount } from '../../types';

export function SyncplayPopoutView() {
  const { state, unreadDividerId, clearUnreadDivider, post } = useSyncplayPopout();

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
          clearUnreadDivider();
          post({ type: 'send', text });
        }}
        onChangeChatColor={(chatColor) => post({ type: 'set-chat-color', chatColor })}
        autoFocusInput
      />
    </div>
  );
}
