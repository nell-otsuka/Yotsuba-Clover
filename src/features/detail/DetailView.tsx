import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { AniListMatchQuery } from '../../api/anilistApi';
import { AniListMatchDialog } from '../../components/anilist/AniListMatchDialog';
import { DownloadCard } from '../../components/downloads/DownloadCard';
import { DownloadActions } from '../../components/downloads/downloadActions';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { MoreLikeThis } from '../../components/media/MoreLikeThis';
import { MediaMetaBar } from '../../components/ui/MediaMetaBar';
import { GenreTags } from '../../components/media/GenreTags';
import { MediaImage } from '../../components/ui/MediaImage';
import { useReleaseOrder } from '../../hooks/useReleaseOrder';
import { useAniListSync } from '../../hooks/useAniListSync';
import { NotifyFn } from '../../hooks/useToasts';
import { MediaItem } from '../../types';
import { aniListShortLabel, buildAniListQuery } from '../../utils/anilist';
import { isOpen } from '../../utils/downloads';
import { isMovieFormat } from '../../utils/format';
import { groupEpisodesBySeason, listSeen, pickDefaultSeason } from '../../utils/seasons';
import { findWaiting } from '../../utils/watchAction';
import { CastStrip } from './CastStrip';
import { DetailActionBar } from './DetailActionBar';
import { DetailFacts } from './DetailFacts';
import { SeasonEpisodesPanel } from './SeasonEpisodesPanel';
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
  onWatchEpisode: (item: MediaItem, epNumber: number, seasonNumber: number) => void;
  /** Asks before it starts. */
  onRewatch: (item: MediaItem) => void;
  onStopRewatch: (item: MediaItem) => Promise<unknown>;
  onPlayMpv: (item: MediaItem) => void;
  onDeleteSeason: (item: MediaItem, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, season?: number, episode?: number) => void;
  onOpenArtwork?: (item: MediaItem) => void;
  onEditCollections?: (item: MediaItem) => void;
  onDeleteTitle: (item: MediaItem) => void;
  onFetchSubtitles: (item: MediaItem) => void;
  onToggleInCatalog: (item: MediaItem) => void;
}

