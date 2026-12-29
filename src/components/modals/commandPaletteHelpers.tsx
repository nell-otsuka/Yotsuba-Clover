import type { MutableRefObject, ReactNode } from 'react';
import { MAX_FOUND } from '../../hooks/usePaletteGroups';
import type { PaletteGroup } from '../../hooks/usePaletteGroups';
import type { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import { formatReadableType } from '../../utils/format';
import { MediaImage } from '../ui/MediaImage';
import { RatingLabel } from '../ui/RatingLabel';

function renderMoreNote(children: ReactNode) {
  return (
    <div role="presentation" className="px-2.5 py-1.5 text-xs text-zinc-500">
      {children}
    </div>
  );
}

function renderGroupLabel(children: ReactNode) {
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
  if (item.anilist?.isShared && item.libraryStatus === 'saved') {
    return { label: 'In Library', tone: 'bg-white/[0.07] text-zinc-300' };
  }
  return {
    label: item.libraryStatus === 'saved' ? 'Not Installed' : null,
    tone: 'bg-white/[0.07] text-zinc-300',
  };
}

interface RowProps {
  item: MediaItem;
  index: number;
  isActive: boolean;
  optionId: string;
  optionRefs: MutableRefObject<(HTMLButtonElement | null)[]>;
  onHover: (index: number) => void;
  onSelect: (item: MediaItem) => void;
}

function CommandPaletteRow({
  item,
  index,
  isActive,
  optionId,
  optionRefs,
  onHover,
  onSelect,
}: RowProps) {
  const badge = getCommandBadge(item);
  return (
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
  );
}

function LoadingRows() {
  return Array.from({ length: MAX_FOUND }, (_, row) => (
    <div key={row} role="presentation" className="flex animate-pulse items-center gap-3 px-2.5 py-2">
      <div className="h-12 w-8 shrink-0 rounded-md bg-white/[0.06]" />
      <div className="flex flex-1 flex-col gap-2">
        <div className="h-3 w-2/5 rounded bg-white/[0.06]" />
        <div className="h-2.5 w-1/4 rounded bg-white/[0.06]" />
      </div>
    </div>
  ));
}

interface CommandPaletteGroupProps extends Omit<RowProps, 'item' | 'index' | 'isActive' | 'optionId'> {
  group: PaletteGroup;
  /** Where its first title is among all that can be chosen. */
  firstIndex: number;
  activeIndex: number;
  getOptionId: (index: number) => string;
}

export function CommandPaletteGroup({
  group: { label, items, note, loading, failed },
  firstIndex,
  activeIndex,
  getOptionId,
  ...row
}: CommandPaletteGroupProps) {
  if (items.length === 0 && !loading && !failed) return null;
  return (
    <>
      {renderGroupLabel(label)}
      {items.map((item, i) => (
        <CommandPaletteRow
          key={item.id}
          item={item}
          index={firstIndex + i}
          isActive={firstIndex + i === activeIndex}
          optionId={getOptionId(firstIndex + i)}
          {...row}
        />
      ))}
      {loading && <LoadingRows />}
      {failed && renderMoreNote(`Could not search ${label}, try again in a moment`)}
      {note && renderMoreNote(note)}
    </>
  );
}
