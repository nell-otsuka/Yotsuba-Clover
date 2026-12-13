import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Star, X } from 'lucide-react';
import { usePresence } from '../../hooks/usePresence';
import { useScrollLock } from '../../hooks/useScrollLock';
import { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';

interface CommandPaletteProps {
  open: boolean;
  canViewAdmin: boolean;
  items: MediaItem[];
  onClose: () => void;
  onOpenItem: (item: MediaItem) => void;
}

export function CommandPalette({
  open,
  canViewAdmin,
  items,
  onClose,
  onOpenItem,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { mounted, closing } = usePresence(open, 140);
  useScrollLock(mounted);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const searchableItems = useMemo(
    () => (canViewAdmin ? items : items.filter((i) => i.libraryStatus !== 'discover')),
    [items, canViewAdmin]
  );

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return searchableItems.slice(0, 8);
    return searchableItems
      .filter(
        (i) =>
          i.title.toLowerCase().includes(q) ||
          i.studio.toLowerCase().includes(q) ||
          i.genres.some((g) => g.toLowerCase().includes(q)) ||
          i.year.includes(q)
      )
      .slice(0, 10);
  }, [searchableItems, query]);

  if (!mounted) return null;

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-[60] flex items-start justify-center bg-black/75 px-4 pt-[11vh] backdrop-blur-md ${
        closing ? 'backdrop-exit' : 'backdrop-enter'
      }`}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global search"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-[#111117] shadow-[0_32px_90px_-20px_rgba(0,0,0,0.95)] ${
          closing ? 'modal-exit' : 'modal-enter'
        }`}
      >
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3.5">
          <Search className="h-4 w-4 text-zinc-400" />
          <input
            ref={inputRef}
            type="text"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              canViewAdmin
                ? 'Search library, Discover titles, studios, or genres...'
                : 'Search Anime, Movies, TV, studios, or genres...'
            }
            className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 outline-none"
          />
          <button
            onClick={onClose}
            aria-label="Close search"
            className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2.5">
          <div>
            <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Titles ({matches.length})
            </div>
            {matches.length > 0 ? (
              <div className="flex flex-col gap-1">
                {matches.map((item) => {
                  const downloadSummary = summarizeDownloads(item.downloads);
                  const badgeLabel =
                    item.libraryStatus === 'ready'
                      ? 'Installed'
                      : downloadSummary?.label ??
                        (item.libraryStatus === 'saved' ? 'Not Installed' : 'Discover');
                  const badgeTone =
                    item.libraryStatus === 'ready'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : downloadSummary
                      ? 'bg-white/15 text-white'
                      : item.libraryStatus === 'saved'
                      ? 'bg-white/[0.07] text-zinc-300'
                      : 'bg-white/[0.04] text-zinc-500';
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onOpenItem(item);
                        onClose();
                      }}
                      className="flex items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.07]"
                    >
                      <img
                        src={item.poster}
                        alt={item.title}
                        className="h-11 w-8 shrink-0 rounded-md object-cover"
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
                          <span>·</span>
                          <span className="inline-flex items-center gap-0.5 text-zinc-300">
                            <Star className="h-2.5 w-2.5 fill-zinc-300" />
                            {item.rating.toFixed(1)}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`inline-flex w-24 shrink-0 items-center justify-center rounded-md px-2 py-0.5 text-center text-[10px] font-semibold tabular-nums whitespace-nowrap ${badgeTone}`}
                      >
                        {badgeLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="py-8 text-center text-xs text-zinc-500">
                No matching titles found for &ldquo;{query}&rdquo;
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
