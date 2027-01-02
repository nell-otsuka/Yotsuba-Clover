import type { CSSProperties } from 'react';
import type { ProgressReport } from '../../api/playbackApi';
import { Z_CLASS } from '../../components/ui/overlayClasses';
import { useStableObject } from '../../hooks/useStableObject';
import type { SyncplayController } from '../../hooks/useSyncplay';
import type { NotifyFn } from '../../hooks/useToasts';
import { useWatchController } from '../../hooks/useWatchController';
import type { MediaItem, SavedRoom, UserAccount, WatchThresholds } from '../../types';
import { formatEpisodeLabel } from '../../utils/format';
import type { WatchProgressUpdate } from '../../utils/watchProgress';
import { TouchWatchInfo } from './TouchWatchInfo';
import { WatchHeader, WatchMoreMenu } from './WatchHeader';
import { WatchLiveContext, WatchPlayerContext } from './WatchPlayerContext';
import { WatchShowInfo } from './WatchShowInfo';
import { WatchSideRail } from './WatchSideRail';
import { WatchViewportArea } from './WatchViewportArea';

export interface WatchInitialProps {
  season?: number;
  episode?: number;
  watchThresholds?: WatchThresholds;
  subtitlesVersion?: number;
  /** What comes after the last episode. */
  sequel?: { title: string; onOpen: () => void };
}

export interface WatchExternalPlayerProps {
  hasExternalPlayers: boolean;
  startInMpv: boolean;
  onRequireMpv: () => boolean;
  onLaunchExternalMpv: (
    item: MediaItem,
    epNumber?: number,
    seasonNumber?: number,
    startSec?: number
  ) => void;
}

export interface WatchViewActions {
  onEpisodeChange?: (seasonNumber: number, episodeNumber: number) => void;
  onBackToDetail: () => void;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
  onSaveProgress: (item: MediaItem, report: ProgressReport) => Promise<void>;
  onOpenReleases: (item: MediaItem, seasonNum?: number, epNumber?: number) => void;
  onManageSubtitles?: (item: MediaItem, episode?: { season: number; episode: number }) => void;
  onUpdateProfile: (patch: Partial<UserAccount>) => void;
  onSaveRooms: (rooms: SavedRoom[]) => void;
  onNotify: NotifyFn;
}

export interface WatchViewProps {
  item: MediaItem;
  currentUser: UserAccount;
  sync: SyncplayController;
  initial?: WatchInitialProps;
  externalPlayer: WatchExternalPlayerProps;
  actions: WatchViewActions;
}

export function WatchView({
  item,
  currentUser,
  sync,
  initial,
  externalPlayer,
  actions,
}: WatchViewProps) {
  const { live, ...c } = useWatchController({
    item,
    currentUser,
    sync,
    season: initial?.season,
    episode: initial?.episode,
    watchThresholds: initial?.watchThresholds,
    subtitlesVersion: initial?.subtitlesVersion,
    sequel: initial?.sequel,
    startInMpv: externalPlayer.startInMpv,
    onEpisodeChange: actions.onEpisodeChange,
    onWatchProgress: actions.onWatchProgress,
    onSaveProgress: actions.onSaveProgress,
    onUpdateProfile: actions.onUpdateProfile,
    onNotify: actions.onNotify,
  });

  const watch = useStableObject({ item, currentUser, sync, externalPlayer, actions, ...c });
  const { controls, epState, stream, syncState } = c;
  const moreMenu = (
    <WatchMoreMenu
      visible={externalPlayer.hasExternalPlayers && !controls.inMpv}
      onOpenMpv={() => {
        if (!externalPlayer.onRequireMpv()) return;
        controls.openMpv();
      }}
    />
  );

  const playingPct =
    stream.chosenInfo && live.currentTime > 0 && stream.durationSec > 0
      ? Math.min(100, (live.currentTime / stream.durationSec) * 100)
      : undefined;

  return (
    <div className="watch-fs-page relative flex flex-col gap-5">
      {!controls.touch && (
        <WatchHeader
          item={item}
          currentEpisode={epState.currentEpisode}
          hasEpisodes={epState.hasEpisodes}
          prevEpObj={epState.prevEpObj}
          nextEpObj={epState.nextEpObj}
          onBackToDetail={actions.onBackToDetail}
          onSelectEpisode={c.selectEpisode}
          moreMenu={moreMenu}
        />
      )}

      {/* The player keeps its place in the page in both modes, so switching never restarts it.
          In theater mode the column dissolves: the player spans the full width and the show info
          sits next to the side pane under it. */}
      <div
        style={{ '--player-height': `${controls.playerHeight}px` } as CSSProperties}
        className={`watch-fs-grid relative ${Z_CLASS.playerGrid} grid grid-cols-1 gap-5 [overflow-anchor:none] ${
          c.hasRightRail
            ? 'lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_340px]'
            : ''
        }`}
      >
        <div
          className={
            c.effectiveTheaterMode
              ? 'watch-fs-col contents'
              : 'watch-fs-col flex flex-col gap-3.5 max-lg:contents'
          }
        >
          <WatchPlayerContext value={watch}>
            <WatchLiveContext value={live}>
              <WatchViewportArea />
            </WatchLiveContext>
          </WatchPlayerContext>

          {/* In one column: the room, the title, then the episodes */}
          <div className={`min-w-0 max-lg:order-2 ${c.effectiveTheaterMode ? 'md:self-start' : ''}`}>
            {controls.touch ? (
              // The episode comes first here, so nothing is shown before it is known
              !epState.waitingForEpisodes && (
                <TouchWatchInfo
                  item={item}
                  episode={epState.currentEpisode}
                  episodeCode={
                    epState.currentEpisode && formatEpisodeLabel(item, epState.currentEpisode)
                  }
                  menu={moreMenu}
                  onOpenDetails={actions.onBackToDetail}
                />
              )
            ) : (
              <WatchShowInfo item={item} onOpenDetails={actions.onBackToDetail} />
            )}
          </div>
        </div>

        {c.hasRightRail && (
          <WatchSideRail
            item={item}
            currentUser={currentUser}
            isAdmin={c.isAdmin}
            episodes={{
              hasEpisodes: epState.hasEpisodes,
              isLoading: epState.waitingForEpisodes,
              seasonGroups: epState.shownGroups,
              browsingSeason: epState.showsAll ? 'all' : epState.browsingSeason,
              playingSeason: epState.playingSeason,
              playingEpisode: epState.epNum,
              playingPct,
              onSelectBrowsingSeason: (season) => {
                epState.setInReleaseOrder(season === 'all');
                if (season !== 'all') epState.setBrowsingSeason(season);
              },
              onSelectEpisode: c.selectEpisode,
              onOpenReleases: actions.onOpenReleases,
            }}
            sync={{
              hasSyncplay: syncState.hasSyncplayRail,
              controller: sync,
              fileName: syncState.syncFileName,
              unreadDividerMessageId: syncState.unreadDividerId,
              onClearUnreadDivider: syncState.clearUnreadDivider,
              onChangeChatColor: (chatColor) => actions.onUpdateProfile({ chatColor }),
              onSaveRooms: actions.onSaveRooms,
            }}
            layout={{
              stacked: controls.oneColumn,
              touch: controls.touch,
              roomCollapsed: syncState.roomCollapsed,
              onCollapseRoom: syncState.setRoomCollapsed,
              roomRef: controls.roomRef,
              tab: syncState.railTab,
              onSelectTab: syncState.setRailTab,
            }}
          />
        )}
      </div>
    </div>
  );
}