export function DetailView({
  item,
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
  onToggleInCatalog,
}: DetailViewProps) {
  const seasonGroups = useMemo(() => groupEpisodesBySeason(item.episodes), [item.episodes]);
  const [chosenSeason, setChosenSeason] = useState<number | null>(null);
  const [inReleaseOrder, setInReleaseOrder] = useReleaseOrder(item);
  const activeSeason = chosenSeason ?? item.resumeSeason ?? pickDefaultSeason(seasonGroups) ?? 1;
  const downloads = item.downloads?.filter(isOpen) ?? [];

  const [aniListOpen, setAniListOpen] = useState<{ season: number; episode?: number } | null>(null);
  const isMovie = isMovieFormat(item.format);
  const isAnnounced = item.episodes?.length === 0;
  const hasAniList =
    aniListConnected &&
    item.category === 'anime' &&
    (isMovie ||
      isAnnounced ||
      seasonGroups.some((g) => g.seasonNum === activeSeason && g.seasonNum));
  const buildQuery = (season: number, episode?: number) =>
    buildAniListQuery(
      item,
      seasonGroups,
      season,
      episode ||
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
  const aniListLabel = aniList.match && aniListShortLabel(aniList.match);

  const [stopRequest, setStopRequest] = useState<ConfirmRequest | null>(null);
  const hasSeen = item.watched || listSeen(seasonGroups).seasons.length > 0;

  const stopRewatch = async () => {
    await onStopRewatch(item);
    aniList.reload();
  };

  useEffect(() => setChosenSeason(null), [item.id]);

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
          <MediaImage src={item.poster} className="aspect-[2/3] w-full" />
        </div>

        <div className="contents md:flex md:flex-col md:gap-5">
          <div className="self-center md:self-auto">
            <MediaMetaBar item={item} />

            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
              {item.title}
            </h1>

            <GenreTags genres={item.genres} className="mt-3" />
          </div>

          {item.overview.trim() && (
            <p className="col-span-2 max-w-3xl text-sm leading-relaxed text-zinc-300 md:-mt-1">
              {item.overview}
            </p>
          )}

          <DetailActionBar
            item={item}
            hasPlayableMedia={
              isMovie ||
              // The list knows what is installed before the episodes are here
              (item.episodes
                ? seasonGroups.some((g) => g.downloadedCount > 0)
                : Boolean(item.installedEpisodes))
            }
            isAdmin={isAdmin}
            hasExternalPlayers={hasExternalPlayers}
            onRewatch={hasSeen ? () => onRewatch(item) : undefined}
            onStopRewatch={() =>
              setStopRequest({
                title: 'Stop Rewatch?',
                message: 'Everything is marked as it was before you started again.',
                confirmLabel: 'Stop Rewatch',
                cancelLabel: 'Cancel',
                onConfirm: () => void stopRewatch(),
              })
            }
            onWatch={onWatchItem}
            onPlayMpv={onPlayMpv}
            // A season picked in the episode panel is the one to download
            onOpenReleases={(it) => {
              const waiting = chosenSeason === null ? findWaiting(it) : undefined;
              onOpenReleases(it, waiting?.season ?? chosenSeason ?? undefined, waiting?.episode);
            }}
            onOpenArtwork={onOpenArtwork}
            onEditCollections={onEditCollections}
            onDeleteTitle={onDeleteTitle}
            onFetchSubtitles={onFetchSubtitles}
            onToggleInCatalog={onToggleInCatalog}
          />

          <div className="col-span-2">
            <DetailFacts
              item={item}
              seasonGroups={seasonGroups}
              canViewAdmin={canViewAdmin}
              isRewatch={Boolean(item.rewatch) && aniList.match?.entry?.status !== 'REPEATING'}
              aniList={
                aniListQuery &&
                aniListLabel && (
                  <button
                    type="button"
                    onClick={() => setAniListOpen({ season: activeSeason })}
                    className={`underline-offset-2 transition-colors hover:text-white hover:underline ${
                      aniList.match?.state === 'unsure' ? 'text-amber-200' : ''
                    }`}
                  >
                    AniList: {aniListLabel}
                  </button>
                )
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

        <div className="col-span-full min-w-0 empty:hidden">
          <SeasonEpisodesPanel
            key={item.id}
            item={item}
            seasonGroups={seasonGroups}
            activeSeason={activeSeason}
            showsAll={inReleaseOrder && seasonGroups.length > 1}
            isAdmin={isAdmin}
            onSelectSeason={(season) => {
              setInReleaseOrder(season === 'all');
              if (season !== 'all') setChosenSeason(season);
            }}
            onWatchEpisode={onWatchEpisode}
            onDeleteSeason={onDeleteSeason}
            onOpenReleases={onOpenReleases}
          />
        </div>
      </section>

      {item.tmdbId ? (
        <TrailerRow
          key={`trailers-${item.id}`}
          mediaType={isMovie ? 'movie' : 'tv'}
          tmdbId={item.tmdbId}
          hasSeasons={(item.seasonsCount ?? 1) > 1}
        />
      ) : null}

      <CastStrip cast={item.cast} />

      <AniListMatchDialog
        query={
          aniListOpen && hasAniList ? buildQuery(aniListOpen.season, aniListOpen.episode) : null
        }
        editing={{
          itemId: item.id,
          seasons: isMovie ? [] : seasonGroups.map((g) => g.seasonNum).filter(Boolean),
          onSeason: (season) => setAniListOpen({ season }),
          onEpisode: (episode) => setAniListOpen((open) => open && { ...open, episode }),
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

      <MoreLikeThis
        item={item}
        allItems={allItems}
        onOpenItem={onOpenItem}
        onWatchItem={onWatchItem}
        onDownload={isAdmin ? onOpenReleases : undefined}
        onToggleInCatalog={isAdmin ? onToggleInCatalog : undefined}
      />
    </div>
  );
}
