import { WatchParty } from '../../types';
import { isInParty, partyStatus } from '../../utils/watchParty';
import { MetaLine } from '../ui/MetaLine';

interface WatchPartyListProps {
  parties: WatchParty[];
  currentUserName: string;
  onJoin: (party: WatchParty) => void;
}

/** The open rooms, each with what it plays and a Join button. */
export function WatchPartyList({ parties, currentUserName, onJoin }: WatchPartyListProps) {
  return (
    <ul className="flex flex-col gap-1.5">
      {parties.map((party) => {
        const joined = isInParty(party, currentUserName);
        return (
          <li
            key={`${party.server}/${party.name}`}
            className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2"
          >
            <div className="min-w-0 flex-1 text-left">
              <div className="truncate text-xs font-semibold text-white">{party.name}</div>
              <div className="truncate text-[11px] text-zinc-300">{party.playing?.label}</div>
              <MetaLine tight className="text-[11px] tabular-nums text-zinc-500">
                {partyStatus(party)}
              </MetaLine>
            </div>
            {joined ? (
              <span className="shrink-0 text-[11px] font-medium text-emerald-300">Joined</span>
            ) : (
              <button
                type="button"
                onClick={() => onJoin(party)}
                className="bg-accent text-accent-fg h-7 shrink-0 rounded-lg px-3 text-[11px] font-semibold transition-opacity hover:opacity-90 pointer-coarse:h-10 pointer-coarse:px-4 pointer-coarse:text-xs"
              >
                Join
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
