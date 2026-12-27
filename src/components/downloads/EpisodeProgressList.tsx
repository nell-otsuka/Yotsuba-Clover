import type { DownloadEpisode } from '../../types';

interface EpisodeProgressListProps {
  episodes: DownloadEpisode[];
  id?: string;
}

export function EpisodeProgressList({ episodes, id }: EpisodeProgressListProps) {
  if (episodes.length <= 1 || episodes.every((e) => e.progressPct === undefined)) return null;
  return (
    <ul id={id} className="grid grid-cols-1 gap-x-5 gap-y-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
      {episodes.map(({ number, progressPct = 0 }) => (
        <li key={number} className="flex items-center gap-2 text-[11px] tabular-nums text-zinc-400">
          <span className="w-10 shrink-0 font-medium text-zinc-300">Ep {number}</span>
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
            <span
              className="bg-accent block h-full rounded-full transition-[width] duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </span>
          <span className="w-8 shrink-0 text-right">{progressPct}%</span>
        </li>
      ))}
    </ul>
  );
}
