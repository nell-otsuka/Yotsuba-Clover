import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { AniListMatchQuery } from '../../api/anilistApi';
import { AniListMatchDialog } from '../../components/anilist/AniListMatchDialog';
import { DownloadCard } from '../../components/downloads/DownloadCard';
import { DownloadActions } from '../../components/downloads/downloadActions';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { MoreLikeThis } from '../../components/media/MoreLikeThis';
import { MediaMetaBar } from '../../components/ui/MediaMetaBar';
import { MediaImage } from '../../components/ui/MediaImage';
import { useAniListSync } from '../../hooks/useAniListSync';
import { NotifyFn } from '../../hooks/useToasts';
import { MediaItem } from '../../types';
import { aniListShortLabel, buildAniListQuery } from '../../utils/anilist';
import { isOpen } from '../../utils/downloads';
import { isMovieFormat } from '../../utils/format';
import { groupEpisodesBySeason, listSeen, pickDefaultSeason } from '../../utils/seasons';
import { CastStrip } from './CastStrip';
import { DetailActionBar } from './DetailActionBar';
import { DetailFacts } from './DetailFacts';
import { RewatchDialog } from './RewatchDialog';
import { SeasonEpisodesPanel } from './SeasonEpisodesPanel';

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
  /** Whether AniList is told what is watched here. */
  aniListSyncs: boolean;
  /** After another AniList entry was chosen, which can change what counts as seen. */
  onAniListChanged: () => void;
  onNotify: NotifyFn;
  onBack: () => void;
  onOpenItem: (item: MediaItem) => void;
  onWatchNow: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  /** Starts a rewatch and answers with the title in it, or stops it without seasons. */
  onChangeRewatch: (item: MediaItem, seasons: number[] | null) => Promise<MediaItem | null>;
  onPlayMpv: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onDeleteSeason: (item: MediaItem, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, season?: number) => void;
  onOpenArtwork?: (item: MediaItem) => void;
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
  aniListSyncs,
  onAniListChanged,
  onNotify,
  onBack,
  onOpenItem,
  onWatchNow,
  onChangeRewatch,
  onPlayMpv,
  onDeleteSeason,
  onOpenReleases,
  onOpenArtwork,
  onDeleteTitle,
  onFetchSubtitles,
  onToggleInCatalog,
}: DetailViewProps) {
  const seasonGroups = useMemo(() => groupEpisodesBySeason(item.episodes), [item.episodes]);
  const [chosenSeason, setChosenSeason] = useState<number | null>(null);
  const activeSeason = chosenSeason ?? item.resumeSeason ?? pickDefaultSeason(seasonGroups) ?? 1;
  const downloads = item.downloads?.filter(isOpen) ?? [];

  const [aniListOpen, setAniListOpen] = useState(false);
  const isMovie = isMovieFormat(item.format);
  const activeGroup = seasonGroups.find((g) => g.seasonNum === activeSeason);
  const hasAniList =
    aniListConnected && item.category === 'anime' && (isMovie || Boolean(activeGroup?.seasonNum));
  const aniListQuery = hasAniList
    ? buildAniListQuery(
        item,
        seasonGroups,
        activeSeason,
        (activeSeason === (item.resumeSeason ?? 1) && item.resumeEpisode) ||
          activeGroup?.episodes[0]?.number ||
          1
      )
    : null;
  const aniList = useAniListSync({
    enabled: hasAniList,
    query: aniListQuery ?? NO_ANILIST_QUERY,
    autoSync: false,
    watchedPct: 0,
    fromCopy: true,
    onNotify,
  });
  const aniListLabel = aniList.match && aniListShortLabel(aniList.match);

  const [rewatchOpen, setRewatchOpen] = useState(false);
  const [stopRequest, setStopRequest] = useState<ConfirmRequest | null>(null);
  const seen = listSeen(seasonGroups);
  const isSeen =
    !item.rewatch &&
    (isMovie
      ? Boolean(item.watched) && !item.resumeMinutes
      : seen.isAll && item.resumeEpisode === undefined);
  const rewatchSeasons = isMovie ? (item.watched ? [1] : []) : seen.seasons;

  const startRewatch = async (seasons: number[]) => {
    const started = await onChangeRewatch(item, seasons);
    if (started) onWatchNow(started, started.resumeEpisode, started.resumeSeason);
  };
  const stopRewatch = async () => {
    await onChangeRewatch(item, null);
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

            {item.genres.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1 sm:gap-1.5">
                {item.genres.map((g) => (
                  <span
                    key={g}
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] sm:px-2.5 font-medium text-zinc-300"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}
          </div>

          {item.overview.trim() && (
            <p className="col-span-2 max-w-3xl text-sm leading-relaxed text-zinc-300 md:-mt-1">
              {item.overview}
            </p>
          )}

          <DetailActionBar
            item={item}
            isMultiSeason={seasonGroups.length > 1}
            hasPlayableMedia={
              item.libraryStatus === 'ready' &&
              (isMovieFormat(item.format) || seasonGroups.some((g) => g.downloadedCount > 0))
            }
            isAdmin={isAdmin}
            hasExternalPlayers={hasExternalPlayers}
            isSeen={isSeen}
            onRewatch={rewatchSeasons.length > 0 ? () => setRewatchOpen(true) : undefined}
            onStopRewatch={() =>
              setStopRequest({
                title: 'Stop Rewatch?',
                message: 'Everything is marked as it was before you started again.',
                confirmLabel: 'Stop Rewatch',
                cancelLabel: 'Cancel',
                onConfirm: () => void stopRewatch(),
              })
            }
            onWatchNow={onWatchNow}
            onPlayMpv={onPlayMpv}
            // A season picked in the episode panel is the one to download
            onOpenReleases={(it) => onOpenReleases(it, chosenSeason ?? undefined)}
            onOpenArtwork={onOpenArtwork}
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
                    onClick={() => setAniListOpen(true)}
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
            isAdmin={isAdmin}
            onSelectSeason={setChosenSeason}
            onWatchEpisode={onWatchNow}
            onDeleteSeason={onDeleteSeason}
          />
        </div>
      </section>

      <CastStrip cast={item.cast} />

      <AniListMatchDialog
        query={aniListOpen ? aniListQuery : null}
        onClose={() => {
          setAniListOpen(false);
          aniList.reload();
        }}
        onChanged={onAniListChanged}
        onNotify={onNotify}
      />

      <RewatchDialog
        open={rewatchOpen}
        seasons={rewatchSeasons}
        isSynced={
          aniListSyncs && item.category === 'anime' && aniList.match?.entry?.status === 'COMPLETED'
        }
        onJustPlay={isSeen ? () => onWatchNow(item) : undefined}
        onStart={(seasons) => void startRewatch(seasons)}
        onClose={() => setRewatchOpen(false)}
      />
      <ConfirmDialog request={stopRequest} onClose={() => setStopRequest(null)} />

      <MoreLikeThis
        item={item}
        allItems={allItems}
        onOpenItem={onOpenItem}
        onWatchItem={onWatchNow}
        onDownload={isAdmin ? onOpenReleases : undefined}
      />
    </div>
  );
}
