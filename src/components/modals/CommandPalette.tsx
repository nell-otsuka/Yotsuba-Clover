import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, ShieldCheck, FolderSync, Download, Play, Star } from 'lucide-react';
import { usePresence } from '../../hooks/usePresence';
import { MediaItem } from '../../types';
import { clampDownloadPct } from '../../utils/format';

interface CommandPaletteProps {
  open: boolean;
  isAdmin: boolean;
  canViewAdmin: boolean;
  items: MediaItem[];
  onClose: () => void;
  onOpenItem: (item: MediaItem) => void;
  onSwitchVpn: () => void;
  onScanJellyfin: () => void;
  onGoToDownloads: () => void;
}

export function CommandPalette({
  open,
  isAdmin,
  canViewAdmin,
  items,
  onClose,
  onOpenItem,
  onSwitchVpn,
  onScanJellyfin,
  onGoToDownloads,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { mounted, closing } = usePresence(open, 140);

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
                ? 'Search library, Discover titles, studios, or actions...'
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
          {canViewAdmin && (
            <div className="mb-3">
              <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                {isAdmin ? 'Admin Actions' : 'Shortcuts'}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {isAdmin && (
                  <>
                    <button
                      onClick={() => {
                        onSwitchVpn();
                        onClose();
                      }}
                      className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-xs text-zinc-200 hover:border-white/20 hover:bg-white/[0.08]"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                      Switch VPN
                    </button>
                    <button
                      onClick={() => {
                        onScanJellyfin();
                        onClose();
                      }}
                      className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-xs text-zinc-200 hover:border-white/20 hover:bg-white/[0.08]"
                    >
                      <FolderSync className="h-3.5 w-3.5 text-zinc-300" />
                      Scan Library
                    </button>
                  </>
                )}
                <button
                  onClick={() => {
                    onGoToDownloads();
                    onClose();
                  }}
                  className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-xs text-zinc-200 hover:border-white/20 hover:bg-white/[0.08]"
                >
                  <Download className="h-3.5 w-3.5 text-zinc-300" />
                  Open Queue
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Titles ({matches.length})
            </div>
            {matches.length > 0 ? (
              <div className="flex flex-col gap-1">
                {matches.map((item) => (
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
                        <span>·</span>
                        <span>{item.year}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-0.5 text-zinc-300">
                          <Star className="h-2.5 w-2.5 fill-zinc-300" />
                          {item.rating.toFixed(1)}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                        item.libraryStatus === 'ready'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : item.libraryStatus === 'downloading'
                          ? 'bg-white/15 text-white'
                          : item.libraryStatus === 'saved'
                          ? 'bg-white/[0.07] text-zinc-300'
                          : 'bg-white/[0.04] text-zinc-500'
                      }`}
                    >
                      {item.libraryStatus === 'ready' && <Play className="h-2.5 w-2.5 fill-current" />}
                      {item.libraryStatus === 'ready'
                        ? 'Installed'
                        : item.libraryStatus === 'downloading'
                        ? `${clampDownloadPct(item.downloadProgress)}%`
                        : item.libraryStatus === 'saved'
                        ? 'Not Installed'
                        : 'Discover'}
                    </span>
                  </button>
                ))}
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
