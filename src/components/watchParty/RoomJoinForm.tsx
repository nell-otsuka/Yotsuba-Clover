import { FormEvent, useState } from 'react';
import { ArrowLeft, Loader2, LogIn } from 'lucide-react';
import { ExternalRoomRequest } from '../../types';

interface RoomJoinFormProps {
  defaultServer: string;
  defaultRoomName: string;
  lastRoomName?: string;
  connecting?: boolean;
  error?: string | null;
  onBack?: () => void;
  onSaveLastRoom?: (roomName: string) => void;
  onSubmit: (room: ExternalRoomRequest) => void;
  className?: string;
}

export function RoomJoinForm({
  defaultServer,
  defaultRoomName,
  lastRoomName,
  connecting = false,
  error = null,
  onBack,
  onSaveLastRoom,
  onSubmit,
  className = '',
}: RoomJoinFormProps) {
  const [server, setServer] = useState(defaultServer);
  const [room, setRoom] = useState(() => lastRoomName?.trim() || defaultRoomName);
  const [password, setPassword] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedServer = server.trim() || defaultServer;
    const trimmedRoom = room.trim();
    if (!trimmedRoom || !trimmedServer || connecting) return;
    onSaveLastRoom?.(trimmedRoom);
    onSubmit({
      name: trimmedRoom,
      server: trimmedServer,
      password: password || undefined,
    });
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
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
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
        <span className="text-[11px] font-medium text-zinc-400">Room name</span>
        <input
          type="text"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          placeholder="Room name"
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
        <span className="text-[11px] font-medium text-zinc-400">Password</span>
        <input
          type="password"
          autoComplete="new-password"
          data-lpignore="true"
          data-1p-ignore="true"
          placeholder="Optional"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
        />
      </label>

      <button
        type="submit"
        disabled={connecting || !room.trim() || !(server.trim() || defaultServer)}
        className="bg-accent text-accent-fg mt-0.5 inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-opacity disabled:opacity-50"
      >
        {connecting ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <LogIn className="h-3.5 w-3.5" />
        )}
        {connecting ? 'Joining...' : 'Join Room'}
      </button>
    </form>
  );
}
