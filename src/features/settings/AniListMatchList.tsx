import { X } from 'lucide-react';
import { useAniListMatches } from '../../hooks/useAniListMatches';
import { NotifyFn } from '../../hooks/useToasts';

export function AniListMatchList({ onNotify }: { onNotify: NotifyFn }) {
  const { matches, remove } = useAniListMatches(onNotify);
  if (matches.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-zinc-300">Matched titles</span>
      <div className="flex max-h-80 flex-col divide-y divide-white/[0.06] overflow-y-auto rounded-xl border border-white/[0.07] bg-white/[0.02]">
        {matches.map(([key, match]) => (
          <div key={key} className="flex items-center gap-3 px-4 py-2.5">
            {match.cover ? (
              <img src={match.cover} alt="" className="h-10 w-7 shrink-0 rounded object-cover" />
            ) : (
              <div className="h-10 w-7 shrink-0 rounded bg-white/[0.06]" />
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs text-zinc-200">
                {match.localTitle}
                {match.season > 1 ? ` · Season ${match.season}` : ''}
              </div>
              <div className="truncate text-[11px] text-zinc-500">
                {match.mediaId === null ? 'Not synced' : match.title}
              </div>
            </div>
            <button
              type="button"
              onClick={() => remove(key)}
              aria-label={`Remove match for ${match.localTitle}`}
              title="Remove"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
