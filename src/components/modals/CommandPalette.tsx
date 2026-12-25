import {
  Fragment,
  KeyboardEvent,
  ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Search, X } from 'lucide-react';
import { useDiscoverSearch } from '../../hooks/useDiscoverSearch';
import { usePresence } from '../../hooks/usePresence';
import { useFeatures } from '../../hooks/useFeatures';
import { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import { withLibraryTitles } from '../../utils/mediaFilters';
import { MediaImage } from '../ui/MediaImage';
import { RatingLabel } from '../ui/RatingLabel';
import { ModalShell } from './ModalShell';

interface CommandPaletteProps {
  open: boolean;
  canViewAdmin: boolean;
  items: MediaItem[];
  onClose: () => void;
  onOpenItem: (item: MediaItem) => void;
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

export function CommandPalette({
  open,
  canViewAdmin,
  items,
  onClose,
  onOpenItem,
}: CommandPaletteProps) {
  const { discover: hasDiscover } = useFeatures();
  const canDiscover = canViewAdmin && hasDiscover;
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const listboxId = useId();
  const { mounted, closing } = usePresence(open, 140);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const searchableItems = useMemo(
    () => (canViewAdmin ? items : items.filter((i) => i.libraryStatus !== 'discover')),
    [items, canViewAdmin]
  );

  const libraryMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return searchableItems.slice(0, 8);
    return searchableItems
      .filter(
        (i) =>
          i.title.toLowerCase().includes(q) ||
          i.studio.toLowerCase().includes(q) ||
          (i.studios?.some((s) => s.toLowerCase().includes(q)) ?? false) ||
          i.genres.some((g) => g.toLowerCase().includes(q)) ||
          i.year.includes(q)
      )
      .slice(0, 10);
  }, [searchableItems, query]);

  const discover = useDiscoverSearch(query, canDiscover && open);
  const discoverMatches = withLibraryTitles(discover.items, items)
    .filter((item) => !libraryMatches.some((match) => match.id === item.id))
    .slice(0, 10);
  const matches = [...libraryMatches, ...discoverMatches];
  const isSearching = query.trim().length > 0;

  const safeActiveIndex = matches.length > 0 ? Math.min(activeIndex, matches.length - 1) : -1;
  const getOptionId = (index: number) => `${listboxId}-option-${index}`;

  useEffect(() => {
    if (!open || safeActiveIndex < 0) return;
    optionRefs.current[safeActiveIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, safeActiveIndex]);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (matches.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((safeActiveIndex + 1) % matches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((safeActiveIndex - 1 + matches.length) % matches.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(matches.length - 1);
    } else if (e.key === 'Enter') {
      const selected = matches[safeActiveIndex];
      if (!selected) return;
      e.preventDefault();
      onOpenItem(selected);
      onClose();
    }
  };

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      ariaLabel="Global search"
      zIndexClass="z-[60]"
      backdropClassName="items-start justify-center px-4 pt-[11vh]"
      panelClassName="w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-[#111117] shadow-[0_32px_90px_-20px_rgba(0,0,0,0.95)]"
      initialFocusRef={inputRef}
    >
      <div className="flex items-center gap-3 border-b border-white/[0.08] py-3 pl-4 pr-3">
        <Search className="h-4 w-4 text-zinc-400" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Search titles"
          aria-autocomplete="list"
          aria-expanded={matches.length > 0}
          aria-controls={matches.length > 0 ? listboxId : undefined}
          aria-activedescendant={safeActiveIndex >= 0 ? getOptionId(safeActiveIndex) : undefined}
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            canDiscover ? 'Search your library and Discover...' : 'Search your library...'
          }
          className="min-w-0 flex-1 text-ellipsis bg-transparent text-sm text-white placeholder:text-zinc-500 outline-none"
        />
        <button
          onClick={onClose}
          aria-label="Close search"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-[60dvh] overflow-y-auto p-2.5">
        {matches.length > 0 && (
          <div
            id={listboxId}
            role="listbox"
            aria-label="Matching titles"
            className="flex flex-col gap-1"
          >
            {matches.map((item, index) => {
              const isActive = index === safeActiveIndex;
              const downloadSummary = summarizeDownloads(item.downloads);
              const showActiveDownload = Boolean(
                downloadSummary && !downloadSummary.needsAttention
              );
              const badgeLabel = showActiveDownload
                ? downloadSummary!.label
                : item.libraryStatus === 'ready'
                  ? 'Installed'
                  : (downloadSummary?.label ??
                    (item.libraryStatus === 'saved' ? 'Not Installed' : 'Discover'));
              const badgeTone = showActiveDownload
                ? 'bg-white/15 text-white'
                : item.libraryStatus === 'ready'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : downloadSummary
                    ? 'bg-white/15 text-white'
                    : item.libraryStatus === 'saved'
                      ? 'bg-white/[0.07] text-zinc-300'
                      : 'bg-white/[0.04] text-zinc-500';
              return (
                <Fragment key={item.id}>
                  {index === 0 && libraryMatches.length > 0 && <GroupLabel>Library</GroupLabel>}
                  {index === libraryMatches.length && <GroupLabel>Discover</GroupLabel>}
                  <button
                    ref={(el) => {
                      optionRefs.current[index] = el;
                    }}
                    id={getOptionId(index)}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => {
                      onOpenItem(item);
                      onClose();
                    }}
                    className={`flex items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      isActive
                        ? 'bg-white/[0.11] text-white ring-1 ring-white/15'
                        : 'hover:bg-white/[0.07]'
                    }`}
                  >
                    <MediaImage
                      src={item.poster}
                      className="h-12 w-8 shrink-0 rounded-md border border-white/10"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-white">{item.title}</div>
                      <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                        <span className="uppercase">{item.category}</span>
                        {item.year && (
                          <>
                            <span>·</span>
                            <span>{item.year}</span>
                          </>
                        )}
                        {item.rating > 0 && (
                          <>
                            <span>·</span>
                            <RatingLabel
                              rating={item.rating}
                              votes={item.ratingVotes}
                              className="text-zinc-300"
                            />
                          </>
                        )}
                      </div>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center justify-center rounded-md px-2 py-0.5 text-center text-[10px] font-semibold tabular-nums whitespace-nowrap sm:w-24 ${badgeTone}`}
                    >
                      {badgeLabel}
                    </span>
                  </button>
                </Fragment>
              );
            })}
          </div>
        )}
        {discover.loading && (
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
        )}
        {discover.failed && (
          <p className="py-4 text-center text-xs text-zinc-500">
            Discover can't be reached right now
          </p>
        )}
        {isSearching && matches.length === 0 && !discover.loading && !discover.failed && (
          <p className="py-8 text-center text-xs text-zinc-500">
            No matching titles found for &ldquo;{query}&rdquo;
          </p>
        )}
      </div>
    </ModalShell>
  );
}
