import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { DownloadCard } from '../../components/downloads/DownloadCard';
import { DownloadActions } from '../../components/downloads/downloadActions';
import { MediaMetaBar } from '../../components/ui/MediaMetaBar';
import { PosterCard } from '../../components/ui/PosterCard';
import { ScrollRow } from '../../components/ui/ScrollRow';
import { MediaItem } from '../../types';
import { isOpen } from '../../utils/downloads';
import { isMovieFormat } from '../../utils/format';
import { getRelatedMedia } from '../../utils/mediaFilters';
import { groupEpisodesBySeason } from '../../utils/seasons';
import { CastStrip } from './CastStrip';
import { DetailActionBar } from './DetailActionBar';
import { DetailSpecsCard } from './DetailSpecsCard';
import { SeasonEpisodesPanel } from './SeasonEpisodesPanel';

interface DetailViewProps {
  item: MediaItem;
  allItems: MediaItem[];
  isAdmin: boolean;
  canViewAdmin: boolean;
  /** Missing for people who can only look. */
  downloadActions?: DownloadActions;
  hasExternalPlayers: boolean;
  onBack: () => void;
  onOpenItem: (item: MediaItem) => void;
  onWatchNow: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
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
  onBack,
  onOpenItem,
  onWatchNow,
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
  const activeSeason = chosenSeason ?? item.resumeSeason ?? seasonGroups[0]?.seasonNum ?? 1;
  const downloads = item.downloads?.filter(isOpen) ?? [];

  useEffect(() => setChosenSeason(null), [item.id]);

  const relatedItems = useMemo(() => getRelatedMedia(item, allItems, 12), [item, allItems]);

  return (
    <div className="flex flex-col gap-8 pb-16">
      <div>
        <button
          onClick={onBack}
          className="glass-pill inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-zinc-200 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back
        </button>
      </div>

      <section className="grid grid-cols-1 gap-7 md:grid-cols-[190px_minmax(0,1fr)] lg:grid-cols-[230px_minmax(0,1fr)]">
        <DetailSpecsCard item={item} seasonGroups={seasonGroups} canViewAdmin={canViewAdmin} />

        <div className="flex flex-col gap-5">
          <div>
            <MediaMetaBar
              year={item.year}
              releaseDate={item.releaseDate}
              rating={item.rating}
              runtimeMin={item.runtimeMin}
              seasonsCount={item.seasonsCount}
              episodesCount={item.episodesCount}
            />

            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              {item.title}
            </h1>

            {item.genres.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {item.genres.map((g) => (
                  <span
                    key={g}
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-300"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}

            {item.overview.trim() && (
              <p className="mt-4 max-w-3xl text-sm leading-relaxed text-zinc-300">
                {item.overview}
              </p>
            )}
          </div>

          <DetailActionBar
            item={item}
            isMultiSeason={seasonGroups.length > 1}
            hasPlayableMedia={
              item.libraryStatus === 'ready' &&
              (isMovieFormat(item.format) ||
                seasonGroups.some((g) => g.downloadedCount > 0))
            }
            isAdmin={isAdmin}
            hasExternalPlayers={hasExternalPlayers}
            onWatchNow={onWatchNow}
            onPlayMpv={onPlayMpv}
            // A season picked in the episode panel is the one to download
            onOpenReleases={(it) => onOpenReleases(it, chosenSeason ?? undefined)}
            onOpenArtwork={onOpenArtwork}
            onDeleteTitle={onDeleteTitle}
            onFetchSubtitles={onFetchSubtitles}
            onToggleInCatalog={onToggleInCatalog}
          />

          {downloads.length > 0 && (
            <section aria-label="Downloads" className="relative z-10 flex flex-col gap-3">
              {downloads.map((download) => (
                <DownloadCard key={download.id} download={download} actions={downloadActions} />
              ))}
            </section>
          )}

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

      {relatedItems.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-zinc-300">
            More Like This
          </h2>
          <ScrollRow
            label="More like this"
            className="gap-4"
            arrowOffsetClass="top-[114px] sm:top-[126px]"
          >
            {relatedItems.map((rel) => (
              <div key={rel.id} className="w-[152px] shrink-0 sm:w-[168px]">
                <PosterCard
                  item={rel}
                  onOpen={onOpenItem}
                  onQuickPlay={(it) => onWatchNow(it, it.resumeEpisode, it.resumeSeason)}
                  onDownload={isAdmin ? onOpenReleases : undefined}
                />
              </div>
            ))}
          </ScrollRow>
        </section>
      )}
    </div>
  );
}
