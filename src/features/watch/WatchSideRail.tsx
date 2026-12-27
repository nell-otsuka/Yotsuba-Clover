import { ReactNode, RefObject } from 'react';
import { Users } from 'lucide-react';
import { SyncplayController } from '../../hooks/useSyncplay';
import { MediaItem, SavedRoom, UserAccount } from '../../types';
import { SeasonGroup } from '../../utils/seasons';
import { StackedRoom } from './StackedRoom';
import { SyncplayPanel } from './SyncplayPanel';
import { WatchEpisodeSidebar } from './WatchEpisodeSidebar';

export type WatchRailTab = 'episodes' | 'syncplay';

interface WatchSideRailProps {
  item: MediaItem;
  currentUser: UserAccount;
  isAdmin: boolean;
  hasEpisodes: boolean;
  /** The episodes are not known yet. */
  isLoading: boolean;
  hasSyncplay: boolean;
  /** Under the player: both get their own box, with the title between them. */
  stacked: boolean;
  touch: boolean;
  /** Under the player, the room can shrink to its top row. */
  roomCollapsed: boolean;
  onCollapseRoom: (collapsed: boolean) => void;
  /** The box that holds the room. */
  roomRef: RefObject<HTMLElement | null>;
  tab: WatchRailTab;
  onSelectTab: (tab: WatchRailTab) => void;
  seasonGroups: SeasonGroup[];
  browsingSeason: number | 'all';
  playingSeason: number;
  playingEpisode: number;
  playingPct?: number;
  onSelectBrowsingSeason: (season: number | 'all') => void;
  onSelectEpisode: (epNum: number, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, seasonNum: number, epNumber: number) => void;
  sync: SyncplayController;
  syncFileName: string;
  unreadDividerMessageId?: number | null;
  onClearUnreadDivider?: () => void;
  onChangeChatColor?: (chatColor: string) => void;
  onSaveRooms?: (rooms: SavedRoom[]) => void;
}

/** Episodes and active Syncplay session, next to the player or show info. */
export function WatchSideRail({
  item,
  currentUser,
  isAdmin,
  hasEpisodes,
  isLoading,
  hasSyncplay,
  stacked,
  touch,
  roomCollapsed,
  onCollapseRoom,
  roomRef,
  tab,
  onSelectTab,
  seasonGroups,
  browsingSeason,
  playingSeason,
  playingEpisode,
  playingPct,
  onSelectBrowsingSeason,
  onSelectEpisode,
  onOpenReleases,
  sync,
  syncFileName,
  unreadDividerMessageId = null,
  onClearUnreadDivider,
  onChangeChatColor,
  onSaveRooms,
}: WatchSideRailProps) {
  const episodes = (
    <WatchEpisodeSidebar
      item={item}
      seasonGroups={seasonGroups}
      browsingSeason={browsingSeason}
      playingSeason={playingSeason}
      playingEpisode={playingEpisode}
      playingPct={playingPct}
      isAdmin={isAdmin}
      onSelectBrowsingSeason={onSelectBrowsingSeason}
      onSelectEpisode={onSelectEpisode}
      onOpenReleases={onOpenReleases}
    />
  );
  // Specials are a list of their own
  const episodeCount = item.episodes?.filter((ep) => (ep.season ?? 1) > 0).length;
  const episodesHeading = (
    <div className="px-4 pt-3 text-xs font-semibold text-zinc-200">Episodes ({episodeCount})</div>
  );
  const room = (
    <SyncplayPanel
      currentUser={currentUser}
      myUsername={sync.assignedUsername}
      currentFileName={syncFileName}
      connected={sync.connected}
      connecting={sync.connecting}
      roomName={sync.roomName}
      serverAddress={sync.serverAddress}
      needsPassword={sync.needsPassword}
      isReady={sync.isReady}
      peers={sync.peers}
      messages={sync.messages}
      unreadDividerMessageId={unreadDividerMessageId}
      onLeave={sync.leave}
      onSaveRooms={onSaveRooms}
      onToggleReady={sync.toggleReady}
      onSendMessage={(text) => {
        onClearUnreadDivider?.();
        sync.sendMessage(text);
      }}
      onChangeChatColor={onChangeChatColor}
      collapsed={stacked ? roomCollapsed : undefined}
      onCollapse={onCollapseRoom}
      hasUnread={sync.hasUnreadMessages}
    />
  );

  if (stacked) {
    return (
      <>
        {hasSyncplay && (
          <StackedRoom
            boxRef={roomRef}
            touch={touch}
            collapsed={roomCollapsed}
            onCollapse={() => onCollapseRoom(true)}
          >
            {room}
          </StackedRoom>
        )}
        {isLoading && (
          <RailBox className="order-3">
            <EpisodesSkeleton />
          </RailBox>
        )}
        {hasEpisodes && (
          <RailBox className="order-3">
            {episodesHeading}
            {episodes}
          </RailBox>
        )}
      </>
    );
  }

  if (isLoading && !hasSyncplay) {
    return (
      <RailBox>
        <EpisodesSkeleton />
      </RailBox>
    );
  }

  return (
    <RailBox boxRef={roomRef}>
      {hasEpisodes && hasSyncplay ? (
        <div className="m-2 flex items-center rounded-xl border border-white/[0.08] bg-white/[0.025] p-1">
          <button
            onClick={() => onSelectTab('episodes')}
            className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
              tab === 'episodes' ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Episodes ({episodeCount})
          </button>
          <button
            onClick={() => onSelectTab('syncplay')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
              tab === 'syncplay' ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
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
        episodesHeading
      ) : (
        <div className="flex items-center gap-1.5 px-4 pt-3 text-xs font-semibold text-zinc-200">
          <Users className="h-3.5 w-3.5 text-zinc-400" />
          Syncplay
        </div>
      )}

      {hasEpisodes && (!hasSyncplay || tab === 'episodes') ? episodes : room}
    </RailBox>
  );
}

function EpisodesSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse p-4">
      <div className="h-9 rounded-xl bg-white/[0.04]" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="mt-4 flex items-center gap-3">
          <div className="aspect-video w-28 shrink-0 rounded-xl bg-white/[0.06]" />
          <div className="h-3 flex-1 rounded bg-white/[0.06]" />
        </div>
      ))}
    </div>
  );
}

function RailBox({
  boxRef,
  className = '',
  children,
}: {
  boxRef?: RefObject<HTMLElement | null>;
  className?: string;
  children: ReactNode;
}) {
  return (
    <aside
      ref={boxRef}
      className={`glass-panel relative z-10 flex h-[420px] max-h-[65dvh] scroll-mt-20 flex-col overflow-hidden rounded-2xl lg:h-[540px] lg:max-h-none xl:h-[620px] ${className}`}
    >
      {children}
    </aside>
  );
}
