import { ReactNode, useMemo, useState } from 'react';
import { CheckCircle2, Play, Search } from 'lucide-react';
import { MediaImage } from '../ui/MediaImage';
import { EpisodeItem, MediaItem } from '../../types';
import {
  describeStep,
  formatEpisodes,
  getProgress,
  isEpisodeDownloading,
  listSeasonDownloads,
  summarizeDownloads,
} from '../../utils/downloads';
import { formatDurationMinutes, formatEpisodeCode, formatReleaseDate } from '../../utils/format';
import { SeasonGroup } from '../../utils/seasons';
import { getEpisodeDisplayState, localTodayIso } from './episodeDisplayState';

export type EpisodeListDensity = 'comfortable' | 'compact';

export interface EpisodeListProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  activeSeason: number;
  density: EpisodeListDensity;
  onSelectSeason: (seasonNum: number) => void;
  onSelectEpisode: (ep: EpisodeItem, seasonNum: number) => void;
  isEpisodeInteractive?: (ep: EpisodeItem, isDownloading: boolean) => boolean;
  playingSeason?: number;
  playingEpisode?: number;
  showResumeBadge?: boolean;
  headerActions?: ReactNode;
  showSeasonCounts?: boolean;
  showSingleSeasonHeading?: boolean;
  todayIso?: string;
}

