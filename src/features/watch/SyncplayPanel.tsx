import { useState } from 'react';
import { Loader2, LogIn, Users } from 'lucide-react';
import { ExternalRoomForm } from '../../components/watchParty/ExternalRoomForm';
import { WatchPartyList } from '../../components/watchParty/WatchPartyList';
import { SyncplayPeerInfo } from '../../hooks/useSyncplay';
import { ExternalRoomRequest, SyncMessage, UserAccount, WatchParty } from '../../types';
import { SyncplayChat } from './SyncplayChat';
import { SyncplayRoomHeader } from './SyncplayRoomHeader';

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
  onJoinCustom: (room: ExternalRoomRequest) => void;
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

  if (!connected) {
    if (joinFormOpen) {
      return (
        <ExternalRoomForm
          defaultServer={currentUser.syncplayServer}
          connecting={connecting}
          error={connectionError}
          onBack={() => setJoinFormOpen(false)}
          onSubmit={onJoinCustom}
          className="min-h-0 flex-1 overflow-y-auto p-5"
        />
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
