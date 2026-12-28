import { ChevronDown, Loader2 } from 'lucide-react';
import { SyncplayChat } from '../../components/watchParty/SyncplayChat';
import { SyncplayRoomHeader } from '../../components/watchParty/SyncplayRoomHeader';
import type { SyncplayPeerInfo } from '../../hooks/useSyncplay';
import type { SavedRoom, SyncMessage, UserAccount } from '../../types';

export interface SyncplayPanelRoom {
  roomName: string;
  serverAddress?: string;
  needsPassword?: boolean;
  currentFileName: string;
  connected: boolean;
  connecting?: boolean;
  /** Connecting to a room we were in already. */
  isReturning?: boolean;
  isReady: boolean;
  peers: SyncplayPeerInfo[];
  messages: SyncMessage[];
  myUsername?: string;
  unreadDividerMessageId?: number | null;
  hasUnread?: boolean;
}

export interface SyncplayPanelActions {
  onLeave: () => void;
  onSaveRooms?: (rooms: SavedRoom[]) => void;
  onToggleReady: () => void;
  onSendMessage: (text: string) => void;
  onChangeChatColor?: (chatColor: string) => void;
  onCollapse?: (collapsed: boolean) => void;
}

interface SyncplayPanelProps {
  currentUser: UserAccount;
  room: SyncplayPanelRoom;
  actions: SyncplayPanelActions;
  /** Only set where the room can shrink to its top row. */
  collapsed?: boolean;
}

export function SyncplayPanel({ currentUser, room, actions, collapsed }: SyncplayPanelProps) {
  const {
    roomName,
    serverAddress,
    needsPassword,
    currentFileName,
    connected,
    connecting = false,
    isReturning = false,
    isReady,
    peers,
    messages,
    myUsername,
    unreadDividerMessageId = null,
    hasUnread = false,
  } = room;
  const connectingText = `${isReturning ? 'Reconnecting to' : 'Joining'} ${roomName}...`;

  if (!connected && connecting && collapsed) {
    return (
      <div className="flex flex-1 items-center gap-2.5 px-3.5 text-xs font-semibold text-white">
        <Loader2 className="h-4 w-4 animate-spin text-zinc-300" />
        <span className="truncate">{connectingText}</span>
      </div>
    );
  }

  if (!connected && connecting) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-300" />
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-white">{connectingText}</div>
          {serverAddress && (
            <div className="font-mono text-[11px] text-zinc-500">{serverAddress}</div>
          )}
        </div>
        <button
          type="button"
          onClick={actions.onLeave}
          className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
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
        room={{ name: roomName, server: serverAddress, needsPassword }}
        isReady={isReady}
        peers={peers}
        currentFileName={currentFileName}
        onToggleReady={actions.onToggleReady}
        onLeave={actions.onLeave}
        onSaveRooms={actions.onSaveRooms}
        trailing={
          collapsed !== undefined && (
            <button
              type="button"
              onClick={() => actions.onCollapse?.(!collapsed)}
              title={collapsed ? 'Show Chat' : 'Hide Chat'}
              aria-label={collapsed ? 'Show Chat' : 'Hide Chat'}
              aria-expanded={!collapsed}
              className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white sm:h-7 sm:w-7"
            >
              <ChevronDown
                className={`h-4 w-4 transition-transform duration-200 ${collapsed ? '' : 'rotate-180'}`}
              />
              {collapsed && hasUnread && (
                <span className="bg-accent absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full ring-2 ring-surface-dim" />
              )}
            </button>
          )
        }
      />

      <div inert={collapsed} className="flex min-h-0 flex-1 flex-col">
        <SyncplayChat
          messages={messages}
          currentUser={currentUser}
          assignedUsername={myUsername}
          unreadDividerMessageId={unreadDividerMessageId}
          onSendMessage={actions.onSendMessage}
          onChangeChatColor={actions.onChangeChatColor}
        />
      </div>
    </div>
  );
}
