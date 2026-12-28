import type { WatchParty } from '../../types';
import { partyStatus } from '../../utils/watchParty';
import { MetaLine } from '../ui/MetaLine';

interface WatchPartyListProps {
  parties: WatchParty[];
  onJoin: (party: WatchParty) => void;
}

/** The open rooms, each with what it plays and a Join button. Only shown outside of a room. */
export function WatchPartyList({ parties, onJoin }: WatchPartyListProps) {
  return (
    <ul className="flex flex-col gap-1.5">
      {parties.map((party) => (
        <li
          key={`${party.server}/${party.name}`}
          className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2"
        >
          <div className="min-w-0 flex-1 text-left">
            <div className="truncate text-xs font-semibold text-white">{party.name}</div>
            {party.server && (
              <div className="truncate font-mono text-[11px] text-zinc-500" title={party.server}>
                {party.server}
              </div>
            )}
            <div className="truncate text-[11px] text-zinc-300">
              {party.playing?.label ?? 'Nothing Playing Yet'}
            </div>
            <MetaLine tight className="text-[11px] tabular-nums text-zinc-500">
              {partyStatus(party)}
            </MetaLine>
          </div>
          <button
            type="button"
            onClick={() => onJoin(party)}
            className="bg-accent text-accent-fg h-7 shrink-0 rounded-lg px-3 text-[11px] font-semibold transition-colors pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:px-4 pointer-coarse:text-xs"
          >
            Join
          </button>
        </li>
      ))}
    </ul>
  );
}
