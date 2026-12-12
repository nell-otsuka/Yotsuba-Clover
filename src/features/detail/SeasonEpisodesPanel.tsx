import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Play, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { MediaItem } from '../../types';
import { findSeasonDownload, isRunning, summarizeDownloads } from '../../utils/downloads';
import { formatDurationMinutes, formatEpisodeCode } from '../../utils/format';
import { SeasonGroup } from '../../utils/seasons';

interface SeasonEpisodesPanelProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  activeSeason: number;
  isAdmin: boolean;
  onSelectSeason: (seasonNum: number) => void;
  onWatchEpisode: (item: MediaItem, epNumber: number, seasonNum: number) => void;
  onDownloadSeason: (item: MediaItem, seasonNum: number) => void;
  onDeleteSeason: (item: MediaItem, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, seasonNum: number) => void;
}

export function SeasonEpisodesPanel({
  item,
  seasonGroups,
  activeSeason,
  isAdmin,
  onSelectSeason,
  onWatchEpisode,
  onDownloadSeason,
  onDeleteSeason,
  onOpenReleases,
}: SeasonEpisodesPanelProps) {
  const [epQuery, setEpQuery] = useState('');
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
        ep.overview.toLowerCase().includes(q)
    );
  }, [currentGroup, epQuery]);

  if (!currentGroup) return null;

  const seasonDownload = findSeasonDownload(item.downloads, currentGroup.seasonNum);
  const download = seasonDownload && isRunning(seasonDownload) ? seasonDownload : undefined;

  return (
    <div className="glass-panel flex flex-col gap-3.5 rounded-2xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3.5">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
          {isMultiSeason ? (
            seasonGroups.map((g) => {
              const active = g.seasonNum === currentGroup.seasonNum;
              const own = findSeasonDownload(item.downloads, g.seasonNum);
              const status = own && summarizeDownloads([own]);
              return (
                <button
                  key={g.seasonNum}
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
                  <span className={`font-mono text-[10px] ${active ? 'text-black/55' : 'text-zinc-500'}`}>
                    {status?.label ?? `${g.downloadedCount}/${g.total}`}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-bold text-white">Episodes</h2>
              <span className="font-mono text-xs text-zinc-500">
                {currentGroup.downloadedCount}/{currentGroup.total}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {download ? null : isAdmin && !currentGroup.allReady ? (
            <>
              <button
                onClick={() => onDownloadSeason(item, currentGroup.seasonNum)}
                className="bg-accent text-accent-fg inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Download Season {currentGroup.seasonNum}
              </button>
              <button
                onClick={() => onOpenReleases(item, currentGroup.seasonNum)}
                aria-label={`Pick a release for Season ${currentGroup.seasonNum}`}
                title="Pick Release"
                className="glass-pill inline-flex h-9 w-9 items-center justify-center rounded-xl text-zinc-300"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            </>
          ) : isAdmin && isMultiSeason ? (
            <button
              onClick={() => onDeleteSeason(item, currentGroup.seasonNum)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-xs font-medium text-zinc-400 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Season {currentGroup.seasonNum}
            </button>
          ) : null}

          <div className="relative w-44 sm:w-52">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              autoComplete="off"
              value={epQuery}
              onChange={(e) => setEpQuery(e.target.value)}
              placeholder="Filter episodes..."
              className="h-9 w-full rounded-xl border border-white/10 bg-black/45 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-white/25"
            />
          </div>
        </div>
      </div>

      <div className="flex max-h-[420px] flex-col gap-1.5 overflow-y-auto pr-1">
        {filteredEpisodes.map((ep) => {
          const epSeason = ep.season || 1;
          const isResume =
            item.resumeEpisode === ep.number && (item.resumeSeason || 1) === epSeason;
          const todayIso = new Date().toISOString().slice(0, 10);
          const isUpcoming = Boolean(ep.airDate && ep.airDate > todayIso);
          const progressPct = download?.episodes.find((e) => e.number === ep.number)?.progressPct;
          const thumbSrc = ep.still || item.backdrop || item.poster;

          return (
            <div
              key={`${epSeason}-${ep.number}`}
              role={ep.downloaded ? 'button' : undefined}
              onClick={() => ep.downloaded && onWatchEpisode(item, ep.number, epSeason)}
              className={`group flex items-center gap-3.5 rounded-xl border p-2.5 transition-colors ${
                ep.downloaded ? '' : 'opacity-70'
              } ${
                isResume
                  ? 'border-white/25 bg-white/[0.08]'
                  : 'border-white/[0.05] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.05]'
              }`}
            >
              <div className="relative h-15 w-27 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                {thumbSrc && (
                  <img
                    src={thumbSrc}
                    alt={ep.title}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                )}
                <span className="absolute left-1.5 top-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-sm">
                  {formatEpisodeCode(ep.number, epSeason, isMultiSeason)}
                </span>
                {ep.watched && (
                  <span className="absolute right-1.5 top-1.5 text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5 fill-black/70" />
                  </span>
                )}
                {ep.progressPct && !ep.watched && (
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
                    <div className="bg-accent h-full" style={{ width: `${ep.progressPct}%` }} />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-zinc-100 group-hover:text-white">
                    {ep.title}
                  </span>
                  {isResume && (
                    <span className="bg-accent text-accent-fg shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase">
                      Resume
                    </span>
                  )}
                  {!ep.downloaded && progressPct !== undefined && (
                    <span className="shrink-0 rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-200">
                      {progressPct}%
                    </span>
                  )}
                  {isUpcoming && !ep.downloaded && (
                    <span className="shrink-0 rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-semibold uppercase text-zinc-300">
                      Upcoming
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                  {ep.airDate && <span>{isUpcoming ? `Airs ${ep.airDate}` : ep.airDate}</span>}
                  {ep.airDate && ep.durationMin > 0 && <span>·</span>}
                  {ep.durationMin > 0 && <span>{formatDurationMinutes(ep.durationMin)}</span>}
                  {ep.downloaded && ep.subtitles && (
                    <>
                      {(ep.airDate || ep.durationMin > 0) && <span>·</span>}
                      <span className="text-zinc-400">{ep.subtitles}</span>
                    </>
                  )}
                </div>
              </div>

              {ep.downloaded && (
                <div className="bg-accent text-accent-fg flex h-8 w-8 shrink-0 items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-100">
                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
