import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Clock, Star } from 'lucide-react';
import { DownloadCard } from '../../components/downloads/DownloadCard';
import { DownloadActions } from '../../components/downloads/downloadActions';
import { PosterCard } from '../../components/ui/PosterCard';
import { MediaItem } from '../../types';
import { isOpen } from '../../utils/downloads';
import { formatDurationMinutes } from '../../utils/format';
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
  syncplayEnabled: boolean;
  hasExternalPlayers: boolean;
  onBack: () => void;
  onOpenItem: (item: MediaItem) => void;
  onWatchNow: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onPlayMpv: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onPlaySyncplay: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onQuickDownload: (item: MediaItem) => void;
  onDownloadSeason: (item: MediaItem, seasonNum: number) => void;
  onDeleteSeason: (item: MediaItem, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, season?: number) => void;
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
  syncplayEnabled,
  hasExternalPlayers,
  onBack,
  onOpenItem,
  onWatchNow,
  onPlayMpv,
  onPlaySyncplay,
  onQuickDownload,
  onDownloadSeason,
  onDeleteSeason,
  onOpenReleases,
  onDeleteTitle,
  onFetchSubtitles,
  onToggleInCatalog,
}: DetailViewProps) {
  const seasonGroups = useMemo(() => groupEpisodesBySeason(item.episodes), [item.episodes]);
  const [chosenSeason, setChosenSeason] = useState<number | null>(null);
  const activeSeason = chosenSeason ?? item.resumeSeason ?? seasonGroups[0]?.seasonNum ?? 1;
  const downloads = item.downloads?.filter(isOpen) ?? [];

  useEffect(() => setChosenSeason(null), [item.tmdbId, item.format]);

  const relatedItems = useMemo(() => getRelatedMedia(item, allItems, 6), [item, allItems]);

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

      <section className="grid grid-cols-1 gap-7 lg:grid-cols-[230px_1fr]">
        <DetailSpecsCard item={item} seasonGroups={seasonGroups} canViewAdmin={canViewAdmin} />

        <div className="flex flex-col gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              {item.year && (
                <>
                  <span className="text-zinc-200">{item.year}</span>
                  <span>•</span>
                </>
              )}
              <span className="inline-flex items-center gap-1 font-semibold text-white">
                <Star className="h-3.5 w-3.5 fill-white text-white" />
                {item.rating.toFixed(1)}
              </span>
              {item.runtimeMin > 0 && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <Clock className="h-3.5 w-3.5 text-zinc-500" />
                    {formatDurationMinutes(item.runtimeMin)}
                  </span>
                </>
              )}
              {item.episodesCount && (
                <>
                  <span>•</span>
                  <span className="text-zinc-300">
                    {item.seasonsCount
                      ? `${item.seasonsCount} Season${item.seasonsCount > 1 ? 's' : ''} · `
                      : ''}
                    {item.episodesCount} Episodes
                  </span>
                </>
              )}
            </div>

            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              {item.title}
            </h1>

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

            <p className="mt-4 max-w-3xl text-sm leading-relaxed text-zinc-300">{item.overview}</p>
          </div>

          <DetailActionBar
            item={item}
            isMultiSeason={seasonGroups.length > 1}
            isAdmin={isAdmin}
            syncplayEnabled={syncplayEnabled}
            hasExternalPlayers={hasExternalPlayers}
            onWatchNow={onWatchNow}
            onPlayMpv={onPlayMpv}
            onPlaySyncplay={onPlaySyncplay}
            onQuickDownload={onQuickDownload}
            onOpenReleases={onOpenReleases}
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
            item={item}
            seasonGroups={seasonGroups}
            activeSeason={activeSeason}
            isAdmin={isAdmin}
            onSelectSeason={setChosenSeason}
            onWatchEpisode={onWatchNow}
            onDownloadSeason={onDownloadSeason}
            onOpenReleases={onOpenReleases}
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
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {relatedItems.map((rel) => (
              <PosterCard
                key={rel.id}
                item={rel}
                onOpen={onOpenItem}
                onQuickPlay={(it) => onWatchNow(it, it.resumeEpisode, it.resumeSeason)}
                onQuickDownload={isAdmin ? onQuickDownload : undefined}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
