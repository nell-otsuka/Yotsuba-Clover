import { FormEvent, useState } from 'react';
import { ArrowLeft, Bookmark, Loader2, LogIn } from 'lucide-react';
import type { ExternalRoomRequest, SavedRoom } from '../../types';
import { isSameRoom } from '../../utils/savedRooms';

interface RoomJoinFormProps {
  defaultServer: string;
  defaultRoomName: string;
  lastRoomName?: string;
  /** A saved room that still needs its password. */
  lockedRoom?: SavedRoom | null;
  savedRooms?: SavedRoom[];
  connecting?: boolean;
  error?: string | null;
  onBack?: () => void;
  onSaveLastRoom?: (roomName: string) => void;
  onToggleSaved?: (room: SavedRoom) => void;
  onSubmit: (room: ExternalRoomRequest) => void;
  className?: string;
}

export function RoomJoinForm({
  defaultServer,
  defaultRoomName,
  lastRoomName,
  lockedRoom = null,
  savedRooms = [],
  connecting = false,
  error = null,
  onBack,
  onSaveLastRoom,
  onToggleSaved,
  onSubmit,
  className = '',
}: RoomJoinFormProps) {
  const [server, setServer] = useState(lockedRoom?.server ?? defaultServer);
  const [room, setRoom] = useState(
    () => lockedRoom?.name ?? (lastRoomName?.trim() || defaultRoomName)
  );
  const [password, setPassword] = useState('');

  const typedRoom = { name: room.trim(), server: server.trim() || defaultServer };
  const isSaved = savedRooms.some((r) => isSameRoom(r, typedRoom));
  const isComplete = Boolean(typedRoom.name && typedRoom.server);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isComplete || connecting) return;
    onSaveLastRoom?.(typedRoom.name);
    onSubmit({ ...typedRoom, password: password || undefined });
  };

  return (
    <form onSubmit={handleSubmit} className={`flex flex-col gap-2.5 ${className}`}>
      {onBack && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            disabled={connecting}
            aria-label="Back"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:w-11"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <span className="text-xs font-semibold text-white">Join or Start Room</span>
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {error}
        </p>
      )}

      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-zinc-400">Room Name</span>
        <input
          type="text"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          value={room}
          onChange={(e) => setRoom(e.target.value)}
          className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-zinc-400">Server</span>
        <input
          type="text"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          placeholder="syncplay.pl:8999"
          value={server}
          onChange={(e) => setServer(e.target.value)}
          className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-zinc-400">Server Password</span>
        <input
          type="password"
          autoComplete="new-password"
          data-lpignore="true"
          data-1p-ignore="true"
          autoFocus={Boolean(lockedRoom)}
          placeholder={lockedRoom ? undefined : 'Only If the Server Has One'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
        />
      </label>

      <div className="mt-0.5 flex gap-2">
        <button
          type="submit"
          disabled={connecting || !isComplete}
          className="bg-accent text-accent-fg inline-flex h-9 min-w-0 flex-1 pointer-coarse:h-11 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-opacity disabled:opacity-50"
        >
          {connecting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LogIn className="h-3.5 w-3.5" />
          )}
          {connecting ? 'Joining...' : 'Join or Start'}
        </button>
        {onToggleSaved && (
          <button
            type="button"
            disabled={!isComplete}
            onClick={() =>
              onToggleSaved(password ? { ...typedRoom, needsPassword: true } : typedRoom)
            }
            title={isSaved ? 'Remove from Saved Rooms' : 'Save Room'}
            aria-label={isSaved ? 'Remove from Saved Rooms' : 'Save Room'}
            aria-pressed={isSaved}
            className="glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-300 transition-colors hover:text-white disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:w-11"
          >
            <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
          </button>
        )}
      </div>
    </form>
  );
}
