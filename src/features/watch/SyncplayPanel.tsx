import { Loader2 } from 'lucide-react';
import { SyncplayPeerInfo } from '../../hooks/useSyncplay';
import { SavedRoom, SyncMessage, UserAccount } from '../../types';
import { SyncplayChat } from './SyncplayChat';
import { SyncplayRoomHeader } from './SyncplayRoomHeader';

interface SyncplayPanelProps {
  currentUser: UserAccount;
  myUsername?: string;
  currentFileName: string;
  connected: boolean;
  connecting?: boolean;
  roomName: string;
  serverAddress?: string;
  needsPassword?: boolean;
  isReady: boolean;
  peers: SyncplayPeerInfo[];
  messages: SyncMessage[];
  unreadDividerMessageId?: number | null;
  onLeave: () => void;
  onSaveRooms?: (rooms: SavedRoom[]) => void;
  onToggleReady: () => void;
  onSendMessage: (text: string) => void;
  onChangeChatColor?: (chatColor: string) => void;
}

export function SyncplayPanel({
  currentUser,
  myUsername,
  currentFileName,
  connected,
  connecting = false,
  roomName,
  serverAddress,
  needsPassword,
  isReady,
  peers,
  messages,
  unreadDividerMessageId = null,
  onLeave,
  onSaveRooms,
  onToggleReady,
  onSendMessage,
  onChangeChatColor,
}: SyncplayPanelProps) {
  if (!connected && connecting) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-300" />
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-white">Joining {roomName}...</div>
          {serverAddress && (
            <div className="font-mono text-[11px] text-zinc-500">{serverAddress}</div>
          )}
        </div>
        <button
          type="button"
          onClick={onLeave}
          className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white"
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SyncplayRoomHeader
        currentUser={currentUser}
        myUsername={myUsername}
        roomName={roomName}
        serverAddress={serverAddress}
        needsPassword={needsPassword}
        isReady={isReady}
        peers={peers}
        currentFileName={currentFileName}
        onToggleReady={onToggleReady}
        onLeave={onLeave}
        onSaveRooms={onSaveRooms}
      />

      <SyncplayChat
        messages={messages}
        currentUser={currentUser}
        assignedUsername={myUsername}
        unreadDividerMessageId={unreadDividerMessageId}
        onSendMessage={onSendMessage}
        onChangeChatColor={onChangeChatColor}
      />
    </div>
  );
}
