import { X, Download, Sparkles, ArrowUpDown, HardDrive, Users } from 'lucide-react';
import { MOCK_RELEASES } from '../../data/mockData';
import { MediaItem, ReleaseCandidate } from '../../types';

interface ReleasePickerModalProps {
  item: MediaItem | null;
  onClose: () => void;
  onSelectRelease: (item: MediaItem, release: ReleaseCandidate) => void;
}

export function ReleasePickerModal({ item, onClose, onSelectRelease }: ReleasePickerModalProps) {
  if (!item) return null;

  const releases = item.category === 'anime' ? MOCK_RELEASES.anime : MOCK_RELEASES.movie;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Pick release for ${item.title}`}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#111117] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-3">
            <img
              src={item.poster}
              alt={item.title}
              className="h-12 w-8 rounded-md border border-white/10 object-cover"
            />
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Pick Release · {item.title}
              </h2>
              <p className="text-xs text-zinc-400">
                Prowlarr interactive search · Filtered by TRaSH 1080p profile (min 5 seeds)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close release picker"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-2.5 overflow-y-auto p-5">
          {releases.map((rel) => (
            <div
              key={rel.id}
              className={`flex flex-col justify-between gap-3 rounded-xl border p-3.5 transition-all sm:flex-row sm:items-center ${
                rel.recommended
                  ? 'border-white/25 bg-white/[0.07]'
                  : 'border-white/[0.08] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.05]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {rel.recommended && (
                    <span className="bg-accent text-accent-fg inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase">
                      <Sparkles className="h-2.5 w-2.5" />
                      Best Match
                    </span>
                  )}
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200">
                    {rel.quality}
                  </span>
                  <span className="text-[11px] text-zinc-400">{rel.indexer}</span>
                </div>

                <div className="mt-1.5 break-all font-mono text-xs text-zinc-100">{rel.title}</div>

                <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
                  <span className="inline-flex items-center gap-1 text-zinc-200">
                    <HardDrive className="h-3 w-3 text-zinc-400" />
                    {rel.sizeGB.toFixed(1)} GB
                  </span>
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <Users className="h-3 w-3" />
                    {rel.seeders} seeds
                  </span>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <ArrowUpDown className="h-3 w-3 text-zinc-500" />
                    TRaSH {rel.score > 0 ? `+${rel.score}` : rel.score}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {rel.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded border border-white/10 bg-black/40 px-1.5 py-0.5 text-[10px] text-zinc-300"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <button
                onClick={() => onSelectRelease(item, rel)}
                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-all ${
                  rel.recommended
                    ? 'bg-accent text-accent-fg'
                    : 'border border-white/15 bg-white/[0.06] text-white hover:bg-white/15'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                Grab
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
