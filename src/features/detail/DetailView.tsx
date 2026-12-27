import { useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { AniListMatchQuery } from '../../api/anilistApi';
import { AniListMatchDialog } from '../../components/anilist/AniListMatchDialog';
import { DownloadCard } from '../../components/downloads/DownloadCard';
import type { DownloadActions } from '../../components/downloads/downloadActions';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { MoreLikeThis } from '../../components/media/MoreLikeThis';
import { Description } from '../../components/ui/Description';
import { CardRowSkeleton } from '../../components/ui/CardRowSkeleton';
import { MediaMetaBar } from '../../components/ui/MediaMetaBar';
import { GenreTags } from '../../components/media/GenreTags';
import { MediaImage } from '../../components/ui/MediaImage';
import { useReleaseOrder } from '../../hooks/useReleaseOrder';
import { usePatience } from '../../hooks/usePatience';
import { useTrailers } from '../../hooks/useTrailers';
import { useAniListSync } from '../../hooks/useAniListSync';
import type { NotifyFn } from '../../hooks/useToasts';
import type { MarkChoice } from '../../api/libraryApi';
import type { MediaItem } from '../../types';
import { aniListShortLabel, buildAniListQuery } from '../../utils/anilist';
import { isOpen } from '../../utils/downloads';
import { formatSeason, isMovieFormat, shownSeason } from '../../utils/format';
import { toSeasonItem } from '../../utils/seasonItem';
import {
  groupEpisodesBySeason,
  groupForDisplay,
  listDeletableSeasons,
  hasSeasonPages,
  listSeen,
  pickDefaultSeason,
} from '../../utils/seasons';
import { findWaiting, isSeen } from '../../utils/watchAction';
import { CastStrip } from './CastStrip';
import { DetailActionBar } from './DetailActionBar';
import { DetailFacts } from './DetailFacts';
import { SeasonEpisodesPanel } from './SeasonEpisodesPanel';
import { SeasonRow } from './SeasonRow';
import { TrailerRow } from './TrailerRow';

const NO_ANILIST_QUERY: AniListMatchQuery = {
  key: '',
  title: '',
  isMovie: false,
  season: 1,
  episode: 1,
};

interface DetailViewProps {
  item: MediaItem;
  /** Shows the page of one season, or every episode in the order they came out. */
  season?: number | 'all';
  onOpenSeason: (item: MediaItem, season: number | 'all') => void;
  allItems: MediaItem[];
  isAdmin: boolean;
  canViewAdmin: boolean;
  /** Missing for people who can only look. */
  downloadActions?: DownloadActions;
  hasExternalPlayers: boolean;
  aniListConnected: boolean;
  /** After another AniList entry was chosen, which can change what counts as seen. */
  onAniListChanged: () => void;
  onNotify: NotifyFn;
  onBack: () => void;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
  onWatchEpisode: (
    item: MediaItem,
    epNumber: number | undefined,
    seasonNumber: number,
    inMpv?: boolean
  ) => void;
  /** Asks before it starts. */
  onRewatch: (item: MediaItem, season?: number, inMpv?: boolean) => void;
  onStopRewatch: (item: MediaItem) => Promise<unknown>;
  onPlayMpv: (item: MediaItem) => void;
  onDeleteSeason: (item: MediaItem, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, season?: number, episode?: number) => void;
  onOpenArtwork?: (item: MediaItem) => void;
  onEditCollections?: (item: MediaItem) => void;
  onDeleteTitle: (item: MediaItem) => void;
  /** For one season on its own page. */
  onFetchSubtitles: (item: MediaItem, season?: number) => void;
  onMark: (item: MediaItem, choice: MarkChoice) => void;
  onToggleInCatalog: (item: MediaItem) => void;
}

export function DetailView({
  item,
  season,
  onOpenSeason,
  allItems,
  isAdmin,
  canViewAdmin,
  downloadActions,
  hasExternalPlayers,
  aniListConnected,
  onAniListChanged,
  onNotify,
  onBack,
  onOpenItem,
  onWatchItem,
  onWatchEpisode,
  onRewatch,
  onStopRewatch,
  onPlayMpv,
  onDeleteSeason,
  onOpenReleases,
  onOpenArtwork,
  onEditCollections,
  onDeleteTitle,
  onFetchSubtitles,
  onMark,
  onToggleInCatalog,
}: DetailViewProps) {
  /** The seasons files and AniList go by. */
  const realGroups = useMemo(() => groupEpisodesBySeason(item.episodes), [item.episodes]);
  const seasonGroups = useMemo(() => groupForDisplay(item), [item]);
  const [, setInReleaseOrder] = useReleaseOrder(item);
  const isDivided = hasSeasonPages(seasonGroups);
  // An address from before the seasons were joined opens their list
  const openedSeason = typeof season === 'number' ? shownSeason(item, season) : undefined;
  const seasonGroup = isDivided ? seasonGroups.find((g) => g.seasonNum === openedSeason) : undefined;
  const pageSeason = seasonGroup?.seasonNum;
  /** The season to change or to play. Missing for all, also when they are one run. */
  const ownSeason = item.joined && pageSeason ? undefined : pageSeason;
  /** What the page is about: the whole title, or one season in its form. */
  const shown = useMemo(
    () => (seasonGroup ? toSeasonItem(item, seasonGroup) : item),
    [item, seasonGroup]
  );
  const showsAll = isDivided && season === 'all';
  const regularSeasons = seasonGroups.filter((g) => g.seasonNum > 0);
  /** Set when the whole title is one season, with or without specials. */
  const onlySeason = regularSeasons.length === 1 ? regularSeasons[0].seasonNum : undefined;
  const activeSeason =
    pageSeason ?? onlySeason ?? item.resumeSeason ?? pickDefaultSeason(seasonGroups) ?? 1;
  const downloads = shown.downloads?.filter(isOpen) ?? [];

  const [aniListOpen, setAniListOpen] = useState<{ season: number } | null>(null);
  const isMovie = isMovieFormat(item.format);
  const isLoading = !item.isDetailLoaded && !item.episodes;
  const isPatient = usePatience(item.id);
  const hasManySeasons = (item.seasonsCount ?? 1) > 1;
  const hasCards = hasManySeasons || item.hasSpecials;
  const allTrailers = useTrailers(isMovie ? 'movie' : 'tv', item.tmdbId);
  const trailers = item.joined
    ? allTrailers?.map((t) => ({ ...t, season: undefined }))
    : pageSeason === undefined
      ? allTrailers
      : allTrailers?.filter((t) => t.season === pageSeason);
  const isAnnounced = item.episodes?.length === 0;
  const hasAniList =
    aniListConnected &&
    item.category === 'anime' &&
    (isMovie ||
      isAnnounced ||
      // Every season has its own entry, so the page of several seasons has none
      ((!isDivided || (pageSeason ?? onlySeason) !== undefined) &&
        seasonGroups.some((g) => g.seasonNum === activeSeason && g.seasonNum)));
  const buildQuery = (season: number) =>
    buildAniListQuery(
      item,
      realGroups,
      season,
      (season === (item.resumeSeason ?? 1) && item.resumeEpisode) ||
        seasonGroups.find((g) => g.seasonNum === season)?.episodes[0]?.number ||
        1
    );
  const aniListQuery = hasAniList ? buildQuery(activeSeason) : null;
  const aniList = useAniListSync({
    enabled: hasAniList,
    query: aniListQuery ?? NO_ANILIST_QUERY,
    autoSync: false,
    watchedPct: 0,
    fromCopy: true,
    onNotify,
  });
  /** Its line is there from the start, so nothing below it moves. */
  const showsAniList =
    hasAniList ||
    (isLoading && aniListConnected && item.category === 'anime' && !hasManySeasons);
  const aniListLabel =
    aniListQuery && aniList.match && aniListShortLabel(aniList.match, aniListQuery.isMovie);

  const [stopRequest, setStopRequest] = useState<ConfirmRequest | null>(null);
  const seenSeasons = listSeen(seasonGroups).seasons;
  const hasSeen =
    pageSeason === undefined
      ? item.watched || seenSeasons.length > 0
      : seenSeasons.includes(pageSeason);

  const shownEpisodes = seasonGroup
    ? seasonGroup.episodes
    : (item.episodes ?? []).filter((e) => (e.season ?? 1) > 0);
  const marks = isMovie
    ? { canMark: !item.watched, canUnmark: Boolean(item.watched || item.resumeMinutes) }
    : {
        canMark: shownEpisodes.some((e) => e.downloaded && !e.watched),
        canUnmark: shownEpisodes.some((e) => e.downloaded && (e.watched || e.progressPct)),
      };
  const markAll = (watched: boolean) => onMark(item, { watched, season: ownSeason });

  const deletableSeasons = listDeletableSeasons(realGroups, item.downloads).filter(
    (g) => !isDivided || shownSeason(item, g.seasonNum) === pageSeason
  );

  const watch = (inMpv: boolean) => {
    if (pageSeason === undefined) return inMpv ? onPlayMpv(item) : onWatchItem(item);
    if (isSeen(shown)) return onRewatch(item, ownSeason, inMpv);
    setInReleaseOrder(false);
    const first = seasonGroup?.episodes.find((e) => e.downloaded);
    const startSeason = shown.resumeSeason ?? first?.season ?? pageSeason;
    onWatchEpisode(item, shown.resumeEpisode ?? first?.number, startSeason, inMpv);
  };

  /** The release for what is missing next, or for the season that is shown. */
  const openReleases = () => {
    const waiting = findWaiting(shown);
    onOpenReleases(item, waiting?.season ?? ownSeason, waiting?.episode);
  };

  const stopRewatch = async () => {
    await onStopRewatch(item);
    aniList.reload();
  };

  return (
    <div className="flex flex-col gap-8 pb-16 max-md:gap-5">
      <div>
        <button
          onClick={onBack}
          className="glass-pill inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-zinc-200 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back
        </button>
      </div>

      <section className="grid grid-cols-[116px_minmax(0,1fr)] gap-x-4 gap-y-5 sm:grid-cols-[150px_minmax(0,1fr)] md:gap-7 md:grid-cols-[190px_minmax(0,1fr)] lg:grid-cols-[230px_minmax(0,1fr)]">
        <div className="self-start overflow-hidden rounded-xl border border-white/12 bg-zinc-900 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.95)] md:rounded-2xl">
          <MediaImage src={shown.poster} className="aspect-[2/3] w-full" />
        </div>

        <div className="contents md:flex md:flex-col md:gap-5">
          <div className="self-center md:self-auto">
            <MediaMetaBar item={shown} />

            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
              {item.title}
            </h1>
            {(seasonGroup || (isDivided && showsAll)) && (
              <p className="mt-1 font-display text-lg font-bold tracking-tight text-zinc-300 sm:text-2xl">
                {seasonGroup ? formatSeason(seasonGroup.seasonNum) : 'All Episodes'}
              </p>
            )}

            <GenreTags genres={item.genres} className="mt-3" />

            {showsAniList && (
              <button
                type="button"
                disabled={!hasAniList}
                onClick={() => setAniListOpen({ season: activeSeason })}
                className={`relative mt-3 block whitespace-nowrap text-xs font-medium transition-colors after:absolute after:-inset-x-2 after:-inset-y-2.5 hover:text-white hover:underline underline-offset-4 pointer-coarse:underline ${
                  aniList.match?.state === 'unsure' ? 'text-amber-200' : 'text-zinc-100'
                }`}
              >
                {/* The place is kept until AniList answered */}
                {['AniList', aniListLabel].filter(Boolean).join(': ')}
              </button>
            )}
          </div>

          {shown.overview.trim() && (
            <Description text={shown.overview.trim()} className="col-span-2 md:-mt-1" />
          )}

          <DetailActionBar
            item={shown}
            isLoading={isLoading && isPatient}
            isSeason={Boolean(seasonGroup)}
            hasPlayableMedia={
              isMovie ||
              // The list knows what is installed before the episodes are here
              (seasonGroups.length > 0
                ? (seasonGroup ? [seasonGroup] : seasonGroups).some((g) => g.downloadedCount > 0)
                : Boolean(item.installedEpisodes))
            }
            isAdmin={isAdmin}
            hasExternalPlayers={hasExternalPlayers}
            onRewatch={hasSeen ? () => onRewatch(item, ownSeason) : undefined}
            onStopRewatch={() =>
              setStopRequest({
                title: 'Stop Rewatch?',
                message: 'Everything is marked as it was before you started again.',
                confirmLabel: 'Stop Rewatch',
                onConfirm: () => void stopRewatch(),
              })
            }
            onWatch={() => watch(false)}
            onPlayMpv={() => watch(true)}
            onOpenReleases={openReleases}
            onOpenArtwork={onOpenArtwork}
            onEditCollections={onEditCollections}
            onDeleteTitle={onDeleteTitle}
            onFetchSubtitles={() => onFetchSubtitles(item, ownSeason)}
            onToggleInCatalog={onToggleInCatalog}
            onMarkWatched={marks.canMark ? () => markAll(true) : undefined}
            onMarkNotWatched={marks.canUnmark ? () => markAll(false) : undefined}
            deletableSeasons={deletableSeasons}
            onDeleteSeason={(deleted) => onDeleteSeason(item, deleted)}
          />

          <div className="col-span-2">
            <DetailFacts
              item={shown}
              seasonGroups={seasonGroup ? [seasonGroup] : seasonGroups}
              canViewAdmin={canViewAdmin}
              isRewatch={Boolean(shown.rewatch) && aniList.match?.entry?.status !== 'REPEATING'}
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

        <div className="col-span-full min-w-0 empty:hidden">
          {isLoading && !isMovie ? (
            <CardRowSkeleton
              title={hasCards ? 'Seasons' : 'Episodes'}
              kind={hasCards ? 'poster' : 'video'}
            />
          ) : isDivided && !seasonGroup && !showsAll ? (
            <SeasonRow
              item={item}
              seasonGroups={seasonGroups}
              onOpenSeason={(opened) => onOpenSeason(item, opened)}
            />
          ) : (
            <SeasonEpisodesPanel
              key={item.id}
              item={item}
              seasonGroups={seasonGroups}
              activeSeason={activeSeason}
              showsAll={showsAll}
              isAdmin={isAdmin}
              onWatchEpisode={(it, episode, episodeSeason) => {
                // The player goes on in the order of the page it was opened from
                if (isDivided) setInReleaseOrder(showsAll);
                onWatchEpisode(it, episode, episodeSeason);
              }}
              onMark={(choice) => onMark(item, choice)}
              onOpenReleases={onOpenReleases}
            />
          )}
        </div>
      </section>

      {/* The page fills from the top down, so what is on screen never moves */}
      {!isLoading && (
        <TrailerRow key={`trailers-${item.id}`} trailers={trailers} hasSeasons={hasManySeasons} />
      )}

      <AniListMatchDialog
        query={
          aniListOpen && hasAniList ? buildQuery(aniListOpen.season) : null
        }
        editing={{
          itemId: item.id,
          isWhole: Boolean(item.joined),
          isUnsure: aniList.match?.state === 'unsure' || aniList.match?.state === 'none',
          onEntryShown: aniList.showEntry,
          onEntrySaved: onAniListChanged,
        }}
        onClose={() => setAniListOpen(null)}
        onMatched={() => {
          aniList.reload();
          onAniListChanged();
        }}
        onNotify={onNotify}
      />

      <ConfirmDialog request={stopRequest} onClose={() => setStopRequest(null)} />

      <div className={isLoading || !trailers ? 'hidden' : 'contents'}>
        <CastStrip cast={item.cast} />
        <MoreLikeThis
          item={item}
          allItems={allItems}
          onOpenItem={onOpenItem}
          onWatchItem={onWatchItem}
          onDownload={isAdmin ? onOpenReleases : undefined}
          onToggleInCatalog={isAdmin ? onToggleInCatalog : undefined}
        />
      </div>
    </div>
  );
}
