import { Fragment } from 'react';
import type { MutableRefObject, ReactNode } from 'react';
import type { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import { formatReadableType } from '../../utils/format';
import { MediaImage } from '../ui/MediaImage';
import { RatingLabel } from '../ui/RatingLabel';

function MoreNote({ children }: { children: ReactNode }) {
  return (
    <div role="presentation" className="px-2.5 py-1.5 text-xs text-zinc-500">
      {children}
    </div>
  );
}

function GroupLabel({ children }: { children: ReactNode }) {
  return (
    <div
      role="presentation"
      className="px-2.5 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 first:pt-0"
    >
      {children}
    </div>
  );
}

function getCommandBadge(item: MediaItem): { label: string | null; tone: string } {
  const downloadSummary = summarizeDownloads(item.downloads);
  const showActiveDownload = Boolean(downloadSummary && !downloadSummary.needsAttention);
  if (showActiveDownload) {
    const label =
      downloadSummary!.progressPct === undefined
        ? downloadSummary!.label
        : `Downloading ${downloadSummary!.label}`;
    return { label, tone: 'bg-white/15 text-white' };
  }
  if (item.libraryStatus === 'ready') {
    return { label: 'Installed', tone: 'bg-emerald-500/15 text-emerald-300' };
  }
  if (downloadSummary) {
    return { label: downloadSummary.label, tone: 'bg-white/15 text-white' };
  }
  return {
    label: item.libraryStatus === 'saved' ? 'Not Installed' : null,
    tone: 'bg-white/[0.07] text-zinc-300',
  };
}

export interface RenderMatchRowArgs {
  item: MediaItem;
  index: number;
  isActive: boolean;
  isSearching: boolean;
  libraryCount: number;
  moreInLibrary: number;
  totalMatches: number;
  hasMoreDiscover: boolean;
  optionId: string;
  optionRefs: MutableRefObject<(HTMLButtonElement | null)[]>;
  onHover: (index: number) => void;
  onSelect: (item: MediaItem) => void;
}

/** Returns flat JSX for a command palette match so test tree traversal sees option buttons. */
export function renderCommandPaletteMatch({
  item,
  index,
  isActive,
  isSearching,
  libraryCount,
  moreInLibrary,
  totalMatches,
  hasMoreDiscover,
  optionId,
  optionRefs,
  onHover,
  onSelect,
}: RenderMatchRowArgs) {
  const badge = getCommandBadge(item);
  return (
    <Fragment key={item.id}>
      {index === 0 && libraryCount > 0 && (
        <GroupLabel>{isSearching ? 'Library' : 'Recently Added'}</GroupLabel>
      )}
      {index === libraryCount && <GroupLabel>Discover</GroupLabel>}
      <button
        ref={(el) => {
          optionRefs.current[index] = el;
        }}
        id={optionId}
        type="button"
        role="option"
        aria-selected={isActive}
        onMouseEnter={() => onHover(index)}
        onClick={() => onSelect(item)}
        className={`flex items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
          isActive ? 'bg-white/[0.11] text-white ring-1 ring-white/15' : 'hover:bg-white/[0.07]'
        }`}
      >
        <MediaImage
          src={item.poster}
          className="h-12 w-8 shrink-0 rounded-md border border-white/10"
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-white">{item.title}</div>
          <div className="flex items-center gap-3 text-[11px] text-zinc-400">
            <span>{formatReadableType(item.format)}</span>
            {item.year && <span>{item.year}</span>}
            {item.rating > 0 && (
              <RatingLabel
                rating={item.rating}
                votes={item.ratingVotes}
                className="text-zinc-300"
              />
            )}
          </div>
        </div>
        {badge.label && (
          <span
            className={`inline-flex shrink-0 items-center justify-center rounded-md px-2 py-0.5 text-center text-[10px] font-semibold tabular-nums whitespace-nowrap sm:min-w-28 ${badge.tone}`}
          >
            {badge.label}
          </span>
        )}
      </button>
      {isSearching && index === libraryCount - 1 && moreInLibrary > 0 && (
        <MoreNote>{moreInLibrary} more, type more to narrow down</MoreNote>
      )}
      {index === totalMatches - 1 && hasMoreDiscover && (
        <MoreNote>There are more, type more to narrow down</MoreNote>
      )}
    </Fragment>
  );
}

export function DiscoverSearchSkeleton() {
  return (
    <div aria-label="Searching Discover" className="flex flex-col gap-1">
      <GroupLabel>Discover</GroupLabel>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex animate-pulse items-center gap-3 px-2.5 py-2">
          <div className="h-12 w-8 shrink-0 rounded-md bg-white/[0.06]" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="h-3 w-2/5 rounded bg-white/[0.06]" />
            <div className="h-2.5 w-1/4 rounded bg-white/[0.06]" />
          </div>
        </div>
      ))}
    </div>
  );
}
