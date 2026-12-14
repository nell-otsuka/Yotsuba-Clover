import { Users } from 'lucide-react';
import { useSyncplay } from '../../hooks/useSyncplay';
import { MediaItem, UserAccount, WatchParty } from '../../types';
import { SeasonGroup } from '../../utils/seasons';
import { SyncplayPanel } from './SyncplayPanel';
import { WatchEpisodeSidebar } from './WatchEpisodeSidebar';

export type WatchRailTab = 'episodes' | 'syncplay';

interface WatchSideRailProps {
  item: MediaItem;
  currentUser: UserAccount;
  isAdmin: boolean;
  hasEpisodes: boolean;
  tab: WatchRailTab;
  onSelectTab: (tab: WatchRailTab) => void;
  seasonGroups: SeasonGroup[];
  browsingSeason: number;
  playingSeason: number;
  playingEpisode: number;
  onSelectBrowsingSeason: (seasonNum: number) => void;
  onSelectEpisode: (epNum: number, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, seasonNum: number) => void;
  sync: ReturnType<typeof useSyncplay>;
  syncFileName: string;
  parties: WatchParty[];
  onStartParty: () => void;
  onJoinParty: (party: WatchParty) => void;
}

/** Episodes and Syncplay, next to the player, or next to the show info in theater mode. */
export function WatchSideRail({
  item,
  currentUser,
  isAdmin,
  hasEpisodes,
  tab,
  onSelectTab,
  seasonGroups,
  browsingSeason,
  playingSeason,
  playingEpisode,
  onSelectBrowsingSeason,
  onSelectEpisode,
  onOpenReleases,
  sync,
  syncFileName,
  parties,
  onStartParty,
  onJoinParty,
}: WatchSideRailProps) {
  const showEpisodes = hasEpisodes && (!currentUser.syncplayEnabled || tab === 'episodes');

  return (
    <aside className="glass-panel relative z-10 flex h-[540px] flex-col overflow-hidden rounded-2xl xl:h-[620px]">
      {hasEpisodes && currentUser.syncplayEnabled ? (
        <div className="flex items-center gap-1 border-b border-white/[0.08] p-2">
          <button
            onClick={() => onSelectTab('episodes')}
            className={`flex-1 rounded-xl py-2 text-xs font-semibold transition-colors ${
              tab === 'episodes'
                ? 'bg-accent text-accent-fg'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
            }`}
          >
            Episodes ({item.episodes?.length})
          </button>
          <button
            onClick={() => onSelectTab('syncplay')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-colors ${
              tab === 'syncplay'
                ? 'bg-accent text-accent-fg'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Syncplay
            {sync.connected && (
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  tab === 'syncplay' ? 'bg-emerald-600' : 'bg-emerald-400'
                }`}
              />
            )}
          </button>
        </div>
      ) : hasEpisodes ? (
        <div className="border-b border-white/[0.08] px-4 py-3 text-xs font-semibold text-zinc-200">
          Episodes ({item.episodes?.length})
        </div>
      ) : (
        <div className="flex items-center gap-1.5 border-b border-white/[0.08] px-4 py-3 text-xs font-semibold text-zinc-200">
          <Users className="h-3.5 w-3.5 text-zinc-400" />
          Syncplay
          {sync.connected && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
        </div>
      )}

      {showEpisodes ? (
        <WatchEpisodeSidebar
          item={item}
          seasonGroups={seasonGroups}
          browsingSeason={browsingSeason}
          playingSeason={playingSeason}
          playingEpisode={playingEpisode}
          isAdmin={isAdmin}
          onSelectBrowsingSeason={onSelectBrowsingSeason}
          onSelectEpisode={onSelectEpisode}
          onOpenReleases={onOpenReleases}
        />
      ) : (
        <SyncplayPanel
          currentUser={currentUser}
          currentFileName={syncFileName}
          connected={sync.connected}
          connecting={sync.connecting}
          connectionError={sync.connectionError}
          roomName={sync.roomName}
          isReady={sync.isReady}
          peers={sync.peers}
          messages={sync.messages}
          parties={parties}
          onStart={onStartParty}
          onJoinParty={onJoinParty}
          onLeave={sync.leave}
          onToggleReady={sync.toggleReady}
          onSendMessage={sync.sendMessage}
        />
      )}
    </aside>
  );
}
