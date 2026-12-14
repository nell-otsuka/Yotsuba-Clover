import { useRef, useState } from 'react';
import { Users } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { WatchParty } from '../../types';
import { PopoverPanel } from '../ui/PopoverPanel';
import { WatchPartyList } from '../watchParty/WatchPartyList';

interface WatchPartiesMenuProps {
  parties: WatchParty[];
  currentUserName: string;
  onJoin: (party: WatchParty) => void;
}

/** The open watch party rooms, from the top bar. */
export function WatchPartiesMenu({ parties, currentUserName, onJoin }: WatchPartiesMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useClickOutside([menuRef], open, () => setOpen(false));

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        onClick={() => setOpen((v) => !v)}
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
        className="absolute right-0 top-full z-50 mt-2 w-72 origin-top-right rounded-2xl border border-white/15 bg-[#111117] p-2 shadow-2xl"
      >
        <div className="px-1.5 pb-2 pt-1 text-xs font-semibold text-white">Watch parties</div>
        {parties.length > 0 ? (
          <WatchPartyList
            parties={parties}
            currentUserName={currentUserName}
            onJoin={(party) => {
              setOpen(false);
              onJoin(party);
            }}
          />
        ) : (
          <p className="px-1.5 pb-1.5 text-[11px] text-zinc-500">
            No watch parties right now. Start one from the player.
          </p>
        )}
      </PopoverPanel>
    </div>
  );
}
