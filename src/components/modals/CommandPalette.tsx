import type { KeyboardEvent } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { Z_CLASS } from '../ui/overlayClasses';
import { useDiscoverSearch } from '../../hooks/useDiscoverSearch';
import { usePresence } from '../../hooks/usePresence';
import { useFeatures } from '../../hooks/useFeatures';
import type { MediaItem } from '../../types';
import { filterAndSortLibrary, NO_FILTERS, withLibraryTitles } from '../../utils/mediaFilters';
import { renderCommandPaletteMatch } from './commandPaletteHelpers';
import { ModalShell } from './ModalShell';

function DiscoverSearchSkeleton() {
  return (
    <div aria-label="Searching Discover" className="flex flex-col gap-1">
      <div
        role="presentation"
        className="px-2.5 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 first:pt-0"
      >
        Discover
      </div>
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

interface CommandPaletteProps {
  open: boolean;
  canViewAdmin: boolean;
  items: MediaItem[];
  onClose: () => void;
  onOpenItem: (item: MediaItem) => void;
}

/** How many titles each group lists. */
const MAX_MATCHES = 10;
const RECENT_COUNT = 8;

function nextCommandIndex(key: string, current: number, count: number): number | null {
  if (key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowUp') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

function findLibraryMatches(searchableItems: MediaItem[], query: string): MediaItem[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return filterAndSortLibrary(searchableItems, 'all', NO_FILTERS, 'added').slice(0, RECENT_COUNT);
  }
  return searchableItems.filter(
    (i) =>
      i.title.toLowerCase().includes(q) ||
      (i.originalTitle?.toLowerCase().includes(q) ?? false) ||
      i.studio.toLowerCase().includes(q) ||
      (i.studios?.some((s) => s.toLowerCase().includes(q)) ?? false) ||
      i.genres.some((g) => g.toLowerCase().includes(q)) ||
      i.year.includes(q)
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

  const allLibraryMatches = useMemo(
    () => findLibraryMatches(searchableItems, query),
    [searchableItems, query]
  );
  const libraryMatches = allLibraryMatches.slice(0, MAX_MATCHES);
  const moreInLibrary = allLibraryMatches.length - libraryMatches.length;

  const discover = useDiscoverSearch(query, canDiscover && open);
  const allDiscoverMatches = withLibraryTitles(discover.items, items).filter(
    (item) => !allLibraryMatches.some((match) => match.id === item.id)
  );
  const discoverMatches = allDiscoverMatches.slice(0, MAX_MATCHES);
  const matches = [...libraryMatches, ...discoverMatches];
  const isSearching = query.trim().length > 0;
  const safeActiveIndex = matches.length > 0 ? Math.min(activeIndex, matches.length - 1) : -1;
  const getOptionId = (index: number) => `${listboxId}-option-${index}`;

  useEffect(() => {
    if (!open || safeActiveIndex < 0) return;
    optionRefs.current[safeActiveIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, safeActiveIndex]);

  const selectItem = (item: MediaItem) => {
    onOpenItem(item);
    onClose();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (matches.length === 0) return;
    const next = nextCommandIndex(e.key, safeActiveIndex, matches.length);
    if (next !== null) {
      e.preventDefault();
      setActiveIndex(next);
      return;
    }
    if (e.key === 'Enter' && matches[safeActiveIndex]) {
      e.preventDefault();
      selectItem(matches[safeActiveIndex]);
    }
  };

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      ariaLabel="Global search"
      zIndexClass={Z_CLASS.modal}
      backdropClassName="items-start justify-center px-4 pt-[11vh]"
      panelClassName="w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-surface-elevated shadow-modal"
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
          placeholder={canDiscover ? 'Search Library and Discover...' : 'Search Library...'}
          className="min-w-0 flex-1 text-ellipsis bg-transparent text-sm text-white placeholder:text-zinc-500 outline-none"
        />
        <button type="button" onClick={onClose} aria-label="Close" className={`${CLOSE_BUTTON_CLASS} pointer-coarse:h-11 pointer-coarse:w-11`}>
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Always the same height, whatever is found */}
      <div className="h-[min(60dvh,36rem)] overflow-y-auto p-2.5">
        {matches.length > 0 && (
          <div
            id={listboxId}
            role="listbox"
            aria-label="Matching titles"
            className="flex flex-col gap-1"
          >
            {matches.map((item, index) =>
              renderCommandPaletteMatch({
                item,
                index,
                isActive: index === safeActiveIndex,
                isSearching,
                libraryCount: libraryMatches.length,
                moreInLibrary,
                totalMatches: matches.length,
                hasMoreDiscover: allDiscoverMatches.length > discoverMatches.length,
                optionId: getOptionId(index),
                optionRefs,
                onHover: setActiveIndex,
                onSelect: selectItem,
              })
            )}
          </div>
        )}
        {discover.loading && <DiscoverSearchSkeleton />}
        {discover.failed && (
          <p className="py-4 text-center text-xs text-zinc-500">
            Could not search Discover. Try again in a moment.
          </p>
        )}
        {isSearching && matches.length === 0 && !discover.loading && !discover.failed && (
          <p className="py-8 text-center text-xs text-zinc-500">No titles match your search</p>
        )}
      </div>
    </ModalShell>
  );
}
