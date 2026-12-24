import { useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { usePresence } from '../../hooks/usePresence';
import { useReleaseSearch } from '../../hooks/useReleaseSearch';
import { ModalShell } from './ModalShell';
import { Download, MediaItem, Release, SeasonChoice } from '../../types';
import {
  formatGB,
  isEpisodeDownloading,
  isReplacingRelease,
  isSameTitle,
  listSeasonDownloads,
} from '../../utils/downloads';
import { isMovieFormat, localTodayIso } from '../../utils/format';
import {
  describeMissingSpace,
  filterReleases,
  formatInstalledBadge,
  getInstalledSizeGB,
  holdsEpisode,
  NO_FILTERS,
} from '../../utils/releases';
import {
  findNextSeason,
  groupEpisodesBySeason,
  listAiredEpisodes,
  pickStartEpisode,
} from '../../utils/seasons';
import { RecommendedRelease } from '../releases/RecommendedRelease';
import { ReleaseFilterBar } from '../releases/ReleaseFilterBar';
import { ReleaseRow } from '../releases/ReleaseRow';
import { ReleaseSkeleton } from '../releases/ReleaseSkeleton';
import { SearchSites } from '../releases/SearchSites';
import { MediaImage } from '../ui/MediaImage';
import { SelectMenu } from '../ui/SelectMenu';

export interface ReleasePickerRequest {
  item: MediaItem;
  /** Without one, the first season that is not complete is shown. */
  season?: number | 'all';
}

interface PickerProps {
  downloads: Download[];
  freeGB: number | null;
  onClose: () => void;
  onPick: (item: MediaItem, season: SeasonChoice, release: Release) => void;
}

interface ReleasePickerModalProps extends PickerProps {
  request: ReleasePickerRequest | null;
}

export function ReleasePickerModal({ request, ...props }: ReleasePickerModalProps) {
  const lastRequest = useRef(request);
  if (request) lastRequest.current = request;
  const { mounted, closing } = usePresence(Boolean(request), 140);
  if (!lastRequest.current) return null;

  const shown = lastRequest.current;
  const pickerKey = `${shown.item.id}:${shown.season ?? 'default'}`;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={props.onClose}
      ariaLabelledBy="release-picker-title"
      panelClassName="flex h-full w-full max-w-3xl flex-col overflow-hidden border-white/15 bg-[#111117] shadow-2xl sm:h-[min(88dvh,780px)] sm:rounded-2xl sm:border"
    >
      <ReleasePicker key={pickerKey} {...props} request={shown} />
    </ModalShell>
  );
}

