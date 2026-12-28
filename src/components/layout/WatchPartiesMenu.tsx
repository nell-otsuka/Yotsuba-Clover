import { useEffect, useRef, useState } from 'react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import type { SyncplayController } from '../../hooks/useSyncplay';
import type { ExternalRoomRequest, SavedRoom, UserAccount, WatchParty } from '../../types';
import { isSameRoom, toggleSavedRoom } from '../../utils/savedRooms';
import { getFirstUnreadIncomingMessageId } from '../../utils/syncplayUnread';
import { PopoverPanel } from '../ui/PopoverPanel';
import {
  ConnectedRoomPanel,
  ConnectingBanner,
  DirectJoinPanel,
  RoomDirectoryPanel,
  WatchPartiesTrigger,
} from './WatchPartiesPanel';

interface WatchPartiesMenuProps {
  parties: WatchParty[];
  /** The menu opens once it knows the open rooms, so it never grows under the finger. */
  arePartiesLoaded: boolean;
  currentUser: UserAccount;
  sync: SyncplayController;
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
  onJoin,
  onOpen,
  onJoinExternal,
  onSaveLastRoom,
  onSaveRooms,
  onChangeChatColor,
}: WatchPartiesMenuProps) {
  const [open, setOpen] = useState(false);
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
    if (!(open && syncConnected)) {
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
  }, [open, syncConnected, syncMessages, syncLastSeenMessageId, markMessagesSeen, effectiveUsername]);

  // The form stays until the room is open, so a wrong password does not empty it
  useEffect(() => {
    if (!syncConnected) return;
    setJoinFormOpen(false);
    setLockedRoom(null);
  }, [syncConnected]);

  const allSaved = currentUser.savedSyncplayRooms ?? [];
  // A saved room that is open right now is already among the open rooms
  const savedRooms = allSaved.filter((room) => !parties.some((party) => isSameRoom(party, room)));
  const toggleSaved = (room: SavedRoom) => onSaveRooms(toggleSavedRoom(allSaved, room));
  const showDirectForm = joinFormOpen || (parties.length === 0 && savedRooms.length === 0);
  const joinedParty = parties.find((party) =>
    isSameRoom(party, { name: sync.roomName, server: sync.serverAddress })
  );

  return (
    <div ref={menuRef} className="relative shrink-0">
      <WatchPartiesTrigger
        sync={sync}
        open={open}
        partiesCount={parties.length}
        onClick={() => (open ? closeMenu() : setOpen(true))}
      />

      <PopoverPanel
        open={open && (arePartiesLoaded || sync.connected || sync.connecting)}
        className={`fixed inset-x-3 top-[70px] z-50 max-w-[calc(100vw-1.5rem)] origin-top rounded-2xl border border-white/15 bg-surface-elevated shadow-2xl sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:origin-top-right ${
          sync.connected
            ? 'overflow-hidden sm:w-80'
            : 'max-h-[calc(100dvh-82px)] overflow-y-auto p-3 sm:w-72'
        }`}
      >
        {sync.connected ? (
          <ConnectedRoomPanel
            currentUser={currentUser}
            sync={sync}
            joinedParty={joinedParty}
            unreadDividerId={unreadDividerId}
            onClearUnread={() => setUnreadDividerId(null)}
            onClose={closeMenu}
            onOpen={onOpen}
            onSaveRooms={onSaveRooms}
            onChangeChatColor={onChangeChatColor}
          />
        ) : (
          <>
            {sync.connecting && <ConnectingBanner sync={sync} />}
            <div hidden={sync.connecting}>
              {showDirectForm ? (
                <DirectJoinPanel
                  currentUser={currentUser}
                  sync={sync}
                  allSaved={allSaved}
                  joinFormOpen={joinFormOpen}
                  lockedRoom={lockedRoom}
                  onToggleSaved={toggleSaved}
                  onBack={() => {
                    setJoinFormOpen(false);
                    setLockedRoom(null);
                  }}
                  onSetJoinFormOpen={setJoinFormOpen}
                  onClearLockedRoom={() => setLockedRoom(null)}
                  onSaveLastRoom={onSaveLastRoom}
                  onJoinExternal={onJoinExternal}
                />
              ) : (
                <RoomDirectoryPanel
                  parties={parties}
                  savedRooms={savedRooms}
                  sync={sync}
                  onJoin={onJoin}
                  onClose={closeMenu}
                  onJoinExternal={onJoinExternal}
                  onSaveLastRoom={onSaveLastRoom}
                  onToggleSaved={toggleSaved}
                  onOpenJoinForm={(room) => {
                    setLockedRoom(room ?? null);
                    setJoinFormOpen(true);
                  }}
                />
              )}
            </div>
          </>
        )}
      </PopoverPanel>
    </div>
  );
}
