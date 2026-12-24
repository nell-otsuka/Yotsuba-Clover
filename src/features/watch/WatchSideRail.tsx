import { Users } from 'lucide-react';
import { SyncplayController } from '../../hooks/useSyncplay';
import { MediaItem, UserAccount } from '../../types';
import { SeasonGroup } from '../../utils/seasons';
import { SyncplayPanel } from './SyncplayPanel';
import { WatchEpisodeSidebar } from './WatchEpisodeSidebar';

export type WatchRailTab = 'episodes' | 'syncplay';

interface WatchSideRailProps {
  item: MediaItem;
  currentUser: UserAccount;
  isAdmin: boolean;
  hasEpisodes: boolean;
  hasSyncplay: boolean;
  tab: WatchRailTab;
  onSelectTab: (tab: WatchRailTab) => void;
  seasonGroups: SeasonGroup[];
  browsingSeason: number;
  playingSeason: number;
  playingEpisode: number;
  onSelectBrowsingSeason: (seasonNum: number) => void;
  onSelectEpisode: (epNum: number, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, seasonNum: number) => void;
  sync: SyncplayController;
  syncFileName: string;
  unreadDividerMessageId?: number | null;
  onClearUnreadDivider?: () => void;
  onChangeChatColor?: (chatColor: string) => void;
}

/** Episodes and active Syncplay session, next to the player or show info. */
export function WatchSideRail({
  item,
  currentUser,
  isAdmin,
  hasEpisodes,
  hasSyncplay,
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
  unreadDividerMessageId = null,
  onClearUnreadDivider,
  onChangeChatColor,
}: WatchSideRailProps) {
  const showEpisodes = hasEpisodes && (!hasSyncplay || tab === 'episodes');

  return (
    <aside className="glass-panel relative z-10 flex h-[420px] max-h-[65dvh] flex-col overflow-hidden rounded-2xl lg:h-[540px] lg:max-h-none xl:h-[620px]">
      {hasEpisodes && hasSyncplay ? (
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
            {sync.hasUnreadMessages && tab !== 'syncplay' && (
              <span className="bg-accent h-1.5 w-1.5 rounded-full" aria-label="Unread messages" />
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
          myUsername={sync.assignedUsername}
          currentFileName={syncFileName}
          connected={sync.connected}
          connecting={sync.connecting}
          roomName={sync.roomName}
          serverAddress={sync.serverAddress}
          isReady={sync.isReady}
          peers={sync.peers}
          messages={sync.messages}
          unreadDividerMessageId={unreadDividerMessageId}
          onLeave={sync.leave}
          onToggleReady={sync.toggleReady}
          onSendMessage={(text) => {
            onClearUnreadDivider?.();
            sync.sendMessage(text);
          }}
          onChangeChatColor={onChangeChatColor}
        />
      )}
    </aside>
  );
}