function ReleasePicker({
  request: { item, season: requestedSeason },
  downloads,
  freeGB,
  onClose,
  onPick,
}: PickerProps & { request: ReleasePickerRequest }) {
  const seasons = groupEpisodesBySeason(item.episodes).filter((s) => s.seasonNum > 0);
  const validRequestedSeason =
    requestedSeason === 'all' || (requestedSeason ?? 0) > 0 ? requestedSeason : undefined;
  const [season, setSeason] = useState<SeasonChoice>(() =>
    isMovieFormat(item.format)
      ? null
      : (validRequestedSeason ?? findNextSeason(seasons) ?? seasons[0]?.seasonNum ?? 1)
  );
  const [chosenEpisode, setChosenEpisode] = useState<number | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [contentOverridden, setContentOverridden] = useState(false);
  const { releases, isSearching, needsSubtitles, error, ...search } = useReleaseSearch(
    item,
    season
  );

  const running = listSeasonDownloads(
    downloads.filter((d) => isSameTitle(d, item)),
    season
  );
  const runningIds = running.flatMap((d) => d.torrentHashes);

  // A season that is still airing is picked one aired episode at a time
  const group = seasons.find((s) => s.seasonNum === season);
  const aired = group ? listAiredEpisodes(group, localTodayIso()) : null;
  const episodes = aired && aired.length > 0 ? aired : null;
  const episode = episodes
    ? episodes.some((e) => e.number === chosenEpisode)
      ? chosenEpisode
      : (pickStartEpisode(episodes, (n) => isEpisodeDownloading(running, n)) ?? null)
    : null;
  const isReplacingTarget =
    season === null
      ? item.libraryStatus === 'ready'
      : isReplacingRelease(item, season, episode !== null ? [episode] : null);
  const installedGB = isReplacingTarget ? getInstalledSizeGB(item, season) : null;
  const shown = episode === null ? releases : releases.filter((r) => holdsEpisode(r, episode));
  const hasWholeSeason = shown.some((r) => r.episodes === null);
  // One release for every season always holds whole seasons
  const isOneSeason = typeof season === 'number';
  const effectiveContent = contentOverridden
    ? filters.content
    : isOneSeason && episode === null && (isSearching || hasWholeSeason)
      ? 'whole'
      : 'all';
  const effectiveFilters = { ...filters, content: effectiveContent };
  const bestId = search.choiceIds.find((id) => shown.some((r) => r.id === id));
  const bestRelease = shown.find((r) => r.id === bestId);
  const rows = filterReleases(shown, effectiveFilters);
  const seasonOptions = [
    { value: 'all', label: 'All Seasons' },
    ...seasons.map((s) => ({
      value: String(s.seasonNum),
      label: s.downloadedCount > 0 ? `Season ${s.seasonNum} · Installed` : `Season ${s.seasonNum}`,
    })),
  ];
  const changeSeason = (value: string) => {
    setSeason(value === 'all' ? value : Number(value));
    setChosenEpisode(null);
    setContentOverridden(false);
  };
  const pick = (release: Release) => onPick(item, season, release);

  return (
    <>
      <header className="border-b border-white/[0.08] px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <MediaImage
            src={item.poster}
            className="h-12 w-8 shrink-0 rounded-md border border-white/10"
          />
          <div className="min-w-0 flex-1">
            <h2
              id="release-picker-title"
              className="truncate font-display text-base font-bold text-white"
            >
              {item.title}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-zinc-400">
              {isReplacingTarget && (
                <span className="inline-flex items-center rounded-md border border-emerald-400/25 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-emerald-300">
                  {formatInstalledBadge(installedGB)}
                </span>
              )}
              <span>{freeGB === null ? 'Pick a release' : `${formatGB(freeGB)} free`}</span>
            </div>
          </div>
          <div className="hidden items-center gap-2 sm:flex">
            {seasons.length > 1 && (
              <SelectMenu
                ariaLabel="Season"
                value={String(season)}
                options={seasonOptions}
                onChange={changeSeason}
              />
            )}
            {episodes && episode !== null && (
              <SelectMenu
                ariaLabel="Episode"
                value={String(episode)}
                options={episodes.map((e) => ({
                  value: String(e.number),
                  label: `Episode ${e.number}`,
                }))}
                onChange={(value) => setChosenEpisode(Number(value))}
              />
            )}
          </div>
          <button
            type="button"
            onClick={search.searchAgain}
            disabled={isSearching}
            aria-label="Search Again"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 transition-colors hover:text-white sm:hidden"
          >
            <RefreshCw className={`h-4 w-4 ${isSearching ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 max-sm:h-10 max-sm:w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {(seasons.length > 1 || (episodes && episode !== null)) && (
          <div
            className={`mt-3 grid gap-2 sm:hidden ${seasons.length > 1 && episodes && episode !== null ? 'grid-cols-2' : 'grid-cols-1'}`}
          >
            {seasons.length > 1 && (
              <SelectMenu
                ariaLabel="Season"
                fullWidth
                align="left"
                value={String(season)}
                options={seasonOptions}
                onChange={changeSeason}
              />
            )}
            {episodes && episode !== null && (
              <SelectMenu
                ariaLabel="Episode"
                fullWidth
                value={String(episode)}
                options={episodes.map((e) => ({
                  value: String(e.number),
                  label: `Episode ${e.number}`,
                }))}
                onChange={(value) => setChosenEpisode(Number(value))}
              />
            )}
          </div>
        )}
      </header>

      {/* On phones everything below the title scrolls as one page, so the list gets the whole screen */}
      <div className="flex min-h-0 flex-1 flex-col cramped:block cramped:overflow-y-auto cramped:overscroll-contain">
        <div className="flex flex-col gap-3 border-b border-white/[0.08] px-4 py-3 max-sm:border-b-0 max-sm:pb-0 sm:px-5">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <SearchSites sites={search.sites} isSearching={isSearching} />
            {search.canShowNow ? (
              <button
                onClick={search.showResultsNow}
                className="glass-pill h-8 shrink-0 rounded-xl px-3 text-xs font-medium text-zinc-200"
              >
                Show Now
              </button>
            ) : isSearching ? (
              <span className="shrink-0 text-xs tabular-nums text-zinc-400">
                {search.elapsedSeconds} s
              </span>
            ) : (
              <button
                onClick={search.searchAgain}
                className="glass-pill hidden h-8 shrink-0 items-center gap-1.5 rounded-xl px-3 sm:inline-flex text-xs font-medium text-zinc-200"
              >
                <RefreshCw className="h-3 w-3" />
                Search Again
              </button>
            )}
          </div>

          {!error && isSearching && <ReleaseSkeleton isBest />}
          {!isSearching && !error && shown.length > 0 && (
            <RecommendedRelease
              release={bestRelease}
              season={season}
              needsSubtitles={needsSubtitles}
              isDownloading={runningIds.includes(bestId ?? '')}
              isReplacing={
                bestRelease ? isReplacingRelease(item, season, bestRelease.episodes) : false
              }
              note={describeMissingSpace(shown, bestId, search.needSpaceIds, freeGB)}
              onPick={pick}
            />
          )}

          <ReleaseFilterBar
            filters={effectiveFilters}
            isSeries={isOneSeason}
            needsSubtitles={needsSubtitles}
            onChange={(next) => {
              if (next.content !== effectiveContent) setContentOverridden(true);
              setFilters(next);
            }}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] px-4 py-3 cramped:overflow-visible sm:px-5 pointer-fine:sm:pr-3.5">
          <p role="status" className="sr-only">
            {isSearching ? 'Searching' : `${shown.length} releases found`}
          </p>
          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              {error}
            </p>
          ) : isSearching ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 5 }, (_, i) => (
                <ReleaseSkeleton key={i} />
              ))}
            </div>
          ) : rows.length > 0 ? (
            <ul className="flex flex-col gap-2" aria-label="Releases">
              {rows.map((release) => (
                // On phones the best choice is right above, so it is not repeated
                <li key={release.id} className={release.id === bestId ? 'max-sm:hidden' : ''}>
                  <ReleaseRow
                    release={release}
                    season={season}
                    needsSubtitles={needsSubtitles}
                    isDownloading={runningIds.includes(release.id)}
                    isReplacing={isReplacingRelease(item, season, release.episodes)}
                    onPick={pick}
                  />
                </li>
              ))}
            </ul>
          ) : shown.length > 0 ? (
            <div className="flex flex-col items-center gap-3 py-10">
              <p className="text-sm text-zinc-300">No release matches these filters</p>
              <button
                onClick={() => {
                  setContentOverridden(true);
                  setFilters(NO_FILTERS);
                }}
                className="glass-pill h-8 rounded-xl px-3.5 text-xs font-medium text-zinc-200"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-zinc-300">
              {season === 'all'
                ? 'No release holds every season'
                : `No release found for ${
                    season === null
                      ? 'this movie'
                      : episode === null
                        ? `Season ${season}`
                        : `Episode ${episode}`
                  }`}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