export function EpisodeList({
  item,
  seasonGroups,
  activeSeason,
  density,
  onSelectSeason,
  onSelectEpisode,
  isEpisodeInteractive,
  playingSeason,
  playingEpisode,
  showResumeBadge = false,
  headerActions,
  showSeasonCounts = density === 'comfortable',
  showSingleSeasonHeading = density === 'comfortable',
  todayIso,
}: EpisodeListProps) {
  const titleKey = `${item.id}:${item.format}:${item.tmdbId}`;
  const [filterState, setFilterState] = useState<{ titleKey: string; query: string }>({
    titleKey,
    query: '',
  });
  const epQuery = filterState.titleKey === titleKey ? filterState.query : '';
  const setEpQuery = (query: string) => setFilterState({ titleKey, query });

  const isCompact = density === 'compact';
  const isMultiSeason = seasonGroups.length > 1;
  const currentGroup =
    seasonGroups.find((g) => g.seasonNum === activeSeason) || seasonGroups[0];

  const filteredEpisodes = useMemo(() => {
    const eps = currentGroup?.episodes || [];
    const q = epQuery.trim().toLowerCase();
    if (!q) return eps;
    return eps.filter(
      (ep) =>
        ep.title.toLowerCase().includes(q) ||
        String(ep.number).includes(q) ||
        (!isCompact && ep.overview.toLowerCase().includes(q))
    );
  }, [currentGroup, epQuery, isCompact]);

  if (!currentGroup) return null;

  const resolvedToday = todayIso ?? localTodayIso();
  const running = listSeasonDownloads(item.downloads, currentGroup.seasonNum);
  const filterLabel = isMultiSeason
    ? `Filter Season ${currentGroup.seasonNum} episodes`
    : 'Filter episodes';

  const hasSeasonTabs = isMultiSeason;
  const hasSingleHeading = !isMultiSeason && showSingleSeasonHeading;

  return (
    <div
      className={
        isCompact
          ? 'flex min-h-0 flex-1 flex-col'
          : 'glass-panel flex flex-col gap-3.5 rounded-2xl p-4 sm:p-5'
      }
    >
      {isCompact ? (
        <>
          {hasSeasonTabs && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.06] px-3 py-2">
              {seasonGroups.map((g) => {
                const active = g.seasonNum === currentGroup.seasonNum;
                const status = showSeasonCounts
                  ? summarizeDownloads(listSeasonDownloads(item.downloads, g.seasonNum))
                  : null;
                return (
                  <button
                    key={g.seasonNum}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectSeason(g.seasonNum)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-accent text-accent-fg border-transparent'
                        : 'border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        g.allReady
                          ? active
                            ? 'bg-emerald-600'
                            : 'bg-emerald-400'
                          : active
                            ? 'bg-black/30'
                            : 'bg-zinc-600'
                      } ${status && !status.needsAttention ? 'animate-pulse' : ''}`}
                    />
                    <span>S{g.seasonNum}</span>
                    {showSeasonCounts && (
                      <span
                        className={`font-mono text-[10px] ${
                          active ? 'text-black/55' : 'text-zinc-500'
                        }`}
                      >
                        {status?.label ?? `${g.downloadedCount}/${g.total}`}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="border-b border-white/[0.06] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore="true"
                aria-label={filterLabel}
                value={epQuery}
                onChange={(e) => setEpQuery(e.target.value)}
                placeholder={`${filterLabel}...`}
                className="h-8 w-full rounded-lg border border-white/10 bg-black/50 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25"
              />
            </div>

            {running.length > 0 && (
              <div className="mt-2.5 flex flex-col gap-1">
                {running.map((download) => (
                  <p key={download.id} className="text-xs tabular-nums text-zinc-300">
                    {running.length > 1 &&
                      download.episodes.length > 0 &&
                      `${formatEpisodes(download.episodes.map((e) => e.number))}: `}
                    {describeStep(download)}
                    {getProgress(download) !== undefined && ` · ${getProgress(download)}%`}
                  </p>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-2.5 border-b border-white/[0.07] pb-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
              {hasSeasonTabs ? (
                seasonGroups.map((g) => {
                  const active = g.seasonNum === currentGroup.seasonNum;
                  const status = summarizeDownloads(listSeasonDownloads(item.downloads, g.seasonNum));
                  return (
                    <button
                      key={g.seasonNum}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectSeason(g.seasonNum)}
                      className={`flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-accent text-accent-fg border-transparent shadow-sm'
                          : 'border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          g.allReady
                            ? active
                              ? 'bg-emerald-600'
                              : 'bg-emerald-400'
                            : active
                              ? 'bg-black/35'
                              : 'bg-zinc-600'
                        } ${status && !status.needsAttention ? 'animate-pulse' : ''}`}
                      />
                      <span>Season {g.seasonNum}</span>
                      {showSeasonCounts && (
                        <span
                          className={`font-mono text-[10px] ${
                            active ? 'text-black/55' : 'text-zinc-500'
                          }`}
                        >
                          {status?.label ?? `${g.downloadedCount}/${g.total}`}
                        </span>
                      )}
                    </button>
                  );
                })
              ) : hasSingleHeading ? (
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-bold text-white">Episodes</h2>
                  <span className="font-mono text-xs text-zinc-500">
                    {currentGroup.downloadedCount}/{currentGroup.total}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              {headerActions}
              <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  aria-label={filterLabel}
                  value={epQuery}
                  onChange={(e) => setEpQuery(e.target.value)}
                  placeholder="Filter episodes..."
                  className="h-9 w-full rounded-xl border border-white/10 bg-black/45 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-white/25"
                />
              </div>
            </div>
          </div>

          {running.length > 0 && (
            <div className="flex flex-col gap-1">
              {running.map((download) => (
                <p key={download.id} className="text-xs tabular-nums text-zinc-300">
                  {running.length > 1 &&
                    download.episodes.length > 0 &&
                    `${formatEpisodes(download.episodes.map((e) => e.number))}: `}
                  {describeStep(download)}
                  {getProgress(download) !== undefined && ` · ${getProgress(download)}%`}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        className={
          isCompact
            ? 'min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5'
            : 'flex max-h-[420px] flex-col gap-1.5 overflow-y-auto pr-1'
        }
      >
        {filteredEpisodes.map((ep) => {
          const epSeason = ep.season ?? 1;
          const display = getEpisodeDisplayState(ep, { playingSeason, playingEpisode });
          const isPlaying = display.state === 'playing';
          const isInProgress = display.state === 'in-progress';
          const isWatched = display.state === 'watched';
          const isResume =
            showResumeBadge &&
            !isPlaying &&
            item.resumeEpisode === ep.number &&
            (item.resumeSeason ?? 1) === epSeason;
          const airDateIso = ep.airDate ? ep.airDate.slice(0, 10) : '';
          const isUpcoming = Boolean(airDateIso && airDateIso > resolvedToday);
          const epDownloading = isEpisodeDownloading(running, ep.number);
          const dlProgressPct = running
            .flatMap((d) => d.episodes)
            .find((e) => e.number === ep.number)?.progressPct;
          const interactive = isEpisodeInteractive
            ? isEpisodeInteractive(ep, epDownloading)
            : ep.downloaded;
          const thumbSrc = ep.still || item.backdrop || item.poster;

          const metaParts: ReactNode[] = [];
          if (!isCompact && ep.airDate) {
            metaParts.push(
              <span key="air">
                {isUpcoming
                  ? `Airs ${formatReleaseDate(ep.airDate, ep.airDate)}`
                  : formatReleaseDate(ep.airDate, ep.airDate)}
              </span>
            );
          }
          if (ep.durationMin > 0) {
            metaParts.push(<span key="dur">{formatDurationMinutes(ep.durationMin)}</span>);
          }
          if (!isCompact && ep.downloaded && ep.subtitles) {
            metaParts.push(
              <span key="sub" className="text-zinc-400">
                {ep.subtitles}
              </span>
            );
          }
          if (isInProgress) {
            metaParts.push(
              <span
                key="status"
                title={`${Math.round(display.progressPct)}% watched`}
                className="font-semibold text-accent"
              >
                In Progress
              </span>
            );
          } else if (isWatched) {
            metaParts.push(
              <span key="status" className="font-medium text-emerald-400/85">
                Watched
              </span>
            );
          }

          const rowTone = isPlaying
            ? 'border-accent bg-white/[0.10]'
            : isResume
              ? 'border-white/25 bg-white/[0.08]'
              : ep.downloaded
                ? 'border-white/[0.05] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.06]'
                : interactive
                  ? 'border-white/[0.04] bg-white/[0.015] opacity-70 hover:border-white/15 hover:opacity-100'
                  : 'border-white/[0.04] bg-white/[0.015] opacity-70';

          return (
            <button
              key={`${epSeason}-${ep.number}`}
              type="button"
              disabled={!interactive}
              aria-current={isPlaying ? 'true' : undefined}
              onClick={() => onSelectEpisode(ep, epSeason)}
              className={`group flex w-full items-center border text-left transition-colors disabled:cursor-default ${
                isCompact ? 'gap-2.5 rounded-xl p-2' : 'gap-2.5 rounded-xl p-2 sm:gap-3.5 sm:p-2.5'
              } ${rowTone}`}
            >
              <div
                className={`relative shrink-0 overflow-hidden rounded-lg bg-zinc-900 ${
                  isCompact ? 'h-12 w-20' : 'h-12 w-20 sm:h-15 sm:w-27'
                }`}
              >
                <MediaImage
                  src={thumbSrc}
                  loading="lazy"
                  imgClassName={`h-full w-full object-cover ${
                    isWatched && !isPlaying ? 'opacity-70' : ''
                  }`}
                />
                <span
                  className={`absolute rounded bg-black/80 font-mono font-bold text-white backdrop-blur-sm ${
                    isCompact
                      ? 'left-1 top-1 px-1 py-0.5 text-[9px]'
                      : 'left-1.5 top-1.5 px-1.5 py-0.5 text-[10px]'
                  }`}
                >
                  {formatEpisodeCode(ep.number, epSeason, isMultiSeason)}
                </span>
                {display.showWatchedCheck && (
                  <span
                    title="Watched"
                    className={`absolute text-emerald-400 ${
                      isCompact ? 'right-1 top-1' : 'right-1.5 top-1.5'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 fill-black/75" />
                  </span>
                )}
                {display.progressPct > 0 && (
                  <div
                    className={`absolute inset-x-0 bottom-0 bg-white/20 ${
                      isCompact ? 'h-0.5' : 'h-1'
                    }`}
                  >
                    <div
                      className="bg-accent h-full"
                      style={{ width: `${display.progressPct}%` }}
                    />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className={`flex items-center ${isCompact ? 'gap-1.5' : 'gap-2'}`}>
                  <span
                    className={`min-w-0 font-medium ${
                      isCompact ? 'truncate text-xs' : 'line-clamp-2 text-[13px] leading-snug sm:line-clamp-1 sm:truncate sm:text-sm'
                    } ${
                      isPlaying
                        ? 'text-white'
                        : isWatched
                          ? 'text-zinc-400 group-hover:text-white'
                          : 'text-zinc-100 group-hover:text-white'
                    }`}
                  >
                    {ep.title}
                  </span>
                  {isPlaying && (
                    <span className="bg-accent text-accent-fg shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase">
                      Playing
                    </span>
                  )}
                  {isResume && (
                    <span className="bg-accent text-accent-fg shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase">
                      Resume
                    </span>
                  )}
                  {!ep.downloaded && dlProgressPct !== undefined && (
                    <span className="shrink-0 rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-200">
                      {dlProgressPct}%
                    </span>
                  )}
                  {isUpcoming && !ep.downloaded && (
                    <span className="shrink-0 rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-semibold uppercase text-zinc-300">
                      Upcoming
                    </span>
                  )}
                </div>

                {metaParts.length > 0 && (
                  <div
                    className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-zinc-500 ${
                      isCompact ? 'mt-0.5 text-[10px]' : 'mt-1 text-[11px]'
                    }`}
                  >
                    {metaParts.map((part, idx) => (
                      <span key={idx} className="inline-flex items-center gap-2 whitespace-nowrap">
                        {idx > 0 && <span aria-hidden="true" className="hidden sm:inline">·</span>}
                        {part}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {!isCompact && ep.downloaded && !isPlaying && (
                <div className="bg-accent text-accent-fg hidden h-8 w-8 shrink-0 items-center justify-center rounded-full opacity-0 transition-opacity [@media(hover:hover)]:group-hover:opacity-100 sm:flex">
                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
