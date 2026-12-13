import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Search } from 'lucide-react';
import { MediaItem } from '../../types';
import { describeStep, findSeasonDownload, getProgress, isRunning } from '../../utils/downloads';
import { formatDurationMinutes, formatEpisodeCode } from '../../utils/format';
import { SeasonGroup } from '../../utils/seasons';

interface WatchEpisodeSidebarProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  browsingSeason: number;
  playingSeason: number;
  playingEpisode: number;
  isAdmin: boolean;
  onSelectBrowsingSeason: (seasonNum: number) => void;
  onSelectEpisode: (epNum: number, seasonNum: number) => void;
  onDownloadSeason: (item: MediaItem, seasonNum: number) => void;
  /** A grid when the list sits below the player and has the full width. */
  layout: 'list' | 'grid';
}

export function WatchEpisodeSidebar({
  item,
  seasonGroups,
  browsingSeason,
  playingSeason,
  playingEpisode,
  isAdmin,
  onSelectBrowsingSeason,
  onSelectEpisode,
  onDownloadSeason,
  layout,
}: WatchEpisodeSidebarProps) {
  const [epSearch, setEpSearch] = useState('');
  const isMultiSeason = seasonGroups.length > 1;
  const browsingGroup =
    seasonGroups.find((g) => g.seasonNum === browsingSeason) || seasonGroups[0];

  const filteredEpisodes = useMemo(() => {
    const eps = browsingGroup?.episodes || [];
    const q = epSearch.trim().toLowerCase();
    if (!q) return eps;
    return eps.filter(
      (ep) => ep.title.toLowerCase().includes(q) || String(ep.number).includes(q)
    );
  }, [browsingGroup, epSearch]);

  if (!browsingGroup) return null;

  const download = findSeasonDownload(item.downloads, browsingGroup.seasonNum);
  const isDownloading = Boolean(download && isRunning(download));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {isMultiSeason && (
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.06] px-3 py-2">
          {seasonGroups.map((g) => {
            const active = g.seasonNum === browsingSeason;
            return (
              <button
                key={g.seasonNum}
                onClick={() => onSelectBrowsingSeason(g.seasonNum)}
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
                  }`}
                />
                S{g.seasonNum}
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
            value={epSearch}
            onChange={(e) => setEpSearch(e.target.value)}
            placeholder={
              isMultiSeason ? `Filter Season ${browsingSeason} episodes...` : 'Filter episodes...'
            }
            className="h-8 w-full rounded-lg border border-white/10 bg-black/50 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25"
          />
        </div>

        {download && isDownloading && (
          <p className="mt-2.5 text-xs tabular-nums text-zinc-300">
            {describeStep(download)}
            {getProgress(download) !== undefined && ` · ${getProgress(download)}%`}
          </p>
        )}
        {isAdmin && !isDownloading && browsingGroup.downloadedCount === 0 && (
          <button
            onClick={() => onDownloadSeason(item, browsingGroup.seasonNum)}
            className="bg-accent text-accent-fg mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            Download Season {browsingGroup.seasonNum}
          </button>
        )}
      </div>

      <div
        className={`min-h-0 flex-1 overflow-y-auto p-2.5 ${
          layout === 'grid'
            ? 'grid content-start gap-1.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4'
            : 'space-y-1.5'
        }`}
      >
        {filteredEpisodes.map((ep) => {
          const epS = ep.season || 1;
          const active = epS === playingSeason && ep.number === playingEpisode;
          return (
            <button
              key={`${epS}-${ep.number}`}
              onClick={() => {
                if (ep.downloaded) onSelectEpisode(ep.number, epS);
                else if (isAdmin && !isDownloading) onDownloadSeason(item, epS);
              }}
              className={`flex w-full items-center gap-2.5 rounded-xl border p-2 text-left transition-colors ${
                active
                  ? 'border-white/30 bg-white/[0.12]'
                  : ep.downloaded
                  ? 'border-white/[0.05] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.06]'
                  : 'border-white/[0.04] bg-white/[0.015] opacity-70 hover:opacity-100'
              }`}
            >
              <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                <img
                  src={ep.still}
                  alt={ep.title}
                  className={`h-full w-full object-cover ${ep.watched && !active ? 'opacity-65' : ''}`}
                />
                <span className="absolute bottom-1 left-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[9px] font-bold text-white">
                  {formatEpisodeCode(ep.number, epS, isMultiSeason)}
                </span>
                {ep.watched && (
                  <span title="Watched" className="absolute right-1 top-1 text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5 fill-black/80" />
                  </span>
                )}
                {ep.progressPct && !ep.watched && (
                  <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/25">
                    <div className="bg-accent h-full" style={{ width: `${ep.progressPct}%` }} />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div
                  className={`truncate text-xs font-medium ${
                    active ? 'text-white' : ep.watched ? 'text-zinc-400' : 'text-zinc-200'
                  }`}
                >
                  {ep.title}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-zinc-500">
                  {ep.durationMin > 0 && <span>{formatDurationMinutes(ep.durationMin)}</span>}
                  {active ? (
                    <span className="font-semibold text-emerald-400">
                      {ep.durationMin > 0 ? '· Playing' : 'Playing'}
                    </span>
                  ) : ep.watched ? (
                    <span className="text-emerald-400/75">
                      {ep.durationMin > 0 ? '· Watched' : 'Watched'}
                    </span>
                  ) : null}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
