import type { ReactNode, RefObject } from 'react';
import { Users } from 'lucide-react';
import type { SyncplayController } from '../../hooks/useSyncplay';
import type { WatchRailTab } from '../../hooks/useWatchSyncplay';
import type { MediaItem, SavedRoom, UserAccount } from '../../types';
import type { SeasonGroup } from '../../utils/seasons';
import { moveBetweenTabs } from '../../utils/listKeys';
import { StackedRoom } from './StackedRoom';
import { SyncplayPanel } from './SyncplayPanel';
import type { SyncplayPanelActions, SyncplayPanelRoom } from './SyncplayPanel';
import { WatchEpisodeSidebar } from './WatchEpisodeSidebar';

export interface WatchSideRailEpisodesState {
  hasEpisodes: boolean;
  /** The episodes are not known yet. */
  isLoading: boolean;
  seasonGroups: SeasonGroup[];
  browsingSeason: number | 'all';
  playingSeason: number;
  playingEpisode: number;
  playingPct?: number;
  onSelectBrowsingSeason: (season: number | 'all') => void;
  onSelectEpisode: (epNum: number, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, seasonNum: number, epNumber: number) => void;
}

export interface WatchSideRailSyncState {
  hasSyncplay: boolean;
  controller: SyncplayController;
  fileName: string;
  unreadDividerMessageId?: number | null;
  onClearUnreadDivider?: () => void;
  onChangeChatColor?: (chatColor: string) => void;
  onSaveRooms?: (rooms: SavedRoom[]) => void;
}

export interface WatchSideRailLayoutState {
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
}

interface WatchSideRailProps {
  item: MediaItem;
  currentUser: UserAccount;
  isAdmin: boolean;
  episodes: WatchSideRailEpisodesState;
  sync: WatchSideRailSyncState;
  layout: WatchSideRailLayoutState;
}

/** Episodes and active Syncplay session, next to the player or show info. */
export function WatchSideRail({
  item,
  currentUser,
  isAdmin,
  episodes: epState,
  sync: syncState,
  layout,
}: WatchSideRailProps) {
  const { controller } = syncState;
  const episodesNode = (
    <WatchEpisodeSidebar
      item={item}
      seasonGroups={epState.seasonGroups}
      browsingSeason={epState.browsingSeason}
      playingSeason={epState.playingSeason}
      playingEpisode={epState.playingEpisode}
      playingPct={epState.playingPct}
      isAdmin={isAdmin}
      onSelectBrowsingSeason={epState.onSelectBrowsingSeason}
      onSelectEpisode={epState.onSelectEpisode}
      onOpenReleases={epState.onOpenReleases}
    />
  );
  const episodesHeading = (
    <div className="px-4 pt-3 text-xs font-semibold text-zinc-200">Episodes</div>
  );
  const {
    roomName,
    serverAddress,
    needsPassword,
    connected,
    connecting,
    isReturning,
    isReady,
    peers,
    messages,
    assignedUsername: myUsername,
    hasUnreadMessages: hasUnread,
    leave: onLeave,
    toggleReady: onToggleReady,
    sendMessage,
  } = controller;
  const roomData: SyncplayPanelRoom = {
    roomName,
    serverAddress,
    needsPassword,
    currentFileName: syncState.fileName,
    connected,
    connecting,
    isReturning,
    isReady,
    peers,
    messages,
    myUsername,
    unreadDividerMessageId: syncState.unreadDividerMessageId ?? null,
    hasUnread,
  };
  const roomActions: SyncplayPanelActions = {
    onLeave,
    onSaveRooms: syncState.onSaveRooms,
    onToggleReady,
    onSendMessage: (text) => {
      syncState.onClearUnreadDivider?.();
      sendMessage(text);
    },
    onChangeChatColor: syncState.onChangeChatColor,
    onCollapse: layout.onCollapseRoom,
  };
  const room = (
    <SyncplayPanel
      currentUser={currentUser}
      room={roomData}
      actions={roomActions}
      collapsed={layout.stacked ? layout.roomCollapsed : undefined}
    />
  );

  if (layout.stacked) {
    return (
      <>
        {syncState.hasSyncplay && (
          <StackedRoom
            boxRef={layout.roomRef}
            touch={layout.touch}
            collapsed={layout.roomCollapsed}
            onCollapse={() => layout.onCollapseRoom(true)}
          >
            {room}
          </StackedRoom>
        )}
        {epState.isLoading && (
          <RailBox className="order-3">
            <EpisodesSkeleton />
          </RailBox>
        )}
        {epState.hasEpisodes && (
          <RailBox className="order-3">
            {episodesHeading}
            {episodesNode}
          </RailBox>
        )}
      </>
    );
  }

  if (epState.isLoading && !syncState.hasSyncplay) {
    return (
      <RailBox>
        <EpisodesSkeleton />
      </RailBox>
    );
  }

  return (
    <RailBox boxRef={layout.roomRef}>
      <RailHeader
        hasEpisodes={epState.hasEpisodes}
        hasSyncplay={syncState.hasSyncplay}
        hasUnread={controller.hasUnreadMessages}
        tab={layout.tab}
        onSelectTab={layout.onSelectTab}
        episodesHeading={episodesHeading}
      />
      {epState.hasEpisodes && (!syncState.hasSyncplay || layout.tab === 'episodes')
        ? episodesNode
        : room}
    </RailBox>
  );
}

function RailHeader({
  hasEpisodes,
  hasSyncplay,
  hasUnread,
  tab,
  onSelectTab,
  episodesHeading,
}: {
  hasEpisodes: boolean;
  hasSyncplay: boolean;
  hasUnread: boolean;
  tab: WatchRailTab;
  onSelectTab: (tab: WatchRailTab) => void;
  episodesHeading: ReactNode;
}) {
  if (hasEpisodes && hasSyncplay) {
    return (
      <div
        role="tablist"
        aria-label="Side panel"
        onKeyDown={moveBetweenTabs}
        className="m-2 flex items-center rounded-xl border border-white/[0.08] bg-white/[0.025] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'episodes'}
          tabIndex={tab === 'episodes' ? 0 : -1}
          onClick={() => onSelectTab('episodes')}
          className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
            tab === 'episodes' ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          Episodes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'syncplay'}
          tabIndex={tab === 'syncplay' ? 0 : -1}
          onClick={() => onSelectTab('syncplay')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
            tab === 'syncplay' ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          Syncplay
          {hasUnread && tab !== 'syncplay' && (
            <span className="bg-accent h-1.5 w-1.5 rounded-full" aria-label="Unread messages" />
          )}
        </button>
      </div>
    );
  }
  if (hasEpisodes) return episodesHeading;
  return (
    <div className="flex items-center gap-1.5 px-4 pt-3 text-xs font-semibold text-zinc-200">
      <Users className="h-3.5 w-3.5 text-zinc-400" />
      Syncplay
    </div>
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
