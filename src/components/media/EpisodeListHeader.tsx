import { Search, X } from 'lucide-react';
import type { Download as DownloadItem, MediaItem } from '../../types';
import { describeEpisodes, describeStep, formatEpisodes, getProgress } from '../../utils/downloads';
import { formatSeason, shownNumber } from '../../utils/format';
import { describeInstalled } from '../../utils/seasons';
import type { SeasonGroup } from '../../utils/seasons';
import { SelectMenu } from '../ui/SelectMenu';

export function EpisodeListControls({
  hasMenu,
  seasonGroups,
  shownSeason,
  activeGroup,
  isAll,
  isCards,
  query,
  onSelectSeason,
  onQueryChange,
}: {
  hasMenu: boolean;
  seasonGroups: SeasonGroup[];
  shownSeason: number | 'all' | undefined;
  activeGroup: SeasonGroup;
  isAll: boolean;
  isCards: boolean;
  query: string;
  onSelectSeason?: (season: number | 'all') => void;
  onQueryChange: (query: string) => void;
}) {
  return (
    <>
      {onSelectSeason && hasMenu && (
        <div className="min-w-0 flex-1 [&_button]:w-full [&_button]:justify-between">
          <SelectMenu
            ariaLabel="Season"
            align="left"
            value={String(shownSeason)}
            valueLabel={isAll ? undefined : formatSeason(activeGroup.seasonNum)}
            options={[
              ...seasonGroups.map((g) => ({
                value: String(g.seasonNum),
                label: `${formatSeason(g.seasonNum)}${describeInstalled(g)}`,
              })),
              { value: 'all', label: 'All' },
            ]}
            onChange={(value) => onSelectSeason(value === 'all' ? value : Number(value))}
          />
        </div>
      )}
      <div className={`relative min-w-0 flex-1 ${isCards ? 'sm:w-52 sm:flex-none' : ''}`}>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
        <input
          type="text"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          aria-label="Filter episodes"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Filter..."
          className="h-8 w-full rounded-xl border border-white/10 bg-surface-field pl-9 pr-7 text-xs text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-white/25 pointer-coarse:h-10"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            aria-label="Clear filter"
            className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </>
  );
}

export function EpisodeDownloadLines({
  item,
  running,
  language,
}: {
  item: MediaItem;
  running: DownloadItem[];
  language: string;
}) {
  return (
    <>
      {running.map((download) => (
        <p key={download.id} className="text-xs tabular-nums text-zinc-300">
          {running.length > 1 &&
            download.episodes.length > 0 &&
            `${
              typeof download.season === 'number'
                ? describeEpisodes(
                    download.episodes.map((e) => e.number),
                    download.season,
                    item.joined
                  )
                : formatEpisodes(
                    download.episodes.map((e) => shownNumber(item, e.number, 1)),
                    null
                  )
            }: `}
          {describeStep(download, language)}
          {getProgress(download) !== undefined && ` ${getProgress(download)}%`}
        </p>
      ))}
    </>
  );
}
