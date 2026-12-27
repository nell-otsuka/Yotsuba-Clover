import { useEffect, useRef, useState } from 'react';
import { Loader2, LogIn, Play, RefreshCw, Users } from 'lucide-react';
import { SyncplayChat } from '../../features/watch/SyncplayChat';
import { SyncplayRoomHeader } from '../../features/watch/SyncplayRoomHeader';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { SyncplayController } from '../../hooks/useSyncplay';
import { ExternalRoomRequest, SavedRoom, UserAccount, WatchParty } from '../../types';
import { isSameRoom, MAX_SAVED_ROOMS, toggleSavedRoom } from '../../utils/savedRooms';
import { getFirstUnreadIncomingMessageId } from '../../utils/syncplayUnread';
import { ownRoomName } from '../../utils/watchParty';
import { PopoverPanel } from '../ui/PopoverPanel';
import { RoomJoinForm } from '../watchParty/RoomJoinForm';
import { SavedRoomList } from '../watchParty/SavedRoomList';
import { WatchPartyList } from '../watchParty/WatchPartyList';

interface WatchPartiesMenuProps {
  parties: WatchParty[];
  /** The menu opens once it knows the open rooms, so it never grows under the finger. */
  arePartiesLoaded: boolean;
  currentUser: UserAccount;
  sync: SyncplayController;
  inPlayer: boolean;
  onJoin: (party: WatchParty) => void;
  /** Opens what the room plays, for someone who is in it already. */
  onOpen: (party: WatchParty) => void;
  onJoinExternal: (room: ExternalRoomRequest) => void;
  onSaveLastRoom?: (roomName: string) => void;
  onSaveRooms: (rooms: SavedRoom[]) => void;
  onChangeChatColor?: (chatColor: string) => void;
}

