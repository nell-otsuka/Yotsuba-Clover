import { FormEvent, useState } from 'react';
import { ArrowLeft, Loader2, LogIn, Users } from 'lucide-react';
import { WatchPartyList } from '../../components/watchParty/WatchPartyList';
import { SyncplayPeerInfo } from '../../hooks/useSyncplay';
import { SyncMessage, UserAccount, WatchParty } from '../../types';
import { SyncplayChat } from './SyncplayChat';
import { SyncplayRoomHeader } from './SyncplayRoomHeader';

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

interface SyncplayPanelProps {
  currentUser: UserAccount;
  currentFileName: string;
  connected: boolean;
  connecting?: boolean;
  connectionError?: string | null;
  roomName: string;
  serverAddress?: string;
  isReady: boolean;
  peers: SyncplayPeerInfo[];
  messages: SyncMessage[];
  /** The open rooms to join. */
  parties: WatchParty[];
  onStart: () => void;
  onJoinCustom: (room: { name: string; server: string; password?: string }) => void;
  onJoinParty: (party: WatchParty) => void;
  onLeave: () => void;
  onToggleReady: () => void;
  onSendMessage: (text: string) => void;
}

export function SyncplayPanel({
  currentUser,
  currentFileName,
  connected,
  connecting = false,
  connectionError = null,
  roomName,
  serverAddress,
  isReady,
  peers,
  messages,
  parties,
  onStart,
  onJoinCustom,
  onJoinParty,
  onLeave,
  onToggleReady,
  onSendMessage,
}: SyncplayPanelProps) {
  const [joinFormOpen, setJoinFormOpen] = useState(false);
  const [customServer, setCustomServer] = useState(
    () => loadLastExternalRoom().server || currentUser.syncplayServer
  );
  const [customRoom, setCustomRoom] = useState(() => loadLastExternalRoom().room);
  const [customPassword, setCustomPassword] = useState('');

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const server = customServer.trim() || currentUser.syncplayServer;
    const name = customRoom.trim();
    if (!name || !server || connecting) return;
    saveLastExternalRoom(server, name);
    onJoinCustom({
      name,
      server,
      password: customPassword || undefined,
    });
  };

  if (!connected) {
    if (joinFormOpen) {
      return (
        <form
          onSubmit={handleJoinSubmit}
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-5"
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setJoinFormOpen(false)}
              disabled={connecting}
              aria-label="Back"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <h3 className="font-display text-sm font-bold text-white">Join external room</h3>
          </div>

          {connectionError && (
            <p className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
              {connectionError}
            </p>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-zinc-400">Server address</span>
            <input
              type="text"
              autoComplete="off"
              placeholder="syncplay.pl:8999"
              value={customServer}
              onChange={(e) => setCustomServer(e.target.value)}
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
              value={customRoom}
              onChange={(e) => setCustomRoom(e.target.value)}
              className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder-zinc-600 outline-none focus:border-white/30"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-zinc-400">Server password</span>
            <input
              type="password"
              autoComplete="off"
              placeholder="Optional"
              value={customPassword}
              onChange={(e) => setCustomPassword(e.target.value)}
              className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder-zinc-600 outline-none focus:border-white/30"
            />
          </label>

          <button
            type="submit"
            disabled={connecting || !customRoom.trim() || !(customServer.trim() || currentUser.syncplayServer)}
            className="bg-accent text-accent-fg mt-1 inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-opacity disabled:opacity-50"
          >
            {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogIn className="h-3.5 w-3.5" />}
            {connecting ? 'Joining...' : 'Join room'}
          </button>
        </form>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col items-center gap-4 overflow-y-auto p-6 text-center">
        <div className="mt-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-zinc-300">
          <Users className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <h3 className="font-display text-sm font-bold text-white">Watch party</h3>
          <p className="max-w-[220px] text-xs leading-relaxed text-zinc-400">
            Watch in sync and chat with friends.
          </p>
        </div>
        {connectionError && (
          <p className="max-w-[240px] rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
            {connectionError}
          </p>
        )}
        <div className="flex w-full max-w-[220px] flex-col gap-2">
          <button
            type="button"
            onClick={onStart}
            disabled={connecting}
            className="bg-accent text-accent-fg inline-flex h-9 w-full shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-opacity disabled:opacity-60"
          >
            {connecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {connecting ? 'Joining...' : 'Start a watch party'}
          </button>
          <button
            type="button"
            onClick={() => setJoinFormOpen(true)}
            disabled={connecting}
            className="inline-flex h-9 w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
          >
            <LogIn className="h-3.5 w-3.5 text-zinc-400" />
            Join external room
          </button>
        </div>
        {parties.length > 0 && !connecting && (
          <div className="flex w-full flex-col gap-2">
            <span className="text-[11px] text-zinc-500">Or join a room</span>
            <WatchPartyList
              parties={parties}
              onJoin={onJoinParty}
              currentUserName={currentUser.displayName}
            />
          </div>
        )}
        <div className="mb-auto" />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SyncplayRoomHeader
        currentUser={currentUser}
        roomName={roomName}
        serverAddress={serverAddress}
        isReady={isReady}
        peers={peers}
        currentFileName={currentFileName}
        onToggleReady={onToggleReady}
        onLeave={onLeave}
      />

      <SyncplayChat messages={messages} onSendMessage={onSendMessage} />
    </div>
  );
}
