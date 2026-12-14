import { Check, Loader2, LogOut, Users } from 'lucide-react';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { WatchPartyList } from '../../components/watchParty/WatchPartyList';
import { SyncplayPeerInfo } from '../../hooks/useSyncplay';
import { SyncMessage, UserAccount, WatchParty } from '../../types';
import { SyncplayChat } from './SyncplayChat';

interface SyncplayPanelProps {
  currentUser: UserAccount;
  currentFileName: string;
  connected: boolean;
  connecting?: boolean;
  connectionError?: string | null;
  roomName: string;
  isReady: boolean;
  peers: SyncplayPeerInfo[];
  messages: SyncMessage[];
  /** The open rooms to join. */
  parties: WatchParty[];
  onStart: () => void;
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
  isReady,
  peers,
  messages,
  parties,
  onStart,
  onJoinParty,
  onLeave,
  onToggleReady,
  onSendMessage,
}: SyncplayPanelProps) {
  const otherMembers = peers.filter(
    (p) => p.username.toLowerCase() !== currentUser.displayName.toLowerCase()
  );
  const totalCount = 1 + otherMembers.length;

  if (!connected) {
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
        <button
          type="button"
          onClick={onStart}
          disabled={connecting}
          className="bg-accent text-accent-fg inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-opacity disabled:opacity-60"
        >
          {connecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {connecting ? 'Joining...' : 'Start a watch party'}
        </button>
        {parties.length > 0 && !connecting && (
          <div className="flex w-full flex-col gap-2">
            <span className="text-[11px] text-zinc-500">Or join a room</span>
            <WatchPartyList
              parties={parties}
              currentUserName={currentUser.displayName}
              onJoin={onJoinParty}
            />
          </div>
        )}
        <div className="mb-auto" />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2.5 border-b border-white/[0.08] px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
            <span className="truncate text-xs font-semibold text-white">{roomName}</span>
            <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">· {totalCount}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleReady}
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${
                isReady
                  ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {isReady && <Check className="h-3 w-3" />}
              {isReady ? 'Ready' : 'Not Ready'}
            </button>
            <button
              type="button"
              onClick={onLeave}
              title="Leave room"
              aria-label="Leave room"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:border-red-400/30 hover:bg-red-500/15 hover:text-red-300"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex max-h-24 flex-wrap items-center gap-1.5 overflow-y-auto">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] py-0.5 pl-1 pr-2.5 text-[11px]">
            <div className="relative">
              <UserAvatar
                name={currentUser.displayName}
                avatarUrl={currentUser.avatarUrl}
                size="sm"
                className="!h-5 !w-5 !rounded-full !text-[9px]"
              />
              <span
                className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#0c0c12] ${
                  isReady ? 'bg-emerald-400' : 'bg-zinc-500'
                }`}
              />
            </div>
            <span className="max-w-[96px] truncate font-medium text-white">
              {currentUser.displayName}
            </span>
          </div>

          {otherMembers.map((member) => {
            const differentTitle =
              member.fileName &&
              member.fileName.trim() !== '' &&
              member.fileName.trim().toLowerCase() !== currentFileName.trim().toLowerCase()
                ? member.fileName
                : null;
            return (
              <div
                key={member.username}
                title={differentTitle ? `Watching: ${differentTitle}` : member.username}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] py-0.5 pl-1 pr-2.5 text-[11px]"
              >
                <div className="relative shrink-0">
                  <UserAvatar
                    name={member.username}
                    avatarUrl={member.avatarUrl}
                    size="sm"
                    useAccent={false}
                    className="!h-5 !w-5 !rounded-full !text-[9px]"
                  />
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#0c0c12] ${
                      member.isReady ? 'bg-emerald-400' : 'bg-zinc-500'
                    }`}
                  />
                </div>
                <span className="max-w-[96px] truncate text-zinc-200">{member.username}</span>
                {differentTitle && (
                  <span className="max-w-[110px] truncate text-[10px] text-amber-300/85">
                    · {differentTitle}
                  </span>
                )}
              </div>
            );
          })}

          {otherMembers.length === 0 && (
            <span className="px-1 text-[11px] text-zinc-500">Waiting for others to join...</span>
          )}
        </div>
      </div>

      <SyncplayChat
        messages={messages}
        currentUserName={currentUser.displayName}
        onSendMessage={onSendMessage}
      />
    </div>
  );
}