/** The app-wide Syncplay session hub in the top bar. */
export function WatchPartiesMenu({
  parties,
  arePartiesLoaded,
  currentUser,
  sync,
  inPlayer,
  onJoin,
  onOpen,
  onJoinExternal,
  onSaveLastRoom,
  onSaveRooms,
  onChangeChatColor,
}: WatchPartiesMenuProps) {
  const [isOpen, setOpen] = useState(false);
  // The player page shows the room itself
  const isOnPage = inPlayer && (sync.connected || sync.connecting);
  const open = isOpen && !isOnPage;
  const [joinFormOpen, setJoinFormOpen] = useState(false);
  /** The saved room whose password the form asks for. */
  const [lockedRoom, setLockedRoom] = useState<SavedRoom | null>(null);
  const [unreadDividerId, setUnreadDividerId] = useState<number | null>(null);
  const wasOpenRef = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = () => {
    setOpen(false);
    setJoinFormOpen(false);
    setLockedRoom(null);
    setUnreadDividerId(null);
  };

  useClickOutside([menuRef], open, closeMenu);
  useEscapeKey(open, closeMenu);

  const {
    connected: syncConnected,
    assignedUsername: syncAssignedUsername,
    messages: syncMessages,
    lastSeenMessageId: syncLastSeenMessageId,
    markMessagesSeen,
  } = sync;

  const effectiveUsername = syncAssignedUsername?.trim() || currentUser.displayName;

  useEffect(() => {
    const viewingChat = open && syncConnected;
    if (!viewingChat) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setUnreadDividerId(
        getFirstUnreadIncomingMessageId(syncMessages, effectiveUsername, syncLastSeenMessageId)
      );
    }
    markMessagesSeen();
  }, [
    open,
    syncConnected,
    syncMessages,
    syncLastSeenMessageId,
    markMessagesSeen,
    effectiveUsername,
  ]);

  // The form stays until the room is open, so a wrong password does not empty it
  useEffect(() => {
    if (!syncConnected) return;
    setJoinFormOpen(false);
    setLockedRoom(null);
  }, [syncConnected]);

  // Leaving the room on the page does not open the menu again
  useEffect(() => {
    if (isOnPage) setOpen(false);
  }, [isOnPage]);

  const hasUnread = sync.connected && !open && sync.hasUnreadMessages;

  const allSaved = currentUser.savedSyncplayRooms ?? [];
  // A saved room that is open right now is already among the open rooms
  const savedRooms = allSaved.filter((room) => !parties.some((party) => isSameRoom(party, room)));
  const toggleSaved = (room: SavedRoom) => onSaveRooms(toggleSavedRoom(allSaved, room));
  const showDirectForm = joinFormOpen || (parties.length === 0 && savedRooms.length === 0);

  const joinedParty = parties.find((party) =>
    isSameRoom(party, { name: sync.roomName, server: sync.serverAddress })
  );

  const reconnect = sync.canReconnect && sync.connectionError && (
    <button
      type="button"
      onClick={sync.reconnect}
      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/10 hover:text-white"
    >
      <RefreshCw className="h-3 w-3" />
      Reconnect
    </button>
  );

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        onClick={() => {
          if (isOnPage) sync.showRoom();
          else if (open) closeMenu();
          else setOpen(true);
        }}
        title={sync.connected ? `Syncplay: ${sync.roomName}` : 'Syncplay'}
        aria-label={sync.connected ? `Syncplay: ${sync.roomName}` : 'Syncplay'}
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
            className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 max-sm:right-1.5 max-sm:top-1.5 ring-[#08080b] ${
              hasUnread ? 'bg-accent animate-pulse' : 'bg-emerald-400'
            }`}
          />
        ) : (
          parties.length > 0 && (
            <span className="bg-accent text-accent-fg absolute -right-1 -top-1 max-sm:right-1 max-sm:top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums">
              {parties.length}
            </span>
          )
        )}
      </button>

      <PopoverPanel
        open={open && (arePartiesLoaded || sync.connected || sync.connecting)}
        className={`fixed inset-x-3 top-[70px] z-50 max-w-[calc(100vw-1.5rem)] origin-top rounded-2xl border border-white/15 bg-[#111117] shadow-2xl sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:origin-top-right ${
          sync.connected
            ? 'overflow-hidden sm:w-80'
            : 'max-h-[calc(100dvh-82px)] overflow-y-auto p-3 sm:w-72'
        }`}
      >
        {sync.connected ? (
          <div className="flex flex-col">
            <SyncplayRoomHeader
              currentUser={currentUser}
              myUsername={sync.assignedUsername}
              roomName={sync.roomName}
              serverAddress={sync.serverAddress}
              needsPassword={sync.needsPassword}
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
                    closeMenu();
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
                  setUnreadDividerId(null);
                  sync.sendMessage(text);
                }}
                onChangeChatColor={onChangeChatColor}
              />
            </div>
          </div>
        ) : (
          <>
            {sync.connecting && (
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
            )}
            <div hidden={sync.connecting}>
              {showDirectForm ? (
                <div className="flex flex-col gap-2.5">
                  {!joinFormOpen && (
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">Join or Start Room</span>
                      {reconnect}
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
                    onBack={
                      joinFormOpen
                        ? () => {
                            setJoinFormOpen(false);
                            setLockedRoom(null);
                          }
                        : undefined
                    }
                    onSaveLastRoom={onSaveLastRoom}
                    onToggleSaved={(room) => {
                      const isNew = !allSaved.some((r) => isSameRoom(r, room));
                      toggleSaved(room);
                      if (isNew && allSaved.length >= MAX_SAVED_ROOMS) return;
                      // Back to the list, where the new room is one tap away
                      setJoinFormOpen(!isNew);
                      if (isNew) setLockedRoom(null);
                    }}
                    onSubmit={onJoinExternal}
                  />
                </div>
              ) : (
                <>
                  {sync.connectionError && (
                    <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                      <p className="min-w-0">{sync.connectionError}</p>
                      {reconnect}
                    </div>
                  )}
                  {parties.length > 0 && (
                    <>
                      <div className="px-1 pb-2 pt-0.5 text-xs font-semibold text-white">
                        Open Rooms
                      </div>
                      <WatchPartyList
                        parties={parties}
                        onJoin={(party) => {
                          onSaveLastRoom?.(party.name);
                          closeMenu();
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
                        ownServer={currentUser.syncplayServer}
                        onRemove={toggleSaved}
                        onJoin={(room) => {
                          if (room.needsPassword) {
                            setLockedRoom(room);
                            setJoinFormOpen(true);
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
                      onClick={() => setJoinFormOpen(true)}
                      className="flex h-8 w-full items-center justify-center gap-1.5 pointer-coarse:h-11 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
                    >
                      <LogIn className="h-3.5 w-3.5 text-zinc-400" />
                      Join or Start Room
                    </button>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </PopoverPanel>
    </div>
  );
}
