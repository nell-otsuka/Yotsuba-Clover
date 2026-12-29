import type { KeyboardEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { Z_CLASS } from '../ui/overlayClasses';
import { usePaletteGroups } from '../../hooks/usePaletteGroups';
import { usePresence } from '../../hooks/usePresence';
import { useFeatures } from '../../hooks/useFeatures';
import type { CategoryTab, MediaItem } from '../../types';
import { CommandPaletteGroup } from './commandPaletteHelpers';
import { ModalShell } from './ModalShell';

interface CommandPaletteProps {
  open: boolean;
  canViewAdmin: boolean;
  items: MediaItem[];
  onClose: () => void;
  onOpenItem: (item: MediaItem) => void;
}

function nextCommandIndex(key: string, current: number, count: number): number | null {
  if (key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowUp') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

const NO_CATEGORIES: CategoryTab[] = [];

export function CommandPalette({
  open,
  canViewAdmin,
  items,
  onClose,
  onOpenItem,
}: CommandPaletteProps) {
  const { discover: hasDiscover, categories } = useFeatures();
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

  const { groups, searchNow } = usePaletteGroups(query, items, {
    canViewAdmin,
    categories: canDiscover && open ? categories : NO_CATEGORIES,
  });
  const matches = groups.flatMap((group) => group.items);
  const isSettled = groups.every(({ loading, failed }) => !loading && !failed);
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
    // While Japanese is typed, these keys belong to the keyboard
    if (e.nativeEvent.isComposing) return;
    if (matches.length === 0) {
      if (e.key === 'Enter') searchNow();
      return;
    }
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
        <div
          id={listboxId}
          role={matches.length > 0 ? 'listbox' : undefined}
          aria-label={matches.length > 0 ? 'Matching titles' : undefined}
          className="flex flex-col gap-1"
        >
          {groups.map((group, i) => (
            <CommandPaletteGroup
              key={group.id}
              group={group}
              firstIndex={groups.slice(0, i).reduce((sum, { items: own }) => sum + own.length, 0)}
              activeIndex={safeActiveIndex}
              getOptionId={getOptionId}
              optionRefs={optionRefs}
              onHover={setActiveIndex}
              onSelect={selectItem}
            />
          ))}
        </div>
        {query.trim() !== '' && matches.length === 0 && isSettled && (
          <p className="py-8 text-center text-xs text-zinc-500">No titles match your search</p>
        )}
      </div>
    </ModalShell>
  );
}
