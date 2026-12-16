import { useRef, useState } from 'react';
import { LogIn, Users } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { ExternalRoomRequest, WatchParty } from '../../types';
import { PopoverPanel } from '../ui/PopoverPanel';
import { ExternalRoomForm } from '../watchParty/ExternalRoomForm';
import { WatchPartyList } from '../watchParty/WatchPartyList';

interface WatchPartiesMenuProps {
  parties: WatchParty[];
  currentUserName: string;
  defaultServer: string;
  onJoin: (party: WatchParty) => void;
  onJoinExternal: (room: ExternalRoomRequest) => void;
}

/** The open watch party rooms, from the top bar. */
export function WatchPartiesMenu({
  parties,
  currentUserName,
  defaultServer,
  onJoin,
  onJoinExternal,
}: WatchPartiesMenuProps) {
  const [open, setOpen] = useState(false);
  const [joinFormOpen, setJoinFormOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = () => {
    setOpen(false);
    setJoinFormOpen(false);
  };

  useClickOutside([menuRef], open, closeMenu);

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        onClick={() => {
          if (open) closeMenu();
          else setOpen(true);
        }}
        title="Watch parties"
        aria-label="Watch parties"
        className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/[0.09] hover:text-white"
      >
        <Users className="h-4 w-4" />
        {parties.length > 0 && (
          <span className="bg-accent text-accent-fg absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums">
            {parties.length}
          </span>
        )}
      </button>

      <PopoverPanel
        open={open}
        className="absolute right-0 top-full z-50 mt-2 w-72 origin-top-right rounded-2xl border border-white/15 bg-[#111117] p-2.5 shadow-2xl"
      >
        {joinFormOpen ? (
          <ExternalRoomForm
            defaultServer={defaultServer}
            hint="If no video is open yet, the next one you play joins this room."
            onBack={() => setJoinFormOpen(false)}
            onSubmit={(room) => {
              closeMenu();
              onJoinExternal(room);
            }}
            className="p-0.5"
          />
        ) : (
          <>
            <div className="px-1.5 pb-2 pt-0.5 text-xs font-semibold text-white">Watch parties</div>
            {parties.length > 0 ? (
              <WatchPartyList
                parties={parties}
                currentUserName={currentUserName}
                onJoin={(party) => {
                  closeMenu();
                  onJoin(party);
                }}
              />
            ) : (
              <p className="px-1.5 pb-2 text-[11px] text-zinc-500">
                No watch parties right now. Start one from the player or join an external room.
              </p>
            )}
            <div className="mt-1.5 border-t border-white/[0.08] pt-2">
              <button
                type="button"
                onClick={() => setJoinFormOpen(true)}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
              >
                <LogIn className="h-3.5 w-3.5 text-zinc-400" />
                Join external room
              </button>
            </div>
          </>
        )}
      </PopoverPanel>
    </div>
  );
}
