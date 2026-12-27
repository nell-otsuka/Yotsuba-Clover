import { Bookmark, Lock } from 'lucide-react';
import { SavedRoom } from '../../types';
import { isSameServer } from '../../utils/savedRooms';

interface SavedRoomListProps {
  rooms: SavedRoom[];
  /** The server someone usually uses, which needs no mention. */
  ownServer: string;
  onJoin: (room: SavedRoom) => void;
  onRemove: (room: SavedRoom) => void;
}

/** The rooms someone saved, each with a Join button. */
export function SavedRoomList({ rooms, ownServer, onJoin, onRemove }: SavedRoomListProps) {
  return (
    <ul className="flex max-h-60 flex-col gap-1.5 overflow-y-auto">
      {rooms.map((room) => (
        <li
          key={`${room.server}/${room.name}`}
          className="flex min-h-[52px] shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2"
        >
          <div className="min-w-0 flex-1 text-left">
            <div className="truncate text-xs font-semibold text-white">{room.name}</div>
            <div className="flex items-center gap-1 text-zinc-500">
              {room.needsPassword && (
                <Lock aria-label="Needs a password" className="h-3 w-3 shrink-0" />
              )}
              {!isSameServer(room.server, ownServer) && (
                <span className="truncate font-mono text-[11px]" title={room.server}>
                  {room.server}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onRemove(room)}
            title="Remove from Saved Rooms"
            aria-label={`Remove ${room.name} from saved rooms`}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/10 hover:text-white pointer-coarse:h-10 pointer-coarse:w-10"
          >
            <Bookmark className="h-3.5 w-3.5 fill-current" />
          </button>
          <button
            type="button"
            onClick={() => onJoin(room)}
            aria-label={`Join ${room.name}`}
            className="bg-accent text-accent-fg h-7 shrink-0 rounded-lg px-3 text-[11px] font-semibold transition-opacity hover:opacity-90 pointer-coarse:h-10 pointer-coarse:px-4 pointer-coarse:text-xs"
          >
            Join
          </button>
        </li>
      ))}
    </ul>
  );
}
