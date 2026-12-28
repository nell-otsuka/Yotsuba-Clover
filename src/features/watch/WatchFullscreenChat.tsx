import { X } from 'lucide-react';
import { SyncplayChat } from '../../components/watchParty/SyncplayChat';
import { SyncplayRoomHeader } from '../../components/watchParty/SyncplayRoomHeader';
import type { SyncplayController } from '../../hooks/useSyncplay';
import type { SavedRoom, UserAccount } from '../../types';

interface WatchFullscreenChatProps {
  currentUser: UserAccount;
  sync: SyncplayController;
  syncFileName: string;
  unreadDividerId: number | null;
  onClearUnreadDivider: () => void;
  onClose: () => void;
  onSaveRooms: (rooms: SavedRoom[]) => void;
  onUpdateProfile: (patch: Partial<UserAccount>) => void;
}

export function WatchFullscreenChat({
  currentUser,
  sync,
  syncFileName,
  unreadDividerId,
  onClearUnreadDivider,
  onClose,
  onSaveRooms,
  onUpdateProfile,
}: WatchFullscreenChatProps) {
  return (
    <aside
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="flex h-72 w-full shrink-0 flex-col border-t border-white/10 bg-surface-dim select-text landscape:h-full landscape:w-72 landscape:border-l landscape:border-t-0 md:landscape:w-80 lg:landscape:w-[340px]"
    >
      <SyncplayRoomHeader
        currentUser={currentUser}
        myUsername={sync.assignedUsername}
        room={{
          name: sync.roomName,
          server: sync.serverAddress,
          needsPassword: sync.needsPassword,
        }}
        isReady={sync.isReady}
        peers={sync.peers}
        currentFileName={syncFileName}
        onToggleReady={sync.toggleReady}
        onLeave={sync.leave}
        onSaveRooms={onSaveRooms}
        trailing={
          <button
            type="button"
            onClick={onClose}
            title="Hide Chat"
            aria-label="Hide Chat"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white sm:h-7 sm:w-7"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        }
      />
      <SyncplayChat
        messages={sync.messages}
        currentUser={currentUser}
        assignedUsername={sync.assignedUsername}
        unreadDividerMessageId={unreadDividerId}
        onSendMessage={(text) => {
          onClearUnreadDivider();
          sync.sendMessage(text);
        }}
        onChangeChatColor={(chatColor) => onUpdateProfile({ chatColor })}
        autoFocusInput
      />
    </aside>
  );
}
