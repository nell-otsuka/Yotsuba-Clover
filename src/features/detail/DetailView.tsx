import { useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { MarkChoice } from '../../api/libraryApi';
import { DownloadCard } from '../../components/downloads/DownloadCard';
import type { DownloadActions } from '../../components/downloads/downloadActions';
import type { ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { Description } from '../../components/ui/Description';
import { MediaImage } from '../../components/ui/MediaImage';
import type { AutoDownloads } from '../../hooks/useAutoDownloads';
import { usePatience } from '../../hooks/usePatience';
import { useReleaseOrder } from '../../hooks/useReleaseOrder';
import type { NotifyFn } from '../../hooks/useToasts';
import { useTrailers } from '../../hooks/useTrailers';
import type { MediaItem } from '../../types';
import { computeDetailMarks } from '../../utils/seasons';
import { findWaiting, isSeen } from '../../utils/watchAction';
import type { DetailActionBarHandlers } from './DetailActionBar';
import { DetailActionBar } from './DetailActionBar';
import { DetailEpisodesArea } from './DetailEpisodesArea';
import { DetailFacts } from './DetailFacts';
import { DetailFooter } from './DetailFooter';
import type { DetailSeasonContext } from './detailHelpers';
import {
  computeHasPlayableMedia,
  filterDetailTrailers,
  hasSeenItemOrSeason,
  resolveDetailSeasonContext,
  resolveEpisodeWatchTarget,
} from './detailHelpers';
import { DetailHeroInfo } from './DetailHeroInfo';
import { TrailerRow } from './TrailerRow';
import { useDetailAniList } from './useDetailAniList';

export interface DetailViewCapabilities {
  isAdmin: boolean;
  canViewAdmin: boolean;
  hasExternalPlayers: boolean;
  aniListConnected: boolean;
}

export interface DetailViewNavigation {
  onBack: () => void;
  onOpenItem: (item: MediaItem) => void;
  onOpenSeason: (item: MediaItem, season: number | 'all') => void;
  onWatchItem: (item: MediaItem) => void;
  onWatchEpisode: (
    item: MediaItem,
    epNumber: number | undefined,
    seasonNumber: number,
    inMpv?: boolean
  ) => void;
  onPlayMpv: (item: MediaItem) => void;
}

export interface DetailViewActions {
  /** Asks before it starts. */
  onRewatch: (item: MediaItem, season?: number, inMpv?: boolean) => void;
  onStopRewatch: (item: MediaItem) => Promise<unknown>;
  onDeleteSeason: (item: MediaItem, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, season?: number, episode?: number) => void;
  onOpenArtwork?: (item: MediaItem) => void;
  onEditCollections?: (item: MediaItem) => void;
  onChangeLink?: (item: MediaItem) => void;
  automatic?: AutoDownloads;
  onDeleteTitle: (item: MediaItem) => void;
  /** For one season on its own page. */
  onFetchSubtitles: (item: MediaItem, season?: number) => void;
  onMark: (item: MediaItem, choice: MarkChoice) => void;
  onToggleInCatalog: (item: MediaItem) => void;
  /** After another AniList entry was chosen, which can change what counts as seen. */
  onAniListChanged: () => void;
  onNotify: NotifyFn;
}

export interface DetailViewProps {
  item: MediaItem;
  /** Shows the page of one season, or every episode in the order they came out. */
  season?: number | 'all';
  allItems: MediaItem[];
  /** Missing for people who can only look. */
  downloadActions?: DownloadActions;
  capabilities: DetailViewCapabilities;
  navigation: DetailViewNavigation;
  actions: DetailViewActions;
}

interface ActionHandlerInput {
  item: MediaItem;
  context: DetailSeasonContext;
  navigation: DetailViewNavigation;
  actions: DetailViewActions;
  setInReleaseOrder: (inReleaseOrder: boolean) => void;
  reloadAniList: () => void;
  setStopRequest: (request: ConfirmRequest) => void;
}

function createActionHandlers(input: ActionHandlerInput): DetailActionBarHandlers {
  const { item, context, navigation, actions, setInReleaseOrder, reloadAniList } = input;
  const hasSeen = hasSeenItemOrSeason(item, context.seasonGroups, context.pageSeason);
  const marks = computeDetailMarks(item, context.seasonGroup, context.isMovie);
  const markAll = (watched: boolean) => actions.onMark(item, { watched, season: context.ownSeason });
  const watch = (inMpv: boolean) => {
    if (context.pageSeason === undefined) {
      return inMpv ? navigation.onPlayMpv(item) : navigation.onWatchItem(item);
    }
    if (isSeen(context.shown)) return actions.onRewatch(item, context.ownSeason, inMpv);
    setInReleaseOrder(false);
    const { epNumber, startSeason } = resolveEpisodeWatchTarget(
      context.shown,
      context.seasonGroup,
      context.pageSeason
    );
    navigation.onWatchEpisode(item, epNumber, startSeason, inMpv);
  };
  /** The release for what is missing next, or for the season that is shown. */
  const openReleases = () => {
    const waiting = findWaiting(context.shown);
    actions.onOpenReleases(item, waiting?.season ?? context.ownSeason, waiting?.episode);
  };
  const stopRewatch = async () => {
    await actions.onStopRewatch(item);
    reloadAniList();
  };

  return {
    onRewatch: hasSeen ? () => actions.onRewatch(item, context.ownSeason) : undefined,
    onStopRewatch: () =>
      input.setStopRequest({
        title: 'Stop Rewatch?',
        message: 'Everything is marked as it was before you started again.',
        confirmLabel: 'Stop Rewatch',
        onConfirm: () => void stopRewatch(),
      }),
    onWatch: () => watch(false),
    onPlayMpv: () => watch(true),
    onOpenReleases: openReleases,
    onOpenArtwork: actions.onOpenArtwork,
    onEditCollections: actions.onEditCollections,
    onChangeLink: actions.onChangeLink,
    automatic: actions.automatic,
    onDeleteTitle: actions.onDeleteTitle,
    onFetchSubtitles: () => actions.onFetchSubtitles(item, context.ownSeason),
    onToggleInCatalog: actions.onToggleInCatalog,
    onMarkWatched: marks.canMark ? () => markAll(true) : undefined,
    onMarkNotWatched: marks.canUnmark ? () => markAll(false) : undefined,
    onDeleteSeason: (deleted) => actions.onDeleteSeason(item, deleted),
  };
}

export function DetailView({
  item,
  season,
  allItems,
  downloadActions,
  capabilities,
  navigation,
  actions,
}: DetailViewProps) {
  const context = useMemo(() => resolveDetailSeasonContext(item, season), [item, season]);
  const [, setInReleaseOrder] = useReleaseOrder(item);
  const isPatient = usePatience(item.id);
  const allTrailers = useTrailers(context.isMovie ? 'movie' : 'tv', item.tmdbId);
  const trailers = filterDetailTrailers(item, allTrailers, context.pageSeason);
  const [stopRequest, setStopRequest] = useState<ConfirmRequest | null>(null);
  const aniListState = useDetailAniList({
    item,
    context,
    aniListConnected: capabilities.aniListConnected,
    onNotify: actions.onNotify,
  });
  const barHandlers = createActionHandlers({
    item,
    context,
    navigation,
    actions,
    setInReleaseOrder,
    reloadAniList: aniListState.aniList.reload,
    setStopRequest,
  });
  const { shown, seasonGroup, seasonGroups, downloads, isLoading } = context;

  return (
    <div className="flex flex-col gap-8 pb-16 max-md:gap-5">
      <div>
        <button
          type="button"
          onClick={navigation.onBack}
          className="glass-pill inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-zinc-200 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back
        </button>
      </div>

      <section className="grid grid-cols-[116px_minmax(0,1fr)] gap-x-4 gap-y-5 sm:grid-cols-[150px_minmax(0,1fr)] md:gap-7 md:grid-cols-[190px_minmax(0,1fr)] lg:grid-cols-[230px_minmax(0,1fr)]">
        <div className="self-start overflow-hidden rounded-xl border border-white/12 bg-zinc-900 shadow-poster md:rounded-2xl">
          <MediaImage src={shown.poster} className="aspect-[2/3] w-full" />
        </div>

        <div className="contents md:flex md:flex-col md:gap-5">
          <DetailHeroInfo
            item={item}
            shown={shown}
            seasonGroup={seasonGroup}
            isDivided={context.isDivided}
            showsAll={context.showsAll}
            showsAniList={aniListState.showsAniList}
            hasAniList={aniListState.hasAniList}
            aniListLabel={aniListState.aniListLabel}
            aniListMatchState={aniListState.aniList.match?.state}
            onOpenAniList={() => aniListState.setAniListOpen({ season: context.activeSeason })}
          />

          {shown.overview.trim() && (
            <Description text={shown.overview.trim()} className="col-span-2 md:-mt-1" />
          )}

          <DetailActionBar
            item={shown}
            state={{
              isLoading: isLoading && isPatient,
              isSeason: Boolean(seasonGroup),
              hasPlayableMedia: computeHasPlayableMedia(item, context),
              isAdmin: capabilities.isAdmin,
              hasExternalPlayers: capabilities.hasExternalPlayers,
              deletableSeasons: context.deletableSeasons,
            }}
            handlers={barHandlers}
          />

          <div className="col-span-2">
            <DetailFacts
              item={shown}
              seasonGroups={seasonGroup ? [seasonGroup] : seasonGroups}
              canViewAdmin={capabilities.canViewAdmin}
              isRewatch={
                Boolean(shown.rewatch) && aniListState.aniList.match?.entry?.status !== 'REPEATING'
              }
            />
          </div>

          {downloads.length > 0 && (
            <section
              aria-label="Downloads"
              className="relative z-10 col-span-2 flex flex-col gap-3"
            >
              {downloads.map((download) => (
                <DownloadCard key={download.id} download={download} actions={downloadActions} />
              ))}
            </section>
          )}
        </div>

        <DetailEpisodesArea
          item={item}
          context={context}
          isAdmin={capabilities.isAdmin}
          onOpenSeason={navigation.onOpenSeason}
          onWatchEpisode={navigation.onWatchEpisode}
          onSetReleaseOrder={setInReleaseOrder}
          onMark={actions.onMark}
          onOpenReleases={actions.onOpenReleases}
        />
      </section>

      {/* The page fills from the top down, so what is on screen never moves */}
      {!isLoading && (
        <TrailerRow
          key={`trailers-${item.id}`}
          trailers={trailers}
          hasSeasons={context.hasManySeasons}
        />
      )}

      <DetailFooter
        item={item}
        allItems={allItems}
        isReady={!isLoading && Boolean(trailers)}
        aniListState={aniListState}
        onAniListChanged={actions.onAniListChanged}
        onOpenItem={navigation.onOpenItem}
        onWatchItem={navigation.onWatchItem}
        onDownload={capabilities.isAdmin ? actions.onOpenReleases : undefined}
        onToggleInCatalog={capabilities.isAdmin ? actions.onToggleInCatalog : undefined}
        onNotify={actions.onNotify}
        stopRequest={stopRequest}
        onCloseStop={() => setStopRequest(null)}
      />
    </div>
  );
}
