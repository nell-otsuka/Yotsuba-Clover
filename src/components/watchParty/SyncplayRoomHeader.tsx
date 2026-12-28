import type { ReactNode } from 'react';
import { Bookmark, Check, ExternalLink, Hourglass, LogOut } from 'lucide-react';
import type { SyncplayPeerInfo } from '../../hooks/useSyncplay';
import type { SavedRoom, UserAccount } from '../../types';
import { isSameRoom, toggleSavedRoom } from '../../utils/savedRooms';
import { openSyncplayPopoutWindow } from '../../utils/syncplayPopout';
import { SyncplayPeople } from './SyncplayPeople';

interface SyncplayRoomInfo {
  name: string;
  server?: string;
  needsPassword?: boolean;
}

interface SyncplayRoomHeaderProps {
  currentUser: UserAccount;
  myUsername?: string;
  room: SyncplayRoomInfo;
  isReady: boolean;
  peers: SyncplayPeerInfo[];
  currentFileName: string;
  showPopout?: boolean;
  onToggleReady: () => void;
  onLeave: () => void;
  onSaveRooms?: (rooms: SavedRoom[]) => void;
  /** Shown after Leave, such as a close button. */
  trailing?: ReactNode;
}

/** The room, the Ready, Pop out, and Leave buttons, and everyone in it, above the chat. */
export function SyncplayRoomHeader({
  currentUser,
  myUsername,
  room: roomInfo,
  isReady,
  peers,
  currentFileName,
  showPopout = true,
  onToggleReady,
  onLeave,
  onSaveRooms,
  trailing,
}: SyncplayRoomHeaderProps) {
  const { name: roomName, server: serverAddress, needsPassword = false } = roomInfo;
  const effectiveSelf = (myUsername || currentUser.displayName).trim().toLowerCase();
  const others = peers.filter((p) => p.username.trim().toLowerCase() !== effectiveSelf);

  const room = { name: roomName, server: serverAddress ?? '' };
  const savedRooms = currentUser.savedSyncplayRooms ?? [];
  const isSaved = savedRooms.some((r) => isSameRoom(r, room));

  return (
    <div className="flex flex-col gap-2.5 border-b border-white/[0.08] px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <div
          className="flex min-w-0 items-center"
          title={serverAddress ? `${roomName} (${serverAddress})` : roomName}
        >
          <span className="truncate text-xs font-semibold text-white">{roomName}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleReady}
            title={isReady ? 'Mark as Not Ready' : 'Mark as Ready'}
            aria-label="Ready"
            aria-pressed={isReady}
            className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors pointer-coarse:h-11 pointer-coarse:w-11 ${
              isReady
                ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            {isReady ? <Check className="h-3.5 w-3.5" /> : <Hourglass className="h-3.5 w-3.5" />}
          </button>
          {onSaveRooms && serverAddress && (
            <button
              type="button"
              onClick={() =>
                onSaveRooms(
                  toggleSavedRoom(savedRooms, needsPassword ? { ...room, needsPassword } : room)
                )
              }
              title={isSaved ? 'Remove from Saved Rooms' : 'Save Room'}
              aria-label={isSaved ? 'Remove from Saved Rooms' : 'Save Room'}
              aria-pressed={isSaved}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white pointer-coarse:h-11 pointer-coarse:w-11"
            >
              <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} />
            </button>
          )}
          {showPopout && (
            <button
              type="button"
              onClick={openSyncplayPopoutWindow}
              title="Pop Out Chat"
              aria-label="Pop Out Chat"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white pointer-coarse:h-11 pointer-coarse:w-11"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onLeave}
            title="Leave Room"
            aria-label="Leave Room"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200 pointer-coarse:h-11 pointer-coarse:w-11"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
          {trailing}
        </div>
      </div>

      {/* While typing on a phone, the messages need the room more */}
      <div className="group-data-[collapsed=true]/room:invisible [@media(max-height:32rem)_and_(orientation:portrait)]:hidden">
        <SyncplayPeople
          currentUser={currentUser}
          assignedUsername={myUsername}
          isReady={isReady}
          others={others}
          currentFileName={currentFileName}
        />
      </div>
    </div>
  );
}
