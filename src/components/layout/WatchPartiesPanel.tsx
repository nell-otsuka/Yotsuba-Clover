import { Loader2, LogIn, Play, RefreshCw, Users } from 'lucide-react';
import type { SyncplayController } from '../../hooks/useSyncplay';
import type { ExternalRoomRequest, SavedRoom, UserAccount, WatchParty } from '../../types';
import { isSameRoom, MAX_SAVED_ROOMS } from '../../utils/savedRooms';
import { ownRoomName } from '../../utils/watchParty';
import { RoomJoinForm } from '../watchParty/RoomJoinForm';
import { SavedRoomList } from '../watchParty/SavedRoomList';
import { SyncplayChat } from '../watchParty/SyncplayChat';
import { SyncplayRoomHeader } from '../watchParty/SyncplayRoomHeader';
import { WatchPartyList } from '../watchParty/WatchPartyList';

interface WatchPartiesTriggerProps {
  sync: SyncplayController;
  open: boolean;
  partiesCount: number;
  onClick: () => void;
}

export function WatchPartiesTrigger({
  sync,
  open,
  partiesCount,
  onClick,
}: WatchPartiesTriggerProps) {
  const hasUnread = sync.connected && !open && sync.hasUnreadMessages;
  const label = sync.connected ? `Syncplay: ${sync.roomName}` : 'Syncplay';
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`relative flex h-10 w-10 items-center justify-center rounded-xl border transition-colors max-sm:h-11 max-sm:w-11 max-sm:border-transparent max-sm:bg-transparent ${
        sync.connected
          ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:border-emerald-400/50 hover:bg-emerald-500/20'
          : 'border-white/[0.09] bg-white/[0.04] text-zinc-300 hover:border-white/20 hover:bg-white/[0.09] hover:text-white'
      }`}
    >
      {sync.connecting ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Users className="h-4 w-4 max-sm:h-5 max-sm:w-5" />
      )}
      {sync.connected ? (
        <span
          className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 max-sm:right-1.5 max-sm:top-1.5 ring-obsidian ${
            hasUnread ? 'bg-accent animate-pulse' : 'bg-emerald-400'
          }`}
        />
      ) : (
        partiesCount > 0 && (
          <span className="bg-accent text-accent-fg absolute -right-1 -top-1 max-sm:right-1 max-sm:top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums">
            {partiesCount}
          </span>
        )
      )}
    </button>
  );
}

function ReconnectButton({ sync }: { sync: SyncplayController }) {
  if (!sync.canReconnect || !sync.connectionError) return null;
  return (
    <button
      type="button"
      onClick={sync.reconnect}
      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/10 hover:text-white"
    >
      <RefreshCw className="h-3 w-3" />
      Reconnect
    </button>
  );
}

interface ConnectedRoomPanelProps {
  currentUser: UserAccount;
  sync: SyncplayController;
  joinedParty?: WatchParty;
  unreadDividerId: number | null;
  onClearUnread: () => void;
  onClose: () => void;
  onOpen: (party: WatchParty) => void;
  onSaveRooms: (rooms: SavedRoom[]) => void;
  onChangeChatColor?: (chatColor: string) => void;
}

export function ConnectedRoomPanel({
  currentUser,
  sync,
  joinedParty,
  unreadDividerId,
  onClearUnread,
  onClose,
  onOpen,
  onSaveRooms,
  onChangeChatColor,
}: ConnectedRoomPanelProps) {
  return (
    <div className="flex flex-col">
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
        currentFileName={sync.currentFileName}
        onToggleReady={sync.toggleReady}
        onLeave={sync.leave}
        onSaveRooms={onSaveRooms}
      />
      {/* As high as two lines, since what plays comes a moment later */}
      <div className="flex h-[60px] items-center bg-white/[0.02] px-3.5 text-[11px] text-zinc-400">
        {joinedParty?.playing ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpen(joinedParty);
            }}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
          >
            <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
            <span className="line-clamp-2 text-left leading-tight">
              Watch {joinedParty.playing.label}
            </span>
          </button>
        ) : (
          joinedParty && 'Nothing Playing Yet'
        )}
      </div>
      <div className="flex h-56 flex-col">
        <SyncplayChat
          messages={sync.messages}
          currentUser={currentUser}
          assignedUsername={sync.assignedUsername}
          unreadDividerMessageId={unreadDividerId}
          onSendMessage={(text) => {
            onClearUnread();
            sync.sendMessage(text);
          }}
          onChangeChatColor={onChangeChatColor}
        />
      </div>
    </div>
  );
}

interface ConnectingBannerProps {
  sync: SyncplayController;
}

export function ConnectingBanner({ sync }: ConnectingBannerProps) {
  return (
    <div className="flex flex-col items-center gap-3 px-2 py-4 text-center">
      <Loader2 className="h-5 w-5 animate-spin text-zinc-300" />
      <div className="space-y-0.5">
        <div className="text-xs font-semibold text-white">
          {sync.isReturning ? 'Reconnecting to' : 'Joining'} {sync.roomName}...
        </div>
        {sync.serverAddress && (
          <div className="font-mono text-[11px] text-zinc-500">{sync.serverAddress}</div>
        )}
      </div>
      <button
        type="button"
        onClick={sync.leave}
        className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
      >
        Cancel
      </button>
    </div>
  );
}

interface DirectJoinPanelProps {
  currentUser: UserAccount;
  sync: SyncplayController;
  allSaved: SavedRoom[];
  joinFormOpen: boolean;
  lockedRoom: SavedRoom | null;
  onToggleSaved: (room: SavedRoom) => void;
  onBack: () => void;
  onSetJoinFormOpen: (open: boolean) => void;
  onClearLockedRoom: () => void;
  onSaveLastRoom?: (roomName: string) => void;
  onJoinExternal: (room: ExternalRoomRequest) => void;
}

export function DirectJoinPanel({
  currentUser,
  sync,
  allSaved,
  joinFormOpen,
  lockedRoom,
  onToggleSaved,
  onBack,
  onSetJoinFormOpen,
  onClearLockedRoom,
  onSaveLastRoom,
  onJoinExternal,
}: DirectJoinPanelProps) {
  return (
    <div className="flex flex-col gap-2.5">
      {!joinFormOpen && (
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-white">Join or Start Room</span>
          <ReconnectButton sync={sync} />
        </div>
      )}
      <RoomJoinForm
        defaultServer={currentUser.syncplayServer}
        defaultRoomName={ownRoomName(currentUser.displayName)}
        lastRoomName={currentUser.lastSyncplayRoom}
        lockedRoom={lockedRoom}
        savedRooms={allSaved}
        connecting={sync.connecting}
        error={sync.connectionError}
        onBack={joinFormOpen ? onBack : undefined}
        onSaveLastRoom={onSaveLastRoom}
        onToggleSaved={(room) => {
          const isNew = !allSaved.some((r) => isSameRoom(r, room));
          onToggleSaved(room);
          if (isNew && allSaved.length >= MAX_SAVED_ROOMS) return;
          // Back to the list, where the new room is one tap away
          onSetJoinFormOpen(!isNew);
          if (isNew) onClearLockedRoom();
        }}
        onSubmit={onJoinExternal}
      />
    </div>
  );
}

interface RoomDirectoryPanelProps {
  parties: WatchParty[];
  savedRooms: SavedRoom[];
  sync: SyncplayController;
  onJoin: (party: WatchParty) => void;
  onClose: () => void;
  onJoinExternal: (room: ExternalRoomRequest) => void;
  onSaveLastRoom?: (roomName: string) => void;
  onToggleSaved: (room: SavedRoom) => void;
  onOpenJoinForm: (lockedRoom?: SavedRoom) => void;
}

export function RoomDirectoryPanel({
  parties,
  savedRooms,
  sync,
  onJoin,
  onClose,
  onJoinExternal,
  onSaveLastRoom,
  onToggleSaved,
  onOpenJoinForm,
}: RoomDirectoryPanelProps) {
  return (
    <>
      {sync.connectionError && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <p className="min-w-0">{sync.connectionError}</p>
          <ReconnectButton sync={sync} />
        </div>
      )}
      {parties.length > 0 && (
        <>
          <div className="px-1 pb-2 pt-0.5 text-xs font-semibold text-white">Open Rooms</div>
          <WatchPartyList
            parties={parties}
            onJoin={(party) => {
              onSaveLastRoom?.(party.name);
              onClose();
              onJoin(party);
            }}
          />
        </>
      )}
      {savedRooms.length > 0 && (
        <>
          <div
            className={`px-1 pb-2 text-xs font-semibold text-white ${parties.length > 0 ? 'pt-3' : 'pt-0.5'}`}
          >
            Saved Rooms
          </div>
          <SavedRoomList
            rooms={savedRooms}
            onRemove={onToggleSaved}
            onJoin={(room) => {
              if (room.needsPassword) {
                onOpenJoinForm(room);
                return;
              }
              onSaveLastRoom?.(room.name);
              onJoinExternal(room);
            }}
          />
        </>
      )}
      <div className="mt-3">
        <button
          type="button"
          onClick={() => onOpenJoinForm()}
          className="flex h-8 w-full items-center justify-center gap-1.5 pointer-coarse:h-11 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
        >
          <LogIn className="h-3.5 w-3.5 text-zinc-400" />
          Join or Start Room
        </button>
      </div>
    </>
  );
}
