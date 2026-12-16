import { FormEvent, useState } from 'react';
import { ArrowLeft, Loader2, LogIn } from 'lucide-react';
import { ExternalRoomRequest } from '../../types';

const LAST_EXTERNAL_ROOM_KEY = 'yotsuba_syncplay_last_external';

function loadLastExternalRoom(): { server: string; room: string } {
  try {
    const raw = window.localStorage.getItem(LAST_EXTERNAL_ROOM_KEY);
    if (!raw) return { server: '', room: '' };
    const parsed = JSON.parse(raw) as { server?: unknown; room?: unknown };
    return {
      server: typeof parsed.server === 'string' ? parsed.server : '',
      room: typeof parsed.room === 'string' ? parsed.room : '',
    };
  } catch {
    return { server: '', room: '' };
  }
}

function saveLastExternalRoom(server: string, room: string): void {
  try {
    window.localStorage.setItem(LAST_EXTERNAL_ROOM_KEY, JSON.stringify({ server, room }));
  } catch {
    // Ignore storage errors in private mode
  }
}

interface ExternalRoomFormProps {
  defaultServer: string;
  connecting?: boolean;
  error?: string | null;
  hint?: string;
  onBack: () => void;
  onSubmit: (room: ExternalRoomRequest) => void;
  className?: string;
}

export function ExternalRoomForm({
  defaultServer,
  connecting = false,
  error = null,
  hint,
  onBack,
  onSubmit,
  className = '',
}: ExternalRoomFormProps) {
  const [server, setServer] = useState(() => loadLastExternalRoom().server || defaultServer);
  const [room, setRoom] = useState(() => loadLastExternalRoom().room);
  const [password, setPassword] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedServer = server.trim() || defaultServer;
    const trimmedRoom = room.trim();
    if (!trimmedRoom || !trimmedServer || connecting) return;
    saveLastExternalRoom(trimmedServer, trimmedRoom);
    onSubmit({
      name: trimmedRoom,
      server: trimmedServer,
      password: password || undefined,
    });
  };

  return (
    <form onSubmit={handleSubmit} className={`flex flex-col gap-3 ${className}`}>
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
        <h3 className="font-display text-sm font-bold text-white">Join external room</h3>
      </div>

      {error && (
        <p className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
          {error}
        </p>
      )}

      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-zinc-400">Server address</span>
        <input
          type="text"
          autoComplete="off"
          placeholder="syncplay.pl:8999"
          value={server}
          onChange={(e) => setServer(e.target.value)}
          className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white placeholder-zinc-600 outline-none focus:border-white/30"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-zinc-400">Room name</span>
        <input
          type="text"
          autoFocus
          autoComplete="off"
          placeholder="Enter room name"
          value={room}
          onChange={(e) => setRoom(e.target.value)}
          className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder-zinc-600 outline-none focus:border-white/30"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-zinc-400">Server password</span>
        <input
          type="password"
          autoComplete="off"
          placeholder="Optional"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder-zinc-600 outline-none focus:border-white/30"
        />
      </label>

      {hint && <p className="text-[11px] leading-relaxed text-zinc-500">{hint}</p>}

      <button
        type="submit"
        disabled={connecting || !room.trim() || !(server.trim() || defaultServer)}
        className="bg-accent text-accent-fg mt-0.5 inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-opacity disabled:opacity-50"
      >
        {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogIn className="h-3.5 w-3.5" />}
        {connecting ? 'Joining...' : 'Join room'}
      </button>
    </form>
  );
}
