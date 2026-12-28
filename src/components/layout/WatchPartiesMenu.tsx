import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { FOCUSABLE_SELECTOR, isVisibleFocusable } from '../../hooks/useDialogFocus';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useSyncChatUnreadDivider } from '../../hooks/useSyncChatUnreadDivider';
import type { SyncplayController } from '../../hooks/useSyncplay';
import type { ExternalRoomRequest, SavedRoom, UserAccount, WatchParty } from '../../types';
import { isSameRoom, toggleSavedRoom } from '../../utils/savedRooms';
import { resolveSyncUsername } from '../../utils/syncplayUnread';
import { PopoverPanel } from '../ui/PopoverPanel';
import {
  ConnectedRoomPanel,
  ConnectingBanner,
  DirectJoinPanel,
  RoomDirectoryPanel,
  WatchPartiesTrigger,
} from './WatchPartiesPanel';

function navigateMenuItems(panel: HTMLElement, key: string): boolean {
  const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isVisibleFocusable
  );
  if (items.length === 0) return false;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const currentIdx = active ? items.indexOf(active) : -1;
  let nextIdx = 0;
  if (key === 'ArrowDown') nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
  else if (key === 'ArrowUp')
    nextIdx = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
  else if (key === 'Home') nextIdx = 0;
  else if (key === 'End') nextIdx = items.length - 1;
  else return false;
  items[nextIdx].focus();
  return true;
}

function useWatchPartiesMenuA11y(open: boolean, panelOpen: boolean) {
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useLayoutEffect(() => {
    const button = triggerWrapRef.current?.querySelector('button');
    if (!button) return;
    button.type = 'button';
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-haspopup', 'dialog');
    if (panelOpen) button.setAttribute('aria-controls', panelId);
    else button.removeAttribute('aria-controls');
  }, [open, panelOpen, panelId]);

  useEffect(() => {
    if (panelOpen) panelRef.current?.focus();
  }, [panelOpen]);

  const handlePanelKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const panel = panelRef.current;
    if (panel && navigateMenuItems(panel, e.key)) e.preventDefault();
  };

  const restoreTriggerFocus = () => {
    triggerWrapRef.current?.querySelector('button')?.focus();
  };

  return { triggerWrapRef, panelRef, panelId, handlePanelKeyDown, restoreTriggerFocus };
}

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
  const menuRef = useRef<HTMLDivElement>(null);
  const panelOpen = open && (arePartiesLoaded || sync.connected || sync.connecting);
  const { triggerWrapRef, panelRef, panelId, handlePanelKeyDown, restoreTriggerFocus } =
    useWatchPartiesMenuA11y(open, panelOpen);

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setJoinFormOpen(false);
    setLockedRoom(null);
    if (restoreFocus) restoreTriggerFocus();
  };

  useClickOutside([menuRef], open, () => closeMenu());
  useEscapeKey(open, () => closeMenu(true));

  const syncConnected = sync.connected;
  const { unreadDividerId, clearUnreadDivider } = useSyncChatUnreadDivider({
    visible: open && syncConnected,
    messages: sync.messages,
    username: resolveSyncUsername(sync.assignedUsername, currentUser),
    lastSeenMessageId: sync.lastSeenMessageId,
    onSeen: sync.markMessagesSeen,
  });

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
  const dialogLabel = sync.connected ? `Syncplay: ${sync.roomName}` : 'Syncplay';

  return (
    <div ref={menuRef} className="relative shrink-0">
      <div
        ref={triggerWrapRef}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown') return;
          e.preventDefault();
          if (!open) setOpen(true);
          else if (panelRef.current) navigateMenuItems(panelRef.current, 'ArrowDown');
        }}
      >
        <WatchPartiesTrigger
          sync={sync}
          open={open}
          partiesCount={parties.length}
          onClick={() => (open ? closeMenu() : setOpen(true))}
        />
      </div>

      <PopoverPanel
        open={panelOpen}
        className={`fixed inset-x-3 top-[70px] z-50 max-h-[calc(100dvh-5rem)] max-w-[calc(100vw-1.5rem)] origin-top overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-surface-elevated shadow-2xl sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:origin-top-right ${
          sync.connected ? 'sm:w-80' : 'p-3 sm:w-72'
        }`}
      >
        <div
          id={panelId}
          ref={panelRef}
          role="dialog"
          aria-label={dialogLabel}
          tabIndex={-1}
          onKeyDown={handlePanelKeyDown}
          className="outline-none"
        >
          {sync.connected ? (
            <ConnectedRoomPanel
              currentUser={currentUser}
              sync={sync}
              joinedParty={joinedParty}
              unreadDividerId={unreadDividerId}
              onClearUnread={clearUnreadDivider}
              onClose={() => closeMenu()}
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
                    onClose={() => closeMenu()}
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
        </div>
      </PopoverPanel>
    </div>
  );
}
